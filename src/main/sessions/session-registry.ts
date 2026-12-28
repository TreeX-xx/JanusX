// Note: stable session identity over volatile terminal ids for workspace
// session cards, scoped checkpoints, and Continue handoff — see
// weave:sessions
// Note: external provider sessions import by transcript backfill — see
// weave:sessions-records-history
// Codex cached injection titles are cleared before transcript backfill — see
// weave:sessions-records-content
import { randomUUID } from 'node:crypto'
import { copyFile, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { SerialQueue, writeFileAtomic } from '../lib/atomic-file'
import { isEnvironmentInjectionText } from './transcript-kernel'
import { parseRuntimeResource } from '../../shared/workspace-runtime'
import { sameRuntimePath, withinRuntimePath } from '../../shared/runtime/path-identity'
import { RECENT_SESSION_COUNT } from '../../shared/ipc/session'
import { selectSessionHistory } from '../../shared/session-history'
import type { ConversationSnapshot } from '../../shared/conversation-display'
import { codexRolloutName, type CodexHistoryPrefix } from './codex-rollout'
import type {
  AgentSessionDetail,
  AgentSessionStatus,
  AgentSessionSummary,
  AgentSessionTurnKind,
  RecentSessionQuery,
  RecentSessionResult,
  SessionFilter,
  SessionHistoryRequest,
  SessionTurnRecord,
  ShellRestoreManifest,
  TranscriptTurn,
} from '../../shared/ipc/session'

export interface AgentSessionRecord extends AgentSessionDetail {
  /** Only on a promoted side conversation, never in the sidebar summary. */
  forkAnswer?: string
  codexHistoryPrefix?: CodexHistoryPrefix[]
  /** Previously visible external page IDs can still be opened from recent history. */
  absorbedPageIds?: string[]
  transcriptTurnCount?: number
  shell?: string
  preset?: string
  command?: string
  args?: string[]
  /** Effective store at launch; optional for old records, never contains env. */
  providerStorePath?: string
  lastPrompt: string
  checkpointIds: string[]
}

export interface ImportExternalSessionInput {
  codexHistoryPrefix?: CodexHistoryPrefix[]
  workspaceId?: string
  engine: string
  cwd: string
  providerSessionId: string
  transcriptPath: string
  firstPrompt: string
  title?: string
  lastExcerpt?: string
  turnCount: number
  preview?: TranscriptTurn[]
  createdAt?: string
  updatedAt?: string
}

interface SessionStoreDocument {
  version: 1
  sessions: AgentSessionRecord[]
}

const STORE_FILE = 'agent-sessions.json'
const LAYOUT_FILE = 'shell-restore.json'
const MAX_SESSIONS = 200
const MAX_TURNS_PER_SESSION = 50
const MAX_RESTORE_TERMINALS = 10

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A stored first prompt that is empty or environment context, never a question. */
function isStaleFirstPrompt(value: string | undefined): boolean {
  return !value?.trim() || isEnvironmentInjectionText(value)
}

// Only collapse verified native resumes. A handoff also has continuedFrom,
// and a later /new or /fork can change the native identity of a terminal.
function recentResumes(
  records: ReadonlyMap<string, AgentSessionRecord>,
  active: ReadonlySet<string>,
  eligible: (record: AgentSessionRecord | undefined) => record is AgentSessionRecord,
) {
  const groups = new Map<string, { current: AgentSessionRecord; title?: string; transcriptPath?: string }>()
  // The ledger preserves insertion order, so a source precedes its restores.
  for (const row of records.values()) {
    if (!row.continuedFrom || !row.providerSessionId || row.identityConflict || !eligible(row)) continue
    const source = records.get(row.continuedFrom)
    if (!eligible(source) || source.identityConflict || source.engine !== row.engine
      || source.providerSessionId !== row.providerSessionId || !sameRuntimePath(source.cwd, row.cwd)
      || (source.workspaceId && source.workspaceId !== row.workspaceId)) continue
    const group = groups.get(source.id) ?? { current: source, title: source.title, transcriptPath: source.transcriptPath }
    // A source without a path can acquire one during recovery. Don't let it
    // connect two different transcript files through separate restores.
    if (group.transcriptPath && row.transcriptPath && !sameRuntimePath(group.transcriptPath, row.transcriptPath)) continue
    group.transcriptPath ??= row.transcriptPath
    if (active.has(row.id) || !active.has(group.current.id)) group.current = row
    if (row.title) group.title = row.title
    groups.set(source.id, group)
    groups.set(row.id, group)
  }
  return groups
}

function hasEmptyCodexInterrupt(row: AgentSessionRecord): boolean {
  const last = row.turns.at(-1)
  return row.engine === 'codex' && last?.kind === 'interrupted' && !last.prompt && !last.excerpt &&
    row.turns.at(-2)?.kind === 'done'
}

export class AgentSessionRegistry {
  private readonly sessions = new Map<string, AgentSessionRecord>()
  private readonly terminalToSession = new Map<string, string>()
  private readonly previousCodexThreads = new Map<string, { terminalId: string; recordId: string; displacedId: string } | null>()
  private readonly pendingTurnStart = new Map<string, string>()
  private readonly pendingTurnPrompt = new Map<string, string>()
  // A native thread switch can reuse a live ledger row. Keep the previous
  // thread's history intact, but never use it to label the new sidebar row.
  private readonly livePrompts = new WeakMap<AgentSessionRecord, {
    first: string; latest: string; pendingNew?: 'command' | 'selection'; messageId?: string; file?: string
  }>()
  private readonly writeQueue = new SerialQueue()
  private changeListener?: (sessionId?: string) => void
  private loadTask: Promise<void> | null = null
  private loadOk = false
  private historyRevision = 0
  // Bulk-import suppression: scans import hundreds of rows; each row must
  // not emit its own session:event or the panel refetches per row, and must
  // not persist on its own either — a per-row persist stringifies the whole
  // store and stalls the main process for the length of the scan.
  // beginBatch/endBatch collapse one bulk pass into a single notify and a
  // single store write.
  // See weave:sessions-records-history
  // See weave:sessions-records-history
  private batchDepth = 0
  private batchDirty = false
  private batchPersistDirty = false

  constructor(private readonly userDataDir?: string) {}

  setChangeListener(listener?: (sessionId?: string) => void): void {
    this.changeListener = listener
  }

  /** Collapse the notifies of one bulk pass into a single event. */
  beginBatch(): void {
    this.batchDepth += 1
  }

  endBatch(): void {
    if (this.batchDepth <= 0) return
    this.batchDepth -= 1
    if (this.batchDepth > 0) return
    const persistNow = this.batchPersistDirty
    const notifyNow = this.batchDirty
    this.batchPersistDirty = false
    this.batchDirty = false
    if (persistNow) this.persist()
    if (notifyNow) this.notify()
  }

  private notify(sessionId?: string): void {
    this.historyRevision++
    if (this.batchDepth > 0) {
      this.batchDirty = true
      return
    }
    this.emitChange(sessionId)
  }

  private emitChange(sessionId?: string): void {
    try {
      this.changeListener?.(sessionId)
    } catch (err) {
      console.error('[sessions] change listener failed:', err)
    }
  }

  private storePath(): string {
    const base = this.userDataDir ?? app.getPath('userData')
    return join(base, 'janusx', STORE_FILE)
  }

  /** Load persisted sessions; corrupt files recover to empty without failing. */
  load(): Promise<void> {
    return this.ensureLoaded()
  }

  private ensureLoaded(): Promise<void> {
    return (this.loadTask ??= this.doLoad())
  }

  private async doLoad(): Promise<void> {
    try {
      const raw = await readFile(this.storePath(), 'utf-8')
      const document = JSON.parse(raw) as Partial<SessionStoreDocument>
      if (!isRecord(document) || !Array.isArray(document.sessions)) {
        console.error('[sessions] store has unexpected shape; writes paused to protect disk state')
        return
      }
      let clearedInjection = false
      for (const entry of document.sessions) {
        if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.cwd !== 'string') continue
        const record = entry as unknown as AgentSessionRecord
        // A missing transcript must not leave repository instructions as the
        // title forever. Keep recorded turns intact; a rescan fills the title
        // only when it can recover the actual first question.
        const clearFirst = record.engine === 'codex' && typeof record.firstPrompt === 'string'
          && isEnvironmentInjectionText(record.firstPrompt)
        const clearLast = record.engine === 'codex' && typeof record.lastPrompt === 'string'
          && isEnvironmentInjectionText(record.lastPrompt)
        clearedInjection ||= clearFirst || clearLast
        this.sessions.set(record.id, {
          ...record,
          firstPrompt: clearFirst ? '' : record.firstPrompt,
          lastPrompt: clearLast ? '' : record.lastPrompt,
          terminalIds: Array.isArray(record.terminalIds) ? record.terminalIds : [],
          turns: Array.isArray(record.turns) ? record.turns.slice(-MAX_TURNS_PER_SESSION) : [],
          checkpointIds: Array.isArray(record.checkpointIds) ? record.checkpointIds : [],
          archived: record.archived === true,
          external: record.external === true || undefined,
        })
      }
      // Rebuild the terminal binding the map lost on restart: records carry it,
      // and later records win, so a taken-over terminal points at its owner.
      for (const record of this.sessions.values()) {
        for (const terminalId of record.terminalIds) {
          this.terminalToSession.set(terminalId, record.id)
        }
      }
      this.dropEmptyOrphans()
      await this.loadDisplacedCodexThreads()
      this.loadOk = true
      if (clearedInjection) this.persist()
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        // Fresh start: no store yet, writes proceed.
        this.loadOk = true
        return
      }
      console.error('[sessions] store failed to load; writes paused to protect disk state')
    }
  }

  // Older builds let thread/sample replace the native thread with a pathless
  // interrupted turn. Keep only exact native evidence until the normal history
  // scan confirms the rollout. Never restore a live controller from this file.
  // weave:sessions-records-registry
  private async loadDisplacedCodexThreads(): Promise<void> {
    const candidates = [...this.sessions.values()].filter(row => hasEmptyCodexInterrupt(row) && !row.external &&
      !row.archived && !row.identityConflict && !row.transcriptPath && !row.title && !row.firstPrompt &&
      row.providerStorePath && row.terminalIds.length === 1)
    if (!candidates.length) return
    const path = join(dirname(this.storePath()), 'terminal-context-ledger.json')
    const ledger: unknown = await readFile(path, 'utf8').then(text => JSON.parse(text)).catch(() => null)
    if (!isRecord(ledger) || ledger.version !== 1 || !isRecord(ledger.terminals)) return
    for (const row of candidates) {
      const terminalId = row.terminalIds[0]
      const entry = ledger.terminals[terminalId]
      if (!isRecord(entry) || entry.engine !== 'codex' || entry.source !== 'native' ||
        typeof entry.sessionId !== 'string' || !entry.sessionId || !row.providerSessionId ||
        entry.sessionId === row.providerSessionId || typeof entry.updatedAt !== 'number' ||
        !(entry.updatedAt >= Date.parse(row.createdAt) && entry.updatedAt <= Date.parse(row.updatedAt))) continue
      // If two candidates claim the same native thread, neither may take it.
      this.previousCodexThreads.set(entry.sessionId, this.previousCodexThreads.has(entry.sessionId)
        ? null : { terminalId, recordId: row.id, displacedId: row.providerSessionId })
    }
  }

  private recoverCodexThread(input: ImportExternalSessionInput): void {
    const prior = this.previousCodexThreads.get(input.providerSessionId)
    if (!prior) return
    const row = this.recordForTerminal(prior.terminalId)
    if (!row || row.id !== prior.recordId || row.providerSessionId !== prior.displacedId || !hasEmptyCodexInterrupt(row) ||
      row.archived || row.identityConflict || row.transcriptPath || row.title || row.firstPrompt || this.livePrompts.has(row) ||
      row.fork || row.mainline || this.hasForks(row) ||
      !row.providerStorePath || !withinRuntimePath(input.transcriptPath, row.providerStorePath) ||
      !sameRuntimePath(row.cwd, input.cwd) || codexRolloutName(input.transcriptPath)?.threadId !== input.providerSessionId ||
      [...this.sessions.values()].some(other => other.engine === 'codex' && other.providerSessionId === input.providerSessionId)) return
    this.previousCodexThreads.delete(input.providerSessionId)
    row.providerSessionId = input.providerSessionId
    // importExternalSession fills the missing path, title and preview, and
    // persists them together without rewriting turn history or visit order.
  }

  private persist(): void {
    // One bulk pass writes once at endBatch instead of per row: every write
    // stringifies the full store on the main thread, and a scan's hundreds of
    // per-row writes stalled all IPC (including the panel's first list) behind
    // them. Imports inside a batch are re-derivable from transcripts, so the
    // deferred snapshot costs nothing extra on a crash.
    // See weave:sessions-records-history
    if (this.batchDepth > 0) {
      this.batchPersistDirty = true
      return
    }
    this.persistNow()
  }

  private persistNow(): void {
    // Mutations gate on load so a fresh process never clobbers disk state
    // it has not read yet; a failed load pauses writes instead of
    // overwriting possibly valid data with a partial view.
    void this.ensureLoaded()
      .then(() => {
        if (!this.loadOk) {
          console.error('[sessions] persist refused: store failed to load')
          return undefined
        }
        return this.writeQueue.run(async () => {
          const path = this.storePath()
          // One-level rollback copy; failures here never block the write.
          await copyFile(path, `${path}.prev`).catch(() => undefined)
          const document: SessionStoreDocument = {
            version: 1,
            sessions: Array.from(this.sessions.values()),
          }
          await writeFileAtomic(path, `${JSON.stringify(document, null, 2)}\n`)
        })
      })
      .catch((err) => console.error('[sessions] persist failed:', err))
  }

  /** Drain pending persists (tests and shutdown paths). */
  flush(): Promise<void> {
    // Shutdown can land mid-batch; the deferred snapshot must still reach
    // disk before the process exits.
    if (this.batchPersistDirty) {
      this.batchPersistDirty = false
      this.persistNow()
    }
    return this.ensureLoaded().then(() => this.writeQueue.run(() => Promise.resolve()))
  }

  private layoutPath(): string {
    const base = this.userDataDir ?? app.getPath('userData')
    return join(base, 'janusx', LAYOUT_FILE)
  }

  /**
   * One-shot cold-restore manifest: shell terminals per workspace, never
   * agents. Consumed once on boot, then cleared by the caller.
   */
  async saveLayout(manifest: ShellRestoreManifest): Promise<void> {
    const clean: ShellRestoreManifest = {
      version: 1,
      savedAt: new Date().toISOString(),
      workspaces: manifest.workspaces
        .filter((entry) => typeof entry.workspaceId === 'string' && Array.isArray(entry.terminals))
        .map((entry) => ({
          workspaceId: entry.workspaceId,
          terminals: entry.terminals
            .filter((terminal) => typeof terminal.cwd === 'string' && terminal.cwd)
            .slice(0, MAX_RESTORE_TERMINALS)
            .map((terminal) => ({
              ...(typeof terminal.id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(terminal.id) ? { id: terminal.id } : {}),
              ...(typeof terminal.shell === 'string' ? { shell: terminal.shell.slice(0, 4096) } : {}),
              cwd: terminal.cwd,
              preset: typeof terminal.preset === 'string' ? terminal.preset : 'shell',
              name: typeof terminal.name === 'string' ? terminal.name.slice(0, 80) : 'shell',
            })),
        }))
        .filter((entry) => entry.terminals.length > 0),
    }
    await writeFileAtomic(this.layoutPath(), `${JSON.stringify(clean, null, 2)}\n`)
  }

  async getLayout(): Promise<ShellRestoreManifest | null> {
    try {
      const raw = await readFile(this.layoutPath(), 'utf-8')
      const parsed = JSON.parse(raw) as Partial<ShellRestoreManifest>
      if (parsed.version !== 1 || !Array.isArray(parsed.workspaces)) return null
      return parsed as ShellRestoreManifest
    } catch {
      return null
    }
  }

  async clearLayout(): Promise<void> {
    await rm(this.layoutPath(), { force: true }).catch(() => undefined)
  }

  /**
   * Bind a terminal to a session row, minting one at most once per terminal.
   *
   * Why idempotent: Continue and Resume pre-create the row to carry its origin
   * (continuedFrom / provider session identity) before the terminal lifecycle
   * runs, and the lifecycle mints its own row for every agent terminal. Minting
   * twice for one terminalId left the first row orphaned on screen as a second
   * identical card. Reuse the bound row and fill only its blanks instead.
   */
  createSession(input: {
    terminalId: string
    workspaceId: string
    engine: string
    cwd: string
    shell?: string
    preset?: string
    command?: string
    args?: string[]
    providerStorePath?: string
    branch?: string
    providerSessionId?: string
    transcriptPath?: string
    continuedFrom?: string
    fork?: AgentSessionRecord['fork']
    forkAnswer?: string
    /** Native recovery copies display history without borrowing source checkpoints. */
    historyFrom?: string
  }): AgentSessionRecord {
    const boundId = this.terminalToSession.get(input.terminalId)
    const bound = boundId ? this.sessions.get(boundId) : undefined
    if (bound) return this.mergeSessionOrigin(bound, input)

    const now = new Date().toISOString()
    const history = input.historyFrom ? this.sessions.get(input.historyFrom) : undefined
    const record: AgentSessionRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      engine: input.engine,
      cwd: input.cwd,
      branch: input.branch,
      shell: input.shell,
      preset: input.preset,
      command: input.command,
      args: input.args,
      providerStorePath: input.providerStorePath,
      ...(input.fork ? { fork: input.fork, title: input.fork.name, forkAnswer: input.forkAnswer } : {}),
      ...(history && !input.fork && history.engine === input.engine && history.providerSessionId === input.providerSessionId &&
          history.workspaceId === input.workspaceId && sameRuntimePath(history.cwd, input.cwd) ? {
        forkNodeId: history.forkNodeId ?? history.id,
        ...(history.fork ? { fork: history.fork, title: history.title || history.fork.name, forkAnswer: history.forkAnswer } : {}),
        ...(history.mainline ? { mainline: true } : {}),
      } : {}),
      firstPrompt: history?.firstPrompt ?? '',
      lastPrompt: history?.lastPrompt ?? '',
      turnCount: history?.turnCount ?? 0,
      checkpointCount: 0,
      status: 'active',
      providerSessionId: input.providerSessionId,
      transcriptPath: input.transcriptPath,
      ...(history?.codexHistoryPrefix && history.transcriptPath === input.transcriptPath
        ? { codexHistoryPrefix: history.codexHistoryPrefix } : {}),
      continuedFrom: input.continuedFrom,
      terminalIds: [input.terminalId],
      turns: (history?.turns ?? []).map((turn) => ({ ...turn, id: randomUUID(), checkpointId: undefined })),
      checkpointIds: [],
      createdAt: now,
      updatedAt: now,
      archived: false,
    }
    this.sessions.set(record.id, record)
    this.terminalToSession.set(input.terminalId, record.id)
    this.prune()
    this.persist()
    this.notify(record.id)
    return record
  }

  /** Fill a reused row's blanks from a later create; never overwrite a value. */
  private mergeSessionOrigin(
    record: AgentSessionRecord,
    input: {
      branch?: string
      providerSessionId?: string
      transcriptPath?: string
      providerStorePath?: string
      continuedFrom?: string
    },
  ): AgentSessionRecord {
    let changed = false
    if (!record.providerStorePath && input.providerStorePath) {
      record.providerStorePath = input.providerStorePath
      changed = true
    }
    if (!record.branch && input.branch) {
      record.branch = input.branch
      changed = true
    }
    if (!record.providerSessionId && input.providerSessionId) {
      record.providerSessionId = input.providerSessionId
      changed = true
    }
    if (!record.transcriptPath && input.transcriptPath) {
      record.transcriptPath = input.transcriptPath
      changed = true
    }
    if (!record.continuedFrom && input.continuedFrom) {
      record.continuedFrom = input.continuedFrom
      changed = true
    }
    if (!changed) return record
    record.updatedAt = new Date().toISOString()
    this.persist()
    this.notify(record.id)
    return record
  }

  /**
   * Drop rows a taken-over terminal left behind.
   *
   * Only empty ones go: a row whose every terminal now belongs to another row
   * and which never recorded a prompt, turn, or checkpoint has nothing to
   * recover. Rows with content stay even when orphaned, and external imports
   * (no terminalIds) are never candidates.
   */
  private dropEmptyOrphans(): void {
    const orphans = Array.from(this.sessions.values()).filter((record) => {
      if (record.external === true) return false
      if (record.archived) return false
      if (record.terminalIds.length === 0) return false
      if (record.firstPrompt || record.lastPrompt || record.fork || record.mainline) return false
      if (record.turns.length > 0 || record.checkpointIds.length > 0 || this.hasForks(record)) return false
      return record.terminalIds.every((id) => this.terminalToSession.get(id) !== record.id)
    })
    if (orphans.length === 0) return
    for (const record of orphans) this.sessions.delete(record.id)
    this.persist()
    this.notify()
  }

  sessionIdForTerminal(terminalId: string): string | null {
    return this.terminalToSession.get(terminalId) ?? null
  }

  /** Transcript path persisted for the terminal session, if any. */
  transcriptPathForTerminal(terminalId: string): string | undefined {
    const record = this.recordForTerminal(terminalId)
    return record?.transcriptPath
  }

  /** Provider session id persisted for the terminal session, if any. */
  providerSessionIdForTerminal(terminalId: string): string | undefined {
    const record = this.recordForTerminal(terminalId)
    return record?.providerSessionId
  }

  noteTerminal(terminalId: string, sessionId: string): void {
    const record = this.sessions.get(sessionId)
    if (!record) return
    if (!record.terminalIds.includes(terminalId)) record.terminalIds.push(terminalId)
    this.terminalToSession.set(terminalId, sessionId)
    record.updatedAt = new Date().toISOString()
    this.persist()
  }

  // Managed conversation input does not go through terminal submitLine. Observe
  // native user echoes only, without creating a turn or persisting a second copy.
  noteSidebarSnapshot(terminalId: string, snapshot: Pick<ConversationSnapshot, 'threadId' | 'items' | 'truncated'>,
    pendingNew = false): void {
    const record = this.recordForTerminal(terminalId)
    if (!record || !snapshot.threadId || snapshot.threadId !== record.providerSessionId) return
    const current = this.livePrompts.get(record)
    if (pendingNew) {
      if (current?.pendingNew !== 'selection') {
        this.livePrompts.set(record, { first: '', latest: '', pendingNew: 'selection' })
        this.emitChange(record.id)
      }
      return
    }
    if (current?.pendingNew === 'command') return
    if (current?.pendingNew === 'selection') {
      // OpenCode can also confirm a return to the original selection.
      this.livePrompts.delete(record)
      this.emitChange(record.id)
    }
    let file: string | undefined
    for (let index = snapshot.items.length - 1; index >= 0; index--) {
      const item = snapshot.items[index]
      if (item.type === 'fileChange' && item.status === 'completed') file ??= item.files?.at(-1)?.path
      if (item.type !== 'userMessage') continue
      if ((item.id === current?.messageId && current.file === file) || isStaleFirstPrompt(item.text)) return
      const first = current?.pendingNew ? record.firstPrompt : current?.first ?? record.firstPrompt
      const initial = !first && !snapshot.truncated
        ? snapshot.items.find(entry => entry.type === 'userMessage' && !isStaleFirstPrompt(entry.text))?.text
        : first
      this.livePrompts.set(record, {
        first: initial?.slice(0, 160) ?? '', latest: item.text.slice(0, 500), messageId: item.id, file,
      })
      this.emitChange(record.id)
      return
    }
  }

  notePrompt(terminalId: string, prompt: string): void {
    const record = this.recordForTerminal(terminalId)
    if (!record || !prompt.trim()) return
    if (!record.firstPrompt) record.firstPrompt = prompt
    const live = this.livePrompts.get(record)
    if (/^\/(new|clear)$/i.test(prompt.trim())) {
      this.livePrompts.set(record, { first: '', latest: '', pendingNew: 'command' })
    } else if (live && !isEnvironmentInjectionText(prompt) && !prompt.trim().startsWith('/')) {
      live.first ||= prompt.slice(0, 160)
      live.latest = prompt.slice(0, 500)
      delete live.file
    }
    record.lastPrompt = prompt
    record.status = 'active'
    this.pendingTurnStart.set(record.id, new Date().toISOString())
    // Question snapshot source: consumed once by recordTurnEnd so the turn
    // owns its prompt even after checkpoint prune.
    this.pendingTurnPrompt.set(record.id, prompt)
    record.updatedAt = new Date().toISOString()
    this.persist()
    // Card-visible mutation (first prompt, active status): push session:event
    // so the panel refreshes on submit, not only on turn end.
    this.notify(record.id)
  }

  noteCheckpoint(terminalId: string, checkpointId: string): void {
    const record = this.recordForTerminal(terminalId)
    if (!record) return
    if (!record.checkpointIds.includes(checkpointId)) {
      record.checkpointIds.push(checkpointId)
      record.checkpointCount = record.checkpointIds.length
    }
    record.updatedAt = new Date().toISOString()
    this.persist()
    // Card-visible mutation (checkpoint count): push session:event so the
    // panel refreshes on checkpoint creation, not only on turn end.
    this.notify(record.id)
  }

  /**
   * Drops checkpoint ids that no longer exist in storage (restore prune,
   * retention caps) so the card count matches the session-scoped list.
   * Turn records keep their own checkpoint references and never shrink here.
   */
  retainCheckpoints(sessionId: string, liveIds: Set<string>): void {
    const record = this.sessions.get(sessionId)
    if (!record) return
    const kept = record.checkpointIds.filter((id) => liveIds.has(id))
    if (kept.length === record.checkpointIds.length) return
    record.checkpointIds = kept
    record.checkpointCount = kept.length
    record.updatedAt = new Date().toISOString()
    this.persist()
  }

  noteProviderSession(terminalId: string, providerSessionId?: string, transcriptPath?: string): void {
    const record = this.recordForTerminal(terminalId)
    if (!record) return
    // Hot path: every hook payload carrying a session id lands here. Emit
    // session:event only when a card-visible field actually changes, otherwise
    // each tool call would refetch and reorder the panel.
    let changed = false
    if (record.providerSessionId && providerSessionId && record.providerSessionId !== providerSessionId &&
        (record.engine === 'agy' || record.fork || record.mainline || this.hasForks(record))) {
      // /new, /fork and /resume deliberately replace the native conversation inside one PTY.
      // Preserve the old record, its turns and its checkpoints when the owner changes.
      this.terminalToSession.delete(terminalId)
      const existing = [...this.sessions.values()].find(other => other.engine === record.engine && other.providerSessionId === providerSessionId
        && !other.external && !other.archived && other.transcriptPath === transcriptPath
        && (record.engine === 'agy' || (other.workspaceId === record.workspaceId && sameRuntimePath(other.cwd, record.cwd))))
      if (existing) {
        this.terminalToSession.set(terminalId, existing.id)
        if (!existing.terminalIds.includes(terminalId)) existing.terminalIds.push(terminalId)
        this.persist(); this.notify(existing.id)
      } else {
        const next = this.createSession({ terminalId, workspaceId: record.workspaceId, cwd: record.cwd, engine: record.engine, preset: record.preset,
          shell: record.shell, branch: record.branch, providerStorePath: record.providerStorePath, providerSessionId, transcriptPath })
        if (this.absorbExternalRow(next)) { this.persist(); this.notify(next.id) }
      }
      return
    }
    if (providerSessionId && record.providerSessionId !== providerSessionId) {
      const pending = this.livePrompts.get(record)
      if (pending?.pendingNew) this.livePrompts.set(record, { first: pending.first, latest: pending.latest })
      else if (record.providerSessionId) this.livePrompts.set(record, { first: '', latest: '' })
      if (record.providerSessionId) {
        delete record.title
        delete record.forkNodeId
        delete record.codexHistoryPrefix
        delete record.absorbedPageIds
        record.transcriptPath = transcriptPath
      }
      record.providerSessionId = providerSessionId
      changed = true
    }
    if (transcriptPath && record.transcriptPath !== transcriptPath &&
      !record.codexHistoryPrefix?.some(part => sameRuntimePath(part.path, transcriptPath))) {
      record.transcriptPath = transcriptPath
      delete record.codexHistoryPrefix
      changed = true
    }
    if (!changed) return
    // A late provider identity may already own an external row from the boot
    // or panel scan: absorb it instead of leaving two cards for one
    // conversation.
    if (this.absorbExternalRow(record)) changed = true
    if (!changed) return
    record.updatedAt = new Date().toISOString()
    this.persist()
    this.notify(record.id)
  }

  noteProviderTitle(terminalId: string, providerSessionId: string, title: string): void {
    const record = this.recordForTerminal(terminalId)
    if (!record || record.archived || record.providerSessionId !== providerSessionId || record.title === title) return
    record.title = title
    this.persist()
    // A boot backfill can last a minute. A live rename should reach the sidebar during it.
    this.emitChange(record.id)
  }

  /**
   * Whether two rows describe the same conversation seen twice.
   *
   * Only a shared key counts. A hook-owned row and a scan row can both
   * describe one conversation before either side holds the other's key, but
   * merging on proximity alone would swallow two conversations a user started
   * in one directory moments apart. The hook row stays authoritative and
   * absorbs the scan row once it can prove identity; a hook row that never
   * learns one is a payload-layer gap, not a merge to guess at.
   */
  private sameConversation(
    hookRow: AgentSessionRecord,
    scanRow: Pick<AgentSessionRecord, 'external' | 'engine' | 'providerSessionId' | 'transcriptPath' | 'cwd'>,
  ): boolean {
    if (hookRow.external === true) return false
    if (scanRow.external !== true) return false
    if (hookRow.engine !== scanRow.engine) return false
    if (parseRuntimeResource(hookRow.cwd)?.workspaceId !== parseRuntimeResource(scanRow.cwd)?.workspaceId) return false
    if (!sameRuntimePath(hookRow.cwd, scanRow.cwd)) return false
    if (hookRow.transcriptPath && scanRow.transcriptPath && !sameRuntimePath(hookRow.transcriptPath, scanRow.transcriptPath)) return false
    if (hookRow.providerSessionId && hookRow.providerSessionId === scanRow.providerSessionId) {
      return true
    }
    return Boolean(hookRow.transcriptPath && hookRow.transcriptPath === scanRow.transcriptPath)
  }

  /** Merge the external row of the same conversation into a hook-owned row. */
  private absorbExternalRow(record: AgentSessionRecord): boolean {
    const duplicate = Array.from(this.sessions.values()).find((other) =>
      this.sameConversation(record, other),
    )
    if (!duplicate) return false
    if (duplicate.codexHistoryPrefix && (record.archived !== duplicate.archived ||
      [...this.sessions.values()].some(session => session.continuedFrom === duplicate.id))) return false
    if (duplicate.identityConflict) record.identityConflict = true
    if (!record.providerSessionId && duplicate.providerSessionId) {
      record.providerSessionId = duplicate.providerSessionId
    }
    if (!record.firstPrompt && duplicate.firstPrompt) {
      record.firstPrompt = duplicate.firstPrompt
      if (!record.lastPrompt) record.lastPrompt = duplicate.firstPrompt
    }
    if (!record.transcriptPath && duplicate.transcriptPath) {
      record.transcriptPath = duplicate.transcriptPath
    }
    if (!record.title && duplicate.title) record.title = duplicate.title
    if (duplicate.codexHistoryPrefix) {
      record.codexHistoryPrefix = duplicate.codexHistoryPrefix
      record.absorbedPageIds = [...new Set([...(record.absorbedPageIds ?? []), duplicate.id, ...(duplicate.absorbedPageIds ?? [])])]
    }
    if (record.turns.length === 0 && duplicate.turns.length > 0) {
      record.turns = duplicate.turns
    }
    if (duplicate.createdAt < record.createdAt) record.createdAt = duplicate.createdAt
    if (duplicate.updatedAt > record.updatedAt) record.updatedAt = duplicate.updatedAt
    this.sessions.delete(duplicate.id)
    return true
  }

  /** True while a submit prompt or hook turn awaits its end record. */
  hasPendingTurn(terminalId: string): boolean {
    const record = this.recordForTerminal(terminalId)
    if (!record) return false
    return this.pendingTurnPrompt.has(record.id) || this.pendingTurnStart.has(record.id)
  }

  recordTurnEnd(
    terminalId: string,
    kind: AgentSessionTurnKind,
    checkpointId?: string,
    excerpt?: string,
  ): ((excerpt?: string) => void) | undefined {
    const record = this.recordForTerminal(terminalId)
    if (!record) return
    const now = new Date().toISOString()
    const prompt = this.pendingTurnPrompt.get(record.id)
    this.pendingTurnPrompt.delete(record.id)
    const turn: SessionTurnRecord = {
      id: randomUUID(),
      kind,
      checkpointId: checkpointId ?? record.checkpointIds.at(-1),
      startedAt: this.pendingTurnStart.get(record.id) ?? now,
      endedAt: now,
      ...(prompt ? { prompt } : {}),
      ...(excerpt ? { excerpt } : {}),
    }
    this.pendingTurnStart.delete(record.id)
    record.turns.push(turn)
    if (record.turns.length > MAX_TURNS_PER_SESSION) {
      record.turns.splice(0, record.turns.length - MAX_TURNS_PER_SESSION)
    }
    record.turnCount += 1
    record.status = kind === 'done' ? 'done' : kind
    record.updatedAt = now
    this.persist()
    this.notify(record.id)
    return excerpt => {
      if (!excerpt || !record.turns.includes(turn)) return
      turn.excerpt = excerpt
      this.persist()
      this.notify(record.id)
    }
  }

  noteBranch(terminalId: string, branch: string): void {
    const record = this.recordForTerminal(terminalId)
    if (!record || !branch || record.branch === branch) return
    record.branch = branch
    record.updatedAt = new Date().toISOString()
    this.persist()
    this.notify(record.id)
  }

  /** Process exit is lifecycle evidence, not an invented provider conversation turn. */
  noteProcessExit(terminalId: string, exitCode: number): void {
    const record = this.recordForTerminal(terminalId)
    if (!record) return
    record.status = exitCode === 0 ? 'done' : 'failed'
    record.updatedAt = new Date().toISOString()
    this.persist()
    this.notify(record.id)
  }

  detachTerminal(terminalId: string): void {
    this.terminalToSession.delete(terminalId)
    this.persist()
  }

  /**
   * A terminal that never came up leaves no row behind: archive whatever it
   * bound, then release the binding. Detaching alone stranded a live-looking
   * card pointing at a terminal that does not exist.
   */
  discardTerminal(terminalId: string): void {
    const sessionId = this.terminalToSession.get(terminalId)
    this.terminalToSession.delete(terminalId)
    if (sessionId) {
      const record = this.sessions.get(sessionId)
      if (record) {
        record.archived = true
        record.updatedAt = new Date().toISOString()
        this.notify(record.id)
      }
    }
    this.persist()
  }

  /** A verified page chain can repair already-persisted conflicts. Terminal-owned
   * sessions and referenced origins retain their IDs, turns and checkpoints. */
  private reconcileCodexPages(input: ImportExternalSessionInput, updatedAt: string, turnCount: number): AgentSessionRecord | undefined {
    const prefix = input.codexHistoryPrefix
    if (input.engine !== 'codex' || !prefix?.length) return
    const paths = [input.transcriptPath, ...prefix.map(part => part.path)]
    const records = [...this.sessions.values()]
    const scoped = records.filter(record => record.engine === 'codex'
      && parseRuntimeResource(record.cwd)?.workspaceId === parseRuntimeResource(input.cwd)?.workspaceId)
    const members = scoped.filter(record => {
      if (!sameRuntimePath(record.cwd, input.cwd)) return false
      if (record.providerSessionId && record.providerSessionId !== input.providerSessionId) return false
      const path = record.transcriptPath
      const store = record.providerStorePath
      return path ? paths.some(member => sameRuntimePath(member, path))
        : record.providerSessionId === input.providerSessionId && (!store || paths.some(member => withinRuntimePath(member, store)))
    })
    const owner = members.find(record => !record.external && !record.archived) ?? members.find(record => !record.external)
      ?? members.find(record => !record.archived) ?? members[0]
    if (!owner) return
    const conflict = scoped.some(record => record.providerSessionId === input.providerSessionId && !members.includes(record))
    const origins = new Set(records.map(record => record.continuedFrom))
    let changed = false
    for (const record of members) {
      if (record !== owner && record.external && record.archived === owner.archived && !origins.has(record.id)
        && !record.terminalIds.length && !record.checkpointIds.length) {
        owner.absorbedPageIds = [...new Set([...(owner.absorbedPageIds ?? []), record.id, ...(record.absorbedPageIds ?? [])])]
        this.sessions.delete(record.id)
        changed = true
        continue
      }
      if (!record.providerSessionId) {
        record.providerSessionId = input.providerSessionId
        changed = true
      }
      if (Boolean(record.identityConflict) !== conflict) {
        if (conflict) record.identityConflict = true
        else delete record.identityConflict
        changed = true
      }
      if (record.transcriptPath !== input.transcriptPath || JSON.stringify(record.codexHistoryPrefix) !== JSON.stringify(prefix)) {
        record.transcriptPath = input.transcriptPath
        record.codexHistoryPrefix = prefix
        delete record.transcriptUpdatedAt
        changed = true
      }
      if (record !== owner && this.updateTranscriptProjection(record, input, updatedAt, turnCount)) changed = true
    }
    if (changed) { this.persist(); this.notify(owner.id) }
    return owner
  }

  /**
   * Import a provider transcript as a read-only external session. Hook-owned
   * sessions stay the source of truth: when the same engine plus provider id
   * already exists as a live session, the import only backfills a missing
   * transcript path and never overwrites turns. Repeat scans match on the
   * same key and refresh excerpt, count, and timestamps without duplicating.
   */
  importExternalSession(input: ImportExternalSessionInput): AgentSessionRecord {
    const engine = input.engine.trim()
    const cwd = input.cwd.trim()
    const providerSessionId = input.providerSessionId.trim()
    const transcriptPath = input.transcriptPath.trim()
    if (!engine || !cwd || !providerSessionId || !transcriptPath) {
      throw new Error('importExternalSession requires engine, cwd, providerSessionId, and transcriptPath')
    }
    const now = new Date().toISOString()
    const createdAt = toImportTimestamp(input.createdAt) ?? toImportTimestamp(input.updatedAt) ?? now
    const updatedAt = toImportTimestamp(input.updatedAt) ?? toImportTimestamp(input.createdAt) ?? now
    const firstPrompt = input.firstPrompt.trim()
    const title = input.title?.trim()
    const lastExcerpt = input.lastExcerpt?.trim() ? input.lastExcerpt.trim() : undefined
    const turnCount = Number.isFinite(input.turnCount) ? Math.max(0, Math.floor(input.turnCount)) : 0

    if (engine === 'codex') this.recoverCodexThread(input)
    const scanIdentity = {
      external: true as const,
      cwd,
      engine,
      providerSessionId,
      transcriptPath,
    }
    const existing = engine === 'codex' && input.codexHistoryPrefix?.length
      ? this.reconcileCodexPages(input, updatedAt, turnCount)
      : Array.from(this.sessions.values()).find(
        (record) => record.engine === engine && record.providerSessionId === providerSessionId
          && parseRuntimeResource(record.cwd)?.workspaceId === parseRuntimeResource(cwd)?.workspaceId
          && sameRuntimePath(record.cwd, cwd)
          && (!record.transcriptPath || sameRuntimePath(record.transcriptPath, transcriptPath)),
      ) ??
      // A hook-owned row may know the transcript before it learns the provider
      // id, or never learn it at all. Match on either shared key so the same
      // conversation never becomes two cards.
      Array.from(this.sessions.values()).find((record) => this.sameConversation(record, scanIdentity))
    if (existing) {
      const titleChanged = Boolean(title && title !== existing.title)
      if (titleChanged) existing.title = title
      if (existing.external !== true) {
        let changed = titleChanged
        if (!existing.providerSessionId) {
          existing.providerSessionId = providerSessionId
          changed = true
        }
        if (!existing.transcriptPath) {
          existing.transcriptPath = transcriptPath
          existing.updatedAt = updatedAt > existing.updatedAt ? updatedAt : existing.updatedAt
          changed = true
        }
        // Hook-owned rows whose prompt never reached submit-line stay
        // titleless, and pre-fix rows can carry the AGENTS.md injection as
        // their title; the transcript first question heals both without
        // touching recorded turns.
        if (firstPrompt && isStaleFirstPrompt(existing.firstPrompt)) {
          existing.firstPrompt = firstPrompt
          if (isStaleFirstPrompt(existing.lastPrompt)) existing.lastPrompt = firstPrompt
          changed = true
        }
        // Provider prose/counts may advance in an outside terminal without
        // hooks. Keep that projection separate from run status and turn ids.
        if (this.updateTranscriptProjection(existing, input, updatedAt, turnCount)) changed = true
        if (changed) {
          this.persist()
          this.notify(existing.id)
        }
        return existing
      }
      let changed = titleChanged
      if (this.updateTranscriptProjection(existing, input, updatedAt, turnCount)) changed = true
      // Transcript is display truth for external rows: a rescan heals stale
      // first prompts (pre-fix rows stored the AGENTS.md injection as title)
      // and keeps the seed turns in step with the healed question.
      if (firstPrompt && (isStaleFirstPrompt(existing.firstPrompt) || existing.firstPrompt !== firstPrompt)) {
        const previous = existing.firstPrompt
        existing.firstPrompt = firstPrompt
        if (isStaleFirstPrompt(existing.lastPrompt) || existing.lastPrompt === previous) {
          existing.lastPrompt = firstPrompt
        }
        for (const turn of existing.turns) {
          if (turn.prompt === previous) turn.prompt = firstPrompt
        }
        changed = true
      }
      // Rescan recomputes the count instead of only growing it, so a
      // compacted or rewritten transcript stops presenting a stale total.
      if (existing.turnCount !== turnCount) {
        existing.turnCount = turnCount
        changed = true
      }
      if (existing.transcriptPath !== transcriptPath) {
        existing.transcriptPath = transcriptPath
        changed = true
      }
      if (updatedAt > existing.updatedAt) {
        existing.updatedAt = updatedAt
        changed = true
      }
      // Refresh the seed turns in place: question on the prompt seed, tail
      // answer on the excerpt seed, never one hybrid pair.
      const promptSeed = existing.turns.find((turn) => turn.prompt)
      const excerptSeed = existing.turns.find((turn) => turn.excerpt)
      if (excerptSeed && lastExcerpt && excerptSeed.excerpt !== lastExcerpt) {
        excerptSeed.excerpt = lastExcerpt
        excerptSeed.endedAt = existing.updatedAt
        changed = true
      }
      if (!excerptSeed && lastExcerpt) {
        existing.turns.push({ id: randomUUID(), kind: 'done', startedAt: updatedAt, endedAt: updatedAt, excerpt: lastExcerpt })
        changed = true
      }
      if (firstPrompt && existing.turns.length > 0 && (!promptSeed || isStaleFirstPrompt(promptSeed.prompt))) {
        const target = promptSeed ?? existing.turns[0]
        target.prompt = firstPrompt
        changed = true
      }
      if (changed) {
        this.persist()
        this.notify(existing.id)
      }
      return existing
    }

    const conflicts = [...this.sessions.values()].filter(record => record.engine === engine && record.providerSessionId === providerSessionId
      && parseRuntimeResource(record.cwd)?.workspaceId === parseRuntimeResource(cwd)?.workspaceId)
    for (const record of conflicts) record.identityConflict = true
    const record: AgentSessionRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId ?? '',
      engine,
      cwd,
      branch: undefined,
      shell: undefined,
      preset: undefined,
      command: undefined,
      args: undefined,
      firstPrompt,
      ...(title ? { title } : {}),
      lastPrompt: firstPrompt,
      turnCount,
      checkpointCount: 0,
      status: 'done',
      providerSessionId,
      transcriptPath,
      continuedFrom: undefined,
      ...(engine === 'codex' && input.codexHistoryPrefix ? { codexHistoryPrefix: input.codexHistoryPrefix } : {}),
      terminalIds: [],
      // Two seed turns keep the question and the tail answer apart instead
      // of one hybrid pair that misreads as a single exchange.
      turns: [
        ...(firstPrompt
          ? [
              {
                id: randomUUID(),
                kind: 'done' as const,
                startedAt: createdAt,
                endedAt: createdAt,
                prompt: firstPrompt,
              },
            ]
          : []),
        ...(lastExcerpt
          ? [
              {
                id: randomUUID(),
                kind: 'done' as const,
                startedAt: updatedAt,
                endedAt: updatedAt,
                excerpt: lastExcerpt,
              },
            ]
          : []),
      ],
      checkpointIds: [],
      createdAt,
      updatedAt,
      archived: false,
      external: true,
      ...(conflicts.length ? { identityConflict: true } : {}),
    }
    this.updateTranscriptProjection(record, input, updatedAt, turnCount)
    this.sessions.set(record.id, record)
    this.prune()
    this.persist()
    this.notify(record.id)
    return record
  }

  private updateTranscriptProjection(record: AgentSessionRecord, input: ImportExternalSessionInput, updatedAt: string, count: number): boolean {
    if (!input.preview || (record.transcriptUpdatedAt && updatedAt < record.transcriptUpdatedAt)) return false
    let changed = false
    if (record.transcriptTurnCount !== count || JSON.stringify(record.transcriptPreview) !== JSON.stringify(input.preview)
      || record.transcriptUpdatedAt !== updatedAt) {
      record.transcriptTurnCount = count
      record.transcriptPreview = input.preview
      record.transcriptUpdatedAt = updatedAt
      changed = true
    }
    if (updatedAt > record.updatedAt) {
      record.updatedAt = updatedAt
      changed = true
    }
    return changed
  }

  setPendingHandoff(
    sessionId: string,
    handoff: string | undefined,
    state?: 'unconfirmed' | 'failed',
  ): void {
    const record = this.sessions.get(sessionId)
    if (!record) return
    if (handoff === undefined) {
      delete record.pendingHandoff
      delete record.pendingHandoffState
    } else {
      record.pendingHandoff = handoff
      if (state) record.pendingHandoffState = state
      else delete record.pendingHandoffState
    }
    record.updatedAt = new Date().toISOString()
    this.persist()
    this.notify(record.id)
  }

  archiveSession(sessionId: string): boolean {
    const record = this.sessions.get(sessionId)
    if (!record) return false
    record.archived = true
    record.updatedAt = new Date().toISOString()
    this.persist()
    this.notify(record.id)
    return true
  }

  /** Archive every session owned by a removed worktree path. */
  archiveSessionsByCwd(cwd: string): string[] {
    const ids: string[] = []
    for (const record of this.sessions.values()) {
      if (record.cwd === cwd && !record.archived) {
        record.archived = true
        record.updatedAt = new Date().toISOString()
        ids.push(record.id)
      }
    }
    if (ids.length > 0) {
      this.persist()
      this.notify()
    }
    return ids
  }

  getSession(sessionId: string): AgentSessionRecord | null {
    return this.sessions.get(sessionId) ?? [...this.sessions.values()].find(record => record.absorbedPageIds?.includes(sessionId)) ?? null
  }

  recentSessions(query: RecentSessionQuery): RecentSessionResult {
    const workspaceIds = new Set(query.workspaceIds)
    const chosen = new Map<string, AgentSessionRecord>()
    const eligible = (record: AgentSessionRecord | undefined | null): record is AgentSessionRecord =>
      Boolean(record && !record.archived && (workspaceIds.has(record.workspaceId) || record.external && !record.workspaceId))
    const bindings = new Map(query.terminalIds.flatMap(terminalId => {
      const record = this.recordForTerminal(terminalId)
      if (!eligible(record)) return []
      chosen.set(record.id, record)
      return [[terminalId, record.id] as const]
    }))
    const active = new Set(bindings.values())
    const resumes = recentResumes(this.sessions, active, eligible)
    const currentId = (id: string) => resumes.get(id)?.current.id ?? id
    const hidden = new Set(query.hiddenSessionIds.map(currentId))
    const sessionAliases = new Map<string, string>()
    for (const [id, { current }] of resumes) {
      if (id !== current.id) sessionAliases.set(id, current.id)
    }
    const historicalIds = new Set(query.historicalTerminalIds)
    const historical = new Map<string, AgentSessionRecord | null>()
    if (historicalIds.size > 0) {
      for (const record of this.sessions.values()) {
        for (const terminalId of record.terminalIds) {
          if (historicalIds.has(terminalId)) historical.set(terminalId, historical.has(terminalId) ? null : record)
        }
      }
    }
    for (const [terminalId, record] of historical) {
      if (!eligible(record) || bindings.has(terminalId)) continue
      const current = resumes.get(record.id)?.current ?? record
      bindings.set(terminalId, current.id)
      chosen.set(current.id, current)
    }
    for (const id of query.sessionIds) {
      const record = this.getSession(currentId(id))
      if (eligible(record)) chosen.set(record.id, record)
    }
    // Seed a new sidebar from saved conversations in the configured projects.
    // This reads the loaded registry only. Bundled transcript previews already
    // have the prose used by the history cards.
    const latest = Array.from(this.sessions.values())
      .filter(record => eligible(record) && workspaceIds.has(record.workspaceId) && !chosen.has(record.id)
        && !sessionAliases.has(record.id) && !hidden.has(record.id)
        && Boolean(record.firstPrompt || record.turns.length || record.transcriptPreview?.length))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, RECENT_SESSION_COUNT)
    for (const record of latest) chosen.set(record.id, record)
    const sessions = Array.from(chosen.values(), record => {
      const summary = toSummary(record)
      const title = resumes.get(record.id)?.title
      if (!summary.title && title) summary.title = title
      if (active.has(record.id)) {
        const live = this.livePrompts.get(record)
        const pending = this.pendingTurnPrompt.get(record.id)
        if (live) {
          if (live.pendingNew) delete summary.title
          if (live.file) summary.recentFile = live.file.slice(0, 500)
          summary.firstPrompt = live.first
          summary.conversationPreview = live.latest || undefined
        } else if (pending && !isEnvironmentInjectionText(pending)) {
          summary.conversationPreview = pending.slice(0, 500)
        }
      }
      summary.firstPrompt = isStaleFirstPrompt(summary.firstPrompt) ? '' : summary.firstPrompt.slice(0, 160)
      return summary
    })
    return { sessions, bindings: Object.fromEntries(bindings), sessionAliases: Object.fromEntries(sessionAliases) }
  }

  listSessions(filter?: SessionFilter): AgentSessionSummary[] {
    return this.historyPage({ filter: filter ?? {}, limit: this.sessions.size }).sessions
  }

  historyPage(request: SessionHistoryRequest) {
    return selectSessionHistory(this.sessions.values(), request, this.historyRevision, toSummary)
  }

  // weave:workbench-conversation-fork
  private hasForks(record: AgentSessionRecord): boolean {
    const id = record.forkNodeId ?? record.id
    for (const other of this.sessions.values()) if (other.fork?.parentId === id) return true
    return false
  }

  forkMembers(owner: AgentSessionRecord) {
    const root = owner.fork?.rootId ?? owner.forkNodeId ?? owner.id
    return [...this.sessions.values()].filter(row => row.engine === owner.engine && row.workspaceId === owner.workspaceId &&
      !row.external && !row.archived && !row.identityConflict && row.providerSessionId &&
      (row.fork?.rootId ?? row.forkNodeId ?? row.id) === root)
  }

  /** Changes only the preferred conversation in this family. Git and native transcripts are untouched. */
  preferFork(owner: AgentSessionRecord, selected: AgentSessionRecord) {
    const family = this.forkMembers(owner)
    if (!family.includes(selected)) throw new Error('This session no longer belongs to the fork family.')
    for (const row of family) {
      if ((row.forkNodeId ?? row.id) === (selected.forkNodeId ?? selected.id)) row.mainline = true
      else delete row.mainline
    }
    this.persist()
    this.notify(selected.id)
  }

  recordForTerminal(terminalId: string): AgentSessionRecord | null {
    const sessionId = this.terminalToSession.get(terminalId)
    if (!sessionId) return null
    return this.sessions.get(sessionId) ?? null
  }

  private prune(): void {
    if (this.sessions.size <= MAX_SESSIONS) return
    const ordered = Array.from(this.sessions.values()).sort((a, b) =>
      a.updatedAt.localeCompare(b.updatedAt),
    )
    for (const record of ordered.slice(0, this.sessions.size - MAX_SESSIONS)) {
      this.sessions.delete(record.id)
    }
  }
}

function toSummary(record: AgentSessionRecord): AgentSessionSummary {
  const ledgerTime = record.turns.at(-1)?.endedAt ?? ''
  // A pathless sampling interrupt may postdate the last real answer. Once
  // linked, show the transcript's prose without altering the recorded turns.
  const turns = record.transcriptPreview && ((record.transcriptUpdatedAt ?? '') >= ledgerTime ||
    (record.transcriptPath && hasEmptyCodexInterrupt(record)))
    ? record.transcriptPreview : record.turns
  const recent = turns.at(-1)
  const conversationPreview = [recent?.prompt, recent?.excerpt]
    .filter((text): text is string => typeof text === 'string' && Boolean(text.trim()) && !isEnvironmentInjectionText(text))
    .map(text => text.trim().slice(0, 500)).join('\n\n·\n\n').slice(0, 500)
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    engine: record.engine,
    cwd: record.cwd,
    branch: record.branch,
    firstPrompt: record.firstPrompt,
    ...(record.title ? { title: record.title } : {}),
    ...(record.forkNodeId ? { forkNodeId: record.forkNodeId } : {}),
    ...(record.fork ? { fork: record.fork } : {}),
    ...(record.mainline ? { mainline: true } : {}),
    ...(conversationPreview ? { conversationPreview } : {}),
    turnCount: record.external ? record.turnCount : Math.max(record.turnCount, record.transcriptTurnCount ?? 0),
    checkpointCount: record.checkpointIds.length,
    status: toStatus(record),
    providerSessionId: record.providerSessionId,
    ...(record.identityConflict ? { identityConflict: true } : {}),
    transcriptPath: record.transcriptPath,
    continuedFrom: record.continuedFrom,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    archived: record.archived,
    ...(record.external === true ? { external: true } : {}),
  }
}

function toStatus(record: AgentSessionRecord): AgentSessionStatus {
  return record.status
}

function toImportTimestamp(value?: string): string | undefined {
  if (!value) return undefined
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return undefined
  return new Date(parsed).toISOString()
}

export const agentSessionRegistry = new AgentSessionRegistry()
