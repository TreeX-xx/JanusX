import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HtmlPreviewServer } from '../../src/main/preview/html-preview-server'
import { resolveCommand } from '../../src/main/platform/command-resolver'
import { runProcess } from '../../src/main/platform/process-host'

vi.mock('../../src/main/platform/command-resolver', () => ({ resolveCommand: vi.fn() }))
vi.mock('../../src/main/platform/process-host', () => ({ runProcess: vi.fn() }))
vi.mock('../../src/main/platform/runtime-context', () => ({
  localRuntimeContext: () => ({ identity: { platform: 'darwin' }, env: { http_proxy: 'proxy', HTTPS_PROXY: 'proxy', FFREPORT: 'report' } }),
}))

const success = { status: 'exited', exitCode: 0, stdout: '', stderr: '', truncated: false } as const

describe('local FFmpeg preview', () => {
  let server: HtmlPreviewServer
  let root: string
  let source: string
  beforeEach(async () => {
    vi.resetAllMocks()
    vi.mocked(resolveCommand).mockReturnValue({ path: '/bin/ffmpeg', state: 'executable' })
    server = new HtmlPreviewServer()
    root = await mkdtemp(join(tmpdir(), 'janusx-preview-test-'))
    source = join(root, '录屏 #1.AVI')
    await writeFile(source, 'original')
  })
  afterEach(async () => {
    await server.dispose()
    await rm(root, { recursive: true, force: true })
  })

  it('requires the owning window and a live video lease, even when FFmpeg is missing', async () => {
    const { id, url } = await server.openVideo(7, source)
    expect(await (await fetch(url)).text()).toBe('original')
    expect((await fetch(new URL('preview.mp4', url))).status).toBe(403)
    await expect(server.convertVideo(8, id)).rejects.toThrow()
    const documentPath = join(root, 'page.html')
    await writeFile(documentPath, '')
    const html = await server.openFile(7, { workspacePath: root, documentPath })
    await expect(server.convertVideo(7, html.id)).rejects.toThrow()
    expect(resolveCommand).not.toHaveBeenCalled()
    vi.mocked(resolveCommand).mockReturnValue({ path: null, state: 'missing' })
    expect(await server.convertVideo(7, id)).toEqual({ error: 'ffmpegMissing' })
    server.release(7, id)
    await expect(server.convertVideo(7, id)).rejects.toThrow()
    expect(runProcess).not.toHaveBeenCalled()
  })

  it('converts the leased bytes just once, serves seeks and removes the temporary output', async () => {
    const { id, url } = await server.openVideo(7, source)
    let directory = ''
    vi.mocked(runProcess).mockImplementation(async (command, args, options) => {
      expect(command).toBe('/bin/ffmpeg')
      expect(args).toContain('http,tcp')
      expect(args).not.toContain(source)
      expect(args![args!.indexOf('-i') + 1]).toBe(url)
      expect(await (await fetch(url)).text()).toBe('original')
      expect(options?.env).toEqual({})
      directory = options!.cwd!
      await writeFile(args!.at(-1)!, 'converted')
      return success
    })
    const [result, repeated] = await Promise.all([server.convertVideo(7, id), server.convertVideo(7, id)])
    expect(result).toEqual(repeated)
    expect(runProcess).toHaveBeenCalledTimes(1)
    if ('error' in result) throw new Error(result.error)
    const part = await fetch(result.url, { headers: { Range: 'bytes=3-5' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-type')).toBe('video/mp4')
    expect(await part.text()).toBe('ver')
    server.releaseOwner(7)
    expect((await fetch(result.url)).status).toBe(404)
    await server.dispose()
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(source, 'utf8')).toBe('original')
  })

  it('cancels an in-flight conversion on close and cleans partial files', async () => {
    const { id } = await server.openVideo(7, source)
    let directory = ''
    vi.mocked(runProcess).mockImplementation(async (_, args, options) => {
      directory = options!.cwd!
      await writeFile(args!.at(-1)!, 'partial')
      server.release(7, id)
      expect(options?.signal?.aborted).toBe(true)
      return { ...success, status: 'cancelled' }
    })
    await expect(server.convertVideo(7, id)).rejects.toMatchObject({ name: 'AbortError' })
    await server.dispose()
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it.each(['failed', 'timed-out', 'truncated'])('does not serve a %s preview', async mode => {
    const { id, url } = await server.openVideo(7, source)
    let directory = ''
    vi.mocked(runProcess).mockImplementation(async (_, args, options) => {
      directory = options!.cwd!
      const file = await open(args!.at(-1)!, 'wx')
      try {
        if (mode === 'truncated') await file.truncate(Number(args![args!.indexOf('-fs') + 1]))
      } finally { await file.close() }
      if (mode === 'timed-out') return { ...success, status: 'timed-out' }
      return { ...success, exitCode: mode === 'failed' ? 1 : 0 }
    })
    expect(await server.convertVideo(7, id)).toEqual({ error: mode === 'failed' ? 'invalid' : 'conversionLimit' })
    expect((await fetch(new URL('preview.mp4', url))).status).toBe(404)
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
