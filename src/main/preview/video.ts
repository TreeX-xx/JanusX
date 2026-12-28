// weave:workbench-files-windows — seek within one read-only video source.
import { constants } from 'node:fs'
import { open, realpath, type FileHandle } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, isAbsolute } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { isVideoExtension, VIDEO_MIME, type VideoExtension } from '../../shared/video'
import { MAX_REMOTE_BINARY_BYTES } from '../../shared/ipc/workspace'
import { resolveRuntimeResource, runtimeRequest } from '../workspace/runtime'

export interface VideoSource {
  extension: VideoExtension
  data: FileHandle | Buffer
  size: number
}

export async function openVideo(path: string): Promise<VideoSource> {
  if (typeof path !== 'string' || path.includes('\0')) throw new Error('Invalid video path')
  const resource = await resolveRuntimeResource(path)
  const extension = extname(resource?.path ?? path).toLowerCase()
  if (!isVideoExtension(extension)) throw new Error('Unsupported video extension')
  if (resource) {
    const request = { root: resource.root, path: resource.relative }
    const info = await runtimeRequest<{ isFile: boolean; size: number }>(resource.runtime, 'fs.stat', request)
    if (!info.isFile || info.size > MAX_REMOTE_BINARY_BYTES) throw new Error('Remote video unavailable')
    // The remote host only offers bounded whole-file reads. Do not transfer it again on each seek.
    const result = await runtimeRequest<{ base64: string }>(resource.runtime, 'fs.binary', request)
    const data = Buffer.from(result.base64, 'base64')
    if (data.length !== info.size) throw new Error('Video changed during read')
    return { extension, data, size: data.length }
  }

  if (!isAbsolute(path)) throw new Error('Expected an absolute video path')
  return openLocalVideo(await realpath(path))
}

/** Both callers resolve the real path before granting access to the file. */
export async function openLocalVideo(target: string) {
  const extension = extname(target).toLowerCase()
  if (!isVideoExtension(extension)) throw new Error('Invalid video target')
  const file = await open(target, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
  try {
    const info = await file.stat()
    if (!info.isFile()) throw new Error('Expected a video file')
    return { extension, data: file, size: info.size }
  } catch (error) {
    await file.close()
    throw error
  }
}

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (start <= end) return { start, end }
}

// A seek can overlap the previous request. Each stream has its own offset, while the lease owns the handle.
async function* chunks(file: FileHandle, start: number, end: number) {
  for (let offset = start; offset <= end;) {
    const buffer = Buffer.allocUnsafe(Math.min(end - offset + 1, 128 * 1024))
    const { bytesRead } = await file.read(buffer, 0, buffer.length, offset)
    if (!bytesRead) throw new Error('Video truncated during playback')
    yield buffer.subarray(0, bytesRead)
    offset += bytesRead
  }
}

export async function serveVideo(request: IncomingMessage, response: ServerResponse, { extension, size, data }: VideoSource, signal?: AbortSignal) {
  const header = request.headers.range
  const range = header === undefined ? { start: 0, end: size - 1 } : byteRange(header, size)
  response.setHeader('Accept-Ranges', 'bytes')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'same-origin')
  if (!range) {
    response.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
    return
  }
  const { start, end } = range
  if (header) response.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  response.writeHead(header ? 206 : 200, { 'Content-Type': VIDEO_MIME[extension], 'Content-Length': end - start + 1 })
  if (request.method === 'HEAD' || !size) response.end()
  else if (Buffer.isBuffer(data)) response.end(data.subarray(start, end + 1))
  else await pipeline(chunks(data, start, end), response, { signal })
}
