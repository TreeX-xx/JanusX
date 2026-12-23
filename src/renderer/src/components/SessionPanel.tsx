import { Button, ScrollArea } from '@janusx/ui'
import { Search, X } from 'lucide-react'
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SupportedLanguage } from '@/i18n/config'
import { useI18n } from '@/i18n/useI18n'
import { EXTERNAL_SESSION_SYNC_MS, startExternalSessionSync } from '@/lib/external-session-sync'
import { sessionEnginePreset } from '@/lib/session-engine-preset'
import { sessionRecentKey, useRecentSessions } from '@/stores/recent-sessions'
import { useSessionStore, type AgentSessionSummary } from '@/stores/session'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { HistorySourcesButton } from './HistorySourcesButton'
import { RecentSessionReader } from './RecentSessionReader'
import { SessionSnippet } from './SessionExcerpt'
import { SessionEmptyState, SessionListSkeleton } from './SessionHistoryState'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import styles from './SessionPanel.module.css'

const SCOPE_KEYS = {
  all: 'agentSession.scopeAll',
  project: 'agentSession.currentProject',
  archived: 'agentSession.scopeArchived',
} as const
type Scope = keyof typeof SCOPE_KEYS
const SPLIT_WIDTH = 760
const LOAD_THRESHOLD = 120

// Compare local calendar dates, including days on either side of a DST change.
function dayNumber(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

function groupFor(timestamp: string, today: number) {
  const age = today - dayNumber(new Date(timestamp))
  if (age <= 0) return 'agentSession.today'
  if (age === 1) return 'agentSession.yesterday'
  if (age < 7) return 'agentSession.pastWeek'
  return 'agentSession.earlier'
}

const shortDates = {
  'zh-CN': new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }),
  en: new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }),
}

function formatDate(iso: string, t: (k: string, opt?: Record<string, unknown>) => string, language: SupportedLanguage): string {
  const d = new Date(iso)
  const now = new Date()
  const diffMin = Math.floor((now.getTime() - d.getTime()) / 60000)
  if (diffMin < 1) return t('terminal:time.justNow')
  if (diffMin < 60) return t('terminal:time.minutesAgo', { count: diffMin })
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return t('terminal:time.hoursAgo', { count: diffHour })
  return Number.isFinite(d.getTime()) ? shortDates[language].format(d) : ''
}

// One selection owns the reader. See weave:sessions-records-history
// and weave:sessions-records.
export function SessionPanel({ active = true, initialScope = 'project' }: {
  active?: boolean
  initialScope?: 'project' | 'all'
}) {
  const { t } = useI18n('terminal')
  const sessions = useSessionStore((s) => s.sessions)
  const loading = useSessionStore((s) => s.loading)
  const loadingMore = useSessionStore(s => s.loadingMore)
  const total = useSessionStore(s => s.total)
  const counts = useSessionStore(s => s.counts)
  const lastFilter = useSessionStore(s => s.lastFilter)
  const fetchNextPage = useSessionStore(s => s.fetchNextPage)
  const error = useSessionStore((s) => s.error)
  const scopeKey = useSessionStore((s) => s.scopeKey)
  const fetchSessions = useSessionStore((s) => s.fetchSessions)
  const subscribeToEvents = useSessionStore((s) => s.subscribeToEvents)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId)
  const worktree = useWorktreeStore(s => activeWorkspaceId ? s.activePaths[activeWorkspaceId] : null)
  const scopePath = worktree ?? activeWorkspace?.path
  const [chosenScope, setScope] = useState<Scope>(initialScope)
  const scope = chosenScope === 'project' && !scopePath && !activeWorkspaceId ? 'all' : chosenScope
  const expectedScopeKey = scope !== 'project' ? scope : scopePath ? `cwd:${scopePath}` : `ws:${activeWorkspaceId}`
  const [sourceError, setSourceError] = useState('')
  const [sourcesChecked, setSourcesChecked] = useState(false)
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const filter = useMemo(() => ({
    ...(scope === 'all' ? {} : scope === 'archived' ? { archivedOnly: true }
      : scopePath ? { cwd: scopePath } : { workspaceId: activeWorkspaceId ?? undefined }),
    ...(search ? { search } : {}),
  }), [scope, scopePath, activeWorkspaceId, search])
  const panelRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [wide, setWide] = useState(false)
  const [opened, setOpened] = useState(false)
  const [hideList, setHideList] = useState(false)
  const selection = useWorktreeStore(s => s.uiByPath[expectedScopeKey]?.selectedSessionId)
  const [searchSelection, setSearchSelection] = useState<string>()
  const current = scopeKey === expectedScopeKey && (lastFilter?.search ?? '') === search
  const checkingSources = !sourcesChecked && counts?.all === 0 && counts.archived === 0 && !error
  const pending = !current || loading || checkingSources
  const visible = pending ? [] : sessions
  const selected = visible.find(item => item.id === (search ? searchSelection : selection)) ?? visible[0]
  const showReader = !!selected && (wide || opened)
  const single = !wide || hideList
  const today = dayNumber(new Date())

  useLayoutEffect(() => {
    const panel = panelRef.current!
    const resize = () => {
      if (panel.clientWidth) setWide(panel.clientWidth >= SPLIT_WIDTH)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])

  const select = useCallback((item: AgentSessionSummary) => {
    if (search) setSearchSelection(item.id)
    else useWorktreeStore.getState().setUiForPath(expectedScopeKey, { selectedSessionId: item.id })
    if (!item.archived) useRecentSessions.getState().visit(sessionRecentKey(item.id), true)
    setOpened(true)
  }, [expectedScopeKey, search])

  const focusSelection = useCallback(() => {
    const button = listRef.current?.querySelector<HTMLButtonElement>('[aria-current]')
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'nearest' })
  }, [])
  const backToList = useCallback(() => {
    setHideList(false)
    setOpened(false)
    requestAnimationFrame(focusSelection)
  }, [focusSelection])

  // The window back button and the history entry both return to the list first.
  const listHidden = showReader && single
  useLayoutEffect(() => {
    if (!active || !listHidden) return
    useWorkbenchNavigation.setState({ returnToSessionList: backToList })
    return () => useWorkbenchNavigation.setState({ returnToSessionList: null })
  }, [active, listHidden, backToList])

  useLayoutEffect(() => {
    setOpened(false)
    setHideList(false)
    setSearchSelection(undefined)
    if (listRef.current) listRef.current.scrollTop = 0
  }, [expectedScopeKey, search])

  // A restored result can be below the fold after clearing a search.
  const selectedId = selected?.id
  useLayoutEffect(() => {
    if (selectedId && !listHidden) listRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [selectedId, listHidden])

  // Keep the first visible selection stable when a background update reorders the list.
  useLayoutEffect(() => {
    if (!selected || !wide || search || selection === selected.id) return
    useWorktreeStore.getState().setUiForPath(expectedScopeKey, { selectedSessionId: selected.id })
  }, [expectedScopeKey, selected, selection, wide, search])

  // Read a fresh or cached first page before paint when the selected scope changes.
  // See weave:sessions-records-history
  useLayoutEffect(() => {
    if (!active) return
    void fetchSessions(filter, { silent: true, maxAgeMs: EXTERNAL_SESSION_SYNC_MS, firstPage: true })
    const timer = setTimeout(() => {
      void fetchSessions(filter, { silent: true, maxAgeMs: EXTERNAL_SESSION_SYNC_MS })
    }, EXTERNAL_SESSION_SYNC_MS)
    return () => clearTimeout(timer)
  }, [active, fetchSessions, filter])

  const activeRef = useRef(active)
  useEffect(() => { activeRef.current = active }, [active])
  useEffect(() => {
    let mounted = true
    let first = true
    const stop = startExternalSessionSync(async () => {
      try {
        const scan = await window.electron.session.scanExternal()
        if (!mounted) return
        setSourceError(scan.remote?.errors.join('\n') ?? '')
        const store = useSessionStore.getState()
        if (first && activeRef.current && store.lastFilter && store.counts?.all === 0 && !store.counts.archived
          && (scan.imported || scan.updated || scan.remote?.imported)) {
          await store.fetchSessions(store.lastFilter, { silent: true })
        }
      } catch (error) {
        if (mounted) setSourceError(String(error))
      } finally {
        if (mounted && first) setSourcesChecked(true)
        first = false
      }
    }, { isActive: () => activeRef.current })
    return () => { mounted = false; stop() }
  }, [])

  useEffect(() => active ? subscribeToEvents() : undefined, [active, subscribeToEvents])

  const clearSearch = () => { setQuery(''); searchRef.current?.focus() }
  const emptyState = !visible.length && !error && !sourceError &&
    <SessionEmptyState search={Boolean(search)} archived={scope === 'archived'} counts={counts}
      onClear={clearSearch} onBrowse={archived => setScope(archived ? 'archived' : 'all')} />
  return (
    <div className={styles.browser} ref={panelRef} data-single={single || undefined}
      data-workspace-transition={pending ? 'waiting' : 'idle'} aria-busy={pending}>
      <div className={styles.sidebar} hidden={listHidden}>
        <div className={styles.toolbar}>
          <div className={styles.listHeading}>
            <h1>{t('common:navigation.history')}</h1>
            {current && !pending && <span>{total}</span>}
            <HistorySourcesButton compact />
          </div>
          <div className={styles.searchField}>
            <Search size={14} aria-hidden="true" />
            <input ref={searchRef} value={query} onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape') clearSearch()
                if (event.key === 'ArrowDown' || event.key === 'Enter') {
                  event.preventDefault()
                  if (event.key === 'Enter' && selected) select(selected)
                  focusSelection()
                }
              }}
              placeholder={t('agentSession.searchPlaceholder')} aria-label={t('agentSession.searchPlaceholder')} />
            {query && visible.length > 0 && <Button type="button" variant="plain" onClick={clearSearch} aria-label={t('agentSession.clearSearch')}>
              <X size={13} aria-hidden="true" />
            </Button>}
          </div>
          <div className={styles.scopes}>
            {(Object.keys(SCOPE_KEYS) as Scope[]).map(key => (
              <ThemedTooltip key={key} label={key === 'project' ? scopePath : undefined}>
                <Button variant="plain" type="button" aria-current={scope === key ? 'page' : undefined}
                  disabled={key === 'project' && !scopePath && !activeWorkspaceId}
                  onClick={() => setScope(key)}>
                  {t(SCOPE_KEYS[key])}
                </Button>
              </ThemedTooltip>
            ))}
          </div>
        </div>
        <ScrollArea ref={listRef} className={styles.sessionList} data-refresh-content={active ? 'ready' : 'inactive'}
          onKeyDown={event => {
            if (!selected || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const focused = (event.target as HTMLElement).closest<HTMLElement>('[data-session-id]')
            if (!focused) return
            const index = visible.findIndex(item => item.id === focused.dataset.sessionId)
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
              : index + (event.key === 'ArrowDown' ? 1 : -1)
            if (!visible[next]) return
            const button = listRef.current?.querySelectorAll<HTMLButtonElement>('[data-session-id]')[next]
            button?.focus()
            if (wide) select(visible[next])
          }}
          onScroll={event => {
            const list = event.currentTarget
            if (active && !pending && !error && list.scrollTop > 0
              && list.scrollHeight - list.scrollTop - list.clientHeight <= LOAD_THRESHOLD) void fetchNextPage()
          }}>
          {current && error && <div className={styles.listError} role="alert">{error}
            <Button variant="plain" onClick={() => void fetchSessions(filter)}>{t('common:action.retry')}</Button>
          </div>}
          {sourceError && <div role="alert" className={styles.listError}>{sourceError}</div>}
          {pending ? <SessionListSkeleton /> : !wide && emptyState}
          {visible.map((session, index) => {
            const group = groupFor(session.updatedAt, today)
            return <Fragment key={session.id}>
              {(!index || group !== groupFor(visible[index - 1].updatedAt, today)) && <h2 className={styles.group}>{t(group)}</h2>}
              <SessionRow session={session} selected={session === selected} onSelect={select} />
            </Fragment>
          })}
          {visible.length > 0 && visible.length < total &&
            <Button variant="plain" type="button" className={styles.moreSessions} disabled={loadingMore} onClick={() => void fetchNextPage()}>
              {t(loadingMore ? 'agentSession.loading' : 'agentSession.loadMore')}
            </Button>}
        </ScrollArea>
      </div>
      {showReader && <RecentSessionReader key={selected.id} destination={{ session: selected, lastTurnOnly: false }}
        history={{ single, backToList, hideList: () => setHideList(true) }} />}
      {!selected && wide && <div className={styles.placeholder}>
        {pending ? <div aria-hidden="true"><SessionListSkeleton compact /></div> : emptyState}
      </div>}
    </div>
  )
}

function statusLabel(status: AgentSessionSummary['status'], t: (k: string) => string): string {
  if (status === 'active') return t('terminal:agentSession.statusActive')
  if (status === 'done') return t('terminal:agentSession.statusDone')
  if (status === 'failed') return t('terminal:agentSession.statusFailed')
  return t('terminal:agentSession.statusInterrupted')
}

const SessionRow = memo(function SessionRow({ session, selected, onSelect }: {
  session: AgentSessionSummary
  selected: boolean
  onSelect: (session: AgentSessionSummary) => void
}) {
  const { t, currentLanguage } = useI18n('terminal')
  const preset = sessionEnginePreset(session.engine)
  const engine = preset === 'shell' ? session.engine : getTerminalPresetMeta(preset).label
  const title = session.title || engine
  const preview = session.conversationPreview
  const status = session.archived ? t('agentSession.archived') : statusLabel(session.status, t)
  const turns = t('agentSession.turns', { count: session.turnCount })
  return (
    <ThemedTooltip label={title}>
      <Button variant="plain" type="button" className={styles.row} data-session-id={session.id}
        aria-current={selected || undefined} tabIndex={selected ? 0 : -1}
        aria-label={title} aria-description={[engine, status, turns, preview, session.cwd].filter(Boolean).join(' · ')}
        onClick={() => onSelect(session)}>
        <TerminalPresetIcon preset={preset} style={{ width: 15, height: 15 }} />
        <span className={styles.rowTitle}>{title}</span>
        <time dateTime={session.updatedAt}>{formatDate(session.updatedAt, t, currentLanguage)}</time>
        <span className={styles.preview}>
          {session.identityConflict && <span>{t('agentSession.identityConflict')} · </span>}
          {session.status !== 'done' && !session.archived && <span>{status} · </span>}
          {preview ? <SessionSnippet text={preview} /> : [turns, session.branch || session.cwd].filter(Boolean).join(' · ')}
        </span>
      </Button>
    </ThemedTooltip>
  )
})
