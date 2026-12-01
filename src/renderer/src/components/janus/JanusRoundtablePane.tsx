import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { closeIslandCompanion, useIslandStore } from '@/stores/island'
import type { JanusResourceController } from './useJanusChat'
import { JanusCompanion } from './JanusCompanion'
import { RoundtableMinutesCompanion } from './RoundtableMinutesCompanion'
import { RoundtableComposer } from './RoundtableComposer'
import { RoundtableWorkspaces } from './RoundtableWorkspaces'
import { useRoundtableMeeting } from './useRoundtableMeeting'
import { cardAnchor, meetingReminder, meetingTopic, openQuestions, roundOf, save, saved, topicPrefix, type RoundtableReminder } from './roundtableSession'
import './roundtable-room.css'

const RoundtableDiscussion = lazy(() => import('./RoundtableDiscussion').then(module => ({ default: module.RoundtableDiscussion })))

interface Props {
  visible: boolean
  topicHost: HTMLElement | null
  topicScope: string
  topicSeed: string
  resourceController: JanusResourceController
  onMeetingChange(value: boolean): void
  onReminder(value: RoundtableReminder | null): void
  requestedQuestion: RoundtableReminder | null
}

/** Run after the lazy reader has its full scroll height and source elements. */
function ReadingPosition({ scroll, scrollKey, jump, onJump }: {
  scroll: RefObject<HTMLDivElement>; scrollKey: string; jump: string; onJump(value: string): void
}) {
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = Number(saved(scrollKey)) || 0
  }, [scroll, scrollKey])
  useLayoutEffect(() => {
    if (!jump) return
    const element = document.getElementById(jump)
    const reader = scroll.current
    if (element && reader?.closest('.rt-room')?.contains(element)) {
      let ancestor: HTMLElement | null = element
      while (ancestor && ancestor !== reader) {
        if (ancestor instanceof HTMLDetailsElement) ancestor.open = true
        ancestor = ancestor.parentElement
      }
      if (reader.contains(element)) element.scrollIntoView({ block: 'nearest' })
      element.focus({ preventScroll: true })
    }
    onJump('')
  }, [scroll, jump, onJump])
  return null
}

// Note: .agents/notes/workbench/ideas/roundtable-discussion-mode.md
export function JanusRoundtablePane({ visible, topicHost, topicScope, topicSeed, resourceController,
  onMeetingChange, onReminder, requestedQuestion }: Props) {
  const { t } = useI18n('janus')
  const meeting = useRoundtableMeeting()
  const { state, receipt, busy, work, loading, restorePending } = meeting
  const id = state?.sessionId
  const round = Math.max(1, state?.roundNumber ?? 1)
  const [historyRound, setHistoryRound] = useState<number | null>(null)
  const [target, setTarget] = useState<{ round: number; id: string } | null>(null)
  const [jump, setJump] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLDetailsElement>(null)
  const restoredView = useRef<string>()
  const appliedReminder = useRef<RoundtableReminder | null>(null)
  const visibleMeeting = useRef<string>()
  useLayoutEffect(() => { visibleMeeting.current = visible ? id ?? undefined : undefined; return () => { visibleMeeting.current = undefined } }, [visible, id])
  const readRound = Math.min(historyRound ?? round, round)
  const viewKey = 'janusx.roundtable.read.' + id
  const scrollKey = viewKey + '.' + readRound
  const past = readRound < round
  const awaiting = state?.phase === 'awaiting-user'
  const questions = state && awaiting ? openQuestions(state) : []
  const supplementKey = 'janusx.roundtable.draft.' + id + '.' + round
  const selection = target?.round === round ? target.id : saved(supplementKey + '.target')
  const question = selection === 'supplement' ? undefined : questions.find(item => 'q-' + item.id === selection) ?? questions[0]
  const questionId = question && 'q-' + question.id
  const hostQuestion = question ?? questions[0]
  const draftKey = !id ? topicPrefix + '.' + topicScope : questionId ? supplementKey + '.' + questionId : supplementKey
  const showMeeting = !!id || restorePending
  useLayoutEffect(() => { onMeetingChange(showMeeting) }, [showMeeting, onMeetingChange])
  useEffect(() => {
    if (!loading && !restorePending) onReminder(meetingReminder(state))
  }, [state, loading, restorePending, onReminder])
  useLayoutEffect(() => {
    if (!id || restoredView.current === id) return
    restoredView.current = id
    const rememberedRound = Number(saved(viewKey + '.round'))
    setHistoryRound(rememberedRound > 0 && rememberedRound < round ? rememberedRound : null)
  }, [id, viewKey, round]) // A live round follows until the reader explicitly selects an older one.
  const changeRound = useCallback((value: number) => {
    const pinned = value < round ? value : null
    setHistoryRound(pinned)
    save(viewKey + '.round', pinned ? String(pinned) : null)
  }, [round, viewKey])
  const chooseTarget = (value: string) => { setTarget({ round, id: value }); save(supplementKey + '.target', value) }
  useEffect(() => {
    if (requestedQuestion && requestedQuestion !== appliedReminder.current && id === requestedQuestion.sessionId) {
      appliedReminder.current = requestedQuestion
      closeIslandCompanion('roundtable-minutes')
      changeRound(round)
      setTarget({ round, id: requestedQuestion.questionId })
      setJump('roundtable-question')
    }
  }, [requestedQuestion, id, round, changeRound]) // The reminder addresses one specific question at activation time.
  const showStatement = (number: number, anchor: string) => {
    changeRound(number)
    setJump(anchor)
  }
  const sourceCard = (cardId: string) => {
    const card = state?.cards.find(item => item.id === cardId)
    if (card) showStatement(roundOf(card.roundId), cardAnchor(card.id))
  }
  const beginNewTopic = () => {
    closeIslandCompanion('roundtable-minutes')
    setHistoryRound(null)
    setTarget(null)
    meeting.newTopic()
  }
  const api = window.electron.roundtable
  const finish = async () => {
    if (more.current) more.current.open = false
    if (api && id && await meeting.update(sessionId => api.end(sessionId))) {
      save(viewKey, 'minutes')
      if (visibleMeeting.current === id) useIslandStore.setState({ companionToolId: 'roundtable-minutes' })
    }
  }
  if (!visible) return null
  const failure = meeting.error && <div className="rt-error" role="alert">
    {meeting.error === 'save-failed' ? t('roundtable.lifecycle.saveFailed') : meeting.error === 'missing-events' ? t('room.missingEvents') : meeting.error}
    {meeting.needsRefresh && <button onClick={() => void meeting.refresh()}>{t('room.retry')}</button>}
  </div>
  const composer = <RoundtableComposer key={draftKey} draftKey={draftKey} legacyKey={!id ? topicPrefix : undefined} seed={meeting.pendingDraft(draftKey) ?? (!id ? topicSeed : undefined)}
    label={t(!id ? 'room.topic' : question ? 'room.answerHost' : 'room.supplement')}
    action={t(!id ? 'room.start' : question ? 'room.answerContinue' : 'room.continue')} receipt={receipt} focusInput={!jump}
    enabled={!!api && !loading && !busy && !restorePending && (!state || state.phase !== 'running' && state.phase !== 'ended')}
    allowEmpty={!!id && !question} onSubmit={text => void meeting.send(draftKey, text, resourceController.resources, questionId)}
    choice={questions.length > 0 && <select aria-label={t('room.target')} value={questionId ?? 'supplement'} onChange={event => chooseTarget(event.target.value)}>
      {questions.map((item, index) => <option key={item.id} value={'q-' + item.id}>{t('room.question', { count: index + 1 })} · {item.content}</option>)}
      <option value="supplement">{t('room.supplement')}</option>
    </select>} />
  if (!showMeeting) return topicHost && createPortal(<>{failure}{composer}</>, topicHost)
  if (!state || !id) return <div className="rt-loading" role="status">{failure || t('room.restoring')}</div>
  return <>
    <RoundtableMinutesCompanion key={id} state={state} viewKey={viewKey} busy={busy} onStatement={showStatement}
      onFinish={() => void finish()} onNewTopic={beginNewTopic}
      onAdopt={factId => { if (api?.adopt) void meeting.update(sessionId => api.adopt!(sessionId, factId)) }} />
    <section className="rt-room" aria-label={t('island.expanded.view.roundtable')} onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || !more.current?.open) return
      more.current.open = false
      more.current.querySelector('summary')?.focus()
      event.stopPropagation()
    }}>
      {failure}
      <header className="rt-agenda">
        <div className="rt-meeting-meta">
          <p className="rt-phase" role="status"><i data-phase={past ? 'history' : state.phase} />
            {t(past ? 'room.readingRound' : awaiting && questions.length ? 'room.waiting' : 'room.phases.' + state.phase, { count: readRound })}</p>
          <RoundtableWorkspaces resources={state.workspaceResources} />
        </div>
        <h2 dir="auto">{meetingTopic(state)}</h2>
        <nav className="rt-round-nav" aria-label={t('room.chooseRound')}>
          <button type="button" disabled={readRound <= 1} onClick={() => changeRound(readRound - 1)}><ChevronLeft size={13} />{t('room.previousRound')}</button>
          <select aria-label={t('room.chooseRound')} value={readRound} onChange={event => changeRound(Number(event.target.value))}>
            {Array.from({ length: round }, (_, i) => <option key={i} value={i + 1}>{t('room.roundPosition', { count: i + 1, total: round })}</option>)}
          </select>
          <button type="button" disabled={!past} onClick={() => changeRound(readRound + 1)}>{t('room.nextRound')}<ChevronRight size={13} /></button>
        </nav>
        <details ref={more} className="rt-more"><summary aria-label={t('room.options')}><MoreHorizontal size={17} /></summary><div>
          {state.phase === 'ended' ? <button onClick={beginNewTopic}>{t('room.newTopic')}</button>
            : <button disabled={busy || state.phase === 'running'} onClick={() => void finish()}>{t('room.finish')}</button>}
        </div></details>
      </header>
      <div ref={scroll} className="rt-reader" onScroll={event => save(scrollKey, String(event.currentTarget.scrollTop))}>
        <Suspense fallback={<p role="status">{t('room.loading')}</p>}>
          <RoundtableDiscussion state={state} round={readRound} work={work} onSource={sourceCard} />
          {!past && (state.phase === 'failed' || state.phase === 'interrupted') && state.errors.length > 0 && <p className="rt-error">{state.errors.at(-1)}</p>}
          <ReadingPosition scroll={scroll} scrollKey={scrollKey} jump={jump} onJump={setJump} />
        </Suspense>
      </div>
      {past ? <div className="rt-history-footer"><button type="button" onClick={() => changeRound(round)}>{t('room.returnToRound', { count: round })}<ChevronRight size={14} /></button></div> : <>
        {hostQuestion && <div className="rt-host-question" id="roundtable-question" tabIndex={-1}><JanusCompanion pose="attention" direction={1} />
          <div><strong>{t('room.roles.host')}</strong><p dir="auto">{hostQuestion.content}</p></div></div>}
        {state.phase !== 'ended' && composer}
      </>}
    </section>
  </>
}
