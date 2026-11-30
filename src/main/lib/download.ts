import { ProxyAgent } from 'undici'
import { HostProxy } from './host-proxy'

export interface DownloadProgress {
  receivedBytes: number
  totalBytes?: number
}

interface DownloadOptions {
  /** In this mode, the deadline ends when response headers arrive. */
  connectTimeoutMs: number
  onBytes: (progress: DownloadProgress) => void
}

export type HostDownload = (url: string, limit: number, signal: AbortSignal, progress?: (percent: number) => void, streaming?: DownloadOptions) => Promise<Buffer>

/** Bounded downloads use the application's proxy even before model services initialize. */
export const downloadHostAsset: HostDownload = async (url, limit, signal, progress, streaming) => {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('DOWNLOAD_OVERSIZED')
  const relay = new HostProxy()
  let dispatcher: ProxyAgent | undefined
  try {
    signal.throwIfAborted()
    dispatcher = new ProxyAgent(await relay.start())
    const deadline = streaming ? new AbortController() : undefined
    const options: RequestInit & { dispatcher: ProxyAgent } = {
      dispatcher, signal: AbortSignal.any([signal, deadline?.signal ?? AbortSignal.timeout(180_000)]),
      headers: { 'User-Agent': 'JanusX' }, redirect: 'manual',
    }
    let target = new URL(url)
    const secure = target.protocol === 'https:'
    for (let redirects = 0; redirects <= 5; redirects++) {
      if (!['http:', 'https:'].includes(target.protocol) || secure && target.protocol !== 'https:' || target.username || target.password) throw new Error('DOWNLOAD_FAILED')
      const timer = deadline && streaming ? setTimeout(() => {
        deadline.abort(new DOMException('Download server did not respond', 'TimeoutError'))
      }, streaming.connectTimeoutMs) : undefined
      const response = await fetch(target, options).finally(() => clearTimeout(timer))
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel()
        const location = response.headers.get('location')
        if (!location) throw new Error('DOWNLOAD_FAILED')
        target = new URL(location, target)
        continue
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel()
        throw new Error([404, 410].includes(response.status) ? 'DOWNLOAD_NOT_FOUND' : 'DOWNLOAD_FAILED')
      }
      const declared = Number(response.headers.get('content-length'))
      if (declared > limit) { await response.body.cancel(); throw new Error('DOWNLOAD_OVERSIZED') }
      const chunks: Buffer[] = []
      let total = 0
      const totalBytes = declared > 0 && !response.headers.get('content-encoding') ? declared : undefined
      let reportedAt = Date.now()
      streaming?.onBytes({ receivedBytes: 0, totalBytes })
      const reader = response.body.getReader()
      try {
        while (true) {
          const item = await reader.read()
          if (item.done) break
          total += item.value.byteLength
          if (total > limit) throw new Error('DOWNLOAD_OVERSIZED')
          chunks.push(Buffer.from(item.value))
          if (declared > 0) progress?.(Math.min(99, Math.floor(total / declared * 100)))
          if (streaming && Date.now() - reportedAt >= 1000) {
            reportedAt = Date.now()
            streaming.onBytes({ receivedBytes: total, totalBytes })
          }
        }
      } finally { await reader.cancel().catch(() => {}) }
      streaming?.onBytes({ receivedBytes: total, totalBytes })
      return Buffer.concat(chunks)
    }
    throw new Error('DOWNLOAD_FAILED')
  } catch (cause) {
    if (signal.aborted) throw signal.reason
    if (cause instanceof Error && ['DOWNLOAD_OVERSIZED', 'DOWNLOAD_NOT_FOUND'].includes(cause.message)) throw cause
    if (cause instanceof Error && cause.name === 'TimeoutError') throw new Error('DOWNLOAD_TIMEOUT')
    throw new Error('DOWNLOAD_FAILED')
  } finally { await dispatcher?.destroy(); await relay.close() }
}
