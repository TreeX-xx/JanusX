// Note: stream provider records instead of cutting JSONL byte windows — see
// weave:sessions-records-history
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { TranscriptTurn } from '../../shared/ipc/session'
import { kernelMessagesFromRecords, parseJsonLine, type KernelMessage, type TranscriptKernelEngine } from './transcript-kernel'
import { sessionReadFailure, type SessionReadIssue } from './read-issue'
import type { CodexHistoryPrefix } from './codex-rollout'

export const SNAPSHOT_TURN_CAP = 100
export const SNAPSHOT_TEXT_CAP = 200_000
const MAX_RECORD_BYTES = 2 * 1024 * 1024

export interface TranscriptSnapshot {
  providerSessionId?: string
  cwd?: string
  createdAt?: string
  updatedAt: string
  firstPrompt: string
  title?: string
  lastExcerpt?: string
  totalTurns: number
  turns: TranscriptTurn[]
  truncated: boolean
}

/** Retain only bounded conversation prose, never tool output or full history. */
class TurnCollector {
  readonly turns: TranscriptTurn[] = []
  totalTurns = 0
  firstPrompt = ''
  lastExcerpt?: string
  truncated = false
  private current?: TranscriptTurn

  constructor(private readonly keep: number) {}

  private cap(text: string): string {
    if (text.length <= SNAPSHOT_TEXT_CAP) return text
    this.truncated = true
    return `${text.slice(0, SNAPSHOT_TEXT_CAP)}…`
  }

  push(message: KernelMessage): void {
    if (message.role === 'user') {
      this.finish()
      const prompt = this.cap(message.text)
      this.firstPrompt ||= prompt
      this.current = { prompt }
    } else {
      this.current ??= {}
      this.current.excerpt = this.cap(this.current.excerpt ? `${this.current.excerpt}\n${message.text}` : message.text)
      this.lastExcerpt = this.current.excerpt
    }
  }

  finish(): void {
    if (!this.current) return
    this.totalTurns++
    this.turns.push(this.current)
    if (this.turns.length > this.keep) {
      this.turns.shift()
      this.truncated = true
    }
    this.current = undefined
  }
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export interface TranscriptTitles { custom?: string; automatic?: string }

/** Claude keeps its custom title even when a later automatic title arrives. */
export function collectTranscriptTitle(engine: TranscriptKernelEngine, record: Record<string, unknown>, titles: TranscriptTitles): void {
  if (engine === 'claude') {
    if (record.type === 'custom-title') titles.custom = string(record.customTitle) ?? titles.custom
    if (record.type === 'ai-title') titles.automatic = string(record.aiTitle) ?? titles.automatic
  }
  if (engine === 'pi' && record.type === 'session_info') titles.automatic = string(record.name) ?? titles.automatic
}

/** The next incremental read replays the final line if the writer had not terminated it. */
export async function readTranscriptLines(path: string, start: number, size: number, consume: (line: Buffer) => void) {
  let parts: Buffer[] = []
  let bytes = 0
  let skipping = false
  let position = start
  let completeOffset = start
  let dropped = false
  if (start >= size) return { completeOffset, dropped }
  const stream = createReadStream(path, { highWaterMark: 64 * 1024, start, end: size - 1 })
  for await (const chunk of stream) {
    const buffer = chunk as Buffer
    let offset = 0
    while (offset < buffer.length) {
      const newline = buffer.indexOf(10, offset)
      const end = newline < 0 ? buffer.length : newline
      const part = buffer.subarray(offset, end)
      if (!skipping) {
        bytes += part.length
        if (bytes > MAX_RECORD_BYTES) {
          parts = []
          skipping = true
          dropped = true
        } else parts.push(part)
      }
      if (newline >= 0) {
        completeOffset = position + newline + 1
        if (!skipping) consume(Buffer.concat(parts, bytes))
        parts = []
        bytes = 0
        skipping = false
      }
      offset = end + 1
    }
    position += buffer.length
  }
  if (!skipping && bytes) consume(Buffer.concat(parts, bytes))
  return { completeOffset, dropped }
}

/**
 * Read a fixed file-size snapshot, yielding between chunks. Records may cross
 * any number of chunks; an oversized row is discarded through its newline.
 * UTF-8 is decoded only after a complete row, including multi-byte boundaries.
 */
export async function readTranscriptSnapshot(
  path: string,
  engine: TranscriptKernelEngine,
  keepTurns = SNAPSHOT_TURN_CAP,
  onIssue?: (reason: SessionReadIssue['reason']) => void,
  prefix: readonly CodexHistoryPrefix[] = [],
  observeRecord?: (record: Record<string, unknown>, turnIndex: number) => void,
): Promise<TranscriptSnapshot | null> {
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size === 0) return null
    const source = new TurnCollector(Math.max(1, keepTurns))
    const mirror = new TurnCollector(Math.max(1, keepTurns))
    let hasSource = false
    let providerSessionId: string | undefined
    let cwd: string | undefined
    let createdAt: string | undefined
    const titles: TranscriptTitles = {}
    let parsedRecords = 0, knownRecords = 0
    const consume = (line: Buffer) => {
      const record = parseJsonLine(line.toString('utf8'))
      if (!record) return
      parsedRecords++
      if (engine === 'codex' ? ['session_meta', 'turn_context', 'response_item', 'event_msg'].includes(String(record.type))
        : engine === 'agy' ? ['USER_INPUT', 'PLANNER_RESPONSE'].includes(String(record.type))
        : engine === 'pi' ? ['session', 'session_info', 'message'].includes(String(record.type))
          : ['user', 'assistant', 'system', 'custom-title', 'ai-title'].includes(String(record.type))) knownRecords++
      collectTranscriptTitle(engine, record, titles)
      const payload = record.payload && typeof record.payload === 'object'
        ? record.payload as Record<string, unknown> : undefined
      if (engine === 'codex') {
        if (record.type === 'session_meta') {
          providerSessionId ??= string(payload?.id) ?? string(record.session_id)
          cwd ??= string(payload?.cwd)
        }
        if (record.type === 'turn_context') cwd ??= string(payload?.cwd)
      } else {
        providerSessionId ??= string(record.sessionId) ?? string(record.session_id)
          ?? (record.type === 'session' ? string(record.id) : undefined)
        cwd ??= string(record.cwd)
      }
      const stamp = record.timestamp ?? record.created_at ?? record.createdAt
      const ms = typeof stamp === 'number' ? (stamp < 1e12 ? stamp * 1000 : stamp)
        : typeof stamp === 'string' ? Date.parse(stamp) : NaN
      if (Number.isFinite(ms)) {
        const iso = new Date(ms).toISOString()
        if (!createdAt || iso < createdAt) createdAt = iso
      }
      const messages = kernelMessagesFromRecords([record], engine, { hasInputOrder: true })
      if (engine === 'codex' && record.type === 'event_msg') {
        for (const message of messages) mirror.push(message)
      } else {
        if (messages.length) hasSource = true
        for (const message of messages) source.push(message)
        observeRecord?.(record, source.totalTurns)
      }
    }
    let incomplete = false
    for (const part of prefix) {
      const read = await readTranscriptLines(part.path, 0, part.endByteOffset, consume)
      incomplete ||= read.dropped || read.completeOffset !== part.endByteOffset
    }
    const { dropped } = await readTranscriptLines(path, 0, info.size, consume)
    const collector = engine === 'codex' && !hasSource ? mirror : source
    collector.finish()
    if (!parsedRecords) onIssue?.('corrupt')
    else if (!knownRecords) onIssue?.('unsupported-schema')
    return {
      providerSessionId, cwd, createdAt, updatedAt: new Date(info.mtimeMs).toISOString(),
      firstPrompt: collector.firstPrompt, title: titles.custom ?? titles.automatic, lastExcerpt: collector.lastExcerpt,
      totalTurns: collector.totalTurns, turns: collector.turns,
      truncated: incomplete || dropped || collector.truncated,
    }
  } catch (error) {
    onIssue?.(sessionReadFailure(error))
    return null
  }
}
