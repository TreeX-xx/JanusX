import { appendFile, mkdir, open, readFile, stat, writeFile } from 'node:fs/promises'
import { app } from 'electron'
import { dirname, join } from 'node:path'
import { writeFileAtomic } from '../lib/atomic-file'
import { migrateRoundtableState, reduceRoundtableEvent } from '../../shared/roundtable/state'
import type { RoundtableEventEnvelope, RoundtableState } from '../../shared/roundtable/events'

export interface RoundtableStorePaths { journalPath: string }
function defaultPaths(): RoundtableStorePaths {
  const userData = typeof app?.getPath === 'function' ? app.getPath('userData') : process.cwd()
  return { journalPath: join(userData, 'janusx', 'roundtable-events.jsonl') }
}

const SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/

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
    if (first && workspaceContext) await writeFileAtomic(join(directory, 'context.txt'), workspaceContext)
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
    if (event.type === 'host:synthesis' || event.type === 'session:ended' || event.type === 'round:failed' || event.type === 'round:interrupted') {
      const { size: offset } = await stat(journal)
      await writeFileAtomic(join(directory, 'checkpoint.json'), JSON.stringify({ state: lightState, offset }))
    }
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
        const saved = await readFile(join(directory, 'checkpoint.json'), 'utf8').catch(missing)
        if (saved) try {
          const checkpoint = JSON.parse(saved)
          if (checkpoint.state?.sessionId === id && Number.isSafeInteger(checkpoint.offset) && checkpoint.offset > 0 && checkpoint.offset <= size) {
            state = migrateRoundtableState(checkpoint.state)
            offset = checkpoint.offset
          }
        } catch { /* Rebuild a damaged checkpoint from the session journal. */ }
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
        }
      }
      if (!state) return this.legacy(id)
      state.workspaceContext = await readFile(join(directory, 'context.txt'), 'utf8').catch(missing) ?? ''
      return { events, state }
    } finally { await file.close() }
  }

  private async legacy(id: string): Promise<{ events: RoundtableEventEnvelope[]; state: RoundtableState } | null> {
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
