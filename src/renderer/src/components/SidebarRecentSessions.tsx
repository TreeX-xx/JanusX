import { groupTerminalsByWorktree, openWorkspaceSession } from '@/lib/select-workspace-terminal'
import { numberSessions, type SessionNumber } from '@/lib/sidebar-session'
import { useWorktreeStore } from '@/stores/worktree'
import { prepareSessionHistory } from '@/lib/preload-session-history'
import { SessionSnippet } from './SessionExcerpt'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { sessionEnginePreset } from '@/lib/session-engine-preset'
import { startExternalSessionSync } from '@/lib/external-session-sync'
import { getTerminalStatusVisual } from '@/lib/terminal-sidebar-visual'
import { boundRecentKey, sessionRecentKey, terminalRecentKey, useRecentSessions, type RecentKey } from '@/stores/recent-sessions'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import type { Terminal, Workspace } from '@/types'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { RECENT_SESSION_COUNT, hasLiveSessionTitle, type AgentSessionSummary, type RecentSessionQuery, type RecentSessionResult } from '../../../shared/ipc/session'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { SidebarActionMenu } from './SidebarActionMenu'
import styles from './SidebarRecentSessions.module.css'

const EMPTY: RecentSessionResult = { sessions: [], bindings: {} }
const sessionId = (key: RecentKey) => key.slice('session:'.length)
const sortedIds = (ids: string[]) => [...new Set(ids)].sort()

interface RecentRow {
  key: RecentKey
  terminal?: Terminal
  session?: AgentSessionSummary
}

function useRecentSummaries(queryKey: string, visible: boolean): RecentSessionResult {
  const [result, setResult] = useState(EMPTY)

  useEffect(() => {
    if (!visible || !window.electron.session?.recent) return
    const query: RecentSessionQuery = JSON.parse(queryKey)
    let disposed = false
    let pending = false
    let again = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = async () => {
      if (pending) { again = true; return }
      pending = true
      try {
        const received = await window.electron.session.recent(query)
        if (disposed) return
        setResult(received)
        useRecentSessions.getState().reconcile(received.bindings)
      } catch {
        // Live terminals remain usable if the registry is temporarily unavailable.
      } finally {
        pending = false
        if (again && !disposed) { again = false; schedule() }
      }
    }
    const schedule = () => {
      timer ??= setTimeout(() => { timer = undefined; void refresh() }, 140)
    }
    const unsubscribe = window.electron.session.onEvent(schedule)
    void refresh()
    return () => {
      disposed = true
      clearTimeout(timer)
      unsubscribe()
    }
  }, [queryKey, visible])

  return result
}

interface SidebarRecentSessionsProps {
  children: ReactNode
  visible: boolean
  terminals: Terminal[]
  workspaces: Workspace[]
  visibleTerminalId: string | null
  branchOf: (terminal: Terminal) => string | undefined
  onSelectTerminal: (terminal: Terminal) => void
  onCloseSidebar?: () => void
}

const SidebarSessions = createContext<{
  live: Map<string, AgentSessionSummary>
  numbers: Map<string, SessionNumber>
  watching: Set<string>
  visible: boolean
} | null>(null)

// Own the numbers above collapsible groups. Hiding a branch must not reset its slots.
function useSessionNumbers(terminals: Terminal[]) {
  const trees = useWorktreeStore(s => s.worktreesByWorkspace)
  const previous = useRef(new Map<string, SessionNumber>())
  const numbers = useMemo(() => {
    const result = new Map<string, SessionNumber>()
    const projects = new Map<string, Terminal[]>()
    for (const terminal of terminals) {
      const list = projects.get(terminal.workspaceId) ?? []
      list.push(terminal)
      projects.set(terminal.workspaceId, list)
    }
    for (const [id, list] of projects) {
      for (const group of groupTerminalsByWorktree(trees[id] ?? [], list)) {
        const scope = group.worktree && !group.worktree.isMain ? id + '/' + group.worktree.path : id
        numberSessions(scope, group.terminals, previous.current, result)
      }
    }
    return result
  }, [trees, terminals])
  useLayoutEffect(() => { previous.current = numbers }, [numbers])
  return numbers
}

export function useSidebarSession(terminal: Terminal, expanded: boolean) {
  const { live, numbers, watching, visible } = useContext(SidebarSessions)!
  const { id, preset, cwd } = terminal
  useLayoutEffect(() => {
    if (!expanded || !hasLiveSessionTitle(preset) || cwd.startsWith('janusx-workspace://')) return
    watching.add(id)
    return () => { watching.delete(id) }
  }, [expanded, watching, id, preset, cwd])
  return { session: live.get(id), number: numbers.get(id)?.number, visible: visible && expanded }
}

export function SidebarSessionPreview({ name, excerpt, details, updatedAt }: {
  name: string; excerpt?: string; details: string; updatedAt?: string | number
}) {
  const { currentLanguage } = useI18n()
  const time = updatedAt ? new Date(updatedAt) : undefined
  return <div className={styles.preview}>
    <strong>{name}</strong>
    {excerpt && <span className={styles.excerpt}><SessionSnippet text={excerpt} /></span>}
    <span className={styles.metadata}>{details}</span>
    {time && Number.isFinite(time.getTime()) && <time className={styles.metadata} dateTime={time.toISOString()}>
      {time.toLocaleString(currentLanguage, { dateStyle: 'short', timeStyle: 'short' })}
    </time>}
  </div>
}

// Note: .agents/notes/workbench/terminal-sidebar-states.md
export function SidebarRecentSessions({
  children, visible, terminals, workspaces, visibleTerminalId, branchOf, onSelectTerminal, onCloseSidebar,
}: SidebarRecentSessionsProps) {
  const { t } = useI18n()
  const visited = useRecentSessions(s => s.visited)
  const pinned = useRecentSessions(s => s.pinned)
  const hidden = useRecentSessions(s => s.hidden)
  const readingId = useWorkbenchNavigation(s => s.sessionReader?.session.id)
  const workspaceNames = useMemo(() => new Map(workspaces.map(workspace => [workspace.id, workspace.name])), [workspaces])
  const knownTerminals = new Set(terminals.map(terminal => terminal.id))
  const query: RecentSessionQuery = {
    workspaceIds: sortedIds([...workspaceNames.keys()]),
    terminalIds: sortedIds([...knownTerminals]),
    historicalTerminalIds: sortedIds([...visited, ...pinned, ...hidden]
      .filter(key => key.startsWith('terminal:'))
      .map(key => key.slice('terminal:'.length)).filter(id => !knownTerminals.has(id))),
    sessionIds: sortedIds([...visited, ...pinned].filter(key => key.startsWith('session:')).map(sessionId)),
    hiddenSessionIds: sortedIds(hidden.filter(key => key.startsWith('session:')).map(sessionId)),
  }
  const { sessions, bindings } = useRecentSummaries(JSON.stringify(query), visible)
  const numbers = useSessionNumbers(terminals)
  const [watching] = useState(() => new Set<string>())
  const live = useMemo(() => {
    const byId = new Map(sessions.map(session => [session.id, session]))
    const active = new Map<string, AgentSessionSummary>()
    for (const [terminalId, sessionId] of Object.entries(bindings)) {
      const session = byId.get(sessionId)
      if (session) active.set(terminalId, session)
    }
    return active
  }, [sessions, bindings])
  const rows = useMemo(() => {
    const byKey = new Map<RecentKey, RecentRow>()
    const canonical = (key: RecentKey) => boundRecentKey(key, bindings)
    for (const session of sessions) {
      if (session.workspaceId && !workspaceNames.has(session.workspaceId)) continue
      const key = sessionRecentKey(session.id)
      byKey.set(key, { key, session })
    }
    const liveOrder: RecentKey[] = []
    for (const terminal of [...terminals].reverse()) {
      const key = canonical(terminalRecentKey(terminal.id))
      const prior = byKey.get(key)
      if (!prior?.terminal || terminal.id === visibleTerminalId) byKey.set(key, { ...prior, key, terminal })
      liveOrder.push(key)
    }
    const suppressed = new Set(hidden.map(canonical))
    const order = new Set([
      ...pinned.map(canonical), ...visited.map(canonical),
      ...sessions.map(session => sessionRecentKey(session.id)), ...liveOrder,
    ])
    return [...order].flatMap(key => {
      const row = byKey.get(key)
      return row && !suppressed.has(key) ? [row] : []
    }).slice(0, RECENT_SESSION_COUNT)
  }, [bindings, sessions, terminals, workspaceNames, pinned, visited, hidden, visibleTerminalId])

  const titleTerminalIds = JSON.stringify(sortedIds(rows.flatMap(({ terminal }) =>
    terminal && hasLiveSessionTitle(terminal.preset) && !terminal.cwd.startsWith('janusx-workspace://') ? [terminal.id] : [])))
  useEffect(() => {
    if (!visible) return
    const ids: string[] = JSON.parse(titleTerminalIds)
    return startExternalSessionSync(async () => {
      const active = sortedIds([...ids, ...watching])
      if (active.length) await window.electron.session.refreshLiveTitles(active)
    }, { intervalMs: 2000 })
  }, [visible, titleTerminalIds, watching])

  const openLastTurn = (row: RecentRow) => {
    if (!row.session) return
    useRecentSessions.getState().visit(row.key, true)
    useWorkbenchNavigation.getState().openSessionReader({
      session: row.session, terminalId: row.terminal?.id, lastTurnOnly: true,
    })
    onCloseSidebar?.()
  }

  return <>
    <SidebarSessions.Provider value={{ live, numbers, watching, visible }}>{children}</SidebarSessions.Provider>
    {rows.length > 0 && <section className={styles.recent} aria-label={t('common:navigation.recent')}>
      <header className={styles.heading}>
        <h3>{t('common:navigation.recent')}</h3>
        <button type="button" className={styles.all} data-session-history-entry=""
          onPointerEnter={() => prepareSessionHistory(true)} onFocus={() => prepareSessionHistory(true)} onClick={() => {
          prepareSessionHistory(true)
          useWorkbenchNavigation.getState().openAllSessions()
          onCloseSidebar?.()
        }}>
          {t('common:recentSessions.viewAll')}<ChevronRight aria-hidden="true" />
        </button>
      </header>
      <ul className={styles.list}>
        {rows.map(row => {
          const { key, session, terminal } = row
          const isPinned = pinned.includes(key)
          const preset = terminal?.preset ?? sessionEnginePreset(session!.engine)
          const engine = preset === 'shell' && session ? session.engine : getTerminalPresetMeta(preset).label
          const name = session?.title || terminal?.name || engine
          const status = terminal ? t(getTerminalStatusVisual(terminal.status).labelKey) : t('common:recentSessions.closed')
          const workspaceId = terminal?.workspaceId ?? session?.workspaceId
          const project = workspaceNames.get(workspaceId ?? '')
          const branch = session?.branch ?? (terminal ? branchOf(terminal) : undefined)
          const excerpt = session?.conversationPreview || session?.firstPrompt
          const details = [
            engine !== name && engine, status, project || terminal?.cwd || session?.cwd, branch,
            isPinned && t('common:recentSessions.pinned'),
          ].filter(Boolean).join(' · ')
          const current = readingId ? session?.id === readingId : terminal && terminal.id === visibleTerminalId
          return (
            <li key={key} className={styles.row} data-sidebar-action-row="" data-recent-session={key} data-current={current || undefined}>
              <ThemedTooltip variant="sessionPreview" disabled={!visible} label={
                <SidebarSessionPreview name={name} excerpt={excerpt} details={details} />
              }>
                <button type="button" className={styles.entry} aria-current={current ? 'true' : undefined}
                  aria-description={[excerpt, details].filter(Boolean).join('\n')}
                  onClick={() => {
                    if (session) {
                      openWorkspaceSession(session, terminal)
                      onCloseSidebar?.()
                    } else if (terminal) onSelectTerminal(terminal)
                  }}>
                  <span className={styles.typeIcon}><TerminalPresetIcon preset={preset} /></span>
                  <span className={styles.name}>{name}</span>
                </button>
              </ThemedTooltip>
              <div className={styles.menu}>
                <SidebarActionMenu label={t('common:recentSessions.actions', { name })}>
                  {session && <button type="button" onClick={() => openLastTurn(row)}>{t('common:recentSessions.lastTurn')}</button>}
                  <button type="button" disabled={!isPinned && pinned.length >= RECENT_SESSION_COUNT}
                    onClick={() => useRecentSessions.getState().togglePin(key)}>
                    {t(isPinned ? 'common:recentSessions.unpin' : 'common:recentSessions.pin')}
                  </button>
                  <button type="button" onClick={() => useRecentSessions.getState().hide(key)}>{t('common:recentSessions.remove')}</button>
                </SidebarActionMenu>
              </div>
            </li>
          )
        })}
      </ul>
    </section>}
  </>
}
