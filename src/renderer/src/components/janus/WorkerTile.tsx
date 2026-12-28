import { adviceFor, AdvicePanel } from './WorkerAdvice'
import { codexHistoryFailure } from '../../../../shared/superagent-worker'
import { reviewUnavailable } from './deliveryStatus'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { AtSign, Check, ChevronRight, CircleAlert, CirclePause, ClipboardList, Clock3, Maximize2, Minimize2, Terminal } from 'lucide-react'
import type { JanusChatMessage } from '../../../../shared/ipc/janus-chat'
import { Button, ScrollArea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { pendingReportQuestion } from '@janus-agent/janus-agent/superagent/contracts/superagent'
import { isUserFacingReportSummary } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { TerminalPresetIcon } from '../ui/TerminalPresetIcon'
import { WorkCard, useWorkContext } from './SuperAgentWork'
import { WorkerBranch, WorkerElapsed } from './WorkerMetadata'
import { WorkerManagement } from './WorkerManagement'
import { RecoveryAction, RecoveryChanges, RecoveryReport, SavedWorkerTurn, useWorkerEvidence } from './WorkerRecovery'
import { WorkerReportCard } from './WorkerReportCard'
import { WorkerAnswerDetails } from './WorkerQuestionCard'
import { WorkerPreviewActions } from './WorkerPreviewActions'
import { useSuperAgentHighlight } from './SuperAgentPresentation'
import { MarkdownContent, pauseFollowOnOutputScroll } from '../chat/ChatContent'
import { currentWorkerTurn, WorkerDetails, WorkerViews } from './WorkerInspection'
import { WorkerTurnOutput } from './WorkerTurnOutput'
import { useWorkflowScroll } from './WorkflowDrafts'
import { WorkflowEvidence } from './WorkflowLibrary'
import { workflowDecisionsFor, workflowDecisionState } from '../../../../shared/superagent-workflow'
import { boardStateKey, canSupplement, currentReport, gateId, needsDecision, workerRequestKey, type BoardItem } from './workerBoard'
import styles from './SuperAgentBoard.module.css'

interface TileProps {
  placement?: React.CSSProperties
  item: BoardItem
  items: BoardItem[]
  rootId: string
  followUp?: JanusChatMessage
  hidden: boolean
  expanded: boolean
  featured?: boolean
  selected: boolean
  trace(id?: string): void
  locate(id: string): void
  toggleZoom(): void
  supplement(): void
  proposal?: { letter: string; selected: boolean; pick(): void }
}

function Handoff({ item, items, locate }: Pick<TileProps, 'item' | 'items' | 'locate'>) {
  const { t } = useTranslation('janus')
  const flow = item.view?.workflow
  const gates = flow && item.node ? workflowDecisionsFor(flow, item.node.key)
    .filter(gate => gate.targets.includes(item.node!.key) || workflowDecisionState(flow, gate).choice) : []
  const parents = items.filter(parent => item.dependencies.includes(parent.id) && !gates.some(gate =>
    gate.targets.includes(item.node!.key) && gate.options.some(row => row.sourceKey === parent.node?.key)))
  if (!parents.length && !gates.length) return null
  const received = parents.filter(parent => parent.state === 'done').length
  return <div className={styles.handoff} data-handoff-count={received}>
    <div><span>{t('board.handoff')}</span>{!!parents.length && <span>{received}/{parents.length}</span>}</div>
    {flow && gates.map(gate => {
      const state = workflowDecisionState(flow, gate)
      const picked = gate.options.find(row => row.key === state.choice?.optionKey)
      return <Button key={gate.key} variant="plain" data-received-choice={picked?.key} title={gate.question} onClick={() => locate(gateId(gate.key))}>
        {picked ? <Check size={13} /> : <Clock3 size={12} />}<span>{picked ? t('orchestration.confirmed', { option: picked.label }) : gate.question}</span>
        <ChevronRight size={12} /></Button>
    })}
    {parents.map(parent => {
      const report = parent.state === 'done' && parent.view ? currentReport(parent.view) : undefined
      const summary = report && isUserFacingReportSummary(report.summary) ? report.summary : undefined
      return <Button key={parent.id} type="button" variant="plain" onClick={() => locate(parent.id)} data-received={parent.state === 'done'}>
        {parent.state === 'done' ? <Check size={13} /> : <Clock3 size={12} />}
        <span>{parent.title}{summary && <small>{summary}</small>}</span><small>{t(boardStateKey(parent))}</small>
        <ChevronRight size={12} />
      </Button>
    })}
  </div>
}

function TileOutput({ item, items, locate, mode }: Pick<TileProps, 'item' | 'items' | 'locate'> & { mode?: 'native' | 'details' }) {
  const { t } = useTranslation('janus')
  const { view, node, state } = item
  const work = view?.detail.work
  if (!view || !work) return <div className={styles.skeleton} aria-busy="true" aria-label={t('superagent.loadingContent')}><i /><i /><i /></div>
  const report = currentReport(view)
  const review = report && work.review?.reportId === report.id ? work.review : undefined
  const queue = view.schedule
  const handoff = <Handoff item={item} items={items} locate={locate} />
  if (state === 'waiting' || state === 'queued' || state === 'paused') return <>
    <p className={item.dependencies.length > 2 ? styles.manyParents : undefined}>{node?.goal || work.goal}</p>
    {handoff}
    {state === 'queued' && queue?.queuePosition && <small>{t('workflow.queuePosition', { position: queue.queuePosition })}</small>}
    {state === 'queued' && queue?.waitReason && <small>{t(`board.wait.${queue.waitReason}`)}</small>}
  </>
  if (state === 'blocked' && !(mode === 'native' && currentWorkerTurn(item))) return <>
    <p>{codexHistoryFailure(view.schedule?.diagnostic || view.worker?.diagnostic) ? t('superagent.historyDamaged')
      : view.schedule?.diagnostic?.includes('; specify includeChanges') ? t('superagent.existingChanges')
      : node?.diagnostic || view.workflow?.diagnostic || view.schedule?.diagnostic || view.worker?.diagnostic || review?.summary || report?.summary || t('board.state.blocked')}</p>
    {node && !node.reportId && work.latestReportId && <small>{t('board.invalid')}</small>}
  </>
  if (state === 'stopped') return <p>{t('board.state.stopped')}</p>
  const current = currentWorkerTurn(item)
  const native = mode === 'native'
  const goal = node?.goal || work.goal
  const summary = report && isUserFacingReportSummary(report.summary) ? report.summary : undefined
  const workspacePath = view.environment?.checkout.path ?? work.environmentSelection?.path
  const done = state === 'done'
  return <>
    {native && <div className={styles.assignment}><small>{t('board.assignment')}</small>{goal}</div>}
    {done && (!native || !current) && <MarkdownContent reply variant="conversation" content={summary || t('board.state.done')} workspacePath={workspacePath} />}
    {mode === 'details' ? !done && <p className={styles.workGoal}>{goal}</p>
      : current ? <WorkerTurnOutput key={JSON.stringify([current.worker.executionId, current.turnId])} worker={current.worker} turnId={current.turnId}
        done={done} workspacePath={workspacePath} goal={goal} native={native} />
        : !done && <p className={styles.goal}>{native ? t('board.awaitOutput') : goal}</p>}
    {handoff}
    {state === 'checking' && <small>{t('board.verifying')}</small>}
    {mode === 'details' && review &&
      <small>{reviewUnavailable(review) ? t('superagent.review.unavailable') : t(`superagent.review.${review.state}`) + ' · ' + review.summary}</small>}
    {review?.criteria?.map((row, index) => <details key={index} className={styles.criterion}>
      <summary>{row.status === 'verified' ? <Check size={12} /> : <CircleAlert size={12} />}<span>{row.criterion}</span>
        <small>{t(`superagent.reviewCriterion.${row.status}`)}</small></summary>
      {row.evidence.map((line, i) => <p key={i}>{line}</p>)}
    </details>)}
    {view.detail.deliveries.some(row => row.status === 'unknown') && <small>{t('superagent.unknownInput')}</small>}
  </>
}

function SupplementReceipt({ message, item }: { message: JanusChatMessage; item: BoardItem }) {
  const { t } = useTranslation('janus')
  const { view } = item
  // The topic acknowledgement only confirms host receipt. Only a matching
  // delivery record can confirm forwarding or incorporation by the Worker.
  const input = view?.detail.inputs.find(row => row.eventId === message.id && !row.answerTo)
  const delivery = input && view?.detail.deliveries.find(row => row.inputId === input.id)
  const status = delivery?.status ?? (message.context?.delivery === 'failed' ? 'failed'
    : message.context?.delivery === 'sent' ? 'received' : 'sending')
  return <details key={message.id} className={styles.supplement} data-supplement-status={status}>
    <summary>{t(`board.supplement.${status}`)}</summary>
    <p>{message.content}</p>
  </details>
}

// Native approvals, questions, reports and model settings retain the same IPC
// controls as saved work. Keep input fields mounted when zooming.
export function WorkerTile({ placement, item, items, rootId, followUp, hidden, expanded, featured, selected, trace, locate, toggleZoom, supplement, proposal }: TileProps) {
  const { t } = useTranslation('janus')
  const { id, title, state, view, node } = item
  const context = useWorkContext()
  const work = view?.detail.work, worker = view?.worker
  const engine = worker?.conversation.engine ?? work?.workerBackend ?? node?.workerBackend
  const checkout = view?.environment?.checkout
  const report = view && currentReport(view)
  const [selection, setSelection] = useState<'native' | 'details'>()
  const details = expanded && selection === 'details'
  // Keep the inspected report and open checks mounted while reading the native turn.
  const { kind: recovery, doc } = useWorkerEvidence(item, expanded && !!selection)
  const [shownReport, showReport] = useState<string>()
  const disclosureId = useId()
  const inlineReport = !expanded && recovery && doc && report
  const reportOpen = !!inlineReport && shownReport === inlineReport.id
  const decision = !recovery && view && needsDecision(view) && state !== 'waiting' && state !== 'done' && state !== 'stopped'
  const flow = view?.workflow
  // Actions address the original topic. The Design session belongs to the visible conversation.
  const conversationId = flow?.conversationId ?? rootId
  const proposals = flow?.decisions?.filter(gate => gate.options.some(option => node && option.sourceKey === node.key))
  const adopted = flow && proposals?.find(gate => {
    const { choice } = workflowDecisionState(flow, gate)
    return choice && gate.options.some(option => option.key === choice.optionKey && option.sourceKey === node?.key)
  })
  const showPreview = !!proposals?.length && state === 'done'
  const questionReport = decision && view ? pendingReportQuestion(view.detail.work, view.detail.reports) : undefined
  const readableReport = questionReport ?? report
  const highlight = useSuperAgentHighlight({ workIds:[id] })
  const panel = useRef<HTMLDivElement>(null), follow = useRef(true)
  const reveal = useRef<HTMLElement | null>(null)
  const positions = useRef({ native: 0, details: 0 })
  const tail = worker?.conversation.items.at(-1)
  useLayoutEffect(() => {
    if (!expanded) setSelection(undefined)
    positions.current = { native: 0, details: 0 }
  }, [expanded, worker?.executionId, worker?.conversation.turnId])
  function selectView(next: boolean) {
    if (next === details || !panel.current) return
    positions.current[details ? 'details' : 'native'] = panel.current.scrollTop
    setSelection(next ? 'details' : 'native')
  }
  function showNative(eventId?: string) {
    // Select only a mounted event from this tile. A replaced turn invalidates the target.
    const body = panel.current
    if (body && eventId) {
      reveal.current = body.querySelector<HTMLElement>(`[data-worker-event="${CSS.escape(eventId)}"]`)
    }
    selectView(false)
  }
  useLayoutEffect(() => {
    const body = panel.current, target = reveal.current
    reveal.current = null
    if (!expanded || !body) return
    if (!details && target && body.contains(target)) {
      follow.current = false
      const toggle = target.querySelector<HTMLElement>('summary.conversation-tool-toggle')
      if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
      ;(toggle ?? target).focus({ preventScroll: true })
      body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top - 16
    } else body.scrollTop = positions.current[details ? 'details' : 'native']
  }, [details, expanded])
  const requestKey = decision && view ? workerRequestKey(view) : undefined
  useLayoutEffect(() => {
    const body = panel.current
    if (body && (decision || state === 'done' || state === 'blocked')) body.scrollTop = 0
    follow.current = true
  }, [decision, requestKey, worker?.executionId, worker?.conversation.turnId, state])
  useWorkflowScroll('tile/' + id + '/' + (requestKey ?? node?.inputId ?? worker?.executionId ?? ''), panel)
  useLayoutEffect(() => {
    const body = panel.current
    if (body && !hidden && !decision && !details && follow.current && state === 'running') body.scrollTop = body.scrollHeight
  }, [decision, details, hidden, worker?.executionId, worker?.conversation.turnId, state, tail?.id, tail?.text, tail?.status])
  const refresh = () => context!.refresh(work!.workspaceId)
  const waitingForChoice = state === 'waiting' && view?.workflow?.decisions?.some(gate => gate.targets.includes(node!.key)
    && workflowDecisionState(view.workflow!, gate).ready && !workflowDecisionState(view.workflow!, gate).choice)
  const label = recovery ? t(`board.recovery.${recovery}`) : waitingForChoice ? t('orchestration.waitChoice') : adopted ? t('orchestration.adopted') : t(boardStateKey(item))
  const execution = node?.executionId ?? work?.latestExecutionId ?? worker?.executionId
  const resume = recovery && view && <RecoveryAction key={JSON.stringify([id, execution, report?.id, recovery])}
    kind={recovery} view={view} conversationId={conversationId} refresh={refresh} />
  const recoveryCopy = recovery === 'verification'
    ? (work?.review?.reportId === report?.id && work?.review?.summary) || report?.summary || t('board.verifyPending')
    : t(recovery === 'archived' ? 'board.archivedHint' : 'board.interruptedHint')
  const zoomLabel = t(expanded ? 'board.restore' : 'board.expand')
  const promptable = canSupplement(item)
  const project = view?.workspaceLabel ?? context?.workspaces.find(row => row.id === work?.workspaceId)?.label
  const turnId = decision && state === 'decision' && !worker?.restored && (!execution || worker?.executionId === execution) && worker?.conversation.turnId
  const messages = turnId ? worker?.conversation.items.filter(entry =>
    entry.turnId === turnId && entry.type === 'agentMessage' && entry.text.trim()) : undefined
  const questionContext = !questionReport && messages?.at(-1)?.text
  const progress = messages?.at(questionReport ? -1 : -2)?.text
  const supplementButton = promptable && <Button variant="plain" type="button" data-supplement="" aria-label={t('board.followUp', { title })} title={t('board.followUp', { title })} onClick={supplement}>
        <AtSign size={13} /><span>{t('board.add')}</span></Button>
  // Keep running output independently scrollable. Completed work leads with its summary.
  const pinnedPreview = featured && state !== 'done' && !recovery
  const preview = !hidden && work && <WorkerPreviewActions thumbnail reportOnly={showPreview} workspaceId={work.workspaceId} workId={work.id}
    conversationId={rootId} executionId={execution} resourceId={showPreview ? report?.resourceId : undefined} />
  return <article data-worker-view={expanded ? details ? 'details' : 'native' : undefined} className={styles.tile} style={placement} tabIndex={-1} hidden={hidden} data-board-key={id} data-board-work={work?.id}
    data-featured={featured || undefined} data-recovery={recovery}
    data-proposal={proposal?.letter} data-picked={proposal?.selected || undefined}
    data-board-state={state} data-selected={selected || undefined} data-expanded={expanded || undefined} data-decision={decision || undefined}
    aria-label={title} aria-busy={state === 'starting'} {...highlight}
    onMouseEnter={() => trace(id)} onMouseLeave={() => trace(undefined)}>
    <header>
      {engine === 'codex' || engine === 'claude' ? <TerminalPresetIcon preset={engine} style={{width:15,height:15}} /> : <Terminal size={15} />}
      <strong title={title}>{title}</strong>
      {(decision || expanded) && (engine === 'claude' || engine === 'codex') && <small>{engine === 'claude' ? 'Claude Code' : 'Codex'}</small>}
      {expanded && <WorkerViews details={details} select={selectView} />}
      <span className={styles.status} title={label}>{recovery === 'verification' ? <Clock3 size={14} /> : recovery ? <CirclePause size={14} /> :
        state === 'done' && !reviewUnavailable(work?.review) ? <Check size={13} aria-hidden="true" /> : <i />}{label}</span>
      {expanded && (resume || supplementButton)}
      <Button variant="plain" type="button" title={zoomLabel} aria-label={zoomLabel} aria-pressed={expanded} onClick={toggleZoom}>
        {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</Button>
    </header>
    <div className={styles.meta}>
      {(engine === 'claude' || engine === 'codex') && <small>{engine === 'claude' ? 'Claude Code' : 'Codex'}</small>}
      {project && <span title={project}>{project}</span>}
      {checkout && <WorkerBranch path={checkout.path} branch={checkout.branch} />}
    </div>
    {!expanded && pinnedPreview && <div className={styles.featuredPreview}>{preview}</div>}
    <ScrollArea ref={panel} className={styles.output} data-tile-output="" tabIndex={0} role="region" aria-label={decision ? t('superagent.decisions') : t('superagent.latestOutput')}
      onScrollCapture={event => { if (!details) pauseFollowOnOutputScroll(event, follow) }}
      onScroll={event => { const el = event.currentTarget; if (!details) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 22 }}>
      {!expanded && showPreview && preview}
      {view?.analysis && <details className={styles.requestOutput} data-analysis-work={view.analysis.work.id}>
        <summary>{t('board.previousAnalysis')}<span>{view.analysis.work.title}</span></summary>
        {view.analysis.report.kind === 'failure' && <small>{t('superagent.reportFailure')}</small>}
        {isUserFacingReportSummary(view.analysis.report.summary) && <p>{view.analysis.report.summary}</p>}
        <WorkerReportCard workId={view.analysis.work.id} workspaceId={view.analysis.work.workspaceId}
          title={view.analysis.work.title} summary={view.analysis.report.summary} resourceId={view.analysis.report.resourceId} buttonOnly="action" />
      </details>}
      {questionContext && <p className={styles.context} title={questionContext}>{questionContext}</p>}
      {decision && view && <WorkCard key={worker?.executionId ?? id} embedded mode="decisions" conversationId={conversationId} view={view} worker={worker} refresh={refresh} />}
      {!expanded && turnId && !!messages?.length && <details key={turnId} className={styles.requestOutput} data-request-output="">
        <summary>{t('superagent.latestOutput')}{progress && <span>{progress}</span>}</summary>
        <TileOutput item={item} items={items} locate={locate} />
      </details>}
      {recovery && !expanded ? <p>{recoveryCopy}</p> : expanded ? <>
        <div hidden={details} className={styles.native}>
          {recovery && view && worker?.restored ? <SavedWorkerTurn key={execution} view={view} /> :
            <TileOutput item={item} items={items} locate={locate} mode="native" />}
        </div>
        {selection && <div hidden={!details}>
          <WorkerDetails key={JSON.stringify([execution, worker?.conversation.turnId])} item={item} doc={doc} showNative={showNative}
            viewChanges={!recovery && work && checkout && context?.onViewChanges ? () => context.onViewChanges!(work.workspaceId, checkout.path) : undefined}>
            {recovery ? <p>{recoveryCopy}</p> : <TileOutput item={item} items={items} locate={locate} mode="details" />}
            {preview}
          </WorkerDetails>
        </div>}
      </> : (!decision || (state === 'blocked' && !view?.schedule?.diagnostic && !worker?.diagnostic)) &&
          <TileOutput item={item} items={items} locate={locate} />}
      {view && <AdvicePanel advice={adviceFor(view, 'issue')} />}
      {reportOpen && view && doc && <RecoveryReport doc={doc} view={view} id={disclosureId} />}
      {view && <WorkerAnswerDetails view={view} />}
      {followUp && <SupplementReceipt message={followUp} item={item} />}
      {view?.workflow?.knowledge?.length ? <WorkflowEvidence workspaceId={view.workflow.workspaceId}
        refs={view.workflow.knowledge.map(row => row.ref)} pinned={view.workflow.knowledge} /> : null}
      {!expanded && !showPreview && !pinnedPreview && preview}
    </ScrollArea>
    <footer>
      {!recovery && (worker ? <WorkerElapsed worker={worker} /> : <Clock3 size={11} aria-hidden="true" />)}
      {recovery && work && checkout && context?.onViewChanges && <RecoveryChanges item={item} doc={doc}
        viewChanges={() => context.onViewChanges!(work.workspaceId, checkout.path)} />}
      <span className={styles.spacer} />
      {!expanded && resume}
      {inlineReport ? <Button variant="plain" type="button" aria-controls={reportOpen ? disclosureId : undefined}
        aria-expanded={reportOpen} data-report-action="" onClick={() => showReport(reportOpen ? undefined : inlineReport.id)}>
        <ClipboardList size={14} /><span>{t(reportOpen ? 'superagent.collapseReport' : 'superagent.viewReport')}</span>
      </Button> :
        work && readableReport && <WorkerReportCard workId={work.id} workspaceId={work.workspaceId} title={title} summary={readableReport.summary} resourceId={readableReport.resourceId} buttonOnly="action" />}
      {adopted && <Button variant="plain" data-proposal-adopted="" onClick={() => locate(gateId(adopted.key))}>
        <Check size={12} />{t('orchestration.decisionReview')}</Button>}
      {proposal && <Button variant="plain" data-proposal-pick={proposal.letter} onClick={proposal.pick} aria-pressed={proposal.selected}>
        {proposal.selected && <Check size={12} />}{t(proposal.selected ? 'orchestration.picked' : 'orchestration.pick', { letter: proposal.letter })}</Button>}
      {view && <WorkerManagement title={title} recovery={!!recovery}>
        <WorkCard key={worker?.executionId ?? id} mode="management" conversationId={conversationId} view={view} worker={worker} refresh={refresh}
          showExecution={recovery ? () => { if (!expanded) toggleZoom(); else selectView(false) } : undefined} />
      </WorkerManagement>}
      {!expanded && supplementButton}
    </footer>
  </article>
}
