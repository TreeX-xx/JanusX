import { ChatHistory } from './chat-history'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { app } from 'electron'
import { SerialQueue, writeFileAtomic } from '../lib/atomic-file'
import {
  normalizeJanusChatSnapshot,
  normalizeConversation,
  type JanusChatChanges,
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

// The legacy reader tolerates broken entries. During migration never promote
// a normalized snapshot that silently dropped part of the selected revision.
function intact(raw: JanusChatStorageSnapshot, snapshot: JanusChatStorageSnapshot): boolean {
  if (raw.conversations.length !== snapshot.conversations.length) return false
  return snapshot.conversations.every((row, i) => {
    const old = raw.conversations[i]
    if (!old || old.id !== row.id || !!old.topic !== !!row.topic ||
      old.topic?.rootId !== row.topic?.rootId || old.topic?.workspaceId !== row.topic?.workspaceId ||
      old.topic?.fork?.id !== row.topic?.fork?.id || old.topic?.fork?.start !== row.topic?.fork?.start ||
      (old.pendingActions?.length ?? 0) !== (row.pendingActions?.length ?? 0)) return false
    const same = (list: typeof row.messages, saved: typeof row.messages) =>
      list.length === saved.length && saved.every((m, j) => {
        const original = list[j]
        return original?.id === m.id && original.role === m.role && original.content === m.content &&
          original.timestamp === m.timestamp && original.workspaceId === m.workspaceId
      })
    return same(old.messages, row.messages) && same(old.topic?.base ?? [], row.topic?.base ?? []) &&
      same(old.topic?.inputs.map(input => input.message) ?? [], row.topic?.inputs.map(input => input.message) ?? [])
  })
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

type SavedRow = { json: string; topic?: { rootId: string; workspaceId: string } }

export class JanusChatStore {
  private savedRows?: { id: string; rows: Map<string, SavedRow> }
  private readonly writeQueue = new SerialQueue()
  private topics = new Map<string, { rootId: string; workspaceId: string }>()
  private head: JournalHead | null | undefined
  private journalBytes = 0
  private needsSeparator = false

  constructor(private configuredPaths?: JanusChatStorePaths) {}

  private get paths() { return this.configuredPaths ??= defaultPaths() }

  // Index identities only. Dispatch must not reload the journal or guess
  // sibling membership from recent activity in the project.
  indexTopics(snapshot: JanusChatStorageSnapshot | null) {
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

  load(migrating=false): Promise<JanusChatStorageSnapshot | null> {
    return this.writeQueue.run(async () => {
      // On an I/O error allow legacy display, but force a fresh read before writing.
      const head = migrating ? await this.readJournalHead(true) : await this.readJournalHead().catch(() => null)
      if (head) {
        if (migrating) this.head = undefined
        return this.indexTopics(head.snapshot)
      }
      try {
        const raw = JSON.parse(await readFile(this.paths.legacyPath, 'utf8'))
        const legacy = normalizeJanusChatSnapshot(raw)
        if (migrating && (!legacy || !intact(raw, legacy))) throw new Error('Invalid legacy chat snapshot')
        return this.indexTopics(legacy)
      } catch (error) {
        if (migrating && (this.journalBytes || (error as NodeJS.ErrnoException).code !== 'ENOENT')) throw error
        return this.indexTopics(null)
      }
    })
  }

  save(snapshot: JanusChatStorageSnapshot): Promise<void> {
    const normalized = normalizeJanusChatSnapshot(snapshot)
    if (!normalized) return Promise.reject(new Error('Invalid Janus Chat snapshot'))
    const json = JSON.stringify(normalized)
    return this.writeQueue.run(async () => {
      await this.persist(json)
      this.savedRows = undefined
      this.indexTopics(normalized)
    })
  }

  saveChanges(changes: JanusChatChanges): Promise<string> {
    return this.writeQueue.run(async () => {
      if (!changes || !Array.isArray(changes.conversations) || !changes.conversations.length)
        throw new Error('Invalid Janus Chat snapshot')
      if (this.head === undefined) await this.readJournalHead()
      const base = changes.baseId === null ? undefined : this.savedRows
      if (changes.baseId !== null && (!base || base.id !== this.head?.id || base.id !== changes.baseId))
        throw new Error('Chat revision changed. Reload the conversation before saving.')
      const rows = new Map<string, SavedRow>()
      const topics = new Map<string, { rootId: string; workspaceId: string }>()
      for (const item of changes.conversations) {
        const row = typeof item === 'string' ? undefined : normalizeConversation(item)
        const key = typeof item === 'string' ? item : row?.id
        if (!key || rows.has(key)) throw new Error('Invalid conversation in chat snapshot')
        const topic = row?.topic
        const saved = row ? { json: JSON.stringify(row), topic: topic?.workspaceId && !topic.resolvingWorkspace
          ? { rootId: topic.rootId, workspaceId: topic.workspaceId } : undefined } : base?.rows.get(key)
        if (!saved) throw new Error('Missing conversation in chat revision')
        rows.set(key, saved)
        if (saved.topic) topics.set(key, saved.topic)
      }
      // Retain the complete v1 journal on disk. A delta never becomes a
      // recovery dependency, and unchanged rows need no IPC or JSON encoding.
      const activeConversationId = rows.has(changes.activeConversationId) ? changes.activeConversationId : rows.keys().next().value
      const header = JSON.stringify({ version: 1, activeConversationId })
      const json = header.slice(0, -1) + ',"conversations":[' + [...rows.values()].map(row => row.json).join(',') + ']}'
      const id = await this.persist(json)
      this.savedRows = { id, rows }
      this.topics = topics
      return id
    })
  }

  private async persist(json: string): Promise<string> {
    if (this.head === undefined) await this.readJournalHead()
    if (this.head?.json === json) return this.head.id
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
      this.needsSeparator = false
    } catch (error) {
      this.head = undefined
      throw error
    }
    return next.id
  }

  private async readJournalHead(migrating = false): Promise<JanusChatJournalEntry | null> {
    this.head = undefined
    this.journalBytes = 0
    this.needsSeparator = false
    let head: JanusChatJournalEntry | null = null
    let complete = true
    const knownIds = new Set<string>()
    const accept = (line: string): void => {
      if (!line.trim()) return
      let raw: JanusChatJournalEntry
      try { raw = JSON.parse(line) } catch { return }
      const entry = normalizeEntry(raw)
      if (!entry || knownIds.has(entry.id)) return
      if (entry.parentId !== null && !knownIds.has(entry.parentId)) return
      if (migrating) complete = intact(raw.snapshot, entry.snapshot)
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
    if (!complete) throw new Error('Migration stopped because the original chat could not be restored in full.')
    this.head = migrating ? undefined : this.cacheHead(head)
    return head
  }

  private cacheHead(entry: JanusChatJournalEntry | null): JournalHead | null {
    return entry && { id: entry.id, createdAt: entry.createdAt, json: JSON.stringify(entry.snapshot) }
  }
}

export const janusChatStore = new JanusChatStore()
export const janusHistory = new ChatHistory(
  () => join(dirname(defaultPaths().journalPath), 'chat-history.sqlite'),
  () => janusChatStore.load(true),
  conversations => janusChatStore.indexTopics({version:1,activeConversationId:'',conversations}),
)
