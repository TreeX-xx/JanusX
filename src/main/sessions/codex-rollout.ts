// Note: Codex paginated history identity and native resume — see
// .agents/notes/sessions/records/session-resume-detail.md
import { open, stat } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { runtimePathKey, sameRuntimePath } from '../../shared/runtime/path-identity'
import { parseJsonLine } from './transcript-kernel'
import { providerStoreFromTranscript } from '../external-cli/provider-paths'

const META_HEAD_BYTES = 2 * 1024 * 1024
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ROLLOUT = new RegExp(`^rollout-.+-(${UUID})(?:_(${UUID}))?\\.jsonl$`, 'i')

export interface CodexHistoryPrefix {
  path: string
  endByteOffset: number
}

interface RolloutFile {
  path: string
  size: number
}

export function codexRolloutName(path: string) {
  const match = ROLLOUT.exec(basename(path))
  if (match) return { threadId: match[1], pageId: match[2] ?? match[1], segmented: Boolean(match[2]) }
}

export async function readCodexMetaHead(path: string): Promise<Record<string, unknown> | null> {
  const handle = await open(path, 'r').catch(() => null)
  if (!handle) return null
  try {
    const chunks: Buffer[] = []
    let position = 0
    while (position < META_HEAD_BYTES) {
      const buffer = Buffer.alloc(64 * 1024)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
      if (!bytesRead) break
      const part = buffer.subarray(0, bytesRead)
      const newline = part.indexOf(10)
      chunks.push(newline < 0 ? part : part.subarray(0, newline))
      position += bytesRead
      if (newline >= 0) return parseJsonLine(Buffer.concat(chunks).toString('utf8'))
    }
    return position < META_HEAD_BYTES ? parseJsonLine(Buffer.concat(chunks).toString('utf8')) : null
  } catch {
    return null
  } finally {
    await handle.close().catch(() => undefined)
  }
}

async function readPage(path: string, threadId: string) {
  const meta = await readCodexMetaHead(path)
  if (meta?.type !== 'session_meta') return
  const payload = meta.payload as Record<string, unknown> | undefined
  if (payload?.id !== threadId || (payload.session_id !== undefined && payload.session_id !== threadId)
    || payload.history_mode !== 'paginated' || typeof payload.cwd !== 'string' || !payload.cwd) return
  const base = payload.history_base as { thread_id?: unknown; end_byte_offset?: unknown } | null | undefined
  if (base == null) return { cwd: payload.cwd }
  if (typeof base.thread_id !== 'string' || !base.thread_id || typeof base.end_byte_offset !== 'number'
    || !Number.isSafeInteger(base.end_byte_offset) || base.end_byte_offset < 0) return
  return { cwd: payload.cwd, base: { id: base.thread_id, endByteOffset: base.end_byte_offset } }
}

/** Legacy files keep their exact suffix. A segmented name needs a matching native header. */
export async function matchesCodexRollout(path: string, threadId: string, prefix?: CodexHistoryPrefix[]): Promise<boolean> {
  const name = codexRolloutName(path)
  if (!name?.segmented) return basename(path).endsWith(`-${threadId}.jsonl`)
  if (name.threadId !== threadId) return false
  if (!prefix?.length) return Boolean(await readPage(path, threadId))
  // Recheck at launch: a page may have been replaced since the last scan.
  const files: RolloutFile[] = []
  for (const file of [...prefix.map(part => part.path), path]) {
    const info = await stat(file).catch(() => undefined)
    if (!info?.isFile()) return false
    files.push({ path: file, size: info.size })
  }
  const current = (await codexRolloutChains(files)).get(path)
  return current?.length === prefix.length && current.every((part, index) =>
    sameRuntimePath(part.path, prefix[index].path) && part.endByteOffset === prefix[index].endByteOffset)
}

async function isRecordBoundary(file: RolloutFile, end: number): Promise<boolean> {
  if (end > file.size) return false
  if (end === 0) return true
  const handle = await open(file.path, 'r').catch(() => undefined)
  if (!handle) return false
  try {
    const byte = Buffer.alloc(1)
    const { bytesRead } = await handle.read(byte, 0, 1, end - 1)
    return bytesRead === 1 && byte[0] === 10
  } catch { return false }
  finally { await handle.close() }
}

async function linkedPrefix(files: RolloutFile[], threadId: string) {
  const children = new Map<string, { id: string; endByteOffset: number }>()
  const byId = new Map<string, RolloutFile>()
  let root: string | undefined
  let cwd: string | undefined
  for (const file of files) {
    const id = codexRolloutName(file.path)!.pageId
    const page = await readPage(file.path, threadId)
    if (!page || byId.has(id) || (cwd && !sameRuntimePath(cwd, page.cwd))) return
    cwd = page.cwd
    byId.set(id, file)
    if (page.base) {
      if (children.has(page.base.id)) return
      children.set(page.base.id, { id, endByteOffset: page.base.endByteOffset })
    } else {
      if (root !== undefined) return
      root = id
    }
  }
  if (root === undefined) return
  const prefix: CodexHistoryPrefix[] = []
  let id = root
  while (children.has(id)) {
    const child = children.get(id)!
    const parent = byId.get(id)!
    if (!await isRecordBoundary(parent, child.endByteOffset)) return
    prefix.push({ path: parent.path, endByteOffset: child.endByteOffset })
    id = child.id
  }
  // A disconnected page, second root, duplicate page or fork cannot prove one history.
  if (prefix.length + 1 === files.length) return { head: byId.get(id)!.path, prefix }
}

/** The provider's base links define the head, even when a backup touched an older file last. */
export async function codexRolloutChains(files: RolloutFile[]): Promise<Map<string, CodexHistoryPrefix[]>> {
  const groups = new Map<string, RolloutFile[]>()
  for (const file of files) {
    const name = codexRolloutName(file.path)
    if (!name) continue
    const store = providerStoreFromTranscript(file.path, 'sessions')
    if (!store) continue
    const key = JSON.stringify([runtimePathKey(dirname(store)), name.threadId])
    const group = groups.get(key)
    if (group) group.push(file)
    else groups.set(key, [file])
  }
  const chains = new Map<string, CodexHistoryPrefix[]>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const chain = await linkedPrefix(group, codexRolloutName(group[0].path)!.threadId)
    if (chain) chains.set(chain.head, chain.prefix)
  }
  return chains
}
