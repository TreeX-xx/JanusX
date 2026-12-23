import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WindowsDictation } from '../../src/main/dictation/windows'

vi.mock('../../src/main/dictation/windows-release.json', () => {
  const digest = (s: string) => createHash('sha256').update(s).digest('hex')
  return { default: { packages: ['engine.dll', 'model.onnx'].map(name => ({
    url: 'https://example.test/' + name, size: name.length, sha256: digest(name),
    prefix: 'archive/files', files: { [name]: digest('file-' + name) },
  })) } }
})

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'janusx-dictation-'))
  roots.push(directory)
  const host = {
    directory, adapter: vi.fn(async () => Buffer.from('adapter')),
    fetch: vi.fn(async (url: string, signal: AbortSignal) => {
      signal.throwIfAborted()
      return new Response(url.split('/').pop())
    }),
    unpack: vi.fn(async (args: string[]) => {
      const name = await readFile(args[1], 'utf8')
      expect(args.slice(4)).toEqual(['--strip-components', '2', 'archive/files/' + name])
      await writeFile(join(args[3], name), 'file-' + name)
    }),
  }
  const store = new WindowsDictation(host)
  const progress = vi.fn()
  return { host, store, progress, directory, current: join(directory, 'current') }
}

describe('Windows offline dictation components', () => {
  it('requires opt-in, verifies both files, reuses the install across updates and removes it', async () => {
    const { host, store, progress, directory, current } = await fixture()
    expect(await store.prepare()).toEqual({ error: 'missing' })
    expect(host.fetch).not.toHaveBeenCalled()
    expect(await store.manage('install', progress)).toBe('ready')
    expect(progress).toHaveBeenLastCalledWith(100)
    expect(await readdir(directory)).toEqual(['current'])
    const next = new WindowsDictation(host)
    host.adapter.mockResolvedValue(Buffer.from('adapter-v2'))
    expect(await next.manage('status', progress)).toBe('ready')
    const executable = join(current, 'janus-dictation.exe')
    expect(await next.prepare()).toEqual({ executable })
    expect(await readFile(executable, 'utf8')).toBe('adapter-v2')
    expect(await next.manage('install', progress)).toBe('ready')
    expect(host.fetch).toHaveBeenCalledTimes(2)
    expect(await next.manage('remove', progress)).toBe('missing')
    expect(await readdir(directory)).toEqual([])
  })

  it('rejects damaged archives before extraction and damaged files before launch', async () => {
    const { host, store, progress, directory, current } = await fixture()
    host.fetch.mockResolvedValueOnce(new Response('wrong file'))
    expect(await store.manage('install', progress)).toBe('integrityFailed')
    expect(host.unpack).not.toHaveBeenCalled()
    expect(await readdir(directory)).toEqual([])
    expect(await store.manage('install', progress)).toBe('ready')
    await writeFile(join(current, 'engine.dll'), 'changed')
    expect(await store.prepare()).toEqual({ error: 'corrupt' })
    expect(await store.manage('install', progress)).toBe('ready')
    await writeFile(join(current, 'extra.dll'), '')
    expect(await store.prepare()).toEqual({ error: 'corrupt' })
  })

  it('keeps partial files private, blocks competing operations and cleans up on cancellation', async () => {
    const { host, store, directory, progress } = await fixture()
    host.fetch.mockImplementationOnce((_url, signal) => new Promise<Response>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }))
    const install = store.manage('install', progress)
    await vi.waitFor(() => expect(host.fetch).toHaveBeenCalled())
    expect(await readdir(directory)).toEqual(['pending'])
    expect(await store.manage('install', progress)).toBe('busy')
    expect(await store.manage('remove', progress)).toBe('busy')
    await store.manage('cancel', progress)
    expect(await install).toBe('cancelled')
    expect(await readdir(directory)).toEqual([])
    expect(await store.manage('install', progress)).toBe('ready')
  })

  it('does not activate a partial install after an interrupted download or unpack failure', async () => {
    const { host, store, directory, progress } = await fixture()
    host.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))
    expect(await store.manage('install', progress)).toBe('downloadFailed')
    host.unpack.mockRejectedValueOnce(Object.assign(new Error(), { code: 'ENOSPC' }))
    expect(await store.manage('install', progress)).toBe('diskFull')
    expect(await readdir(directory)).toEqual([])
    expect(await store.manage('status', progress)).toBe('missing')
  })
})
