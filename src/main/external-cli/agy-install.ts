// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import { createHash } from 'node:crypto'
import { chmod, link, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { downloadHostAsset, type HostDownload } from '../lib/download'
import { runChecked } from '../platform/process-host'
import { localSystem } from '../platform/runtime-context'
import type { CliInstallOutcome } from './installer'
import type { AgyInstallProgress } from '../../shared/ipc/external-cli'

const releases = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/'
interface AgyRelease { version: string; url: string; sha512: string }

export async function agyRelease(platform: NodeJS.Platform, arch: string, download: HostDownload = downloadHostAsset, signal?: AbortSignal): Promise<AgyRelease> {
  const os = platform === 'win32' ? 'windows' : platform
  if (!['linux', 'darwin', 'windows'].includes(os) || !['arm64', 'x64'].includes(arch)) throw new Error('Unsupported Antigravity platform')
  const key = os + '_' + (arch === 'x64' ? 'amd64' : arch)
  const timeout = AbortSignal.timeout(15_000)
  const data = JSON.parse((await download(releases + key + '.json', 64 * 1024, signal ? AbortSignal.any([signal, timeout]) : timeout)).toString('utf8'))
  if (typeof data.version !== 'string' || !/^\d+\.\d+\.\d+([+-][\w.-]+)?$/.test(data.version)
    || typeof data.url !== 'string' || !data.url.startsWith('https://storage.googleapis.com/antigravity-public/antigravity-cli/')
    || typeof data.sha512 !== 'string' || !/^[a-f\d]{128}$/i.test(data.sha512)) throw new Error('Invalid Antigravity release manifest')
  return { version: data.version, url: data.url, sha512: data.sha512.toLowerCase() }
}

export interface AgyInstallControl {
  signal: AbortSignal
  report: (progress: AgyInstallProgress) => void
}

export async function installAgy(existing?: string, {signal, report}: AgyInstallControl = {
  signal: new AbortController().signal, report: () => {},
}): Promise<CliInstallOutcome> {
  let phase: AgyInstallProgress['phase'] = 'checking'
  try {
    const system = localSystem()
    if (!existing) report({ phase })
    const release = await agyRelease(system.platform, system.architecture, downloadHostAsset, signal)
    if (existing) {
      await runChecked(existing, ['update'], { timeoutMs: 180_000 })
      return { success: true, command: 'agy update', target: { path: existing, version: release.version } }
    }
    const windows = system.platform === 'win32'
    const dir = windows ? join(process.env.LOCALAPPDATA || join(system.home, 'AppData', 'Local'), 'agy', 'bin') : join(system.home, '.local', 'bin')
    await mkdir(dir, { recursive: true })
    const stage = await mkdtemp(join(dir, '.janusx-agy-'))
    try {
      phase = 'connecting'
      report({ phase })
      const bytes = await downloadHostAsset(release.url, 384 * 1024 * 1024, signal, undefined, {
        connectTimeoutMs: 30_000,
        onBytes: progress => { phase = 'downloading'; report({ phase, ...progress }) },
      })
      signal.throwIfAborted()
      phase = 'verifying'
      report({ phase })
      if (createHash('sha512').update(bytes).digest('hex') !== release.sha512) throw new Error('Antigravity download checksum mismatch')
      const file = join(stage, windows ? 'agy.exe' : 'antigravity')
      report({ phase: 'extracting' })
      if (windows) await writeFile(file, bytes)
      else {
        await writeFile(join(stage, 'release.tar.gz'), bytes)
        await runChecked('tar', ['-xzf', join(stage, 'release.tar.gz'), '-C', stage, 'antigravity'], { timeoutMs: 60_000 })
        await chmod(file, 0o755)
      }
      const path = join(dir, windows ? 'agy.exe' : 'agy')
      // A competing install must not replace a command already in use.
      await link(file, path)
      return { success: true, target: { path, version: release.version } }
    } finally { await rm(stage, { recursive: true, force: true }) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (signal.aborted) return { success: false, error: 'AGY_INSTALL_CANCELLED' }
    if (error instanceof Error && (error.name === 'TimeoutError' || message === 'DOWNLOAD_TIMEOUT')) {
      return { success: false, error: phase === 'checking' ? 'AGY_MANIFEST_TIMEOUT' : 'AGY_DOWNLOAD_TIMEOUT' }
    }
    return { success: false, error: message }
  }
}
