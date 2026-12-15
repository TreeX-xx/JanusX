import { spawn } from 'node:child_process'
import { opendir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

type Command = '/usr/bin/xcodebuild' | '/usr/bin/xcrun' | '/usr/bin/xcode-select' | '/usr/bin/open' | '/usr/bin/sips'
type RunOptions = { cwd: string; signal: AbortSignal; log?: (text: string) => void }
export type ToolRunner = (file: Command, args: string[], options: RunOptions) => Promise<string>
export const runTool: ToolRunner = (file, args, { cwd, signal, log }) => new Promise((resolve, reject) => {
  signal.throwIfAborted()
  const child = spawn(file, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let stdout = '', stderr = '', failure = ''
  let killTimer: NodeJS.Timeout | undefined
  function killGroup(kind: NodeJS.Signals) {
    if (child.pid) try { process.kill(-child.pid, kind) } catch { /* already exited */ }
  }
  function cancel() {
    killGroup('SIGTERM')
    killTimer ??= setTimeout(() => killGroup('SIGKILL'), 600)
  }
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) cancel()
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    if (log) { log(chunk); return }
    if (stdout.length + chunk.length < 4 * 1024 * 1024) stdout += chunk
    else { failure = 'Command output exceeds the size limit.'; cancel() }
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-3000); log?.(chunk) })
  child.once('error', err => { failure = err.message })
  child.once('close', code => {
    clearTimeout(killTimer)
    signal.removeEventListener('abort', cancel)
    if (signal.aborted) reject(signal.reason)
    else if (failure || code !== 0) reject(new Error(failure || stderr.trim() || basename(file) + ' exited with ' + code))
    else resolve(stdout)
  })
})

export type Device = { id: string; name: string; runtime: string; booted: boolean }
export type Environment = { xcode: string; devices: Device[]; projects: string[]; issue: string }
const skipped = new Set(['node_modules', 'Pods', 'Carthage', 'vendor', 'build', 'dist', 'out', 'DerivedData', 'artifacts', 'release'])
export async function projectsIn(root: string) {
  const queue = [{ path: '', depth: 0 }], result: string[] = []
  for (let index = 0; index < queue.length && index < 256; index++) {
    const { path, depth } = queue[index]
    const entries = await opendir(join(root, path)).catch(() => null)
    if (!entries) continue
    for await (const entry of entries) {
      if (entry.name.startsWith('.') || skipped.has(entry.name)) continue
      const local = join(path, entry.name)
      if (entry.isDirectory() && /\.xc(workspace|odeproj)$/.test(entry.name)) result.push(local)
      else if (entry.isFile() && entry.name === 'Package.swift') result.push(local)
      else if (entry.isDirectory() && depth < 3 && queue.length < 256) queue.push({ path: local, depth: depth + 1 })
    }
  }
  // Prefer a workspace when a project and its dependency workspace are siblings.
  return result.sort((a, b) => Number(b.endsWith('.xcworkspace')) - Number(a.endsWith('.xcworkspace')) || a.localeCompare(b))
}
export async function projectArgs(root: string, local: string) {
  if (isAbsolute(local) || local.split(sep).includes('..')) throw new Error('invalid-project')
  const path = await realpath(join(root, local))
  const relativePath = relative(await realpath(root), path)
  if (relativePath.startsWith('..' + sep) || relativePath === '..' || isAbsolute(relativePath)) throw new Error('invalid-project')
  if (basename(path) === 'Package.swift' && (await stat(path)).isFile()) return { cwd: dirname(path), args: [] }
  if (!/\.xc(workspace|odeproj)$/.test(path) || !(await stat(path)).isDirectory()) throw new Error('invalid-project')
  return { cwd: dirname(path), args: [path.endsWith('.xcworkspace') ? '-workspace' : '-project', path] }
}
export function availablePhones(text: string): Device[] {
  const { devices } = JSON.parse(text) as { devices: Record<string, { name: string; udid: string; state: string; isAvailable: boolean; deviceTypeIdentifier?: string }[]> }
  return Object.entries(devices).flatMap(([runtime, items]) => {
    if (!runtime.startsWith('com.apple.CoreSimulator.SimRuntime.iOS-')) return []
    return items.filter(d => d.isAvailable && (d.deviceTypeIdentifier?.includes('.iPhone-') ?? d.name.startsWith('iPhone'))
      && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(d.udid)).map(d => ({
        id: d.udid, name: d.name, runtime: runtime.slice(runtime.indexOf('iOS-') + 4).replaceAll('-', '.'), booted: d.state === 'Booted',
      }))
  }).sort((a, b) => Number(b.booted) - Number(a.booted) || b.runtime.localeCompare(a.runtime, 'en', { numeric: true }) || a.name.localeCompare(b.name))
}
export async function simulatorApp(developer: string) {
  for (const path of [join(developer, '../Applications/DeviceHub.app'), join(developer, 'Applications/Simulator.app')]) {
    if ((await stat(path).catch(() => null))?.isDirectory()) return path
  }
  throw new Error('simulator-app-missing')
}
