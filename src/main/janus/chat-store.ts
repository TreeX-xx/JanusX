import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { app } from 'electron'
import { SerialQueue, writeFileAtomic } from '../lib/atomic-file'
import {
  normalizeJanusChatSnapshot,
  type JanusChatStorageSnapshot,
} from '../../shared/ipc/janus-chat'

interface JanusChatJournalEntry {
  type: 'snapshot'
  version: 1
  id: string
  parentId: string | null
  createdAt: number
  snapshot: JanusChatStorageSnapshot
}

export interface JanusChatStorePaths {
  journalPath: string
  legacyPath: string
}

function defaultPaths(): JanusChatStorePaths {
  const directory = join(app.getPath('userData'), 'janusx')
  return {
    journalPath: join(directory, 'chat-conversations.jsonl'),
    legacyPath: join(directory, 'chat-conversations.json'),
  }
}

function normalizeEntry(value: unknown): JanusChatJournalEntry | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, unknown>
  const snapshot = normalizeJanusChatSnapshot(source.snapshot)
  if (
    source.type !== 'snapshot'
    || source.version !== 1
    || typeof source.id !== 'string'
    || (source.parentId !== null && typeof source.parentId !== 'string')
    || typeof source.createdAt !== 'number'
    || !Number.isFinite(source.createdAt)
    || !snapshot
  ) return null
  return {
    type: 'snapshot',
    version: 1,
    id: source.id,
    parentId: source.parentId,
    createdAt: source.createdAt,
    snapshot,
  }
}

// See weave:agent-superagent-work-items
// and weave:workbench-long-session for the persistence costs.
// Bound redundant revisions, never the number of user conversations.
const COMPACT_BYTES = 8 * 1024 * 1024
type JournalHead = Pick<JanusChatJournalEntry, 'id' | 'createdAt'> & { json: string }

function serializeRevision(head: JournalHead, parentId: string | null): string {
  const meta = JSON.stringify({ type: 'snapshot', version: 1, id: head.id, parentId, createdAt: head.createdAt })
  return `${meta.slice(0, -1)},"snapshot":${head.json}}\n`
}

export class JanusChatStore {
  private readonly writeQueue = new SerialQueue()
  private topics = new Map<string, { rootId: string; workspaceId: string }>()
  private head: JournalHead | null | undefined
  private journalBytes = 0
  private needsSeparator = false

  constructor(private configuredPaths?: JanusChatStorePaths) {}

  private get paths() { return this.configuredPaths ??= defaultPaths() }

  // Index identities only. Dispatch must not reload the journal or guess
  // sibling membership from recent activity in the project.
  private indexTopics(snapshot: JanusChatStorageSnapshot | null) {
    this.topics.clear()
    for (const { id, topic } of snapshot?.conversations ?? []) {
      if (topic?.workspaceId && !topic.resolvingWorkspace)
        this.topics.set(id, { rootId: topic.rootId, workspaceId: topic.workspaceId })
    }
    return snapshot
  }

  relatedTopics(workspaceId: string, conversationId: string) {
    const topic = this.topics.get(conversationId)
    const ids = new Set([conversationId])
    if (topic?.workspaceId === workspaceId) {
      ids.add(topic.rootId)
      for (const [id, row] of this.topics) if (row.rootId === topic.rootId && row.workspaceId === workspaceId) ids.add(id)
    }
    return ids
  }

  load(): Promise<JanusChatStorageSnapshot | null> {
    return this.writeQueue.run(async () => {
      // On an I/O error allow legacy display, but force a fresh read before writing.
      const head = await this.readJournalHead().catch(() => null)
      if (head) return this.indexTopics(head.snapshot)
      try {
        return this.indexTopics(normalizeJanusChatSnapshot(JSON.parse(await readFile(this.paths.legacyPath, 'utf8'))))
      } catch {
        return this.indexTopics(null)
      }
    })
  }

  save(snapshot: JanusChatStorageSnapshot): Promise<void> {
    const normalized = normalizeJanusChatSnapshot(snapshot)
    if (!normalized) return Promise.reject(new Error('Invalid Janus Chat snapshot'))
    const json = JSON.stringify(normalized)
    return this.writeQueue.run(async () => {
      if (this.head === undefined) await this.readJournalHead()
      if (this.head?.json === json) { this.indexTopics(normalized); return }
      const next = { id: randomUUID(), createdAt: Date.now(), json }
      const row = serializeRevision(next, this.head?.id ?? null)
      try {
        if (this.head && this.journalBytes >= COMPACT_BYTES) {
          // Keep a valid predecessor if the newest revision cannot be read.
          const compacted = serializeRevision(this.head, null) + row
          await writeFileAtomic(this.paths.journalPath, compacted)
          this.journalBytes = Buffer.byteLength(compacted)
        } else {
          await mkdir(dirname(this.paths.journalPath), { recursive: true })
          const chunk = this.needsSeparator ? '\n' + row : row
          await appendFile(this.paths.journalPath, chunk, 'utf8')
          this.journalBytes += Buffer.byteLength(chunk)
        }
        this.head = next
        this.indexTopics(normalized)
        this.needsSeparator = false
      } catch (error) {
        this.head = undefined
        throw error
      }
    })
  }

  private async readJournalHead(): Promise<JanusChatJournalEntry | null> {
    this.head = undefined
    this.journalBytes = 0
    this.needsSeparator = false
    let head: JanusChatJournalEntry | null = null
    const knownIds = new Set<string>()
    const accept = (line: string): void => {
      if (!line.trim()) return
      let entry: JanusChatJournalEntry | null = null
      try { entry = normalizeEntry(JSON.parse(line)) } catch { return }
      if (!entry || knownIds.has(entry.id)) return
      if (entry.parentId !== null && !knownIds.has(entry.parentId)) return
      head = entry
      knownIds.add(entry.id)
    }
    // Keep one snapshot plus lineage IDs, rather than every historical copy.
    // Fragments avoid repeatedly copying an unusually long JSONL row.
    let pending: string[] = []
    try {
      const stream = createReadStream(this.paths.journalPath, { encoding: 'utf8', highWaterMark: 256 * 1024 })
      for await (const chunk of stream) {
        const text = chunk as string
        this.journalBytes += Buffer.byteLength(text)
        let start = 0
        for (let end = text.indexOf('\n', start); end >= 0; end = text.indexOf('\n', start)) {
          const part = text.slice(start, end)
          accept(pending.length ? pending.join('') + part : part)
          pending = []
          start = end + 1
        }
        if (start < text.length) pending.push(text.slice(start))
        // Parsing still runs on main; yield between bounded input batches.
        await yieldToEventLoop()
      }
      this.needsSeparator = pending.length > 0
      if (this.needsSeparator) accept(pending.join(''))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    this.head = this.cacheHead(head)
    return head
  }

  private cacheHead(entry: JanusChatJournalEntry | null): JournalHead | null {
    return entry && { id: entry.id, createdAt: entry.createdAt, json: JSON.stringify(entry.snapshot) }
  }
}

export const janusChatStore = new JanusChatStore()
