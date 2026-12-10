import { Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { activateWorkspaceScope } from '@/features/workspace/actions'
import { useI18n } from '@/i18n/useI18n'
import { sessionEnginePreset } from '@/lib/session-engine-preset'
import { mergeTranscriptTurns } from '@/lib/session-turn-merge'
import { useAppStore } from '@/stores/app'
import { sessionRecentKey, useRecentSessions } from '@/stores/recent-sessions'
import { continueDesktopSession } from '@/stores/session'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { buildProviderResumeArgs, canOfferSessionResume, type AgentSessionDetail, type TranscriptDetail } from '../../../shared/ipc/session'
import { withinRuntimePath } from '../../../shared/runtime/path-identity'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { SessionAnswer, SessionSnippet } from './SessionExcerpt'
import { SessionListSkeleton } from './SessionHistoryState'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import styles from './RecentSessionReader.module.css'

type Destination = NonNullable<ReturnType<typeof useWorkbenchNavigation.getState>['sessionReader']>

export function RecentSessionReader({ destination }: { destination: Destination }) {
  const { session, terminalId, lastTurnOnly } = destination
  const { t, currentLanguage } = useI18n()
  const [content, setContent] = useState<{ detail: AgentSessionDetail | null; transcript: TranscriptDetail | null; reading: boolean }>()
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
  const canResume = !live && workspace && canOfferSessionResume(source)
    && buildProviderResumeArgs(source.engine, source.providerSessionId, source.transcriptPath)

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    let active = true
    async function read() {
      const api = window.electron.session
      const ledger = api.get(session.id).catch(() => null)
      const full = lastTurnOnly ? null : api.getTranscript(session.id).catch(() => null)
      const detail = await ledger
      if (!active) return
      const hasPreview = detail && (detail.transcriptPreview?.length || detail.turns.length)
      if (hasPreview) setContent({ detail, transcript: null, reading: !lastTurnOnly })
      const transcript = lastTurnOnly && hasPreview ? null : await (full ?? api.getTranscript(session.id).catch(() => null))
      if (active) setContent({ detail, transcript, reading: false })
    }
    void read()
    return () => { active = false }
  }, [session.id, lastTurnOnly])

  const turns = useMemo(() => {
    const detail = content?.detail
    const base = detail?.turns ?? []
    const cached = (detail?.transcriptUpdatedAt ?? '') >= (base.at(-1)?.endedAt ?? '') ? detail?.transcriptPreview : undefined
    const merged = mergeTranscriptTurns(base, content?.transcript?.turns ?? cached ?? [], {
      createdAt: source.createdAt, updatedAt: source.updatedAt,
    })
    return lastTurnOnly ? merged.slice(-1) : merged
  }, [content, lastTurnOnly, source.createdAt, source.updatedAt])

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

  return (
    <section className={styles.reader} aria-label={t('common:recentSessions.reader')}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close() }
      }}>
      <div className={styles.content}>
        <header className={styles.header}>
          <div className={styles.identity}>
            <p className={styles.meta}>{[workspace?.name, source.branch, engine].filter(Boolean).join(' · ')}</p>
            <h1 tabIndex={-1} ref={heading}><TerminalPresetIcon preset={preset} />{title}</h1>
            <p className={styles.meta}>{[
              live ? undefined : t('common:recentSessions.closed'),
              Number.isFinite(updated.getTime()) ? updated.toLocaleString(currentLanguage, { dateStyle: 'short', timeStyle: 'short' }) : undefined,
              t('common:recentSessions.readOnly'),
            ].filter(Boolean).join(' · ')}</p>
          </div>
          {canResume && <button type="button" className={styles.resume} disabled={resuming} aria-busy={resuming}
            onClick={() => void resume()}><Play size={13} aria-hidden="true" />{t('common:recentSessions.resume')}</button>}
        </header>
        {resumeError && <p className={styles.error} role="alert">{resumeError}</p>}
        {lastTurnOnly && <h2>{t('common:recentSessions.lastTurn')}</h2>}
        {(!content || content.reading) && !turns.length && <SessionListSkeleton compact />}
        {turns.map(turn => <article key={turn.id} className={styles.turn}>
          {turn.prompt && <div><strong>{t('common:recentSessions.you')}</strong><p className={styles.prompt}>{turn.prompt}</p></div>}
          {turn.excerpt && <div><strong>{engine}</strong><SessionAnswer text={turn.excerpt} cwd={source.cwd} /></div>}
        </article>)}
        {content && !content.reading && turns.length === 0 && <p>{source.conversationPreview ? <SessionSnippet text={source.conversationPreview} /> : source.firstPrompt || t('terminal:agentSession.noTurns')}</p>}
      </div>
    </section>
  )
}
