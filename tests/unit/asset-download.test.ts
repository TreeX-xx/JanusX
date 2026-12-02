import { afterEach, expect, it, vi } from 'vitest'
import { downloadHostAsset } from '../../src/main/lib/download'

vi.mock('../../src/main/lib/host-proxy', () => ({ HostProxy: class {
  async start() { return 'http://127.0.0.1:12345' }
  async close() {}
} }))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it.each([404, 410])('reports missing official resources for HTTP %s without leaking the URL', async status => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('missing', { status })))
  await expect(downloadHostAsset('https://example.test/private', 1024, new AbortController().signal))
    .rejects.toThrow(/^DOWNLOAD_NOT_FOUND$/)
})

it('keeps other HTTP failures distinct from a missing resource', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 503 })))
  await expect(downloadHostAsset('https://example.test/private', 1024, new AbortController().signal))
    .rejects.toThrow(/^DOWNLOAD_FAILED$/)
})

it('keeps a progressing transfer alive beyond three minutes and reports byte counts', async () => {
  vi.useFakeTimers()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(milliseconds => {
    const deadline = new AbortController()
    setTimeout(() => deadline.abort(new DOMException('Download timed out', 'TimeoutError')), milliseconds)
    return deadline.signal
  })
  const bytes = vi.fn()
  const controller = new AbortController()
  let responseSignal: AbortSignal | undefined
  vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
    responseSignal = options.signal
    return new Response(new ReadableStream({
      start(output) {
        setTimeout(() => output.enqueue(Buffer.from('ab')), 1_000)
        setTimeout(() => output.enqueue(Buffer.from('cd')), 96_000)
        setTimeout(() => { output.enqueue(Buffer.from('ef')); output.close() }, 191_000)
      },
    }), { headers: { 'Content-Length': '6' } })
  }))
  const download = downloadHostAsset('https://example.test/agy', 1024, controller.signal, undefined, {
    connectTimeoutMs: 30_000, onBytes: bytes,
  })
  const done = expect(download).resolves.toEqual(Buffer.from('abcdef'))
  await vi.advanceTimersByTimeAsync(191_000)
  await done
  expect(responseSignal?.aborted).toBe(false)
  expect(bytes.mock.calls.map(([event]) => event.receivedBytes)).toEqual([0, 2, 4, 6, 6])
  expect(bytes).toHaveBeenLastCalledWith({ receivedBytes: 6, totalBytes: 6 })
})

it('keeps a short response deadline and distinguishes it from cancellation', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn((_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
  })))
  const controller = new AbortController()
  const options = { connectTimeoutMs: 30_000, onBytes: vi.fn() }
  const timeout = expect(
    downloadHostAsset('https://example.test/agy', 1024, controller.signal, undefined, options),
  ).rejects.toThrow(/^DOWNLOAD_TIMEOUT$/)
  await vi.advanceTimersByTimeAsync(30_000)
  await timeout
  const cancelled = expect(
    downloadHostAsset('https://example.test/agy', 1024, controller.signal, undefined, options),
  ).rejects.toHaveProperty('name', 'AbortError')
  await vi.advanceTimersByTimeAsync(0)
  controller.abort()
  await cancelled
})
