import { Button, ScrollArea } from '@janusx/ui'
import { SessionAnswer, SessionSnippet } from './SessionExcerpt'
import { HistorySourcesButton } from './HistorySourcesButton'
import { ModalCloseButton } from './ModalCloseButton'
import { memo, useState, useEffect, useLayoutEffect, useCallback, useId, useMemo, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, ChevronDown } from 'lucide-react'
import { useSessionStore, type AgentSessionDetail, type AgentSessionSummary } from '@/stores/session'
import { useWorkspaceStore } from '@/stores/workspace'
import { EMPTY_WORKTREE_LIST, useWorktreeStore } from '@/stores/worktree'
import { useI18n } from '@/i18n/useI18n'
import type { SupportedLanguage } from '@/i18n/config'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import { buildContinueResumeArgs, buildProviderResumeCommand, canOfferSessionResume, isNativeResumeEngine, type TranscriptDetail } from '../../../shared/ipc/session'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { sessionEnginePreset } from '@/lib/session-engine-preset'
import { sessionRecentKey, useRecentSessions } from '@/stores/recent-sessions'
import { VirtualHistory, type HistoryNavigation } from './chat/VirtualHistory'
import { mergeTranscriptTurns, type DisplayTurn } from '@/lib/session-turn-merge'
import { EXTERNAL_SESSION_SYNC_MS, startExternalSessionSync } from '@/lib/external-session-sync'
import styles from './SessionPanel.module.css'
import { SessionEmptyState, SessionListSkeleton } from './SessionHistoryState'

type Scope = 'workspace' | 'project' | 'all' | 'archived'

/** L2 first-prompt cap: longer prompts clamp to this many lines until expanded. */
const PROMPT_CLAMP_LINES = 4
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

const SURFACE_INSET = 'color-mix(in srgb, var(--shell-chrome) 90%, var(--shell-text))'
const CARD_BORDER_SOFT = '1px solid var(--shell-border-soft)'

// Note: transcript-only session reading and native continuation — see
// .agents/notes/sessions/records/module.md

/** Provider resume command; null when the record has no native identity. */
function buildResumeCommand(session: AgentSessionSummary): string | null {
  return buildProviderResumeCommand(session.engine, session.providerSessionId, session.transcriptPath)
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n('terminal')
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null)
  const reset = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => clearTimeout(reset.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch {
      setResult('copyFailed')
    }
    clearTimeout(reset.current)
    reset.current = setTimeout(() => setResult(null), 1400)
  }
  return <Button size="small" variant="ghost" onClick={() => void copy()} aria-live="polite">
    {result ? t(`agentSession.${result}`) : label ?? t('agentSession.copy')}
  </Button>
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
  const continueSession = useSessionStore((s) => s.continueSession)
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
  const [detailTarget, setDetailTarget] = useState<{ session: AgentSessionSummary; preview?: Promise<AgentSessionDetail | null> } | null>(null)
  const handleReadDetail = useCallback((session: AgentSessionSummary, preview?: Promise<AgentSessionDetail | null>) => {
    if (!session.archived) useRecentSessions.getState().visit(sessionRecentKey(session.id), true)
    setDetailTarget({ session, preview })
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
    <div className={`flex flex-col h-full overflow-hidden ${styles.panelGround}`}>
      <div className={styles.toolbar}>
        <div className={styles.searchRow}>
          <input
            ref={searchRef}
            className={styles.searchInput}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('terminal:agentSession.searchPlaceholder')}
            aria-label={t('terminal:agentSession.searchPlaceholder')}
          />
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

      {detailTarget && createPortal(
        <SessionDetailWindow
          key={detailTarget.session.id} session={sessions.find(session => session.id === detailTarget.session.id) ?? detailTarget.session}
          initialRead={detailTarget.preview}
          timelineTick={timelineTick}
          onClose={() => setDetailTarget(null)}
          onResume={() => {
            // Re-enter the provider's own session id in a fresh terminal;
            // failures surface on the panel error line.
            const id = detailTarget.session.id
            setDetailTarget(null)
            void continueSession(id, undefined, 'resume').then(result => { if ('terminalId' in result) onOpenTerminal?.(result.terminalId) })
          }}
          onContinue={() => {
            setDetailTarget(null)
            setContinueTarget(detailTarget.session)
          }}
        />,
        document.body,
      )}

      {continueSource && createPortal(
        <SessionContinueDialog key={continueSource.id} session={continueSource}
          onClose={() => setContinueTarget(null)} onOpenTerminal={onOpenTerminal} />,
        document.body,
      )}
    </div>
  )
}

function SessionContinueDialog({ session, onClose, onOpenTerminal }: {
  session: AgentSessionSummary
  onClose: () => void
  onOpenTerminal?: (terminalId: string) => void
}) {
  const { t } = useI18n('terminal')
  const [continuing, setContinuing] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const resumeArgs = buildContinueResumeArgs(session)
  const bodyKey = resumeArgs ? 'terminal:agentSession.continueResumeBody'
    : isNativeResumeEngine(session.engine) ? 'terminal:agentSession.continueHandoffBody' : 'terminal:agentSession.continueBody'
  async function confirm() {
    if (continuing || session.identityConflict) return
    setContinuing(true)
    setError('')
    const result = await useSessionStore.getState().continueSession(session.id, undefined, 'continue')
    if (!mounted.current) return
    setContinuing(false)
    if ('error' in result) setError(result.error)
    else { onClose(); onOpenTerminal?.(result.terminalId) }
  }

  return (
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={{ background: 'var(--modal-backdrop)', zIndex: 1000 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('terminal:agentSession.continueTitle')}
        className="overflow-hidden"
        style={{
          width: 460,
          background: 'var(--shell-chrome)',
          border: '1px solid var(--shell-border)',
          borderRadius: 8,
          boxShadow: '0 24px 60px color-mix(in srgb, var(--shadow-color) 72%, transparent)',
        }}
      >
        <SessionDialogHeader
          heading={t('terminal:agentSession.continueTitle')}
          onClose={onClose}
        />
        <div style={{ padding: 16, fontSize: 12, color: 'var(--shell-muted)', lineHeight: 1.6 }}>
          {session.identityConflict
            ? <div role="alert">{t('terminal:agentSession.continueIdentityConflict')}</div>
            : t(bodyKey)}
          {!session.identityConflict && !resumeArgs && <div
            style={{
              marginTop: 10,
              padding: '8px 10px',
              background: SURFACE_INSET,
              border: '1px solid var(--shell-border-soft)',
              borderRadius: 6,
              color: 'var(--shell-text)',
              whiteSpace: 'pre-wrap',
              maxHeight: '35vh',
              overflowY: 'auto',
              overflowWrap: 'anywhere',
            }}
          >
            &ldquo;{session.firstPrompt || session.engine}&rdquo;
          </div>}
          {error && <div role="alert" style={{ color: 'var(--shell-diff-del)' }}>{error}</div>}
        </div>
        <div
          className="flex justify-end"
          style={{ padding: '12px 16px', borderTop: '1px solid var(--shell-border-soft)', gap: 8 }}
        >
          <button
            onClick={onClose}
            className="rounded cursor-pointer"
            style={{ height: 28, padding: '0 16px', fontSize: 11, border: '1px solid var(--shell-border-soft)', background: SURFACE_INSET, color: 'var(--shell-muted)' }}
          >
            {t('common:action.cancel')}
          </button>
          <button
            onClick={() => void confirm()}
            disabled={continuing || session.identityConflict}
            className={`rounded cursor-pointer ${styles.cardAction}`}
            style={{ height: 28, padding: '0 16px', fontSize: 11, border: '1px solid var(--control-border)', background: 'transparent', color: 'var(--shell-text)' }}
          >
            {t(resumeArgs
              ? 'terminal:agentSession.continueResumeStart'
              : 'terminal:agentSession.continueStart')}
          </button>
        </div>
      </div>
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

/** In-app dialogs expose only the close operation they support. */
function SessionDialogHeader({ heading, onClose }: { heading: ReactNode; onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-3 px-3 select-none" style={{
      height: 38, background: 'var(--shell-pane-chrome)', borderBottom: '1px solid var(--shell-border-soft)',
    }}>
      <div className="min-w-0 flex-1 truncate text-xs" style={{ color: 'var(--shell-muted)' }}>{heading}</div>
      <ModalCloseButton onClose={onClose} />
    </div>
  )
}

const SessionCard = memo(function SessionCard({
  session,
  expanded,
  timelineTick,
  onToggle,
  onContinue,
  onOpenTerminal,
  onDetail,
}: {
  session: AgentSessionSummary
  expanded: boolean
  timelineTick: number
  onToggle: (sessionId: string) => void
  onOpenTerminal?: (terminalId: string) => void
  onContinue: (session: AgentSessionSummary) => void
  onDetail: (session: AgentSessionSummary, preview?: Promise<AgentSessionDetail | null>) => void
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
  // closed body is inert — see .agents/notes/workbench/session-card-surface.md
  // Note: compact list identity and optional prompt preview — see
  // .agents/notes/workbench/session-card-surface.md

  return (
    <div
      className={styles.cardSurface}
      data-session-id={session.id}
      data-expanded={expanded}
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
        <Button variant="plain" type="button" className={styles.readAction} aria-haspopup="dialog"
          aria-description={session.title || session.engine}
          onClick={() => onDetail(session, previewRequest.current?.version === previewVersion ? previewRequest.current.promise : undefined)}>
          <BookOpen size={14} strokeWidth={1.6} aria-hidden="true" /><span>{t('agentSession.viewDetail')}</span>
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
          {(expanded || visited) && <div style={{ marginTop: 10, paddingTop: 10, borderTop: CARD_BORDER_SOFT }}>
            <div style={{ fontFamily: "'SF Mono', monospace", fontSize: 10, color: 'var(--shell-muted)', lineHeight: 1.8 }}>
              <div>…/{baseNameOf(session.cwd)}{session.branch ? ` · ${session.branch}` : ''}</div>
            </div>
            {session.firstPrompt && (
              <div className={styles.sheet} style={{ marginTop: 8, padding: '9px 10px' }}>
                <div className="flex items-center" style={{ gap: 8, fontFamily: "'SF Mono', monospace", fontSize: 9.5, color: 'var(--shell-dim)', marginBottom: 6 }}>
                  <span>{t('terminal:agentSession.firstPrompt')}</span>
                  <span style={{ marginLeft: 'auto' }}>
                    <CopyButton text={session.firstPrompt} />
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 12,
                    lineHeight: 1.6,
                    color: 'var(--shell-text)',
                    wordBreak: 'break-all',
                    whiteSpace: 'pre-wrap',
                    ...(session.firstPrompt.length > PROMPT_CLAMP_CHARS && !promptFull
                      ? { display: '-webkit-box', WebkitLineClamp: PROMPT_CLAMP_LINES, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' }
                      : {}),
                  }}
                >
                  {session.firstPrompt}
                </div>
                {session.firstPrompt.length > PROMPT_CLAMP_CHARS && (
                  <button
                    type="button"
                    onClick={() => setPromptFull((open) => !open)}
                    className={styles.cardAction}
                    style={{
                      marginTop: 4,
                      padding: 0,
                      border: 0,
                      background: 'transparent',
                      color: 'var(--shell-text)',
                      fontSize: 10,
                      fontFamily: "'SF Mono', monospace",
                      cursor: 'pointer',
                    }}
                  >
                    {promptFull ? t('terminal:agentSession.collapse') : t('terminal:agentSession.expand')}
                  </button>
                )}
              </div>
            )}
            <div className={styles.sheet} style={{ marginTop: 8, display: 'flex', flexDirection: 'column', padding: '2px 10px' }}>
              <div style={{ fontFamily: "'SF Mono', monospace", fontSize: 9.5, color: 'var(--shell-dim)', padding: '8px 0 0' }}>
                {t('terminal:agentSession.recentTurns')}
              </div>
              {!detail ? (
                <div className={styles.inlineStatus}>{detailLoading ? <SessionListSkeleton compact /> : t('agentSession.unavailable')}</div>
              ) : recentTurns.length === 0 ? (
                <p className={styles.inlineStatus}>{t('agentSession.noTurns')}</p>
              ) : (
                recentTurns.map((turn, index) => {
                  const question = turn.prompt
                  return (
                    <div key={turn.id} style={{ padding: '8px 0', borderTop: '1px solid var(--shell-border-soft)' }}>
                      <div className="flex items-center" style={{ gap: 6, fontFamily: "'SF Mono', monospace", fontSize: 9.5, color: 'var(--shell-dim)', marginBottom: 4 }}>
                        <span>{t('agentSession.turnLabel', { count: Math.max(0, session.turnCount - recentTurns.length) + index + 1 })} · {formatDate(turn.startedAt, t, currentLanguage)}</span>
                        <span style={{ color: turn.kind === 'done' ? 'var(--shell-muted)' : 'var(--shell-diff-del)', border: '1px solid var(--shell-border)', borderRadius: 3, padding: '0 5px' }}>
                          {turnKindLabel(turn.kind, t)}
                        </span>
                      </div>
                      {question && (
                        <div style={{ fontSize: 11.5, lineHeight: 1.6, color: 'var(--shell-text)', wordBreak: 'break-all', whiteSpace: 'pre-wrap', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {question}
                        </div>
                      )}
                      {turn.excerpt && (
                        <div className={styles.answerSnippet}>
                          <SessionSnippet text={turn.excerpt} />
                        </div>
                      )}
                    </div>
                  )
                })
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

function SessionDetailWindow({ session, initialRead, timelineTick, onClose, onResume, onContinue }: {
  session: AgentSessionSummary
  initialRead?: Promise<AgentSessionDetail | null>
  timelineTick: number
  onClose: () => void
  onResume: () => void
  onContinue: () => void
}) {
  const { t, currentLanguage } = useI18n('terminal')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const turnsPane = useRef<HTMLDivElement>(null)
  const navPane = useRef<HTMLElement>(null)
  const navigation = useRef<HistoryNavigation>(null)
  const following = useRef(false)
  const initialTick = useRef(timelineTick)
  const [attempt, setAttempt] = useState(0)
  const [detail, setDetail] = useState<AgentSessionDetail | null>(null)
  const [transcript, setTranscript] = useState<TranscriptDetail | null>(null)
  const [reading, setReading] = useState(true)
  const [error, setError] = useState('')
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null)
  const resumeCommand = buildResumeCommand(session)

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    let current = true
    setReading(true)
    setError('')
    const ledger = initialRead && timelineTick === initialTick.current && !attempt ? initialRead : window.electron.session.get(session.id)
    // Either source can paint the conversation while the other is still reading.
    void Promise.allSettled([
      ledger.then(value => { if (current && value) setDetail(value) }),
      window.electron.session.getTranscript(session.id).then(value => { if (current) setTranscript(value) }),
    ]).then(results => {
      if (!current) return
      const failure = results.find(result => result.status === 'rejected')
      if (failure?.status === 'rejected') setError(failure.reason instanceof Error ? failure.reason.message : String(failure.reason))
      setReading(false)
    })
    return () => { current = false }
  }, [session.id, initialRead, timelineTick, attempt])

  const turns = useMemo(() => {
    const base = detail?.turns ?? []
    const cached = (detail?.transcriptUpdatedAt ?? '') >= (base.at(-1)?.endedAt ?? '') ? detail?.transcriptPreview : undefined
    return mergeTranscriptTurns(base, transcript?.turns ?? cached ?? [], {
      createdAt: session.createdAt, updatedAt: session.updatedAt,
    })
  }, [detail, transcript, session.createdAt, session.updatedAt])
  const totalTurns = Math.max(transcript?.totalTurns ?? detail?.turnCount ?? session.turnCount, turns.length)
  const skippedTurns = totalTurns - turns.length
  const activeId = turns.some(turn => turn.id === activeTurnId) ? activeTurnId : turns[0]?.id

  // Only measure mounted turns once per scroll frame. The navigation can also
  // locate turns that the shared conversation virtualizer has not mounted yet.
  useEffect(() => {
    const pane = turnsPane.current
    if (!pane) return
    let frame = 0
    const update = () => {
      frame = 0
      if (navigation.current?.isLocating()) return
      const line = pane.getBoundingClientRect().top + 24
      const row = Array.from(pane.querySelectorAll<HTMLElement>('[data-history-key]')).find(node => node.getBoundingClientRect().bottom > line)
      if (row?.dataset.historyKey) setActiveTurnId(row.dataset.historyKey)
    }
    const scroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    pane.addEventListener('scroll', scroll, { passive: true })
    scroll()
    return () => { pane.removeEventListener('scroll', scroll); cancelAnimationFrame(frame) }
  }, [turns])

  useEffect(() => {
    if (activeId) navPane.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])

  const renderTurn = useCallback((turn: DisplayTurn, index: number) => (
    <article className={styles.detailTurn} data-user-message={turn.id}>
      <header><strong>{t('agentSession.turnLabel', { count: skippedTurns + index + 1 })}</strong>
        <time dateTime={turn.startedAt}>{formatDate(turn.startedAt, t, currentLanguage)}</time>
        <span>{turnKindLabel(turn.kind, t)}</span>
      </header>
      {turn.prompt && <p className={styles.questionBubble}>{turn.prompt}</p>}
      {turn.excerpt && <SessionAnswer text={turn.excerpt} cwd={session.cwd} />}
    </article>
  ), [session.cwd, skippedTurns, t, currentLanguage])
  const cancelJump = () => { if (navigation.current?.isLocating()) navigation.current.cancel() }
  const providerId = detail?.providerSessionId ?? session.providerSessionId
  const path = detail?.transcriptPath ?? session.transcriptPath

  return <dialog ref={dialogRef} className={styles.detailDialog} aria-labelledby="session-detail-title"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const box = event.currentTarget.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose()
    }}>
    <header className={styles.detailHeader}>
      <div className={styles.detailTitle}>
        <TerminalPresetIcon preset={sessionEnginePreset(session.engine)} alt="" style={{ width: 20, height: 20 }} />
        <h2 id="session-detail-title" tabIndex={-1} autoFocus>{session.title || session.engine}</h2>
      </div>
      <ModalCloseButton onClose={onClose} className={styles.detailClose} />
      <p>{[baseNameOf(session.cwd), session.branch, session.engine, t('agentSession.turns', { count: totalTurns })].filter(Boolean).join(' · ')}</p>
    </header>
    <details className={styles.detailInfo}>
      <summary>{t('agentSession.sessionInfo')}</summary>
      <div>
        <p>{session.cwd}</p>
        {session.archived ? <p>{t('agentSession.archivedHint')}</p> : session.external && <p>{t('agentSession.detailExternalBanner')}</p>}
        <div className={styles.copyActions}>
          {session.firstPrompt && <CopyButton text={session.firstPrompt} label={t('agentSession.copyPrompt')} />}
          {path && <CopyButton text={path} label={t('agentSession.copyLogPath')} />}
          {providerId && <CopyButton text={providerId} label={t('agentSession.copySessionId')} />}
          {canOfferSessionResume(session) && resumeCommand && <CopyButton text={resumeCommand} label={t('agentSession.resumeCopy')} />}
        </div>
      </div>
    </details>
    <div className={styles.detailBody}>
      {turns.length > 0 && <ScrollArea as="nav" ref={navPane} className={styles.turnNav} aria-label={t('agentSession.turnNav')}>
        <div className={styles.navCaption}>{t('agentSession.turnNav')}</div>
        {turns.map((turn, index) => <Button variant="plain" key={turn.id} type="button" data-nav={turn.id}
          aria-current={turn.id === activeId ? 'location' : undefined}
          onClick={() => { setActiveTurnId(turn.id); navigation.current?.locate(turn.id, turn.id) }}>
          <span>{skippedTurns + index + 1}</span><span>{(turn.prompt || turn.excerpt || t('agentSession.turnLabel', { count: skippedTurns + index + 1 })).slice(0, 100)}</span>
        </Button>)}
      </ScrollArea>}
      <ScrollArea ref={turnsPane} className={styles.turnPane} tabIndex={0} role="region" aria-label={t('agentSession.viewDetail')}
        onWheel={cancelJump} onTouchStart={cancelJump} onPointerDown={cancelJump} onKeyDown={cancelJump}>
        {error && <div className={styles.listError} role="alert">{error}
          <Button variant="plain" className={styles.sessionAction} onClick={() => setAttempt(n => n + 1)}>{t('common:action.retry')}</Button></div>}
        {transcript?.truncated && <p className={styles.inlineStatus}>
          {t('agentSession.transcriptTruncated', { total: transcript.totalTurns, shown: transcript.turns.length })}</p>}
        {turns.length ? <VirtualHistory items={turns} itemKey={turnKey} renderItem={renderTurn}
          scrollRef={turnsPane} following={following} navigationRef={navigation} />
          : reading ? <SessionListSkeleton compact /> : !error && <p className={styles.inlineStatus} role="status">{t(!detail && session.turnCount ? 'agentSession.unavailable' : 'agentSession.noTurns')}</p>}
      </ScrollArea>
    </div>
    <footer className={styles.detailFooter}>
      <p id="session-detail-hint">{t(canOfferSessionResume(session) && !resumeCommand ? 'agentSession.resumeUnavailable' : 'agentSession.detailReadOnlyHint')}</p>
      {canOfferSessionResume(session) && <button className={styles.sessionAction} onClick={onResume}
        disabled={!resumeCommand} aria-describedby={!resumeCommand ? 'session-detail-hint' : undefined}>{t('agentSession.resume')}</button>}
      {!session.archived && <button className={styles.sessionAction} onClick={onContinue}>{t('agentSession.continue')}</button>}
    </footer>
  </dialog>
}

function turnKey(turn: DisplayTurn) { return turn.id }
