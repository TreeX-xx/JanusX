import { Button } from '@janusx/ui'
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Play, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { activateWorkspaceScope } from '@/features/workspace/actions'
import { useI18n } from '@/i18n/useI18n'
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
import { SessionAnswer, SessionSnippet } from './SessionExcerpt'
import { SessionCopyButton } from './SessionCopyButton'
import { SessionContinueDialog } from './SessionContinueDialog'
import { SessionTurnHistory } from './SessionTurnHistory'
import { SessionListSkeleton, SessionTurnsEmpty } from './SessionHistoryState'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import styles from './RecentSessionReader.module.css'

type Destination = NonNullable<ReturnType<typeof useWorkbenchNavigation.getState>['sessionReader']>

// Note: .agents/notes/sessions/records/session-windowed-reading.md
export function RecentSessionReader({ destination }: { destination: Destination }) {
  const { session, terminalId, lastTurnOnly } = destination
  const { t, currentLanguage } = useI18n()
  const [content, setContent] = useState<{ detail: AgentSessionDetail | null; transcript: TranscriptDetail | null; reading: boolean; failed?: boolean }>()
  const [expanded, setExpanded] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  const [resuming, setResuming] = useState(false)
  const [resumeError, setResumeError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const workspace = useWorkspaceStore(state => state.workspaces.find(item =>
    item.id === (session.workspaceId || state.activeWorkspaceId)))
  const live = useWorkspaceStore(state => Boolean(terminalId && (
    state.terminals.some(item => item.id === terminalId)
      || Object.values(state.terminalSnapshots).some(snapshot => snapshot.terminals.some(item => item.id === terminalId)))))
  const source = content?.detail ?? session
  const preset = sessionEnginePreset(source.engine)
  const engine = preset === 'shell' ? source.engine : getTerminalPresetMeta(preset).label
  const title = source.title || engine
  const updated = new Date(source.updatedAt)
  const close = useWorkbenchNavigation.getState().closeSessionReader
  const resumeCommand = canOfferSessionResume(source) ? buildProviderResumeCommand(source.engine, source.providerSessionId, source.transcriptPath) : null
  const canResume = !live && workspace && !!resumeCommand

  const [continuing, setContinuing] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    let timer: ReturnType<typeof setTimeout>
    const unsubscribe = window.electron.session.onEvent(event => {
      if (event.sessionId && event.sessionId !== session.id) return
      clearTimeout(timer)
      timer = setTimeout(() => setRevision(n => n + 1), 600)
    })
    return () => { clearTimeout(timer); unsubscribe() }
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
    const ledger = revision === 0 && destination.initialRead ? destination.initialRead : api.get(session.id)
    const readLedger = ledger.catch(() => { failed = true; return null }).then(async value => {
      detail = value
      if (value && !revision) publish(true)
      if (active && lastTurnOnly && !value?.transcriptPreview?.length && !value?.turns.length) await readTranscript()
    })
    void Promise.allSettled(lastTurnOnly ? [readLedger] : [readLedger, readTranscript()]).then(results => {
      failed ||= results.some(result => result.status === 'rejected')
      publish(false)
    })
    return () => { active = false }
  }, [session.id, lastTurnOnly, revision, destination.initialRead])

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
  const renderTurn = useCallback((turn: DisplayTurn, index: number) => (
    <article className={styles.turn} data-user-message={turn.id}>
      {turn.prompt && <div className={styles.question}>
        <div className={styles.speaker}>
          <UserRound size={14} aria-hidden="true" />{t('common:recentSessions.you')}
          <span>{t('terminal:agentSession.turnLabel', { count: skippedTurns + index + 1 })}</span>
        </div>
        <p className={styles.prompt}>{turn.prompt}</p>
      </div>}
      {turn.excerpt && <div className={styles.answer}>
        <div className={styles.speaker}><TerminalPresetIcon preset={preset} />{engine}</div>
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
      if (useWorkbenchNavigation.getState().sessionReader !== destination) return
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
  const unavailable = content?.failed || (!content?.detail && source.turnCount > 0)
  const empty = withoutTurns && !fallback && !unavailable
  const resumeButton = canResume && <button type="button" className={styles.resume} disabled={resuming} aria-busy={resuming}
    onClick={() => void resume()}><Play size={13} aria-hidden="true" />{t('common:recentSessions.resume')}</button>

  const listLabel = t(expanded ? 'terminal:agentSession.showList' : 'terminal:agentSession.hideList')
  const infoLabel = t('terminal:agentSession.sessionInfo')
  const closeLabel = t('terminal:agentSession.closeDetail')
  const context = [workspace?.name, source.branch].filter(Boolean).join(' · ')
  const timestamp = Number.isFinite(updated.getTime()) && <time dateTime={source.updatedAt}>
    {updated.toLocaleString(currentLanguage, { dateStyle: 'short', timeStyle: 'short' })}
  </time>
  return (
    <section className={styles.reader} data-reader-expanded={expanded || undefined} aria-label={t('common:recentSessions.reader')}
      onKeyDown={event => {
        if (event.key === 'Escape' && !continuing && !event.defaultPrevented) { event.preventDefault(); close() }
      }}>
      <div className={styles.content}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <Button type="button" variant="plain" className={styles.toggleList} title={listLabel} aria-label={listLabel}
              onClick={() => setExpanded(value => !value)}>
              {expanded ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </Button>
            <h1 tabIndex={-1} ref={heading}>
              <TerminalPresetIcon preset={preset} /><span title={title}>{title}</span>
            </h1>
            {!empty && resumeButton}
            <Button type="button" variant="plain" className={styles.close} title={closeLabel} aria-label={closeLabel} onClick={close}>
              <X size={16} aria-hidden="true" />
            </Button>
          </div>
          <div className={styles.meta}>
            <span>{engine}</span>
            {!live && <span>{t(source.archived ? 'terminal:agentSession.archived' : 'common:recentSessions.closed')}</span>}
            <span>{t('common:recentSessions.readOnly')}</span>
            <span>{t('terminal:agentSession.detailHint', { count: totalTurns || source.turnCount })}</span>
            {!showInfo && <span className={styles.context} title={context || source.cwd}>{context || source.cwd}</span>}
            {lastTurnOnly && timestamp}
            {!lastTurnOnly && <Button type="button" variant="plain" className={styles.infoToggle}
              aria-expanded={showInfo} onClick={() => setShowInfo(value => !value)}>
              {infoLabel}<ChevronDown size={13} aria-hidden="true" />
            </Button>}
          </div>
          {showInfo && <div className={styles.info}>
            <p>{context}{timestamp}</p>
            <p className={styles.path}>{source.cwd}</p>
            {source.archived && <p>{t('terminal:agentSession.archivedHint')}</p>}
            <div>
              {source.firstPrompt && <SessionCopyButton text={source.firstPrompt} label={t('terminal:agentSession.copyPrompt')} />}
              {source.transcriptPath && <SessionCopyButton text={source.transcriptPath} label={t('terminal:agentSession.copyLogPath')} />}
              {source.providerSessionId && <SessionCopyButton text={source.providerSessionId} label={t('terminal:agentSession.copySessionId')} />}
              {resumeCommand && <SessionCopyButton text={resumeCommand} label={t('terminal:agentSession.resumeCopy')} />}
              {!source.archived && <Button variant="plain" type="button" className={styles.resume} onClick={() => setContinuing(true)}>{t('terminal:agentSession.continue')}</Button>}
            </div>
          </div>}
        </header>
        {continuing && createPortal(
          <SessionContinueDialog session={source} onClose={() => setContinuing(false)}
            onOpenTerminal={id => useWorkbenchNavigation.getState().navigate('workspace', id)} />,
          document.body,
        )}
        {resumeError && <p className={styles.error} role="alert">{resumeError}</p>}
        {content?.failed && <Button variant="plain" type="button" className={styles.resume} onClick={() => setRevision(n => n + 1)}>{t('common:action.retry')}</Button>}
        {lastTurnOnly && <h2>{t('common:recentSessions.lastTurn')}</h2>}
        <SessionTurnHistory turns={turns} skippedTurns={skippedTurns} renderTurn={renderTurn} reader>
          {(!content || content.reading) && !turns.length && <SessionListSkeleton compact />}
          {withoutTurns && fallback && <p className={styles.fallback}>
            {source.conversationPreview ? <SessionSnippet text={source.conversationPreview} /> : fallback}
          </p>}
          {withoutTurns && !fallback && unavailable && <p className={styles.fallback} role="status">{t('terminal:agentSession.unavailable')}</p>}
          {empty && <SessionTurnsEmpty>{resumeButton}</SessionTurnsEmpty>}
        </SessionTurnHistory>
      </div>
    </section>
  )
}
