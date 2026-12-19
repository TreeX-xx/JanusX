import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, open, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { HtmlPreviewServer } from '../../src/main/preview/html-preview-server'
import { MAX_EDITOR_TEXT_BYTES, MAX_HTML_PREVIEW_BYTES } from '../../src/shared/editor'

describe('workspace HTML preview server', () => {
  let server: HtmlPreviewServer
  let root: string
  let workspace: string
  let document: string
  beforeEach(async () => {
    server = new HtmlPreviewServer()
    root = await mkdtemp(join(tmpdir(), 'janusx-html-server-'))
    workspace = join(root, 'workspace')
    await mkdir(join(workspace, 'docs'), { recursive: true })
    document = join(workspace, 'docs', 'page space.html')
    await writeFile(document, '<h1>disk version</h1>')
    await writeFile(join(workspace, 'docs', 'theme.css'), 'body{color:red}')
    await writeFile(join(workspace, 'root.js'), 'export const value=42')
  })
  afterEach(async () => {
    await server.dispose()
    // Exact temporary root returned by mkdtemp above.
    await rm(root, { recursive: true, force: true })
  })

  it('isolates a conversation file and its adjacent styles without exposing the project root', async () => {
    const dir = join(workspace, '.cache', 'visualize')
    await mkdir(dir, { recursive: true })
    const path = join(dir, '试用 page.html')
    await writeFile(path, '<button>Try</button>')
    await writeFile(join(dir, 'theme.css'), 'button{color:green}')
    await writeFile(join(dir, 'other.html'), 'other')
    const request = { conversation: true as const, workspacePath: workspace, documentPath: path }
    const { id, url } = await server.open(7, request)
    const result = await fetch(url)
    expect(await result.text()).toContain('Try')
    const policy = result.headers.get('content-security-policy')
    expect(policy).toContain('sandbox allow-scripts')
    expect(policy).not.toContain('allow-same-origin')
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain(new URL('.', url).href)
    expect(await (await fetch(new URL('theme.css', url))).text()).toContain('green')
    expect((await fetch(new URL('other.html', url))).status).toBe(403)
    expect((await fetch(new URL('../root.js', url))).ok).toBe(false)
    expect(() => server.update(7, id, 'editor draft')).toThrow()
    server.release(7, id)
    expect((await fetch(url)).status).toBe(404)
    await writeFile(path, 'x'.repeat(5 * 1024 * 1024 + 1))
    await expect(server.open(7, request)).rejects.toThrow('5 MiB')
    await expect(server.open(7, { ...request, workspacePath: join(workspace, 'docs') })).rejects.toThrow('outside')
  })

  it('serves concurrent WebM seeks with one file per lease and releases it with its owner', async () => {
    const clip = join(workspace, 'docs', '录屏 #1.WEBM')
    await writeFile(clip, '0123456789')
    const { id, url } = await server.openVideo(1, clip)
    const metadata = await fetch(url, { method: 'HEAD' })
    expect(metadata.status).toBe(200)
    expect(metadata.headers.get('accept-ranges')).toBe('bytes')
    expect(metadata.headers.get('content-type')).toBe('video/webm')
    expect(metadata.headers.get('content-length')).toBe('10')
    expect(await metadata.text()).toBe('')
    const seek = (range: string) => fetch(url, { headers: { range: 'bytes=' + range } })
    const [part, tail, suffix, pastEnd] = await Promise.all(['2-5', '6-', '-3', '8-100'].map(seek))
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 2-5/10')
    expect(part.headers.get('content-length')).toBe('4')
    expect(await part.text()).toBe('2345')
    expect(await tail.text()).toBe('6789')
    expect(await suffix.text()).toBe('789')
    expect(await pastEnd.text()).toBe('89')
    for (const range of ['10-', '4-2', '-0', '0-1,4-5']) {
      const response = await seek(range)
      expect(response.status).toBe(416)
      expect(response.headers.get('content-range')).toBe('bytes */10')
    }
    expect((await fetch(new URL('theme.css', url))).status).toBe(403)
    expect(() => server.update(1, id, 'draft')).toThrow()
    server.release(2, id)
    expect(await (await fetch(url)).text()).toBe('0123456789')
    server.releaseOwner(1)
    expect((await fetch(url)).status).toBe(404)
  })

  it('can still seek past 64 MiB after an interrupted WebM stream', async () => {
    const clip = join(workspace, 'docs', 'large.webm')
    const file = await open(clip, 'w')
    try {
      await file.write('tail', MAX_HTML_PREVIEW_BYTES)
    } finally {
      await file.close()
    }
    const { url } = await server.openVideo(1, clip)
    const stream = await fetch(url)
    expect(stream.headers.get('content-length')).toBe(String(MAX_HTML_PREVIEW_BYTES + 4))
    await stream.body!.cancel()
    const part = await fetch(url, { headers: { range: 'bytes=-4' } })
    expect(part.status).toBe(206)
    expect(await part.text()).toBe('tail')
    const html = await server.openFile(1, { workspacePath: workspace, documentPath: document })
    expect((await fetch(new URL('large.webm', html.url))).status).toBe(413)
  })

  it('rejects non-WebM targets and allows seeking a WebM asset within an HTML preview', async () => {
    await expect(server.openVideo(1, document)).rejects.toThrow()
    if (process.platform !== 'win32') {
      const disguised = join(workspace, 'link.webm')
      await symlink(document, disguised)
      await expect(server.openVideo(1, disguised)).rejects.toThrow()
    }
    await writeFile(join(workspace, 'docs', 'clip.webm'), '0123456789')
    const { url } = await server.openFile(1, { workspacePath: workspace, documentPath: document })
    const part = await fetch(new URL('clip.webm', url), { headers: { range: 'bytes=7-' } })
    expect(part.status).toBe(206)
    expect(await part.text()).toBe('789')
  })

  it('serves drafts without writing disk and preserves sibling and root-relative resources', async () => {
    const lease = await server.open(1, { workspacePath: workspace, documentPath: document, content: '<h1>draft version</h1>' })
    expect(await (await fetch(lease.url)).text()).toContain('draft version')
    const css = await fetch(new URL('theme.css?v=2', lease.url))
    expect(css.headers.get('content-type')).toContain('text/css')
    expect(await css.text()).toContain('color:red')
    const rootJs = await fetch(new URL('/root.js', lease.url), { headers: { Referer: lease.url } })
    expect(rootJs.url).toContain(`/${lease.id}/root.js`)
    expect(rootJs.headers.get('content-type')).toContain('javascript')
    expect(await rootJs.text()).toContain('42')
    server.update(1, lease.id, '<h1>second draft</h1>')
    expect(await (await fetch(lease.url)).text()).toContain('second draft')
  })

  it('reads the saved HTML on browser reload and resolves directory links to index.html', async () => {
    const lease = await server.openFile(1, { workspacePath: workspace, documentPath: document })
    expect(await (await fetch(lease.url)).text()).toContain('disk version')
    await writeFile(document, '<h1>saved again</h1>')
    expect(await (await fetch(lease.url)).text()).toContain('saved again')
    await writeFile(join(workspace, 'docs', 'index.html'), '<h1>directory index</h1>')
    expect(await (await fetch(new URL('./', lease.url))).text()).toContain('directory index')
  })

  it('expires leases by owner and refuses mutations and hostnames outside the lease', async () => {
    const lease = await server.open(1, { workspacePath: workspace, documentPath: document, content: 'draft' })
    expect(() => server.update(2, lease.id, 'wrong owner')).toThrow()
    server.release(2, lease.id)
    expect((await fetch(lease.url)).status).toBe(200)
    expect((await fetch(lease.url, { method: 'POST' })).status).toBe(405)
    expect((await fetch(new URL('/root.js', lease.url))).status).toBe(404)
    server.releaseOwner(1)
    expect((await fetch(lease.url)).status).toBe(404)
  })

  it('serves HTML above 32 MiB completely and rejects content above 64 MiB', async () => {
    const content = '<!--' + 'x'.repeat(MAX_EDITOR_TEXT_BYTES) + '--><h1>Complete HTML</h1>'
    const lease = await server.open(1, { workspacePath: workspace, documentPath: document, content })
    const response = await fetch(lease.url), reader = response.body!.getReader()
    expect(response.status).toBe(200)
    let bytes = 0, tail = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      tail = Buffer.from(value).toString('utf8').slice(-80)
    }
    expect(bytes).toBe(Buffer.byteLength(content))
    expect(tail).toContain('<h1>Complete HTML</h1>')
    const oversized = 'x'.repeat(MAX_HTML_PREVIEW_BYTES + 1)
    await expect(server.open(1, { workspacePath: workspace, documentPath: document, content: oversized })).rejects.toThrow('64 MiB')
    expect(() => server.update(1, lease.id, oversized)).toThrow('Invalid HTML preview content')
  })

  it('rejects outside documents, hidden paths, traversal and symlink escapes', async () => {
    const outside = join(root, 'outside')
    await mkdir(outside)
    await writeFile(join(outside, 'secret.html'), 'private')
    await writeFile(join(workspace, '.secret.txt'), 'private')
    await symlink(outside, join(workspace, 'escape'), 'junction')
    await expect(server.open(1, { workspacePath: workspace, documentPath: join(outside, 'secret.html'), content: '' })).rejects.toThrow('outside')
    const lease = await server.open(1, { workspacePath: workspace, documentPath: document, content: '' })
    const base = `${new URL(lease.url).origin}/${lease.id}/`
    expect((await fetch(`${base}.secret.txt`)).status).toBe(403)
    expect((await fetch(`${base}escape/secret.html`)).status).toBe(403)
    expect((await fetch(`${base}%2e%2e%2foutside%2fsecret.html`)).status).not.toBe(200)
    expect((await fetch(lease.url, { method: 'HEAD' })).status).toBe(200)
  })
})
