import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep, posix } from 'node:path'
import type { FilePreviewLease, HtmlPreviewRequest, HtmlPreviewLease, VideoConversionResult } from '../../shared/ipc/workspace'
import { resolveRuntimeResource, runtimeRequest } from '../workspace/runtime'
import type { ExternalWorkspaceRuntime } from '../../shared/workspace-runtime'
import { MAX_HTML_PREVIEW_BYTES as MAX_BYTES } from '../../shared/editor'
import { isVideoExtension, VIDEO_MIME } from '../../shared/video'
import { openLocalVideo, openVideo, serveVideo, type VideoSource } from './video'
import { convertForPlayback } from './video-conversion'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  ...VIDEO_MIME, '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.map': 'application/json',
}

export type LocalModuleReader = (root: string, parts: string[], observe: (file: string) => void) => Promise<string | Buffer | { location: string }>

// weave:agent-html-preview — message frames read a bounded document from disk, never an editor draft.
const CHAT_HTML_LIMIT = 5 * 1024 * 1024

interface Entry { conversation?: boolean; modules?: LocalModuleReader; owner: number; root: string; document: string; content?: string; onRead?: (file: string) => void; runtime?: ExternalWorkspaceRuntime }
interface VideoEntry {
  owner: number
  video: VideoSource
  controller: AbortController
  conversion?: ReturnType<typeof convertForPlayback>
}

function isInside(root: string, file: string): boolean {
  const path = relative(root, file)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

// Local files have already gone through realpath. Ask the runtime to resolve a
// remote sibling before allowing it, including aliases into nested directories.
async function isSiblingPage(entry: Entry, file: string) {
  if (entry.runtime) {
    const resolved = await runtimeRequest<{ root: string; path: string }>(entry.runtime, 'scope.resolve', { root: entry.root, path: file })
    return posix.dirname(resolved.path) === resolved.root && !posix.basename(resolved.path).startsWith('.') && /\.html?$/i.test(resolved.path)
  }
  return dirname(file) === entry.root && !basename(file).startsWith('.') && /\.html?$/i.test(file)
}

// A sandboxed iframe fires "load" even on HTTP errors. Report only the status
// to its wrapper, never the requested path or the underlying filesystem error.
function navigationError(response: ServerResponse, status: number) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'",
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(`<!doctype html>HTTP ${status}<script>parent.postMessage({previewError:${status}}, '*')</script>`)
}

export class PreviewServiceUnavailable extends Error {}

export class OutsidePreviewWorkspace extends Error {
  constructor() { super('Preview document is outside the workspace') }
}

/** A lease authorizes one HTML resource root or one video, never both. */
export class HtmlPreviewServer {
  private entries = new Map<string, Entry | VideoEntry>()
  private closing = new Set<Promise<void>>()
  private server: Server | null = null
  private starting: Promise<string> | null = null
  private origin = ''

  private start(): Promise<string> {
    if (this.starting) return this.starting
    const server = createServer((request, response) => { void this.serve(request, response) })
    this.server = server
    this.starting = new Promise<string>((done, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        if (!address || typeof address === 'string') { reject(new Error('Preview port unavailable')); return }
        this.origin = `http://127.0.0.1:${address.port}`
        server.unref()
        done(this.origin)
      })
    }).catch(cause => {
      this.starting = null
      throw new PreviewServiceUnavailable('Local preview service could not start', { cause })
    })
    return this.starting
  }

  async open(owner: number, request: HtmlPreviewRequest): Promise<HtmlPreviewLease> {
    if (request?.conversation === true) return this.openDocument(owner, request)
    if (typeof request?.content !== 'string') throw new Error('Invalid HTML preview request')
    if (Buffer.byteLength(request.content) > MAX_BYTES) throw new Error('HTML preview exceeds 64 MiB')
    return this.openDocument(owner, request, request.content)
  }

  async openVideo(owner: number, path: string): Promise<FilePreviewLease> {
    const origin = await this.start()
    const video = await openVideo(path)
    if ([...this.entries.values()].filter(entry => entry.owner === owner).length >= 32) {
      if (!Buffer.isBuffer(video.data)) await video.data.close()
      throw new Error('Too many previews')
    }
    const id = randomBytes(24).toString('hex')
    this.entries.set(id, { owner, video, controller: new AbortController() })
    return { id, url: `${origin}/${id}/video${video.extension}` }
  }

  async convertVideo(owner: number, id: string): Promise<VideoConversionResult> {
    const entry = this.entries.get(id)
    if (!entry || entry.owner !== owner || !('video' in entry)) throw new Error('Video preview is unavailable')
    const base = `${this.origin}/${id}`
    const { extension } = entry.video
    entry.conversion ??= convertForPlayback(`${base}/video${extension}`, extension, entry.controller.signal)
    const result = await entry.conversion
    entry.controller.signal.throwIfAborted()
    return 'error' in result ? result : { url: `${base}/preview.mp4` }
  }

  /** A browser tab reads the file again on navigation and reload. */
  openFile(owner: number, request: Omit<HtmlPreviewRequest, 'content'>, onRead?: (file: string) => void, modules?: LocalModuleReader): Promise<HtmlPreviewLease> {
    return this.openDocument(owner, request, undefined, onRead, modules)
  }

  private async openDocument(owner: number, request: Omit<HtmlPreviewRequest, 'content'>, content?: string, onRead?: (file: string) => void, modules?: LocalModuleReader): Promise<HtmlPreviewLease> {
    if (typeof request.workspacePath !== 'string' || typeof request.documentPath !== 'string') throw new Error('Invalid HTML preview path')
    const remote = await resolveRuntimeResource(request.workspacePath)
    const conversation = request.conversation === true
    let root: string, document: string
    if (remote) {
      const file = await resolveRuntimeResource(request.documentPath)
      if (!file || file.workspaceId !== remote.workspaceId) throw new Error('Preview document is outside the workspace')
      root = remote.path; document = file.path
      const path = posix.relative(root, document)
      if (!path || path === '..' || path.startsWith('../')) throw new Error('Preview document is outside the workspace')
      const info = await runtimeRequest<{ isFile: boolean; size: number }>(remote.runtime, 'fs.stat', { root, path })
      if (!info.isFile) throw new Error('Preview requires a file')
      if (conversation && info.size > CHAT_HTML_LIMIT) throw new Error('Conversation HTML exceeds 5 MiB')
    } else {
      ;[root, document] = await Promise.all([realpath(resolve(request.workspacePath)), realpath(resolve(request.documentPath))])
      if (!isInside(root, document)) throw new OutsidePreviewWorkspace()
      const info = await stat(document)
      if (!(await stat(root)).isDirectory() || !info.isFile()) throw new Error('Preview requires a file')
      if (conversation && info.size > CHAT_HTML_LIMIT) throw new Error('Conversation HTML exceeds 5 MiB')
    }
    if (![ '.html', '.htm' ].includes(extname(document).toLowerCase())) throw new Error('Preview requires an HTML document')
    if ([...this.entries.values()].filter(entry => entry.owner === owner).length >= 32) throw new Error('Too many HTML previews')
    // Narrow the resource root after authorization, including for .cache/visualize exports.
    if (conversation) root = remote ? posix.dirname(document) : dirname(document)
    const origin = await this.start()
    const id = randomBytes(24).toString('hex')
    this.entries.set(id, { owner, conversation, root, document, content, onRead, modules, runtime: remote?.runtime })
    const path = (remote ? posix.relative(root, document).split('/') : relative(root, document).split(sep)).map(encodeURIComponent).join('/')
    return { id, url: `${origin}/${id}/${path}` }
  }

  update(owner: number, id: string, content: string): void {
    const entry = this.entries.get(id)
    if (!entry || entry.owner !== owner || 'video' in entry || entry.conversation) throw new Error('HTML preview is unavailable')
    if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_BYTES) throw new Error('Invalid HTML preview content')
    entry.content = content
  }

  release(owner: number, id: string): void {
    const entry = this.entries.get(id)
    if (!entry || entry.owner !== owner) return
    this.entries.delete(id)
    if ('video' in entry) {
      entry.controller.abort()
      if (!Buffer.isBuffer(entry.video.data)) void entry.video.data.close().catch(() => {})
      if (entry.conversion) {
        const cleanup = entry.conversion.then(result => 'video' in result ? result.dispose() : undefined)
          .catch(() => {})
        this.closing.add(cleanup)
        void cleanup.finally(() => this.closing.delete(cleanup))
      }
    }
  }

  releaseOwner(owner: number): void {
    for (const [id, entry] of this.entries) if (entry.owner === owner) this.release(owner, id)
  }

  async dispose(): Promise<void> {
    for (const [id, entry] of this.entries) this.release(entry.owner, id)
    const server = this.server
    this.server = null
    this.starting = null
    if (server) {
      server.closeAllConnections()
      await new Promise<void>(done => server.close(() => done()))
    }
    await Promise.all(this.closing)
  }

  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const iframe = request.headers['sec-fetch-dest'] === 'iframe' && request.headers['sec-fetch-mode'] === 'navigate'
    let conversationNavigation = false
    const fail = (status: number) => {
      if (conversationNavigation) navigationError(response, status)
      else response.writeHead(status).end()
    }
    try {
      if (request.headers.host !== new URL(this.origin).host) { response.writeHead(403).end(); return }
      if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return }
      const url = new URL(request.url ?? '/', this.origin)
      const [id, ...segments] = url.pathname.slice(1).split('/')
      const entry = this.entries.get(id)
      if (!entry) {
        // Root-relative resources inherit the same document capability via Referer.
        const referrer = request.headers.referer ? new URL(request.headers.referer) : null
        const referrerId = referrer?.pathname.split('/')[1]
        if (referrer?.origin === this.origin && referrerId && this.entries.has(referrerId)) {
          response.writeHead(302, { Location: `/${referrerId}${url.pathname}${url.search}` }).end()
          return
        }
        if (iframe) navigationError(response, 404)
        else response.writeHead(404).end()
        return
      }
      if ('video' in entry) {
        if (segments.length !== 1) return fail(403)
        if (segments[0] === 'preview.mp4' && entry.conversion) {
          const result = await entry.conversion
          if ('error' in result || entry.controller.signal.aborted) return fail(404)
          await serveVideo(request, response, result.video, entry.controller.signal)
        } else if (segments[0] === `video${entry.video.extension}`) {
          await serveVideo(request, response, entry.video, entry.controller.signal)
        } else return fail(403)
        return
      }
      conversationNavigation = !!entry.conversation && iframe
      const parts = segments.map(segment => decodeURIComponent(segment))
      if (parts.some(part => part.startsWith('.') || /[\\/\0:]/.test(part))) return fail(403)
      if (conversationNavigation && (parts.length !== 1 || !/\.html?$/i.test(parts[0]))) return fail(403)
      if (url.pathname.endsWith('/')) parts.push('index.html')
      if (entry.modules && !entry.runtime && request.headers['sec-fetch-dest'] === 'script') {
        let body: Awaited<ReturnType<LocalModuleReader>>
        try { body = await entry.modules(entry.root, parts, file => { if (this.entries.get(id) === entry) entry.onRead?.(file) }) }
        catch (error) { body = 'throw new Error(' + JSON.stringify(String(error)) + ')' }
        if (typeof body === 'object' && !Buffer.isBuffer(body)) { response.writeHead(302, { Location: body.location }).end(); return }
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Sec-Fetch-Dest', 'X-Content-Type-Options': 'nosniff' })
        response.end(request.method === 'HEAD' ? undefined : body)
        return
      }
      const file = entry.runtime ? posix.join(entry.root, ...parts) : await realpath(resolve(entry.root, ...parts))
      if (!entry.runtime && !isInside(entry.root, file)) return fail(403)
      const extension = extname(file).toLowerCase()
      const mime = MIME[extension]
      if (!mime) return fail(415)
      if (entry.conversation && file !== entry.document) {
        if (conversationNavigation) {
          if (!await isSiblingPage(entry, file)) return fail(403)
        } else if (!/^(?:image\/|font\/|text\/(?:css|javascript))/.test(mime)) return fail(403)
      }
      const limit = entry.conversation ? CHAT_HTML_LIMIT : MAX_BYTES
      if (!entry.runtime && isVideoExtension(extension)) {
        const video = await openLocalVideo(file)
        try {
          if (video.size > MAX_BYTES) { response.writeHead(413).end(); return }
          if (this.entries.get(id) === entry) entry.onRead?.(file)
          await serveVideo(request, response, video)
        } finally {
          await video.data.close()
        }
        return
      }
      let body: Buffer
      if (entry.runtime) {
        const path = posix.relative(entry.root, file)
        const info = await runtimeRequest<{ isFile: boolean; size: number }>(entry.runtime, 'fs.stat', { root: entry.root, path })
        if (!info.isFile) return fail(404)
        if (info.size > limit) return fail(413)
        body = file === entry.document && entry.content !== undefined ? Buffer.from(entry.content) : Buffer.from((await runtimeRequest<{ base64: string }>(entry.runtime, 'fs.binary', { root: entry.root, path })).base64, 'base64')
      } else {
        const info = await stat(file)
        if (!info.isFile()) return fail(404)
        if (info.size > limit) return fail(413)
        body = file === entry.document && entry.content !== undefined ? Buffer.from(entry.content) : await readFile(file)
      }
      if (body.length > limit) return fail(413)
      if (!entry.runtime && this.entries.get(id) === entry) entry.onRead?.(file)
      if (isVideoExtension(extension)) {
        await serveVideo(request, response, { extension, data: body, size: body.length })
        return
      }
      // Restrict scripts and assets to this lease. The outer chat frame also confines navigation.
      const base = this.origin + '/' + id + '/'
      const policy = [
        "sandbox allow-scripts", "default-src 'none'", "base-uri 'none'", "form-action 'none'",
        "script-src 'unsafe-inline' " + base, "style-src 'unsafe-inline' " + base,
        "img-src data: blob: " + base, "font-src data: " + base, "frame-src about:",
      ].join('; ')
      response.writeHead(200, {
        ...(entry.conversation && {
          'Content-Security-Policy': policy,
          'X-DNS-Prefetch-Control': 'off',
        }),
        'Content-Type': mime, 'Content-Length': body.length, 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': entry.conversation ? 'no-referrer' : 'same-origin',
      })
      response.end(request.method === 'HEAD' ? undefined : body)
    } catch {
      if (!response.headersSent) return fail(404)
      response.end()
    }
  }
}

export const htmlPreviewServer = new HtmlPreviewServer()
