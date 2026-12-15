import { Button, ScrollArea } from '@janusx/ui'
import { SessionSnippet } from './SessionExcerpt'
import { HistorySourcesButton } from './HistorySourcesButton'
import { SessionContinueDialog } from './SessionContinueDialog'
import { SessionCopyButton } from './SessionCopyButton'
import { memo, useState, useEffect, useLayoutEffect, useCallback, useId, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, ChevronDown, Search } from 'lucide-react'
import { useSessionStore, type AgentSessionDetail, type AgentSessionSummary } from '@/stores/session'
import { useWorkspaceStore } from '@/stores/workspace'
import { EMPTY_WORKTREE_LIST, useWorktreeStore } from '@/stores/worktree'
import { useI18n } from '@/i18n/useI18n'
import type { SupportedLanguage } from '@/i18n/config'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import { buildProviderResumeCommand, canOfferSessionResume } from '../../../shared/ipc/session'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { sessionEnginePreset } from '@/lib/session-engine-preset'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { openWorkspaceSession } from '@/lib/select-workspace-terminal'
import { mergeTranscriptTurns } from '@/lib/session-turn-merge'
import { EXTERNAL_SESSION_SYNC_MS, startExternalSessionSync } from '@/lib/external-session-sync'
import styles from './SessionPanel.module.css'
import { SessionEmptyState, SessionListSkeleton, SessionTurnsEmpty } from './SessionHistoryState'

type Scope = 'workspace' | 'project' | 'all' | 'archived'

/** Prompts above this budget get the expand-to-full affordance. */
const PROMPT_CLAMP_CHARS = 160
const CARD_LOAD_THRESHOLD_PX = 120

const SCOPE_KEYS = {
  workspace: 'terminal:agentSession.scopeWorkspace',
  project: 'terminal:agentSession.scopeProject',
  all: 'terminal:agentSession.scopeAll',
  archived: 'terminal:agentSession.scopeArchived',
} as const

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

// Note: transcript-only session reading and native continuation — see
// .agents/notes/sessions/records/module.md

/** Provider resume command; null when the record has no native identity. */
function buildResumeCommand(session: AgentSessionSummary): string | null {
  return buildProviderResumeCommand(session.engine, session.providerSessionId, session.transcriptPath)
}

export function SessionPanel({ active = true, initialScope = 'workspace', onOpenTerminal }: {
  active?: boolean
  initialScope?: 'workspace' | 'all'
  onOpenTerminal?: (terminalId: string) => void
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
  const clearWorkspaceScope = useSessionStore((s) => s.clearWorkspaceScope)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId)
  // AC-10: card scope follows the active worktree path, not the workspace root.
  const worktrees = useWorktreeStore((s) => (activeWorkspaceId ? (s.worktreesByWorkspace[activeWorkspaceId] ?? EMPTY_WORKTREE_LIST) : EMPTY_WORKTREE_LIST))
  const activeWorktreePath = useWorktreeStore((s) => (activeWorkspaceId ? (s.activePaths[activeWorkspaceId] ?? null) : null))
  const scopePath = activeWorktreePath ?? activeWorkspace?.path ?? null
  const activeWorktree = worktrees.find((w) => w.path === scopePath) ?? null
  const setUiForPath = useWorktreeStore((s) => s.setUiForPath)
  // Single card expansion subscribes to uiByPath so toggles re-render.
  const pathExpandedId = useWorktreeStore((s) =>
    scopePath ? (s.uiByPath[scopePath]?.expandedSessionId ?? null) : null,
  )
  const [globalExpandedId, setGlobalExpandedId] = useState<string | null>(null)
  const expandedId = scopePath ? pathExpandedId : globalExpandedId
  const [scope, setScope] = useState<Scope>(initialScope)
  const expectedScopeKey = scope === 'all' || scope === 'archived' ? scope
    : scopePath ? `cwd:${scopePath}` : activeWorkspaceId ? `ws:${activeWorkspaceId}` : null
  const [continueTarget, setContinueTarget] = useState<AgentSessionSummary | null>(null)
  const [sourceError, setSourceError] = useState('')
  const [sourcesChecked, setSourcesChecked] = useState(false)
  // Hooks can bind identity after the dialog opens. Explain the live record,
  // rather than keeping a stale no-id snapshot while main will resume it.
  const continueSource = continueTarget
    ? sessions.find((session) => session.id === continueTarget.id) ?? continueTarget : null
  const pendingButton = useRef<HTMLButtonElement | null>(null)
  const reader = useWorkbenchNavigation(state => state.sessionReader)

  const handleReadDetail = useCallback(async (session: AgentSessionSummary, button: HTMLButtonElement, preview?: Promise<AgentSessionDetail | null>) => {
    const navigation = useWorkbenchNavigation.getState()
    const candidates = () => {
      const current = useWorkspaceStore.getState()
      return current.activeWorkspaceId === session.workspaceId ? current.terminals : current.terminalSnapshots[session.workspaceId]?.terminals ?? []
    }
    pendingButton.current = button
    const terminals = candidates()
    if (!session.archived && terminals.length) {
      const result = await window.electron.session.recent({
        workspaceIds: [session.workspaceId], terminalIds: terminals.map(item => item.id),
        historicalTerminalIds: [], sessionIds: [], hiddenSessionIds: [],
      }).catch(() => null)
      if (!button.isConnected || pendingButton.current !== button || navigation !== useWorkbenchNavigation.getState()) return
      const matches = candidates().filter(item => result?.bindings[item.id] === session.id)
      const terminal = matches.find(item => item.id === useWorkspaceStore.getState().activeTerminalId) ?? matches.at(-1)
      openWorkspaceSession(session, terminal, preview)
      return
    }
    openWorkspaceSession(session, undefined, preview)
  }, [])
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const filter = useMemo(() => ({
    ...(scope === 'all' ? {} : scope === 'archived' ? { archivedOnly: true }
      : scopePath ? { cwd: scopePath } : { workspaceId: activeWorkspaceId ?? undefined }),
    ...(search ? { search } : {}),
  }), [scope, scopePath, activeWorkspaceId, search])
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const readingId = useRef<string | null>(null)
  // The list can be filtered or refreshed while the reader is open.
  useLayoutEffect(() => {
    const previous = readingId.current
    readingId.current = reader?.session.id ?? null
    if (reader) {
      listRef.current?.querySelector('[data-reading] button[aria-current]')?.scrollIntoView({ block: 'nearest' })
    } else if (previous) {
      const target = listRef.current?.querySelector<HTMLButtonElement>(
        `[data-session-id="${CSS.escape(previous)}"] .${styles.readAction}`
      ) ?? searchRef.current
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    }
  }, [reader])
  const current = scopeKey === expectedScopeKey && (lastFilter?.search ?? '') === search
  const checkingSources = !sourcesChecked && counts?.all === 0 && counts.archived === 0 && !error
  const pending = expectedScopeKey !== null && (!current || loading || checkingSources)
  const visible = current && expectedScopeKey !== null ? sessions : []

  // Note: open-card live refresh follows the same session:event — debounced
  // so session update bursts reload the timeline once — see
  // .agents/notes/sessions/records/session-timeline-v5.md
  const [timelineTick, setTimelineTick] = useState(0)

  // Read a fresh or cached first page before paint when the selected scope changes.
  // See .agents/notes/sessions/records/session-open-stall.md
  useLayoutEffect(() => {
    if (!active) return
    setContinueTarget(null)
    if (listRef.current) listRef.current.scrollTop = 0
    if (expectedScopeKey === null) { clearWorkspaceScope(); return }
    void fetchSessions(filter, { silent: true, maxAgeMs: EXTERNAL_SESSION_SYNC_MS, firstPage: true })
    const timer = setTimeout(() => {
      void fetchSessions(filter, { silent: true, maxAgeMs: EXTERNAL_SESSION_SYNC_MS })
    }, EXTERNAL_SESSION_SYNC_MS)
    return () => clearTimeout(timer)
  }, [active, fetchSessions, clearWorkspaceScope, expectedScopeKey, filter])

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

  const handleToggle = useCallback((sessionId: string) => {
    if (!scopePath) {
      setGlobalExpandedId(id => id === sessionId ? null : sessionId)
      return
    }
    const current = useWorktreeStore.getState().uiByPath[scopePath]?.expandedSessionId ?? null
    setUiForPath(scopePath, { expandedSessionId: current === sessionId ? null : sessionId })
  }, [scopePath, setUiForPath])

  useEffect(() => active ? subscribeToEvents() : undefined, [active, subscribeToEvents])

  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = window.electron.session.onEvent(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => setTimelineTick((tick) => tick + 1), 600)
    })
    return () => {
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  }, [active])

  return (
    <div className={`flex flex-col h-full overflow-hidden ${styles.panelGround}`}
      onKeyDown={event => {
        if (reader && event.key === 'Escape' && !event.defaultPrevented && !continueSource && !event.nativeEvent.isComposing) {
          event.preventDefault()
          useWorkbenchNavigation.getState().closeSessionReader()
        }
      }}>
      <div className={styles.toolbar}>
        <div className={styles.searchRow}>
          <div className={styles.searchField}>
            <Search size={14} aria-hidden="true" />
            <input
              ref={searchRef}
              className={styles.searchInput}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('terminal:agentSession.searchPlaceholder')}
              aria-label={t('terminal:agentSession.searchPlaceholder')}
            />
          </div>
          <HistorySourcesButton compact />
        </div>
        <div className={styles.scopeFilters}>
          {(Object.keys(SCOPE_KEYS) as Scope[]).map((key) => (
            <button
              key={key}
              className={styles.scopeTab}
              aria-current={scope === key ? 'page' : undefined}
              onClick={() => setScope(key)}
            >
              {t(SCOPE_KEYS[key])}
            </button>
          ))}
          {scope !== 'all' && activeWorktree && (
            <ThemedTooltip label={activeWorktree.path}>
            <span className={styles.scopeContext}>
              {activeWorktree.branch ?? activeWorktree.path}
            </span>
            </ThemedTooltip>
          )}
        </div>
      </div>

      <div className={styles.historyBody} data-workspace-transition={pending ? 'waiting' : 'idle'} aria-busy={pending}>
        <ScrollArea ref={listRef} className={styles.sessionList} data-refresh-content={active ? 'ready' : 'inactive'}
          onScroll={event => {
            const list = event.currentTarget
            if (active && !pending && !error && list.scrollTop > 0
              && list.scrollHeight - list.scrollTop - list.clientHeight <= CARD_LOAD_THRESHOLD_PX) void fetchNextPage()
          }}>
          {current && error && !continueSource && <div className={styles.listError} role="alert">{error}
            <Button variant="plain" className={styles.sessionAction} onClick={() => void fetchSessions(filter)}>{t('common:action.retry')}</Button>
          </div>}
          {sourceError && <div role="alert" className={styles.listError}>{sourceError}</div>}
          {pending ? <SessionListSkeleton /> : !visible.length && !error && !sourceError
            ? <SessionEmptyState search={Boolean(search)} archived={scope === 'archived'} counts={counts}
                onClear={() => { setQuery(''); searchRef.current?.focus() }}
                onBrowse={archived => setScope(archived ? 'archived' : 'all')} />
            : null}
          {!pending && visible.map((session) => (
            <SessionCard
              key={session.id}
              session={session}
              reading={reader?.session.id === session.id && !reader.lastTurnOnly}
              expanded={expandedId === session.id}
              timelineTick={expandedId === session.id ? timelineTick : 0}
              onToggle={handleToggle}
              onContinue={setContinueTarget}
              onDetail={handleReadDetail}
              onOpenTerminal={onOpenTerminal}
            />
          ))}
          {!pending && visible.length > 0 && visible.length < total &&
            <Button variant="plain" type="button" className={styles.moreSessions} disabled={loadingMore} onClick={() => void fetchNextPage()}>
              {t(loadingMore ? 'agentSession.loading' : 'agentSession.loadMore')}
            </Button>}
        </ScrollArea>
      </div>

      {continueSource && createPortal(
        <SessionContinueDialog key={continueSource.id} session={continueSource}
          onClose={() => setContinueTarget(null)} onOpenTerminal={onOpenTerminal} />,
        document.body,
      )}
    </div>
  )
}

function statusLabel(status: AgentSessionSummary['status'], t: (k: string) => string): string {
  if (status === 'active') return t('terminal:agentSession.statusActive')
  if (status === 'done') return t('terminal:agentSession.statusDone')
  if (status === 'failed') return t('terminal:agentSession.statusFailed')
  return t('terminal:agentSession.statusInterrupted')
}

function turnKindLabel(kind: string, t: (k: string) => string): string {
  if (kind === 'done') return t('terminal:agentSession.statusDone')
  if (kind === 'failed') return t('terminal:agentSession.statusFailed')
  return t('terminal:agentSession.statusInterrupted')
}

function baseNameOf(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).at(-1) ?? path
}

const SessionCard = memo(function SessionCard({
  session,
  reading,
  expanded,
  timelineTick,
  onToggle,
  onContinue,
  onOpenTerminal,
  onDetail,
}: {
  session: AgentSessionSummary
  reading: boolean
  expanded: boolean
  timelineTick: number
  onToggle: (sessionId: string) => void
  onOpenTerminal?: (terminalId: string) => void
  onContinue: (session: AgentSessionSummary) => void
  onDetail: (session: AgentSessionSummary, button: HTMLButtonElement, preview?: Promise<AgentSessionDetail | null>) => void
}) {
  const { t, currentLanguage } = useI18n('terminal')
  const [detail, setDetail] = useState<AgentSessionDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(true)
  const bodyId = useId()
  const [resuming, setResuming] = useState(false)
  const [resending, setResending] = useState(false)
  // L2 first-prompt display cap (AC-10): clamped until the reader asks for full text.
  const [promptFull, setPromptFull] = useState(false)
  const runContinue = useSessionStore((s) => s.continueSession)
  // Do not build every collapsed card's controls and prompt sheets at startup.
  // Retain a visited body so closing and reversing still animate continuously.
  const [visited, setVisited] = useState(expanded)
  const previewRequest = useRef<{
    version: string
    promise: Promise<AgentSessionDetail | null>
  } | null>(null)
  const previewVersion = JSON.stringify([
    session.id, session.updatedAt, session.turnCount, session.status,
    session.transcriptPath, timelineTick,
  ])

  useEffect(() => {
    if (!expanded) return
    setVisited(true)
    let alive = true
    // Reuse both pending and completed reads on rapid close/reopen. A changed
    // summary or live-event tick invalidates this one-entry, per-card cache.
    if (previewRequest.current?.version !== previewVersion) {
      const request = {
        version: previewVersion,
        promise: window.electron.session.get(session.id).catch(() => null),
      }
      previewRequest.current = request
      void request.promise.then((fetched) => {
        if (!fetched && previewRequest.current === request) previewRequest.current = null
      })
    }
    setDetailLoading(true)
    void previewRequest.current.promise.then((fetched) => {
      if (!alive) return
      if (fetched) setDetail(fetched)
      setDetailLoading(false)
    })
    return () => {
      alive = false
    }
  }, [expanded, session.id, previewVersion])

  const recentTurns = useMemo(() => {
    const turns = detail?.turns ?? []
    const ledgerTime = turns.at(-1)?.endedAt ?? ''
    return detail?.transcriptPreview && (detail.transcriptUpdatedAt ?? '') >= ledgerTime
      ? mergeTranscriptTurns([], detail.transcriptPreview, {
        createdAt: detail.createdAt, updatedAt: detail.transcriptUpdatedAt ?? detail.updatedAt,
      }) : turns.slice(-2)
  }, [detail])
  const resumeCommand = useMemo(() => buildResumeCommand(session), [session])
  const iconPreset = sessionEnginePreset(session.engine)

  // Note: expand motion retains visited bodies and animates grid rows; the
  // closed body is inert — see .agents/notes/sessions/records/session-card-surface.md
  // Note: compact list identity and optional prompt preview — see
  // .agents/notes/sessions/records/session-card-surface.md

  return (
    <div
      className={styles.cardSurface}
      data-session-id={session.id}
      data-expanded={expanded}
      data-reading={reading || undefined}
    >
      <div className={styles.cardHeading}>
        <Button variant="plain" type="button" className={styles.cardHeader} aria-expanded={expanded} aria-controls={bodyId}
          aria-label={expanded ? t('agentSession.collapse') : t('agentSession.expand')}
          aria-description={session.title || session.engine}
          onClick={() => onToggle(session.id)}>
          <TerminalPresetIcon preset={iconPreset} alt={session.engine} style={{ width: 16, height: 16, flexShrink: 0 }} />
          <span className={styles.cardTitle}>{session.title || session.engine}</span>
          <ChevronDown className={styles.foldIcon} size={14} aria-hidden="true" />
        </Button>
        <Button variant="plain" type="button" className={styles.readAction} aria-current={reading || undefined}
          aria-description={session.title || session.engine}
          onClick={event => {
            if (reading) useWorkbenchNavigation.getState().closeSessionReader()
            else void onDetail(session, event.currentTarget, previewRequest.current?.version === previewVersion ? previewRequest.current.promise : undefined)
          }}>
          <BookOpen size={14} strokeWidth={1.6} aria-hidden="true" /><span>{t(reading ? 'agentSession.closeDetail' : 'agentSession.viewDetail')}</span>
        </Button>
      </div>
      {session.conversationPreview && <div className={styles.promptPreview}>
        <SessionSnippet text={session.conversationPreview} />
      </div>}
      <div className={styles.sessionMeta}>
        <span style={{ textTransform: 'capitalize' }}>{session.engine}</span>
        {session.external && <span>{t('agentSession.external')}</span>}
        {session.identityConflict && <span title={t('agentSession.identityConflictHint')}>{t('agentSession.identityConflict')}</span>}
        <span>{t('agentSession.turns', { count: session.turnCount })}</span>
        <span>{session.archived ? t('agentSession.archived') : statusLabel(session.status, t)}</span>
        <time dateTime={session.updatedAt}>{formatDate(session.updatedAt, t, currentLanguage)}</time>
      </div>

      <div id={bodyId} className={styles.expand} data-open={expanded}>
        <div className={styles.expandInner} {...(!expanded ? { inert: '' } : {})}>
          {(expanded || visited) && <div className={styles.preview}>
            <p className={styles.location} title={session.cwd}>
              …/{baseNameOf(session.cwd)}{session.branch ? ` · ${session.branch}` : ''}
            </p>
            {session.firstPrompt && (
              <div className={styles.sheet}>
                <div className={styles.sheetHeading}>
                  {t('agentSession.firstPrompt')}
                  <SessionCopyButton text={session.firstPrompt} />
                </div>
                <div className={styles.firstPrompt} data-clamp={session.firstPrompt.length > PROMPT_CLAMP_CHARS && !promptFull || undefined}>
                  {session.firstPrompt}
                </div>
                {session.firstPrompt.length > PROMPT_CLAMP_CHARS && (
                  <Button variant="plain" type="button" onClick={() => setPromptFull(open => !open)}
                    className={styles.promptToggle}>
                    {t(promptFull ? 'agentSession.collapse' : 'agentSession.expand')}
                  </Button>
                )}
              </div>
            )}
            <div className={styles.sheet}>
              <div className={styles.sheetHeading}>{t('agentSession.recentTurns')}</div>
              {!detail ? (
                <div className={styles.inlineStatus}>{detailLoading ? <SessionListSkeleton compact /> : t('agentSession.unavailable')}</div>
              ) : recentTurns.length === 0 ? (
                <SessionTurnsEmpty compact />
              ) : (
                recentTurns.map((turn, index) => (
                  <div key={turn.id} className={styles.previewTurn}>
                    <div className={styles.turnMeta}>
                      <span>{t('agentSession.turnLabel', { count: Math.max(0, session.turnCount - recentTurns.length) + index + 1 })} · {formatDate(turn.startedAt, t, currentLanguage)}</span>
                      <span data-incomplete={turn.kind !== 'done' || undefined}>{turnKindLabel(turn.kind, t)}</span>
                    </div>
                    {turn.prompt && <div className={styles.questionSnippet}>{turn.prompt}</div>}
                    {turn.excerpt && <div className={styles.answerSnippet}><SessionSnippet text={turn.excerpt} /></div>}
                  </div>
                ))
              )}
            </div>
            <div className={styles.sessionActions}>
              {session.archived && !canOfferSessionResume(session) ? null : (
                <>
                  {canOfferSessionResume(session) && (
                    resumeCommand ? (
                      <button
                        onClick={() => {
                          if (resuming) return
                          setResuming(true)
                          void runContinue(session.id, undefined, 'resume').then(result => { if ('terminalId' in result) onOpenTerminal?.(result.terminalId) }).finally(() => setResuming(false))
                        }}
                        disabled={resuming}
                        className={`${styles.sessionAction} ${styles.resumeAction}`}
                        aria-busy={resuming}
                      >
                        {t('terminal:agentSession.resume')}
                      </button>
                    ) : (
                      <ThemedTooltip label={t('terminal:agentSession.resumeUnavailable')}>
                      <button
                        disabled
                        className={`${styles.sessionAction} ${styles.resumeAction}`}
                      >
                        {t('terminal:agentSession.resume')}
                      </button>
                      </ThemedTooltip>
                    )
                  )}
                  {!session.archived && <button
                    onClick={() => onContinue(session)}
                    className={styles.sessionAction}
                  >
                    {t('terminal:agentSession.continue')}
                  </button>}
                </>
              )}
            </div>
            {detail?.pendingHandoff && (
              <div
                style={{
                  marginTop: 8, padding: '7px 9px',
                  border: '1px dashed var(--shell-border)', borderRadius: 4, lineHeight: 1.6,
                }}
              >
                <div style={{ fontSize: 10.5, color: 'var(--shell-dim)' }}>
                  {detail.pendingHandoffState === 'failed'
                    ? t('terminal:agentSession.handoffFailed')
                    : t('terminal:agentSession.handoffUnconfirmed')}
                </div>
                <button
                  onClick={() => {
                    if (resending) return
                    setResending(true)
                    void window.electron.session
                      .resendHandoff(session.id)
                      .finally(() => setResending(false))
                  }}
                  disabled={resending}
                  className="rounded cursor-pointer"
                  style={{
                    marginTop: 6, height: 22, padding: '0 12px', fontSize: 10,
                    border: '1px solid var(--control-border)', background: 'transparent',
                    color: 'var(--shell-text)', opacity: resending ? 0.6 : 1,
                  }}
                >
                  {t('terminal:agentSession.handoffResend')}
                </button>
              </div>
            )}
            <div style={{ fontSize: 10, color: 'var(--shell-dim)', marginTop: 7, lineHeight: 1.6 }}>
              {t('terminal:agentSession.detailHint', { count: session.turnCount })}
            </div>
            {session.archived && (
              <div
                style={{
                  fontSize: 10.5, color: 'var(--shell-dim)', marginTop: 8, padding: '7px 9px',
                  border: '1px dashed var(--shell-border)', borderRadius: 4, lineHeight: 1.6,
                }}
              >
                {t('terminal:agentSession.archivedHint')}
              </div>
            )}
            {session.external === true && !session.archived && (
              <div style={{ fontSize: 10, color: 'var(--shell-dim)', marginTop: 6, lineHeight: 1.6 }}>
                {t('terminal:agentSession.externalHint')}
              </div>
            )}
          </div>}
        </div>
      </div>
    </div>
  )
})
