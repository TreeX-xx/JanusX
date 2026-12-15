import { create } from 'zustand'
import { shallow } from 'zustand/shallow'
import { useWorkspaceStore } from './workspace'
import { useConversationPreferences } from './conversation-preferences'
import { SESSION_PAGE_SIZE } from '../../../shared/ipc/session'
import type {
  AgentSessionDetail,
  AgentSessionSummary,
  SessionContinueInput,
  SessionContinueMode,
  SessionHistoryFilter,
  SessionHistoryPage,
  SessionHistoryRequest,
} from '../../../shared/ipc/session'

export type { AgentSessionDetail, AgentSessionSummary }

export function continueDesktopSession(input: SessionContinueInput) {
  return window.electron.session.continue({ ...input, initialView: useConversationPreferences.getState().initialView })
}

interface SessionStore {
  scopeKey: string | null
  lastFilter: SessionHistoryFilter | null
  sessions: AgentSessionSummary[]
  selectedSession: AgentSessionDetail | null
  total: number
  counts: SessionHistoryPage['counts'] | null
  revision: number
  loadingMore: boolean
  loading: boolean
  error: string | null
  lastFetchedAt: number | null

  fetchSessions: (filter?: SessionHistoryFilter, opts?: { silent?: boolean; maxAgeMs?: number; firstPage?: boolean }) => Promise<void>
  fetchNextPage: () => Promise<void>
  fetchSessionDetail: (sessionId: string) => Promise<void>
  continueSession: (
    sessionId: string,
    engine?: string,
    mode?: SessionContinueMode,
  ) => Promise<{ sessionId: string; terminalId: string } | { error: string }>
  clearWorkspaceScope: () => void
  setSelected: (session: AgentSessionDetail | null) => void
  subscribeToEvents: () => () => void
}

function activeWorkspaceId(): string | null {
  return useWorkspaceStore.getState().activeWorkspaceId
}

function scopeKeyFor(filter?: SessionHistoryFilter): string {
  if (filter?.workspaceId) return `ws:${filter.workspaceId}`
  if (filter?.cwd) return `cwd:${filter.cwd}`
  if (filter?.archivedOnly || filter?.includeArchived) return 'archived'
  return 'all'
}

/** IPC clones every summary. Keep unchanged rows stable for memoized cards. */
function reconcileSessions(previous: AgentSessionSummary[], incoming: AgentSessionSummary[]): AgentSessionSummary[] {
  if (!previous.length) return incoming.length ? incoming : previous
  const byId = new Map(previous.map((session) => [session.id, session]))
  const sessions = incoming.map((session) => {
    const existing = byId.get(session.id)
    return existing && shallow(existing, session) ? existing : session
  })
  return shallow(previous, sessions) ? previous : sessions
}

// Cache only first pages. Full prompts and older scroll pages stay owned by the
// active view. See .agents/notes/sessions/records/session-open-stall.md
const firstPages = new Map<string, { page: SessionHistoryPage; at: number }>()
const pendingLists = new Map<string, Promise<SessionHistoryPage>>()
let generation = 0
let cacheVersion = 0

function filterKey(filter: SessionHistoryFilter) {
  return JSON.stringify([filter.cwd, filter.workspaceId, filter.engine, !!filter.includeArchived, !!filter.archivedOnly, filter.search])
}

function readPage(request: SessionHistoryRequest, reuse: boolean) {
  const key = JSON.stringify([filterKey(request.filter), request.limit, request.offset, request.revision])
  const pending = pendingLists.get(key)
  if (reuse && pending) return pending
  const read = window.electron.session.historyPage(request).finally(() => {
    if (pendingLists.get(key) === read) pendingLists.delete(key)
  })
  pendingLists.set(key, read)
  return read
}

function rememberFirstPage(key: string, page: SessionHistoryPage, at: number) {
  firstPages.delete(key)
  firstPages.set(key, { at, page: { ...page, sessions: page.sessions.slice(0, SESSION_PAGE_SIZE) } })
  if (firstPages.size > 8) firstPages.delete(firstPages.keys().next().value!)
}

/** Warm the requested page without switching the visible scope. */
export function preloadHistoryPage(filter: SessionHistoryFilter, maxAgeMs: number) {
  const key = filterKey(filter)
  const cached = firstPages.get(key)
  if (cached && Date.now() - cached.at < maxAgeMs) return
  const atStart = generation
  const version = cacheVersion
  void readPage({ filter, limit: SESSION_PAGE_SIZE }, true).then(page => {
    if (atStart === generation && version === cacheVersion) rememberFirstPage(key, page, Date.now())
  }).catch(() => { /* Opening the page retries and surfaces any read error. */ })
}

const emptyScope = {
  scopeKey: null, lastFilter: null, sessions: [], selectedSession: null,
  total: 0, counts: null, revision: 0, loadingMore: false,
  loading: false, error: null, lastFetchedAt: null,
}

export const useSessionStore = create<SessionStore>((set, get) => ({
  ...emptyScope,

  fetchSessions: async (filter = {}, opts) => {
    const key = filterKey(filter)
    const sameScope = get().scopeKey !== null && shallow(get().lastFilter, filter)
    if (sameScope && opts?.firstPage && (get().sessions.length > SESSION_PAGE_SIZE || get().loadingMore)) {
      generation++
      set({ sessions: get().sessions.slice(0, SESSION_PAGE_SIZE), loadingMore: false })
    }
    const current = get()
    const fresh = (at: number | null) => at !== null && opts?.maxAgeMs && Date.now() - at < opts.maxAgeMs
    if (sameScope && !current.error && fresh(current.lastFetchedAt)) return

    const readGeneration = ++generation
    const version = cacheVersion
    const scopeKey = scopeKeyFor(filter)
    const cached = firstPages.get(key)
    if (cached && fresh(cached.at) && (!sameScope || cached.at > (current.lastFetchedAt ?? 0))) {
      const { sessions, total, counts, revision } = cached.page
      set({ ...emptyScope, scopeKey, lastFilter: filter, sessions, total, counts, revision, lastFetchedAt: cached.at })
      return
    }

    const keepRows = sameScope && current.counts !== null
    set({ ...(!sameScope ? emptyScope : {}), scopeKey, lastFilter: filter,
      loading: !keepRows || !opts?.silent, loadingMore: false, error: null })
    try {
      const visibleLimit = current.sessions.length + (current.loadingMore ? SESSION_PAGE_SIZE : 0)
      const limit = keepRows ? Math.max(SESSION_PAGE_SIZE, visibleLimit) : SESSION_PAGE_SIZE
      const page = await readPage({ filter, limit }, Boolean(opts?.maxAgeMs))
      if (readGeneration !== generation) return
      const sessions = reconcileSessions(keepRows ? current.sessions : [], page.sessions)
      const at = version === cacheVersion ? Date.now() : null
      if (at !== null) {
        if (page.revision !== current.revision) firstPages.clear()
        rememberFirstPage(key, { ...page, sessions }, at)
      }
      set({ sessions, total: page.total, counts: page.counts, revision: page.revision, lastFetchedAt: at, loading: false })
    } catch (error) {
      if (readGeneration !== generation) return
      firstPages.delete(key)
      set({ loading: false, error: error instanceof Error ? error.message : String(error) })
    }
  },

  fetchNextPage: async () => {
    const current = get()
    if (!current.lastFilter || current.loading || current.loadingMore || current.sessions.length >= current.total) return
    const readGeneration = ++generation
    set({ loadingMore: true, error: null })
    try {
      const page = await readPage({ filter: current.lastFilter, offset: current.sessions.length,
        limit: SESSION_PAGE_SIZE, revision: current.revision }, true)
      if (readGeneration !== generation) return
      if (page.revision !== current.revision) firstPages.clear()
      const sessions = page.offset ? current.sessions.concat(page.sessions) : reconcileSessions(current.sessions, page.sessions)
      set({ sessions, total: page.total, counts: page.counts, revision: page.revision, loadingMore: false })
    } catch (error) {
      if (readGeneration === generation) set({ loadingMore: false, error: error instanceof Error ? error.message : String(error) })
    }
  },

  fetchSessionDetail: async (sessionId) => {
    try {
      const detail = await window.electron.session.get(sessionId)
      if (detail) set({ selectedSession: detail })
    } catch (err) {
      set({ error: (err as Error).message })
    }
  },

  continueSession: async (sessionId, engine, mode) => {
    try {
      // External rows carry no workspace; the new terminal must show in the
      // workspace the user is looking at, so pass the active one as fallback.
      const result = await continueDesktopSession({
        sessionId,
        engine,
        mode,
        workspaceId: activeWorkspaceId() ?? undefined,
      })
      await get().fetchSessions(get().lastFilter ?? {}, { silent: true })
      return result
    } catch (err) {
      // Continuation failures belong to the confirmation dialog, not list pagination.
      return { error: err instanceof Error ? err.message : String(err) }
    }
  },

  clearWorkspaceScope: () => {
    generation++
    pendingLists.clear()
    firstPages.clear()
    set(emptyScope)
  },

  setSelected: (session) => set({ selectedSession: session }),

  subscribeToEvents: () => {
    // Bulk hook/scan traffic emits session:event per mutation. Without
    // coalescing, each event refetched the whole card list with a loading
    // banner, which read as constant flicker. One trailing refresh per burst
    // keeps cards live without the strobe, mirroring the timeline tick.
    // See .agents/notes/sessions/records/session-flicker-storm.md
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = window.electron.session.onEvent(() => {
      cacheVersion++
      firstPages.clear()
      pendingLists.clear()
      if (get().lastFetchedAt !== null) set({ lastFetchedAt: null })
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        const filter = get().lastFilter
        if (!filter && !activeWorkspaceId()) {
          get().clearWorkspaceScope()
          return
        }
        void get().fetchSessions(filter ?? {}, { silent: true })
      }, 500)
    })
    return () => {
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  },
}))
