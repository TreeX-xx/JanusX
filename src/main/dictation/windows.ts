import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { DictationComponentAction, DictationComponentState } from '../../shared/ipc/dictation'
import release from './windows-release.json'

// weave:workbench-conversation-windows-dictation
const packages = release.packages
const total = packages.reduce((bytes, pkg) => bytes + pkg.size, 0)
const files = packages.flatMap(pkg => Object.entries(pkg.files))
const helper = 'janus-dictation.exe'
const cleanup = { recursive: true, force: true, maxRetries: 3 } as const

interface Host {
  directory: string
  adapter: () => Promise<Buffer>
  fetch: (url: string, signal: AbortSignal) => Promise<Response>
  unpack: (args: string[], signal: AbortSignal) => Promise<unknown>
}

async function validFiles(dir: string, signal?: AbortSignal) {
  // Reject extra DLLs/config files as well as incomplete or modified releases.
  if (!(await lstat(dir)).isDirectory()) return false
  const names = new Set(await readdir(dir))
  names.delete(helper)
  if (names.size !== files.length) return false
  for (const [name, digest] of files) {
    const path = join(dir, name)
    if (!names.has(name) || !(await lstat(path)).isFile()) return false
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path, { signal, highWaterMark: 1024 * 1024 })) hash.update(chunk)
    if (hash.digest('hex') !== digest) return false
  }
  return true
}

class IntegrityError extends Error {}

async function download(host: Host, pkg: typeof packages[number], path: string,
  signal: AbortSignal, received: (bytes: number) => void) {
  const response = await host.fetch(pkg.url, signal)
  if (!response.ok || !response.body) throw Error('Download failed')
  const reader = response.body.getReader()
  const hash = createHash('sha256')
  let bytes = 0
  async function* chunks() {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > pkg.size) throw new IntegrityError()
        hash.update(value)
        received(value.byteLength)
        yield value
      }
    } finally { await reader.cancel().catch(() => {}) }
  }
  await pipeline(chunks(), createWriteStream(path, { flags: 'wx' }), { signal })
  if (bytes !== pkg.size || hash.digest('hex') !== pkg.sha256) throw new IntegrityError()
}

export class WindowsDictation {
  private readonly current: string
  private readonly pending: string
  private operation?: AbortController

  constructor(private host: Host) {
    this.current = join(host.directory, 'current')
    this.pending = join(host.directory, 'pending')
  }

  get busy() { return !!this.operation }
  cancel() { this.operation?.abort() }

  private async status(signal?: AbortSignal): Promise<DictationComponentState> {
    try { return await validFiles(this.current, signal) ? 'ready' : 'corrupt' }
    catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'failed' }
  }

  // Called only with the main process's single recording session reserved.
  async prepare(signal?: AbortSignal): Promise<{ executable: string } | { error: string }> {
    const status = await this.status(signal)
    if (status !== 'ready') return { error: status === 'failed' ? 'unavailable' : status }
    const executable = join(this.current, helper)
    const bundled = await this.host.adapter()
    // App updates may change the adapter without changing either downloaded model or runtime.
    const stat = await lstat(executable).catch(() => null)
    if (!stat?.isFile() || stat.size !== bundled.length || !(await readFile(executable)).equals(bundled)) {
      signal?.throwIfAborted()
      await rm(executable, { force: true })
      await writeFile(executable, bundled, { flag: 'wx' })
    }
    return { executable }
  }

  async manage(action: DictationComponentAction, progress: (percent: number) => void): Promise<DictationComponentState> {
    if (action === 'cancel') { this.cancel(); return 'cancelled' }
    if (this.busy) return 'busy'
    if (action === 'status') return this.status()
    if (action !== 'install' && action !== 'remove') return 'failed'
    const controller = this.operation = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60 * 1000)])
    try {
      await rm(this.pending, cleanup)
      if (action === 'remove') {
        await rm(this.current, cleanup)
        return 'missing'
      }
      if (await this.status(signal) === 'ready') return 'ready'
      const dir = join(this.pending, 'files')
      await mkdir(dir, { recursive: true })
      let bytes = 0, last = -1
      for (const pkg of packages) {
        signal.throwIfAborted()
        const archive = join(this.pending, 'package')
        await download(this.host, pkg, archive, signal, size => {
          bytes += size
          const percent = Math.floor(bytes / total * 100)
          if (percent !== last) progress(last = percent)
        })
        // Only pinned archives and exact paths are accepted. No scripts are run.
        await this.host.unpack(['-xf', archive, '-C', dir, '--strip-components', String(pkg.prefix.split('/').length),
          ...Object.keys(pkg.files).map(name => pkg.prefix + '/' + name)], signal)
        await rm(archive)
      }
      if (!await validFiles(dir, signal)) throw new IntegrityError()
      await writeFile(join(dir, helper), await this.host.adapter(), { flag: 'wx' })
      signal.throwIfAborted()
      await rm(this.current, cleanup)
      await rename(dir, this.current)
      return 'ready'
    } catch (error) {
      if (controller.signal.aborted) return 'cancelled'
      if (error instanceof IntegrityError) return 'integrityFailed'
      if ((error as NodeJS.ErrnoException).code === 'ENOSPC') return 'diskFull'
      return action === 'install' ? 'downloadFailed' : 'failed'
    } finally {
      await rm(this.pending, cleanup).catch(() => {})
      this.operation = undefined
    }
  }
}
