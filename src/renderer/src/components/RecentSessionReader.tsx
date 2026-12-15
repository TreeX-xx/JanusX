import { Button } from '@janusx/ui'
import { ArrowUpRight, Ellipsis, GitBranch, PanelLeftClose, PanelLeftOpen, Play, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { activateWorkspaceScope } from '@/features/workspace/actions'
import { useI18n } from '@/i18n/useI18n'
import { selectWorkspaceTerminal } from '@/lib/select-workspace-terminal'
import { sessionEnginePreset } from '@/lib/session-engine-preset'
import { mergeTranscriptTurns, type DisplayTurn } from '@/lib/session-turn-merge'
import { useAppStore } from '@/stores/app'
import { sessionRecentKey, useRecentSessions } from '@/stores/recent-sessions'
import { continueDesktopSession } from '@/stores/session'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { buildProviderResumeCommand, canOfferSessionResume, type AgentSessionDetail, type TranscriptDetail } from '../../../shared/ipc/session'
import { withinRuntimePath } from '../../../shared/runtime/path-identity'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { ConversationPrompt } from './ConversationPrompt'
import { SessionAnswer, SessionSnippet } from './SessionExcerpt'
import { SessionCopyButton } from './SessionCopyButton'
import { SessionContinueDialog } from './SessionContinueDialog'
import { SessionTurnHistory } from './SessionTurnHistory'
import { SessionListSkeleton, SessionTurnsEmpty } from './SessionHistoryState'
import { ActionMenu } from './ui/ActionMenu'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import turnStyles from './AgentSessionPane.module.css'
import styles from './RecentSessionReader.module.css'

type Destination = NonNullable<ReturnType<typeof useWorkbenchNavigation.getState>['sessionReader']>

interface HistoryLayout {
  single: boolean
  backToList(): void
  hideList(): void
}

// The stored terminalIds can contain earlier bindings. Only the live registry
// can tell us which of the open terminals still owns this conversation.
function useBoundTerminal({ session, terminalId }: Destination, revision: number) {
  const terminals = useWorkspaceStore(useShallow(state => {
    const candidates = state.activeWorkspaceId === session.workspaceId
      ? state.terminals : state.terminalSnapshots[session.workspaceId]?.terminals
    return candidates?.map(item => item.id) ?? []
  }))
  const [binding, setBinding] = useState<{ candidates: string[]; id?: string }>()
  const lookup = !terminalId && !session.archived && terminals.length > 0
  useEffect(() => {
    if (!lookup) return
    let active = true
    void window.electron.session.recent({
      workspaceIds: [session.workspaceId], terminalIds: terminals,
      historicalTerminalIds: [], sessionIds: [], hiddenSessionIds: [],
    }).then(result => {
      if (!active) return
      const matches = terminals.filter(id => result.bindings[id] === session.id)
      const id = matches.find(id => id === useWorkspaceStore.getState().activeTerminalId) ?? matches.at(-1)
      setBinding({ candidates: terminals, id })
    }).catch(() => { if (active) setBinding({ candidates: terminals }) })
    return () => { active = false }
  }, [lookup, terminals, session.workspaceId, session.id, revision])
  const id = terminalId ?? (lookup && binding?.candidates === terminals ? binding.id : undefined)
  const live = useWorkspaceStore(state => id ? state.terminals.find(item => item.id === id)
    ?? state.terminalSnapshots[session.workspaceId]?.terminals.find(item => item.id === id) : undefined)
  return { live, checking: lookup && binding?.candidates !== terminals }
}

// Note: .agents/notes/sessions/records/session-windowed-reading.md
export function RecentSessionReader({ destination, history }: { destination: Destination; history?: HistoryLayout }) {
  const { session, lastTurnOnly } = destination
  const { t, currentLanguage } = useI18n()
  const [content, setContent] = useState<{ detail: AgentSessionDetail | null; transcript: TranscriptDetail | null; reading: boolean; failed?: boolean }>()
  const [resending, setResending] = useState(false)
  const [revision, setRevision] = useState(0)
  const { live, checking } = useBoundTerminal(destination, revision)
  const mounted = useRef(false)
  const [resuming, setResuming] = useState(false)
  const [resumeError, setResumeError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const workspace = useWorkspaceStore(state => state.workspaces.find(item =>
    item.id === (session.workspaceId || state.activeWorkspaceId)))
  const source = content?.detail ?? session
  const preset = sessionEnginePreset(source.engine)
  const engine = preset === 'shell' ? source.engine : getTerminalPresetMeta(preset).label
  const title = source.title || engine
  const updated = new Date(source.updatedAt)
  const close = useWorkbenchNavigation.getState().closeSessionReader
  const resumeCommand = canOfferSessionResume(source) ? buildProviderResumeCommand(source.engine, source.providerSessionId, source.transcriptPath) : null
  const canResume = !checking && !live && workspace && !!resumeCommand

  const [continuing, setContinuing] = useState(false)
  const focusHeading = !history || history.single
  useEffect(() => {
    if (focusHeading) heading.current?.focus({ preventScroll: true })
  }, [focusHeading])
  useEffect(() => {
    mounted.current = true
    let timer: ReturnType<typeof setTimeout>
    const unsubscribe = window.electron.session.onEvent(event => {
      if (event.sessionId && event.sessionId !== session.id) return
      clearTimeout(timer)
      timer = setTimeout(() => setRevision(n => n + 1), 600)
    })
    return () => { mounted.current = false; clearTimeout(timer); unsubscribe() }
  }, [session.id])

  useEffect(() => {
    let active = true
    const api = window.electron.session
    let detail: AgentSessionDetail | null = null
    let transcript: TranscriptDetail | null = null
    let failed = false
    const publish = (reading: boolean) => {
      if (active) setContent({ detail, transcript, reading, failed })
    }
    const readTranscript = () => api.getTranscript(session.id).then(value => {
      transcript = value
      if (value && !revision) publish(true)
    })
    const readLedger = api.get(session.id).catch(() => { failed = true; return null }).then(async value => {
      detail = value
      if (value && !revision) publish(true)
      if (active && lastTurnOnly && !value?.transcriptPreview?.length && !value?.turns.length) await readTranscript()
    })
    void Promise.allSettled(lastTurnOnly ? [readLedger] : [readLedger, readTranscript()]).then(results => {
      failed ||= results.some(result => result.status === 'rejected')
      publish(false)
    })
    return () => { active = false }
  }, [session.id, lastTurnOnly, revision])

  const turns = useMemo(() => {
    const detail = content?.detail
    const base = detail?.turns ?? []
    const cached = (detail?.transcriptUpdatedAt ?? '') >= (base.at(-1)?.endedAt ?? '') ? detail?.transcriptPreview : undefined
    const merged = mergeTranscriptTurns(base, content?.transcript?.turns ?? cached ?? [], {
      createdAt: source.createdAt, updatedAt: source.updatedAt,
    })
    return lastTurnOnly ? merged.slice(-1) : merged
  }, [content, lastTurnOnly, source.createdAt, source.updatedAt])

  const skippedTurns = Math.max(0, (content?.transcript?.totalTurns ?? source.turnCount) - turns.length)
  const totalTurns = skippedTurns + turns.length
  const partial = !lastTurnOnly && content?.transcript?.truncated && skippedTurns > 0 && turns.length > 0
  const countLabel = partial
    ? t('terminal:agentSession.transcriptTruncated', { total: totalTurns, shown: turns.length })
    : t('terminal:agentSession.detailHint', { count: totalTurns || source.turnCount })
  const renderTurn = useCallback((turn: DisplayTurn, index: number) => (
    <article className={styles.turn} data-user-message={turn.id}
      aria-label={t('terminal:agentSession.turnLabel', { count: skippedTurns + index + 1 })}>
      {turn.prompt && <div className={turnStyles.userMessage} aria-label={t('common:recentSessions.you')}>
        <div className={turnStyles.user}><ConversationPrompt text={turn.prompt} workspacePath={source.cwd} /></div>
      </div>}
      {turn.excerpt && <div className={turnStyles.answer}>
        <div className={turnStyles.answerIdentity}>
          <TerminalPresetIcon preset={preset} style={{ width: 14, height: 14 }} /><span>{engine}</span>
        </div>
        <SessionAnswer text={turn.excerpt} cwd={source.cwd} />
      </div>}
    </article>
  ), [t, engine, preset, skippedTurns, source.cwd])

  async function resume() {
    if (!workspace || !canResume || resuming) return
    setResuming(true)
    setResumeError('')
    try {
      const result = await continueDesktopSession({ sessionId: session.id, mode: 'resume', workspaceId: workspace.id })
      if (!mounted.current || (!history && useWorkbenchNavigation.getState().sessionReader !== destination)) return
      useRecentSessions.getState().visit(sessionRecentKey(result.sessionId), true)
      const state = useWorkspaceStore.getState()
      const owner = state.terminals.find(item => item.id === result.terminalId)?.workspaceId
        ?? Object.entries(state.terminalSnapshots).find(([, snapshot]) =>
          snapshot.terminals.some(item => item.id === result.terminalId))?.[0] ?? workspace.id
      const worktree = useWorktreeStore.getState().worktreesByWorkspace[owner]
        ?.find(item => withinRuntimePath(source.cwd, item.path))
      void activateWorkspaceScope(owner, worktree?.path).catch(() => {})
      useWorkspaceStore.getState().setActiveTerminal(result.terminalId)
      useAppStore.getState().setLoadState('terminal-active')
      useWorkbenchNavigation.getState().navigate('workspace', result.terminalId)
    } catch (error) {
      setResumeError(error instanceof Error ? error.message : String(error))
    } finally {
      setResuming(false)
    }
  }

  const fallback = source.conversationPreview || source.firstPrompt
  const withoutTurns = content && !content.reading && turns.length === 0
  const unavailable = content?.failed || (withoutTurns && !content.detail && source.turnCount > 0)
  const empty = withoutTurns && !fallback && !unavailable
  const continueLabel = t('terminal:agentSession.continue')
  const newSession = !source.archived && !lastTurnOnly
  const newSessionPrimary = !!history && !live && !canResume && !checking && newSession
  const action = live ? (
    <Button variant="primary" size="small" className={styles.primary} onClick={() => selectWorkspaceTerminal(live)}>
      <ArrowUpRight size={15} aria-hidden="true" />{t('terminal:agentSession.openTerminal')}
    </Button>
  ) : canResume ? (
    <Button variant="primary" size="small" className={styles.primary} disabled={resuming} aria-busy={resuming} onClick={() => void resume()}>
      <Play size={13} aria-hidden="true" />{t('common:recentSessions.resume')}
    </Button>
  ) : newSessionPrimary ? (
    <Button variant="primary" size="small" className={styles.primary} onClick={() => setContinuing(true)}>
      <Plus size={15} aria-hidden="true" />{continueLabel}
    </Button>
  ) : null
  const listLabel = t(history?.single ? 'terminal:agentSession.showList' : 'terminal:agentSession.hideList')
  const ListIcon = history?.single ? PanelLeftOpen : PanelLeftClose
  const timestamp = Number.isFinite(updated.getTime()) && <time dateTime={source.updatedAt}>
    {updated.toLocaleString(currentLanguage, { dateStyle: 'short', timeStyle: 'short' })}
  </time>
  const detail = content?.detail
  return (
    <section className={styles.reader} aria-label={t('common:recentSessions.reader')}
      onKeyDown={event => {
        if (event.key !== 'Escape' || continuing || event.defaultPrevented || event.nativeEvent.isComposing) return
        event.preventDefault()
        if (history) history.backToList()
        else close()
      }}>
      <header className={styles.header}>
        {history && <Button variant="plain" className={styles.icon} title={listLabel} aria-label={listLabel}
          onClick={history.single ? history.backToList : history.hideList}><ListIcon size={16} /></Button>}
        <div className={styles.identity}>
          <h1 tabIndex={-1} ref={heading} title={title}>{title}</h1>
          <div className={styles.meta}>
            <span title={source.cwd}>{workspace?.name || source.cwd}</span>
            {source.branch && <span><GitBranch size={11} aria-hidden="true" />{source.branch}</span>}
            <span title={countLabel} className={styles.count}>{countLabel}</span>
            <span>{t(source.archived ? 'terminal:agentSession.archived' : 'common:recentSessions.readOnly')}</span>
          </div>
        </div>
        {!empty && action}
        {!lastTurnOnly && <ActionMenu label={t('terminal:agentSession.more')} triggerClassName={styles.icon} icon={<Ellipsis size={17} />}>
          <div className={styles.info}>
            <strong>{engine}{source.external && ' · ' + t('terminal:agentSession.external')}</strong>
            {timestamp}
            <div>{source.cwd}</div>
            {source.archived && <p>{t('terminal:agentSession.archivedHint')}</p>}
          </div>
          <hr />
          {newSession && !newSessionPrimary && <Button variant="plain" onClick={() => setContinuing(true)}>
            <Plus size={14} />{continueLabel}
          </Button>}
          {source.firstPrompt && <SessionCopyButton text={source.firstPrompt} label={t('terminal:agentSession.copyPrompt')} />}
          {source.cwd && <SessionCopyButton text={source.cwd} label={t('terminal:agentSession.copyDirectory')} />}
          {source.transcriptPath && <SessionCopyButton text={source.transcriptPath} label={t('terminal:agentSession.copyLogPath')} />}
          {source.providerSessionId && <SessionCopyButton text={source.providerSessionId} label={t('terminal:agentSession.copySessionId')} />}
          {resumeCommand && <SessionCopyButton text={resumeCommand} label={t('terminal:agentSession.resumeCopy')} />}
        </ActionMenu>}
        {!history && <Button variant="plain" className={styles.icon} aria-label={t('terminal:agentSession.closeDetail')} onClick={close}>
          <X size={16} />
        </Button>}
      </header>
      {detail?.pendingHandoff && <div className={styles.notice} role="status">
        <span>{t(detail.pendingHandoffState === 'failed' ? 'terminal:agentSession.handoffFailed' : 'terminal:agentSession.handoffUnconfirmed')}</span>
        <Button variant="ghost" size="small" disabled={resending} onClick={() => {
          setResending(true)
          void window.electron.session.resendHandoff(session.id).catch(error => setResumeError(String(error))).finally(() => setResending(false))
        }}>{t('terminal:agentSession.handoffResend')}</Button>
      </div>}
      {source.identityConflict && <p role="alert" className={styles.error}>{t('terminal:agentSession.identityConflictHint')}</p>}
      {continuing && <SessionContinueDialog session={source} onClose={() => setContinuing(false)}
        onOpenTerminal={id => useWorkbenchNavigation.getState().navigate('workspace', id)} />}
      {resumeError && <p className={styles.error} role="alert">{resumeError}</p>}
      {unavailable && <Button variant="plain" type="button" className={styles.retry} onClick={() => setRevision(n => n + 1)}>{t('common:action.retry')}</Button>}
      {lastTurnOnly && <h2>{t('common:recentSessions.lastTurn')}</h2>}
      <SessionTurnHistory turns={turns} skippedTurns={skippedTurns} renderTurn={renderTurn} sessionId={lastTurnOnly ? undefined : session.id} loading={!content || content.reading}>
        {(!content || content.reading) && !turns.length && <SessionListSkeleton compact />}
        {withoutTurns && fallback && <p className={styles.fallback}>
          {source.conversationPreview ? <SessionSnippet text={source.conversationPreview} /> : fallback}
        </p>}
        {withoutTurns && !fallback && unavailable && <p className={styles.fallback} role="status">{t('terminal:agentSession.unavailable')}</p>}
        {empty && <SessionTurnsEmpty>{action}</SessionTurnsEmpty>}
      </SessionTurnHistory>
    </section>
  )
}
