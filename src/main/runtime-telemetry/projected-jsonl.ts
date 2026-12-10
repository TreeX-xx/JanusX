import type { Stats } from 'node:fs'
import { open } from 'node:fs/promises'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'

type JsonRecord = Record<string, unknown>
const MAX_SOURCE_BYTES = 64 * 1024 * 1024
const CHUNK_BYTES = 256 * 1024

/** Visit validated records in order. Callers publish their private accumulator only
 * when completeBytes is positive. A corrupt completed row invalidates the scan;
 * an unfinished final row is retried on the next scan.
 * Note: .agents/notes/workbench/long-session-performance.md */
export async function scanJsonl(
  path: string,
  visit: (value: JsonRecord) => void,
  signal?: AbortSignal,
  capture?: (bytes: Buffer) => void,
): Promise<{ completeBytes: number; size: number; info?: Stats }> {
  signal?.throwIfAborted()
  let handle: Awaited<ReturnType<typeof open>> | undefined
  let size = 0
  try {
    handle = await open(path, 'r')
    const info = await handle.stat()
    size = info.size
    if (size > MAX_SOURCE_BYTES) return { completeBytes: 0, size }
    const chunk = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, size))
    let pending: Buffer[] = []
    let pendingBytes = 0
    let position = 0
    let completeBytes = 0
    const accept = (bytes: Buffer): boolean => {
      const line = bytes.toString('utf8')
      if (!line.trim()) return true
      try {
        const value: unknown = JSON.parse(line)
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false
        visit(value as JsonRecord)
        return true
      } catch { return false }
    }
    while (position < size) {
      signal?.throwIfAborted()
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, size - position), position)
      if (!bytesRead) return { completeBytes: 0, size }
      let start = 0
      for (let end = chunk.indexOf(10, start); end >= 0 && end < bytesRead; end = chunk.indexOf(10, start)) {
        const part = chunk.subarray(start, end + 1)
        const row = pendingBytes ? Buffer.concat([...pending, part], pendingBytes + part.length) : part
        if (!accept(row)) return { completeBytes: 0, size }
        capture?.(row)
        pending = []
        pendingBytes = 0
        completeBytes = position + end + 1
        start = end + 1
      }
      if (start < bytesRead) {
        const tail = Buffer.from(chunk.subarray(start, bytesRead))
        pending.push(tail)
        pendingBytes += tail.length
      }
      position += bytesRead
      // Async I/O alone is not a CPU budget; explicitly yield between batches.
      await yieldToEventLoop()
    }
    signal?.throwIfAborted()
    if (pendingBytes) {
      const tail = Buffer.concat(pending, pendingBytes)
      if (accept(tail)) { capture?.(tail); completeBytes = size }
    }
    return { completeBytes, size, info }
  } catch {
    signal?.throwIfAborted()
    return { completeBytes: 0, size }
  } finally {
    await handle?.close()
  }
}

export async function readProjectedJsonl(path: string, keep: (value: JsonRecord) => boolean, signal?: AbortSignal) {
  const values: JsonRecord[] = []
  const { completeBytes, size } = await scanJsonl(path, value => { if (keep(value)) values.push(value) }, signal)
  return { values: completeBytes ? values : [], completeBytes, size }
}

export function isCodexAccountingRecord(value: JsonRecord): boolean {
  if (value.type === 'session_meta' || value.type === 'turn_context') return true
  const payload = value.payload as JsonRecord | null | undefined
  return value.type === 'event_msg' && payload?.type === 'token_count'
}
