import { appendFile, mkdir, open, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { app } from 'electron'
import { dirname, join } from 'node:path'
import { writeFileAtomic } from '../lib/atomic-file'
import { EMPTY_ROUNDTABLE_STATE, migrateRoundtableState, reduceRoundtableEvent, ROUNDTABLE_CHECKPOINT_VERSION } from '../../shared/roundtable/state'
import type { RoundtableEventEnvelope, RoundtableState } from '../../shared/roundtable/events'
import type { RoundtableMeetingEntry } from '../../shared/ipc/roundtable'
import { meetingTopic } from '../../shared/roundtable/minutes'

export interface RoundtableStorePaths { journalPath: string }
function defaultPaths(): RoundtableStorePaths {
  const userData = typeof app?.getPath === 'function' ? app.getPath('userData') : process.cwd()
  return { journalPath: join(userData, 'janusx', 'roundtable-events.jsonl') }
}

const SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/

// Note: .agents/notes/agent/roundtable/ideas/roundtable-discussion-mode.md
type MeetingFile = Omit<RoundtableMeetingEntry, 'updatedAt'> & { workspaceIds: string[] }
function meetingFile(id: string, state: RoundtableState): MeetingFile {
  return { sessionId: id, topic: meetingTopic(state).trim().slice(0, 200),
    workspaceIds: (state.workspaceResources ?? []).map(resource => resource.workspaceId) }
}

async function cacheMeeting(directory: string, entry: MeetingFile) {
  if (!entry.topic) return
  // Discovery can rebuild the descriptor. Only a failed journal write is a failed meeting save.
  await writeFileAtomic(join(directory, 'meeting.json'), JSON.stringify(entry)).catch(() => {})
}

function contextPathFor(journalPath: string, sessionId: string): string | null {
  if (!SESSION_ID_PATTERN.test(sessionId)) return null
  return join(dirname(journalPath), `roundtable-context-${sessionId}.txt`)
}

const BUNDLE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/

function bundlePathFor(journalPath: string, bundleId: string, revision: number): string | null {
  if (!BUNDLE_ID_PATTERN.test(bundleId)) return null
  if (!Number.isInteger(revision) || revision < 1) return null
  return join(dirname(journalPath), 'roundtable-bundles', `${bundleId}-r${revision}.json`)
}

function missing(cause: NodeJS.ErrnoException): undefined {
  if (cause.code !== 'ENOENT') throw cause
  return undefined
}

async function readCheckpoint(directory: string, id: string, size: number): Promise<{ state: RoundtableState; offset: number } | undefined> {
  const saved = await readFile(join(directory, 'checkpoint.json'), 'utf8').catch(missing)
  if (!saved) return
  try {
    const checkpoint = JSON.parse(saved)
    if ([1, ROUNDTABLE_CHECKPOINT_VERSION].includes(checkpoint.schemaVersion ?? 1) && checkpoint.state?.sessionId === id
      && Number.isSafeInteger(checkpoint.offset) && checkpoint.offset > 0 && checkpoint.offset <= size) return checkpoint
  } catch { /* A damaged checkpoint can be rebuilt from the journal. */ }
}

export class RoundtableStore {
  private readonly pending = new Map<string, Promise<void>>()
  constructor(private readonly paths: RoundtableStorePaths = defaultPaths()) {}

  private directory(id: string): string {
    if (!SESSION_ID_PATTERN.test(id)) throw new Error('Invalid roundtable session id')
    return join(dirname(this.paths.journalPath), 'roundtable-sessions', id)
  }

  append(id: string, event: RoundtableEventEnvelope, state: RoundtableState): Promise<void> {
    const directory = this.directory(id)
    const write = (this.pending.get(id) ?? Promise.resolve()).then(() => this.write(directory, id, event, state))
    this.pending.set(id, write)
    const release = () => { if (this.pending.get(id) === write) this.pending.delete(id) }
    void write.then(release, release)
    return write
  }

  private async write(directory: string, id: string, event: RoundtableEventEnvelope, state: RoundtableState): Promise<void> {
    const journal = join(directory, 'events.jsonl')
    await mkdir(directory, { recursive: true })
    const { workspaceContext, ...lightState } = state
    const first = !(await stat(journal).catch(missing))
    if ((first || event.type === 'session:created') && workspaceContext) await writeFileAtomic(join(directory, 'context.txt'), workspaceContext)
    else if (event.type === 'session:created') await unlink(join(directory, 'context.txt')).catch(missing)
    if (first && event.type !== 'session:created') {
      const legacy = await this.legacy(id)
      if (legacy) {
        const { workspaceContext: _context, ...base } = legacy.state
        const rows = legacy.events.map((entry, index) => JSON.stringify({
          event: entry, ...(index === legacy.events.length - 1 ? { state: base } : {}),
        }))
        await writeFileAtomic(journal, rows.join('\n') + '\n')
      }
    }
    const entry = event.type === 'session:created' ? { ...event, workspaceContext: undefined } : event
    // A leading delimiter isolates a partial last record after a process crash.
    await appendFile(journal, '\n' + JSON.stringify({ event: entry, ...(first ? { state: lightState } : {}) }) + '\n')
    if (event.type === 'session:created') await cacheMeeting(directory, meetingFile(id, state))
    if (event.type === 'stage:completed' || event.type === 'host:synthesis' || event.type === 'session:ended' || event.type === 'round:failed' || event.type === 'round:interrupted') {
      const { size: offset } = await stat(journal)
      await writeFileAtomic(join(directory, 'checkpoint.json'), JSON.stringify({ schemaVersion: ROUNDTABLE_CHECKPOINT_VERSION, state: lightState, offset }))
    }
  }

  private async describe(directory: string, id: string): Promise<MeetingFile | undefined> {
    const raw = await readFile(join(directory, 'meeting.json'), 'utf8').catch(missing)
    if (raw) {
      try {
        const entry = JSON.parse(raw)
        if (entry?.sessionId === id && typeof entry.topic === 'string' && Array.isArray(entry.workspaceIds)
          && entry.workspaceIds.every((item: unknown) => typeof item === 'string')) {
          return { sessionId: id, topic: entry.topic, workspaceIds: entry.workspaceIds }
        }
      } catch { /* Rebuild an incomplete descriptor from its journal. */ }
    }
    const record = await this.load(id, true)
    if (!record) return
    const entry = meetingFile(id, record.state)
    await cacheMeeting(directory, entry)
    return entry
  }

  async listMeetings(): Promise<(RoundtableMeetingEntry & { workspaceIds: string[] })[]> {
    const root = join(dirname(this.paths.journalPath), 'roundtable-sessions')
    const entries = new Map<string, RoundtableMeetingEntry & { workspaceIds: string[] }>()
    const directories = await readdir(root, { withFileTypes: true }).catch(missing)
    for (const directory of directories ?? []) {
      if (!directory.isDirectory() || !SESSION_ID_PATTERN.test(directory.name)) continue
      const path = this.directory(directory.name)
      const journal = await stat(join(path, 'events.jsonl')).catch(missing)
      if (!journal?.isFile()) continue
      const entry = await this.describe(path, directory.name)
      if (entry) entries.set(entry.sessionId, { ...entry, updatedAt: journal.mtimeMs })
    }
    // The original shared journal has no directory per meeting. Read it once, retaining the newest snapshot per ID.
    const legacy = await open(this.paths.journalPath, 'r').catch(missing)
    if (legacy) {
      const versions = new Map<string, number>()
      const migrated = new Set(entries.keys())
      try {
        const fallbackTime = (await legacy.stat()).mtimeMs
        for await (const line of legacy.readLines()) {
          let row
          try { row = JSON.parse(line) } catch { continue }
          const id = row?.sessionId
          if (typeof id !== 'string' || !SESSION_ID_PATTERN.test(id) || migrated.has(id) || row.state?.sessionId !== id || row.event?.sessionId !== id) continue
          const version = row.state.version ?? 0
          if ((versions.get(id) ?? -1) > version) continue
          versions.set(id, version)
          const stamp = Date.parse(row.event.occurredAt)
          entries.set(id, { ...meetingFile(id, migrateRoundtableState(row.state)), updatedAt: Number.isFinite(stamp) ? stamp : fallbackTime })
        }
      } finally { await legacy.close() }
    }
    return [...entries.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.sessionId.localeCompare(b.sessionId))
  }

  async load(id: string, stateOnly = false): Promise<{ events: RoundtableEventEnvelope[]; state: RoundtableState } | null> {
    const directory = this.directory(id)
    await this.pending.get(id)
    const file = await open(join(directory, 'events.jsonl'), 'r').catch(missing)
    if (!file) return this.legacy(id)
    try {
      let state: RoundtableState | undefined
      let offset = 0
      const size = (await file.stat()).size
      if (stateOnly) {
        const saved = await readCheckpoint(directory, id, size)
        if (saved) { state = migrateRoundtableState(saved.state); offset = saved.offset }
      }
      const events: RoundtableEventEnvelope[] = []
      if (offset < size) {
        const chunks: Buffer[] = []
        for await (const chunk of file.createReadStream({ start: offset, end: size - 1, autoClose: false })) chunks.push(chunk as Buffer)
        for (const line of Buffer.concat(chunks).toString('utf8').split('\n')) {
          if (!line) continue
          let row
          try { row = JSON.parse(line) } catch { continue }
          if (row?.event?.sessionId !== id) continue
          if (!stateOnly) events.push(row.event)
          if (row.state?.sessionId === id) state = migrateRoundtableState(row.state)
          else if (state) state = reduceRoundtableEvent(state, row.event)
          else if (row.event.type === 'session:created') state = reduceRoundtableEvent(EMPTY_ROUNDTABLE_STATE, row.event)
        }
      }
      if (!state) return this.legacy(id)
      state.workspaceContext = await readFile(join(directory, 'context.txt'), 'utf8').catch(missing) ?? ''
      const created = events.find(event => event.type === 'session:created')
      if (created?.type === 'session:created') created.workspaceContext = state.workspaceContext
      return { events, state }
    } finally { await file.close() }
  }

  /** Page in meeting order, including legacy rows that were physically written out of order. */
  async eventsSince(id: string, after: number, state: RoundtableState): Promise<RoundtableEventEnvelope[]> {
    const firstSeq = state.version - state.eventIds.length + 1
    const start = Math.max(0, after + 1 - firstSeq)
    const ids = state.eventIds.slice(start, start + 100)
    if (!ids.length) return []
    const wanted = new Map(ids.map((eventId, index) => [eventId, firstSeq + start + index]))
    const found = new Map<string, RoundtableEventEnvelope>()
    const collect = (event: RoundtableEventEnvelope) => {
      const seq = wanted.get(event.eventId)
      if (event.sessionId === id && seq !== undefined) {
        const stored = event.type === 'session:created' ? { ...event, workspaceContext: state.workspaceContext } : event
        found.set(event.eventId, { ...stored, seq: event.seq ?? seq })
      }
    }
    const directory = this.directory(id)
    const file = await open(join(directory, 'events.jsonl'), 'r').catch(missing)
    if (file) {
      try {
        const checkpoint = after > 0 ? await readCheckpoint(directory, id, (await file.stat()).size) : undefined
        const offset = checkpoint && after >= checkpoint.state.version ? checkpoint.offset : 0
        for await (const line of file.readLines({ start: offset })) {
          if (!line) continue
          let row
          try { row = JSON.parse(line) } catch { continue }
          if (row?.event) collect(row.event)
          if (found.size === ids.length) break
        }
      } finally { await file.close() }
    } else {
      for (const event of (await this.legacy(id))?.events ?? []) collect(event)
    }
    return ids.flatMap(eventId => found.get(eventId) ?? [])
  }

  private async legacy(id: string): Promise<{ events: RoundtableEventEnvelope[]; state: RoundtableState } | null> {
    // Keyed starts were introduced with per-session journals. They never occur in the shared log.
    if (/^session-key-[a-f0-9]{64}$/.test(id)) return null
    const content = await readFile(this.paths.journalPath, 'utf8').catch(missing)
    if (!content) return null
    const events: RoundtableEventEnvelope[] = []
    let state: RoundtableState | undefined
    for (const line of content.split('\n')) {
      let row
      try { row = JSON.parse(line) } catch { continue }
      if (row?.sessionId !== id || !row.event || !row.state) continue
      events.push(row.event)
      if (!state || (row.state.version ?? 0) >= state.version) state = migrateRoundtableState(row.state)
    }
    if (!state) return null
    if (!state.workspaceContext) state.workspaceContext = await readFile(contextPathFor(this.paths.journalPath, id)!, 'utf8').catch(missing) ?? ''
    return { events, state }
  }
  /**
   * Persists a bundle proposal before anything lands in `.agents/notes`.
   * Retries reuse the same file (same id+revision); a new discussion writes
   * a new revision. Returns the file path, or null for hostile ids.
   */
  async saveBundle(bundle: unknown): Promise<string | null> {
    if (!bundle || typeof bundle !== 'object') return null
    const value = bundle as Record<string, unknown>
    if (typeof value['id'] !== 'string' || typeof value['revision'] !== 'number') return null
    const path = bundlePathFor(this.paths.journalPath, value['id'], value['revision'])
    if (!path) return null
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, JSON.stringify(bundle, null, 2), 'utf8')
    return path
  }
  async loadBundle(bundleId: string, revision: number): Promise<Record<string, unknown> | null> {
    const path = bundlePathFor(this.paths.journalPath, bundleId, revision)
    if (!path) return null
    try {
      return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
    } catch {
      return null
    }
  }
}
export const roundtableStore = new RoundtableStore()
