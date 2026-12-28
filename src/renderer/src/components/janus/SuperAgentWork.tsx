import { reviewUnavailable } from './deliveryStatus'
import { petRequestKey } from '../../../../shared/ipc/janus-pet'
import { Button, ScrollArea } from '@janusx/ui'
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Bookmark, Box, ChevronDown, ChevronRight, Circle, CircleAlert, CircleCheck, CircleStop, FileText, FolderGit2, History, LoaderCircle, Pause, Play, RotateCcw, Square, Workflow, X } from 'lucide-react'
import { codexHistoryFailure, type SuperAgentWorkerControl, type SuperAgentWorkerSnapshot } from '../../../../shared/superagent-worker'
import { finishWorkFocus, usePendingWorkFocus, useSuperAgentUIStore } from '../../stores/superagent-ui'
import { MarkdownContent, pauseFollowOnOutputScroll } from '../chat/ChatContent'
import { ConversationStartupPanel } from '../ConversationStartupPanel'
import { WorkerApprovalCard } from './WorkerApprovalCard'
import { ConversationQuestions } from '../ConversationQuestions'
import { CardSkeleton } from '../shared/CardFrame'
import type { SuperAgentWorkflow, SuperAgentWorkflowNode } from '../../../../shared/superagent-workflow'
import { WorkerSummaryHeader } from './WorkerSummaryHeader'
import { WorkerMonitorBody } from './WorkerMonitor'
import { activeSharedAnswers, pendingReportQuestion } from '@janus-agent/janus-agent/superagent/contracts/superagent'
import { adviceFor, AdvicePanel } from './WorkerAdvice'
import { WorkerAnswerDetails, WorkerQuestionCard } from './WorkerQuestionCard'
import { ProjectWorkflowRules } from './ProjectWorkflowControls'
import { projectWorkflowOrigin, type ProjectWorkflowSelection } from '../../../../shared/project-workflow'
import { WorkerInbox } from './WorkerInbox'
import { WorkerReportCard, WorkerReportDialog } from './WorkerReportCard'
import { scopedWorkKey, SuperAgentPresentationProvider, useSuperAgentPresentation, useSuperAgentHighlight } from './SuperAgentPresentation'
import { WorkerDisclosure } from './WorkerDisclosure'
import { WorkerModelControls } from './WorkerModelControls'
import { workerHeadline, workerPrompt, workerReply, workerStream } from './workerPresentation'
import { WorkerBranch, WorkerElapsed } from './WorkerMetadata'
import { WorkerQueueControls } from './WorkerQueueControls'
import { WorkerScheduleContext } from './WorkerScheduleContext'
import { activeWorker, currentReport, needsDecision, workerRequestKey } from './workerBoard'
import { useWorkflowDraft } from './WorkflowDrafts'
import { useSuperAgentWorkFeed, type WorkView } from './useSuperAgentWorkFeed'
import '../shared/CardFrame.css'
import styles from './SuperAgentWork.module.css'
import card from './PlanCard.module.css'

type ViewChanges = (workspaceId: string, path: string) => Promise<void>
const WorkContext = createContext<(ReturnType<typeof useSuperAgentWorkFeed> & { onViewChanges?: ViewChanges }) | null>(null)
export const useWorkContext = () => useContext(WorkContext)
export function SuperAgentWorkProvider({ children, enabled = true, onViewChanges, revealConversation }: { children: ReactNode; enabled?: boolean; onViewChanges?: ViewChanges; revealConversation?(): void }) {
  const state = useSuperAgentWorkFeed(enabled)
  return <WorkContext.Provider value={{ ...state, onViewChanges }}><WorkerScheduleContext.Provider value={state.schedules}><SuperAgentPresentationProvider workspaces={state.workspaces} details={state.views.map(view => view.detail)} revealConversation={revealConversation}>{children}<WorkerReportDialog /></SuperAgentPresentationProvider></WorkerScheduleContext.Provider></WorkContext.Provider>
}

export function SuperAgentWorkHeader() {
  const { t } = useTranslation('janus')
  const state = useContext(WorkContext)
  const schedule = state?.schedule
  return <header className={styles.panelHeader} data-work-summary="">
    <div className={styles.panelHeading} data-work-occupancy="">
      <strong>{t('superagent.activity')}</strong>
      {schedule && <span className={styles.capacityInfo} title={t('superagent.capacitySummary', { occupied: schedule.occupied, capacity: schedule.maxConcurrentWorkers })}>
        {t('superagent.capacityOccupied', { occupied: schedule.occupied, capacity: schedule.maxConcurrentWorkers })}
      </span>}
    </div>
    {state?.workspaces.length === 1 && <span className={styles.workspaceName} title={state.workspaces[0].name}>{state.workspaces[0].name}</span>}
  </header>
}

export function SuperAgentWork({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation('janus')
  const state = useContext(WorkContext)
  const pending = useSuperAgentUIStore(value => value.inbox.some(row => row.readAt === undefined))
  if (!state) return <SuperAgentWorkProvider><SuperAgentWork conversationId={conversationId} /></SuperAgentWorkProvider>
  const { api, workspaces, loading, views, workflows,
    setLimit, total, error, refresh } = state

  if (loading) return <section className={styles.work} aria-label={t('superagent.heading')}>
    <div className={styles.loading} data-worker-loading=""><CardSkeleton label={t('superagent.loadingContent')} /></div>
  </section>
  if (!api || !workspaces.length) return <p className={styles.empty}>{t(workspaces.length ? 'superagent.workersUnavailable' : 'superagent.chooseWorkspace')}</p>
  return <section className={`${styles.work} ${styles.workReady}`} aria-label={t('superagent.heading')}>
    <WorkerInbox workspaces={workspaces} />
    {!pending && !views.length && !workflows.length && !error && <div className={styles.empty} data-worker-empty=""><Box size={24} aria-hidden="true" /><strong>{t('superagent.noWorkers')}</strong><p>{t('superagent.startHint')}</p></div>}
    {error && <p role="alert">{error}</p>}
    <div className={styles.workList}>
    {workflows.map(flow => <WorkflowCard key={scopedWorkKey(flow.workspaceId, flow.id)} flow={flow} refresh={() => refresh(flow.workspaceId)}>
      {flow.nodes.map(node => { const view = views.find(row => row.detail.work.workspaceId === flow.workspaceId && row.detail.work.id === node.workId); return view && <WorkCard key={view.detail.work.id} view={view} mode="status"
        conversationId={conversationId} worker={view.worker} refresh={() => refresh(flow.workspaceId)} /> })}
    </WorkflowCard>)}
    {(['running', 'queued', 'attention', 'completed'] as const).flatMap(group => {
      const items = views.filter(view => !view.workflow && workGroup(view, view.worker) === group)
        .sort((a, b) => (a.schedule?.queuePosition ?? Infinity) - (b.schedule?.queuePosition ?? Infinity) || (a.schedule?.order ?? 0) - (b.schedule?.order ?? 0))
      if (!items.length) return []
      // Keep cards as keyed siblings so changing groups preserves open controls, errors and draft answers.
      return [<h3 key={group} id={`work-group-${group}`} className={styles.groupHeading}>{t(`superagent.queue.group.${group}`)} <span>{items.length}</span></h3>,
        ...items.map(view => <WorkCard key={scopedWorkKey(view.detail.work.workspaceId, view.detail.work.id)} view={view} mode="status" group={group}
          conversationId={conversationId} worker={view.worker} refresh={() => refresh(view.detail.work.workspaceId)} />)]
    })}</div>
    {total > views.length && <button onClick={() => setLimit(value => value + 10)}>{t('superagent.more')}</button>}
  </section>
}

export function useWorkflowControl(flow: SuperAgentWorkflow, refresh: () => Promise<void>) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [confirmStop, setConfirmStop] = useState(false)
  const lock = useRef(false)
  const control = async (action: 'pause' | 'resume' | 'stop') => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try {
      await window.electron.superAgent!.controlWorkflow({ workspaceId: flow.workspaceId, workflowId: flow.id, expectedRevision: flow.revision, action })
      setConfirmStop(false)
    } catch (error) { setError(String(error)) }
    finally { await refresh(); lock.current = false; setBusy(false) }
  }
  return { busy, error, control, confirmStop, setConfirmStop }
}

function WorkflowCard({ flow, refresh, children }: { flow: SuperAgentWorkflow; refresh(): Promise<void>; children: ReactNode }) {
  const { t } = useTranslation('janus')
  const [expanded, setExpanded] = useState(false)
  const { busy, error, control, confirmStop, setConfirmStop } = useWorkflowControl(flow, refresh)
  const controlsId = 'workflow-monitor-' + useId()
  const state = useContext(WorkContext)
  const titleScope = state?.ambiguousTitles.has(flow.title) && state.workspaces.find(row => row.id === flow.workspaceId)?.label
  const origin = projectWorkflowOrigin(flow.key)
  const ended = ['completed', 'stopped'].includes(flow.state)
  return <article className={styles.workflow} data-workflow-id={flow.id} data-workspace-id={flow.workspaceId} data-state={flow.state} aria-label={flow.title}>
    <WorkerSummaryHeader title={flow.title} subtitle={[t('workflow.workers', { count: flow.nodes.length }), origin && t('projectWorkflow.version', { version: origin.version }), titleScope].filter(Boolean).join(' · ')} status={t(`workflow.state.${flow.state}`)} running={flow.state === 'running'} expanded={expanded} controlsId={controlsId} toggle={() => setExpanded(value => !value)} />
    <div className={styles.workflowChildren}>{children}</div>
    <div className={styles.workflowResult}><span>Janus</span><span>{flow.state === 'completed' ? t('workflow.delivered') : t('workflow.progress', { done: flow.nodes.filter(node => node.state === 'done').length, total: flow.nodes.length })}</span></div>
    <WorkerMonitorBody id={controlsId} expanded={expanded}><div className={styles.workflowDetails}>
      <p>{flow.goal}</p>
      <ol>{flow.nodes.map(node => <li key={node.key}><strong>{node.label}</strong><span>{node.dependencies.length ? t('workflow.after', { names: node.dependencies.map(key => flow.nodes.find(row => row.key === key)?.label).join('、') }) : t('workflow.independent')}</span></li>)}</ol>
      <p>{t('workflow.repair', { current: flow.repairRound, maximum: flow.maxRepairRounds })}</p>
      {flow.history.map(row => <div key={row.reportId} className={styles.handoff}><strong>{t('projectWorkflow.reportRound', { round: row.round + 1, step: flow.nodes.find(node => node.workId === row.workId)?.label })}</strong>
        <span>{row.summary}</span><WorkflowReportLink workspaceId={flow.workspaceId} workId={row.workId} reportId={row.reportId} /></div>)}
    </div></WorkerMonitorBody>
    {(error || flow.diagnostic) && <div className={styles.failure} role="alert">{flow.unsupportedDecision ? t('orchestration.upgrade') : error || flow.diagnostic}</div>}
    {!ended && !flow.unsupportedDecision && <div className={styles.workflowFooter}>
      <button type="button" className={styles.workflowDetailsButton} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{t('workflow.details')}</button>
      <span />
      {['running', 'paused', 'blocked', 'interrupted'].includes(flow.state) && <button type="button" className={styles.iconAction} disabled={busy} title={t(flow.state === 'running' ? 'workflow.pause' : 'workflow.resume')} aria-label={t(flow.state === 'running' ? 'workflow.pause' : 'workflow.resume')}
        onClick={() => void control(flow.state === 'running' ? 'pause' : 'resume')}>{flow.state === 'running' ? <Pause size={14} /> : <Play size={14} />}</button>}
      <button type="button" className={styles.iconAction} disabled={busy || flow.state === 'stopping'} title={t('workflow.stop')} aria-label={t('workflow.stop')} onClick={() => setConfirmStop(true)}><Square size={14} /></button>
    </div>}
    {confirmStop && <div className={styles.closeConfirm} role="group" aria-label={t('workflow.stop')}><p>{t('workflow.stopHint')}</p><div className={styles.confirmActions}>
      <button type="button" disabled={busy} onClick={() => setConfirmStop(false)}>{t('topics.cancel')}</button><button type="button" disabled={busy} onClick={() => void control('stop')}>{t('workflow.stop')}</button>
    </div></div>}
  </article>
}

function WorkflowReportLink({ workspaceId, workId, reportId }: { workspaceId: string; workId?: string; reportId?: string }) {
  const view = useContext(WorkContext)?.views.find(row => row.detail.work.workspaceId === workspaceId && row.detail.work.id === workId)
  const report = view?.detail.reports.find(row => row.id === reportId)
  if (!view || !report) return null
  return <WorkerReportCard title={view.detail.work.title} summary={report.summary} workspaceId={view.detail.work.workspaceId} workId={workId} resourceId={report.resourceId} buttonOnly />
}

type SelectWorkflow = (selection: ProjectWorkflowSelection) => void

export function SuperAgentWorkflowPlans({ conversationId, relatedConversationIds = [], onSelect }: { conversationId: string; relatedConversationIds?: string[]; onSelect?: SelectWorkflow }) {
  const state = useContext(WorkContext), { t } = useTranslation('janus')
  const plans = state?.workflows.filter(flow => flow.conversationId === conversationId || relatedConversationIds.includes(flow.conversationId)) ?? []
  if (!plans.length) return null
  return <section className={styles.planList} aria-label={t('workflow.plans')}>{plans.map(flow => <WorkflowPlan key={scopedWorkKey(flow.workspaceId, flow.id)} flow={flow} onSelect={onSelect} />)}</section>
}

/** Keep authored order among peers while placing prerequisites before their dependents. */
function workflowLayers(nodes: SuperAgentWorkflowNode[]) {
  const layers: SuperAgentWorkflowNode[][] = []
  const placed = new Set<string>()
  let remaining = nodes
  while (remaining.length) {
    const ready = remaining.filter(node => node.dependencies.every(key => placed.has(key)))
    if (!ready.length) return [...layers, ...remaining.map(node => [node])]
    layers.push(ready)
    ready.forEach(node => placed.add(node.key))
    remaining = remaining.filter(node => !placed.has(node.key))
  }
  return layers
}

function WorkflowPlan({ flow, onSelect }: { flow: SuperAgentWorkflow; onSelect?: SelectWorkflow }) {
  const { t } = useTranslation('janus'), [expanded, setExpanded] = useState<boolean>()
  const open = expanded ?? !['completed', 'stopped'].includes(flow.state)
  const origin = projectWorkflowOrigin(flow.key)
  const done = flow.nodes.filter(node => node.state === 'done').length
  const backend = flow.nodes[0]?.workerBackend
  const common = backend && flow.nodes.every(node => node.workerBackend === backend) ? backend : undefined
  const layers = workflowLayers(flow.nodes)
  const sequential = flow.nodes.length > 1 && layers.every(([node, peer], i) =>
    !peer && (!i || (node.dependencies.length === 1 && node.dependencies[0] === layers[i - 1][0].key)))
  return <details className={card.frame + ' ' + styles.plan} data-workflow-plan={flow.id} data-state={flow.state} open={open}>
    <summary className={card.heading} onClick={event => { event.preventDefault(); setExpanded(!open) }}>
      <span className={card.leading}><Workflow size={17} aria-hidden="true" /></span>
      <strong className={card.title}>{flow.title}{origin && ' · ' + t('projectWorkflow.version', { version: origin.version })}</strong>
      {!open && <span className={styles.planCount}>{done}/{flow.nodes.length}</span>}
      <span className={card.state} data-warning={['blocked', 'interrupted'].includes(flow.state)}>{t(`workflow.state.${flow.state}`)}</span>
      <ChevronDown size={15} aria-hidden="true" />
    </summary>
    <div className={styles.planMeta}>
      {common && <span>{common === 'claude' ? 'Claude Code' : 'Codex'}</span>}
      {sequential && <span>{t('continuity.inOrder', { count: flow.nodes.length })}</span>}
      <span>{t('workflow.progress', { done, total: flow.nodes.length })}</span>
    </div>
    {flow.goal && flow.goal !== flow.title && <p className={styles.planGoal}>{flow.goal}</p>}
    <ScrollArea className={styles.planSteps} data-sequential={sequential}>{layers.map(layer => <div key={layer[0].key} className={styles.planLayer}>
      {layer.length > 1 && <small className={styles.parallelLabel}>{t('projectWorkflow.parallel')}</small>}
      {layer.map(node => <WorkflowPlanNode key={node.key} node={node} flow={flow} showEngine={!common} />)}
    </div>)}</ScrollArea>
    <div className={styles.planRules}>{flow.unsupportedDecision ? t('orchestration.upgrade') : origin
      ? <ProjectWorkflowRules workspaceId={flow.workspaceId} id={origin.id} version={origin.version} onSelect={onSelect} />
      : onSelect && <Button variant="plain" className={styles.savePlan} onClick={() => onSelect({ workspaceId: flow.workspaceId, action: 'save', id: flow.id, name: flow.title })}>
        <span className={card.leading}><Bookmark size={15} aria-hidden="true" /></span>{t('projectWorkflow.saveRun')}
      </Button>}</div>
  </details>
}

function WorkflowPlanNode({ node, flow, showEngine }: { node: SuperAgentWorkflowNode; flow: SuperAgentWorkflow; showEngine: boolean }) {
  const { t } = useTranslation('janus'), presentation = useSuperAgentPresentation(), state = useContext(WorkContext)
  const [expanded, setExpanded] = useState(false)
  const canFocus = !!node.workId && !!presentation
  const canInspect = !canFocus && !!node.goal && node.goal !== node.label
  const highlight = useSuperAgentHighlight(node.workId ? { workIds: [scopedWorkKey(flow.workspaceId, node.workId)] } : null)
  const view = state?.views.find(row => row.detail.work.workspaceId === flow.workspaceId && row.detail.work.id === node.workId)
  const worker = view?.worker
  const decision = !!view && !!needsDecision(view, worker)
  const active = flow.state === 'running' && ['running', 'admitting'].includes(node.state)
  const pending = flow.nodes.filter(row => node.dependencies.includes(row.key) && row.state !== 'done')
  const status = node.diagnostic?.includes('Dependencies use different checkouts') ? t('projectWorkflow.integration')
    : decision ? t('projectWorkflow.needsAttention')
    : node.state === 'waiting' && pending.length ? t('projectWorkflow.waitingFor', { names: pending.map(row => row.label).join(', ') })
    : t(`workflow.node.${node.state}`)
  const redundant = !decision && !node.diagnostic && ((flow.state === 'stopped' && node.state === 'stopped')
    || (flow.state === 'completed' && node.state === 'done'))
  const Icon = decision || node.state === 'blocked' ? CircleAlert : active ? LoaderCircle
    : node.state === 'done' ? CircleCheck : node.state === 'stopped' ? CircleStop : Circle
  return <div className={styles.planItem}>
    <Button variant="plain" className={styles.planNode} data-current={active} data-decision={decision || undefined}
      data-state={node.state} disabled={!canFocus && !canInspect} aria-expanded={canInspect ? expanded : undefined} {...highlight}
      onClick={() => {
        if (canFocus && node.workId) presentation.focusWork(flow.workspaceId, node.workId, decision ? 'decisions' : undefined)
        else if (canInspect) setExpanded(value => !value)
      }}>
      <span className={styles.planSymbol}><Icon size={16} className={active && !decision ? styles.planSpinner : undefined} aria-hidden="true" /></span>
      <span className={styles.planLabel}>{node.label}{showEngine && node.workerBackend && <small> · {node.workerBackend === 'claude' ? 'Claude Code' : 'Codex'}</small>}</span>
      {!redundant && <small className={styles.planStatus}>{status}</small>}
      {(canFocus || canInspect) && <ChevronRight className={styles.planArrow} size={15} aria-hidden="true" />}
    </Button>
    {canInspect && expanded && <p className={styles.stepGoal}>{node.goal}</p>}
  </div>
}

export function SuperAgentDecisions({ conversationId, inline }: { conversationId: string; inline?: Set<string> }) {
  const state = useContext(WorkContext)
  const { t } = useTranslation('janus')
  if (!state) return null
  const pending = state.views.filter(view => needsDecision(view) && !inline?.has(scopedWorkKey(view.detail.work.workspaceId, view.detail.work.id)))
  if (!pending.length) return null
  return <section className={styles.work} aria-label={t('superagent.decisions')}>
    {pending.map(view => <WorkCard key={scopedWorkKey(view.detail.work.workspaceId, view.detail.work.id)} view={view} mode="decisions"
      conversationId={conversationId} worker={view.worker} refresh={() => state.refresh(view.detail.work.workspaceId)} />)}
  </section>
}


function isSettled(view: WorkView, worker?: SuperAgentWorkerSnapshot) {
  if (view.schedule && ['queued', 'paused', 'awaiting-approval', 'starting'].includes(view.schedule.status)) return false
  if (view.operation || pendingReportQuestion(view.detail.work, view.detail.reports) || view.schedule?.diagnostic || worker?.diagnostic
    || view.detail.reports.some(row => row.id === view.detail.work.latestReportId && row.kind === 'failure')
    || worker?.conversation.approvals.length || worker?.conversation.questions?.some(row => row.status === 'pending') || worker?.conversation.startup || worker?.conversation.needsTerminal || worker?.commitRequest?.status === 'pending') return false
  return (view.detail.work.closedAt !== null && (!worker || worker.stopConfirmed)) || worker?.phase === 'idle' || worker?.phase === 'ready'
}

function workGroup(view: WorkView, worker?: SuperAgentWorkerSnapshot): 'running' | 'queued' | 'attention' | 'completed' {
  if (view.schedule && ['queued', 'paused'].includes(view.schedule.status) && !view.schedule.occupiesSlot) return 'queued'
  const { work } = view.detail
  if (work.closedAt === null && work.review?.state === 'needs_supplement' && work.review.reportId === currentReport(view)?.id) return 'attention'
  if (view.operation || pendingReportQuestion(view.detail.work, view.detail.reports)
    || ['blocked', 'failed', 'interrupted', 'awaiting-approval'].includes(view.schedule?.status ?? '')
    || (worker?.phase === 'idle' && view.detail.work.closedAt === null && currentReport(view)?.kind === 'failure')
    || worker?.phase === 'failed' || worker?.phase === 'interrupted'
    || (worker && !worker.stopConfirmed && (worker.phase === 'waiting' || worker.conversation.approvals.length
      || worker.conversation.questions?.some(row => row.status === 'pending') || worker.conversation.startup || worker.conversation.needsTerminal || worker.commitRequest?.status === 'pending'))) return 'attention'
  if (view.schedule?.occupiesSlot || (worker && !worker.stopConfirmed) || view.schedule?.status === 'starting') return 'running'
  return 'completed'
}

export function WorkCard({ view, worker, conversationId, refresh, mode, group, embedded = false, showExecution }: { embedded?: boolean; view: WorkView; worker?: SuperAgentWorkerSnapshot; conversationId: string; refresh(): Promise<void>; mode: 'status' | 'decisions' | 'management'; group?: ReturnType<typeof workGroup>; showExecution?(): void }) {
  const { t } = useTranslation('janus'), api = window.electron.superAgent!
  const state = useContext(WorkContext)
  const onViewChanges = state?.onViewChanges
  const controlKey = mode === 'decisions' ? workerRequestKey(view) : undefined
  const [busy, setBusy] = useWorkflowDraft(controlKey && controlKey + '/busy', false)
  const [error, setError] = useWorkflowDraft(controlKey && controlKey + '/error', '')
  const [confirmClose, setConfirmClose] = useState(false)
  const cardId = useId()
  const controlsId = 'worker-monitor-' + cardId, promptId = 'worker-prompt-' + cardId
  const closeButton = useRef<HTMLButtonElement>(null)
  const [failureLog, setFailureLog] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [summaryExpanded, setSummaryExpanded] = useState(false)
  const managing = mode === 'management'
  const settled = isSettled(view, worker)
  const actionLock = useRef(false), retryEvent = useRef<string | null>(null)
  const { detail, report, operation, schedule } = view, work = detail.work
  const engine = (worker?.conversation.engine ?? work.workerBackend) === 'claude' ? 'claude' : 'codex'
  const engineName = engine === 'claude' ? 'Claude Code' : 'Codex'
  const highlight = useSuperAgentHighlight(managing ? null : { workIds: [scopedWorkKey(work.workspaceId, work.id)] })
  const workFocus = usePendingWorkFocus()
  const prompt = workerPrompt(worker)
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    let cancelled = false
    setFailureLog('')
    if (mode !== 'decisions' && worker?.phase === 'failed' && !worker.diagnostic) {
      void api.workerLog(work.workspaceId, worker.executionId).then(log => {
        if (!cancelled && log.available) setFailureLog(log.text.slice(-1500))
      }).catch(value => { if (!cancelled) setFailureLog(String(value)) })
    }
    return () => { cancelled = true }
  }, [api, mode, worker?.phase, worker?.diagnostic, worker?.executionId, work.workspaceId])
  useEffect(() => {
    if (mode !== (workFocus?.target ?? 'status') || workFocus?.workId !== work.id || workFocus.workspaceId !== work.workspaceId) return
    setExpanded(true); setSummaryExpanded(true)
    const frame = requestAnimationFrame(() => {
      const element = card.current
      if (!element || element.closest('[inert]') || !element.checkVisibility()) return
      element.focus({ preventScroll: true })
      element.scrollIntoView({ block: 'nearest' })
      finishWorkFocus(workFocus)
    })
    return () => cancelAnimationFrame(frame)
  }, [workFocus, work.id, work.workspaceId, mode])
  const run = async (action: () => Promise<unknown>) => {
    if (busy || actionLock.current) return
    actionLock.current = true
    setBusy(true); setError('')
    try { await action(); await refresh() } catch (value) { setError(String(value)); await refresh() } finally { actionLock.current = false; setBusy(false) }
  }
  type NativeAction = SuperAgentWorkerControl extends infer Control ? Control extends SuperAgentWorkerControl ? Omit<Control, 'workspaceId' | 'workId' | 'executionId'> : never : never
  const control = (action: NativeAction) => {
    if (worker) void run(() => api.controlWorker({ workspaceId: work.workspaceId, workId: work.id, executionId: worker.executionId, ...action }))
  }
  const active = worker && !!activeWorker(view, worker)
  const stream = workerStream(worker)
  const reply = workerReply(worker)
  const headline = workerHeadline(work.title, worker)
  const titleScope = state?.ambiguousTitles.has(headline) && view.workspaceLabel
  const checkout = view.environment?.checkout
  const streamPanel = useRef<HTMLDivElement>(null), followStream = useRef(true)
  const replyPanel = useRef<HTMLDivElement>(null), followReply = useRef(true)
  useLayoutEffect(() => {
    if (followStream.current && streamPanel.current) streamPanel.current.scrollTop = streamPanel.current.scrollHeight
  }, [stream.text])
  useLayoutEffect(() => {
    if (followReply.current && replyPanel.current) replyPanel.current.scrollTop = replyPanel.current.scrollHeight
  }, [reply.text])
  const pendingQuestion = pendingReportQuestion(work, detail.reports)
  const latestReport = detail.reports.find(row => row.id === work.latestReportId)
  const commit = worker?.commitRequest
  const phase = worker && !worker.stopConfirmed && work.closedAt !== null && !worker.restored && !['failed', 'interrupted'].includes(worker.phase) ? 'stopping'
    : worker && !worker.stopConfirmed && (worker.phase === 'failed' || worker.restored) ? worker.phase
    : work.closedAt !== null ? 'closed'
    : worker?.stopConfirmed && schedule && ['failed', 'blocked', 'queued', 'paused', 'cancelled', 'starting', 'awaiting-approval', 'stopped', 'interrupted'].includes(schedule.status)
      ? schedule.status : worker?.phase ?? schedule?.status
  const displayPhase = phase === 'idle' && pendingQuestion ? 'question' : phase === 'idle' && latestReport?.kind === 'failure' ? 'report-failed' : phase
  const diagnostic = error || schedule?.diagnostic || worker?.diagnostic || failureLog
  const historyFailure = codexHistoryFailure(diagnostic)
  const retryLabel = t(historyFailure ? 'superagent.retryHistory' : 'topics.retryWorker')
  const environmentBusy = diagnostic.includes('Environment is occupied by an active worker or terminal')
  const dirtyPath = diagnostic.match(/Existing changes in (.+?); specify includeChanges/)?.[1]
  const environmentPath = dirtyPath ?? work.environmentSelection?.path ?? view.environment?.checkout.path
  const uncertain = detail.deliveries.some(row => row.status === 'unknown')
  const pending = detail.deliveries.some(row => row.status === 'pending')
  const deliveryNotice = !['queued', 'paused'].includes(schedule?.status ?? '') &&
    (uncertain ? <p>{t('superagent.unknownInput')}</p> : pending && !dirtyPath && <p>{t('superagent.pendingInput')}</p>)
  const canStop = (worker && !worker.stopConfirmed) || ['awaiting-approval', 'starting'].includes(schedule?.status ?? '')
  const cancelClose = () => { setConfirmClose(false); requestAnimationFrame(() => closeButton.current?.focus()) }
  const actionButtons = !confirmClose && <>
    {!dirtyPath && !showExecution && !view.workflow && work.closedAt === null && ['failed', 'blocked', 'interrupted', 'stopped', 'report-failed'].includes(displayPhase ?? '') && (!worker || worker.stopConfirmed) && <button type="button" className={styles.iconAction} title={retryLabel} aria-label={retryLabel} disabled={busy} onClick={() => void run(async () => {
      retryEvent.current ??= crypto.randomUUID()
      await api.continueWorker({ workspaceId: work.workspaceId, conversationId: worker?.conversationId ?? conversationId,
        workId: work.id, eventId: retryEvent.current, text: t('topics.retryWorker') })
      retryEvent.current = null
    })}><RotateCcw size={14} aria-hidden="true" />{managing && retryLabel}</button>}
    {canStop && <button type="button" className={styles.iconAction} title={t('superagent.stop')} aria-label={t('superagent.stop')} disabled={busy || phase === 'stopping'}
      onClick={() => void run(() => api.controlWork({ workspaceId: work.workspaceId, conversationId, workId: work.id, expectedRevision: work.revision, action: 'stop' }))}><Square size={14} aria-hidden="true" />{managing && t('superagent.stop')}</button>}
    {work.closedAt === null && <button type="button" ref={closeButton} className={`${styles.iconAction} ${styles.closeWorkButton}`} title={t('superagent.close')} aria-label={t('superagent.close')} disabled={busy || phase === 'stopping'} onClick={() => setConfirmClose(true)}><X size={15} aria-hidden="true" />{managing && t('superagent.close')}</button>}
  </>
  const workRecords = <>
      {'accessMode' in detail && detail.accessMode === 'read-only' && <p>{t('superagent.analysisOnly')}</p>}
      <WorkerAnswerDetails view={view} />
      {view.workflow && view.node && view.node.dependencies.length > 0 && <div className={styles.handoff}><strong>{t('projectWorkflow.upstream')}</strong>
        {view.workflow.nodes.filter(row => view.node!.dependencies.includes(row.key)).map(row => <div key={row.key}>{row.label} · {t(`workflow.node.${row.state}`)} <WorkflowReportLink workspaceId={work.workspaceId} workId={row.workId} reportId={row.reportId} /></div>)}</div>}
      {work.review && <details data-worker-review={work.review.state}>
        <summary>{reviewUnavailable(work.review) ? t('superagent.review.unavailable') : t(`superagent.review.${work.review.state}`)}</summary>
        <p>{work.review.summary}</p>
        {work.review.findings.map((finding, index) => <p key={index}>{finding}</p>)}
        {work.review.criteria?.map((criterion, index) => <p key={index}>{t(`superagent.reviewCriterion.${criterion.status}`)} · {criterion.criterion}</p>)}
      </details>}
  </>
  const changes = view.environment && onViewChanges && <button type="button" disabled={busy}
        onClick={() => void run(() => onViewChanges(work.workspaceId, view.environment!.checkout.path))}>{managing && <FolderGit2 size={14} aria-hidden="true" />}{t('superagent.viewChanges')}{showExecution && <ChevronRight size={13} />}</button>
  const workTools = <>
    <WorkerPreviewActions workspaceId={work.workspaceId} workId={work.id} resourceId={latestReport?.resourceId} conversationId={conversationId}
      executionId={work.latestExecutionId ?? worker?.executionId} />
    <div className={styles.workerTools}>
    {worker && (!managing || active) && <WorkerModelControls key={worker.executionId} worker={worker} />}
    {managing && changes}
    {(!managing || prompt.text || (worker?.disabledExtensions.length ?? 0) > 0) && <button type="button" className={styles.workerToggle} title={t('superagent.latestPrompt')} aria-label={t('superagent.latestPrompt')} aria-expanded={expanded} aria-controls={promptId} onClick={() => setExpanded(value => !value)}>
      <FileText size={12} aria-hidden="true" /><span>{t(managing ? 'superagent.latestPrompt' : 'superagent.promptLabel')}</span><ChevronDown size={11} data-open={expanded} aria-hidden="true" />
    </button>}
    </div>
    <div className={styles.prompt} id={promptId} hidden={!expanded}>
      {!managing && <h3>{t('superagent.latestPrompt')}</h3>}
      {prompt.text ? <><p data-worker-prompt="">{prompt.text}</p>{prompt.truncated && <small>{t('superagent.streamTruncated')}</small>}</> : <p>{t('superagent.noPrompt')}</p>}
      {!managing && changes}
      {worker?.disabledExtensions.length ? <p>{t('superagent.extensions')}: {worker.disabledExtensions.join(', ')}</p> : null}
    </div>
    {schedule && <WorkerQueueControls entry={schedule} busy={busy} run={run} />}
    {deliveryNotice}
  </>
  return <article ref={card} role={mode === 'decisions' ? 'group' : undefined} className={styles.card} aria-label={work.title} data-work-id={work.id} data-workspace-id={work.workspaceId} data-phase={phase} data-presentation={mode}
    data-work-group={group} aria-describedby={group ? `work-group-${group}` : undefined} data-settled={settled} data-summary-expanded={summaryExpanded || confirmClose} tabIndex={mode === 'status' ? 0 : -1} {...highlight}>
    {mode === 'decisions' && !embedded && <div className={styles.heading}><strong>{work.title}{view.workspaceLabel && ' · ' + view.workspaceLabel}</strong><span role="status">{displayPhase ? t(`superagent.phase.${displayPhase}`) : t('superagent.history')}</span></div>}
    {managing && <>
      {showExecution ? <div className={styles.workerTools}>
        {changes}
        <Button variant="plain" type="button" onClick={event => {
          event.currentTarget.closest<HTMLElement>('[data-worker-management]')?.hidePopover()
          showExecution()
        }}><History size={14} />{t('board.openNative')}<ChevronRight size={13} /></Button>
      </div> : <>
        <div className={styles.manageHeading}>{work.title}</div>
        {workTools}
        {workRecords}
      </>}
      {!confirmClose && <div className={styles.manageActions}>{actionButtons}</div>}
    </>}
    {mode === 'status' && <>
    <div className={styles.workerOverview}>
      <WorkerSummaryHeader title={headline} engine={engine}
        running={Boolean(active && ['starting', 'running'].includes(phase ?? '') && workGroup(view, worker) === 'running' && (!view.node || ['running', 'admitting'].includes(view.node.state)))}
        subtitle={`${view.node?.label ?? 'Worker'} · ${engineName}${titleScope ? ' · ' + titleScope : ''}`}
        status={view.node?.state === 'waiting' ? view.workflow && ['paused', 'blocked', 'interrupted'].includes(view.workflow.state) ? t(`workflow.state.${view.workflow.state}`) : t(view.node.dependencies.length ? 'workflow.node.waiting' : 'workflow.node.admitting')
          : view.workflow?.state === 'paused' && !schedule?.occupiesSlot ? t('workflow.state.paused')
          : schedule?.status === 'queued' && schedule.queuePosition ? t('workflow.queuePosition', { position: schedule.queuePosition })
          : view.node && ['done', 'blocked', 'stopped'].includes(view.node.state) ? t(`workflow.node.${view.node.state}`)
          : work.review && work.review.reportId === latestReport?.id && work.review.state === 'needs_supplement' ? t('superagent.review.needs_supplement')
          : work.review && work.review.reportId === latestReport?.id && reviewUnavailable(work.review) ? t('board.delivered')
          : displayPhase ? t(`superagent.phase.${displayPhase}`) : t('superagent.history')}
        expanded={summaryExpanded} controlsId={controlsId} toggle={() => setSummaryExpanded(value => !value)}
        actions={latestReport && report && <WorkerReportCard title={work.title} summary={report} workspaceId={work.workspaceId} resourceId={latestReport.resourceId} workId={work.id} buttonOnly="icon" />} />
    </div>
    <WorkerMonitorBody id={controlsId} expanded={summaryExpanded}>
      <div className={styles.records}>
      {workRecords}
      <div className={styles.workerMeta}>{view.workspaceLabel && <span className={styles.workspaceName} title={view.workspaceLabel}>{view.workspaceLabel}</span>}{checkout?.branch && <WorkerBranch branch={checkout.branch} path={checkout.path} />}<WorkerElapsed worker={worker} /><div className={styles.headerActions}>{actionButtons}</div></div>
      <WorkerDisclosure label={t('superagent.latestOutput')}>
      <ScrollArea ref={replyPanel} className={styles.stream} data-worker-reply="" role="region" aria-label={t('superagent.latestOutput')} tabIndex={0}
        onScrollCapture={event => pauseFollowOnOutputScroll(event, followReply)}
        onScroll={event => { const el = event.currentTarget; followReply.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }}>
        {reply.text ? <MarkdownContent reply variant="conversation" content={reply.text} workspacePath={environmentPath}
          streaming={!!active && reply.streaming} /> : <span>{t('superagent.noOutput')}</span>}
        {reply.truncated && <small>{t('superagent.streamTruncated')}</small>}
      </ScrollArea>
      </WorkerDisclosure>
      <WorkerDisclosure label={t('superagent.currentCommand')}>
      <ScrollArea ref={streamPanel} className={`${styles.stream} ${styles.command}`} data-worker-stream="" data-running={stream.running && work.closedAt === null} role="region" aria-label={t('superagent.currentCommand')} tabIndex={0}
        onScroll={event => { const el = event.currentTarget; followStream.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }}>
        <span>{work.closedAt !== null ? t('superagent.streamStopped') : stream.text.trimEnd() || t(worker?.phase === 'failed' || worker?.restored || worker?.conversation.connection === 'disconnected' ? 'superagent.streamUnknown' : 'superagent.streamIdle')}</span>
        {stream.running && work.closedAt === null && <i className={styles.caret} aria-hidden="true" />}
        {stream.truncated && <small>{t('superagent.streamTruncated')}</small>}
      </ScrollArea>
      </WorkerDisclosure>
      </div>
    {workTools}
    </WorkerMonitorBody>
    </>}
    {mode === 'decisions' && (uncertain || !embedded) && deliveryNotice}
    {mode === 'decisions' && <>
    {!embedded && view.workflow && view.node && <p>{view.workflow.title} · {view.node.label}</p>}
    {pendingQuestion && <WorkerQuestionCard key={pendingQuestion.id} report={pendingQuestion} title={work.title} workflow={view.workflow} embedded={embedded}
      advice={adviceFor(view, 'question')} priorAnswers={activeSharedAnswers(work, detail.inputs)}
      conversationId={detail.inputs.find(row => row.id === work.sourceInputId)?.conversationId ?? conversationId} refresh={refresh} />}
    {work.closedAt === null && operation && <div className={styles.decision}>
      <strong>{t(`superagent.gitOperation.${operation.plan.kind}`)}</strong>
      <ScrollArea as="pre">{operation.plan.kind === 'create' ? `${operation.plan.targetPath}\n${operation.plan.branch}\n${operation.plan.baseRef} @ ${operation.plan.baseCommit}`
        : operation.plan.kind === 'merge' ? `${operation.plan.source.path} (${operation.plan.source.branch}) → ${operation.plan.target.path} (${operation.plan.target.branch})`
          : `${operation.plan.source.path} (${operation.plan.source.branch})`}</ScrollArea>
      {operation.plan.kind === 'create' && operation.plan.source.dirty && <p>{t('superagent.createCommittedOnly')}</p>}
      {operation.plan.kind === 'remove' && <p>{t('superagent.removeDetails', { count: operation.plan.unmergedCommits })}<br />{operation.plan.source.ignoredEntries.join('\n')}</p>}
      <button disabled={busy} onClick={() => void run(() => api.decideEnvironmentOperation({ workspaceId: work.workspaceId, operationId: operation.id, approved: false }))}>{t('superagent.decline')}</button>
      <button disabled={busy} onClick={() => void run(async () => {
        const result = await api.decideEnvironmentOperation({ workspaceId: work.workspaceId, operationId: operation.id, approved: true })
        if (result.status !== 'succeeded') throw new Error(result.message ?? result.status)
      })}>{t(operation.plan.kind === 'create' ? 'superagent.createAndStart' : 'superagent.approveOperation')}</button>
    </div>}
    {active && worker.conversation.startup && (worker.conversation.startup.status === 'cancelled'
      ? <button disabled={busy} onClick={() => control({ type: 'startup', command: { type: 'startup', startupId: worker.conversation.startup!.id, action: 'resume', controlEpoch: worker.conversation.controlEpoch } })}>{t('superagent.resumeSetup')}</button>
      : <ConversationStartupPanel engine={engineName} startup={worker.conversation.startup} epoch={worker.conversation.controlEpoch} busy={busy} action={async command => {
        if (command.type !== 'startup') return false
        setBusy(true); setError('')
        try { await api.controlWorker({ workspaceId: work.workspaceId, workId: work.id, executionId: worker.executionId, type: 'startup', command }); await refresh(); return true }
        catch (value) { setError(String(value)); return false } finally { setBusy(false) }
      }} />)}
    {active && worker.conversation.approvals.map(approval => <WorkerApprovalCard key={JSON.stringify([worker.executionId, approval.id])}
      petKey={petRequestKey('worker:' + worker.executionId, worker.conversation.threadId, 'approval', approval.id)}
      approval={approval} conversation={worker.conversation} engine={engine} embedded={embedded}
      disabled={busy || worker.conversation.connection !== 'ready'}
      onDecide={decision => control({ type: 'approve', requestId: approval.id, decision })} />)}
    {active && worker.conversation.questions?.map(request => {
      const key = JSON.stringify(['question', work.workspaceId, work.id, worker.executionId, worker.conversation.threadId,
        request.turnId ?? worker.conversation.turnId, request.id, request.version])
      return <ConversationQuestions key={key} request={request} draftKey={key} inline={embedded}
        hint={fill => <AdvicePanel advice={adviceFor(view, 'question', request.id)} fill={fill} />}
        petKey={petRequestKey('worker:' + worker.executionId, worker.conversation.threadId, 'question', request.id)}
        disabled={busy || worker.conversation.connection !== 'ready'}
        answer={answer => control({ type: 'answer', requestId: request.id, version: request.version, answer })} />
    })}
    {active && commit?.status === 'pending' && <div className={styles.decision} tabIndex={-1} data-pet-request={petRequestKey('worker:' + worker.executionId, 'commit', 'approval', commit.id)}>
      <strong>{t(commit.publish ? 'superagent.publishGit' : 'superagent.commit')}</strong><pre>{commit.publish ? JSON.stringify(commit.publish, null, 2) : commit.message}{'\n'}{commit.paths.join('\n')}{'\n'}{commit.head}</pre>
      {commit.changes.map(change => <details key={change.path}><summary>{change.path} ({change.bytes} B)</summary><pre>{change.patch}</pre>
        {change.truncated && <p>{t('superagent.diffTruncated')}</p>}<small>SHA-256: {change.sha256}</small></details>)}
      <button disabled={busy} onClick={() => control({ type: 'commit', requestId: commit.id, approved: false })}>{t('superagent.decline')}</button>
      <button disabled={busy} onClick={() => control({ type: 'commit', requestId: commit.id, approved: true })}>{t(commit.publish ? 'superagent.approveOperation' : 'superagent.allowCommit')}</button>
    </div>}
    {commit && commit.status !== 'pending' && <p>{t('superagent.commitResult', { status: commit.status })} {commit.commit} {commit.error}</p>}
    {active && worker.conversation.needsTerminal && <div className={styles.decision} role="alert">
      <p>{t('superagent.unsupported')}</p>
      {worker.conversation.error && <pre>{worker.conversation.error}</pre>}
    </div>}
    </>}
    {diagnostic && (!showExecution || error) && <div className={styles.failure} role="alert">
      {historyFailure ? <>
        <strong>{t('superagent.historyDamaged')}</strong>
        <p>{t('superagent.historyDamagedHint')}</p>
        <details><summary>{t('superagent.diagnosticDetails')}</summary><pre>{diagnostic}</pre></details>
      </> : dirtyPath || environmentBusy ? <>
        <strong>{t(dirtyPath ? 'superagent.existingChanges' : 'superagent.environmentBusy')}</strong>
        {environmentPath && <code className={styles.failurePath}>{environmentPath}</code>}
        <p>{t(dirtyPath ? 'superagent.existingChangesHint' : 'superagent.environmentBusyHint')}</p>
        {dirtyPath && !view.workflow && !detail.executions.length && !uncertain && pending && work.closedAt === null && schedule?.status === 'blocked' &&
          <Button type="button" variant="plain" disabled={busy} onClick={() => void run(async () => {
            retryEvent.current ??= crypto.randomUUID()
            await api.continueWorker({ workspaceId: work.workspaceId, conversationId, workId: work.id, eventId: retryEvent.current,
              accessMode: 'read-only', text: t('superagent.analyzeCurrent') })
            retryEvent.current = null
          })}>{t('superagent.analyzeCurrent')}</Button>}
        <details><summary>{t('superagent.diagnosticDetails')}</summary><pre>{diagnostic}</pre></details>
      </> : diagnostic}
    </div>}
    {!embedded && mode !== 'management' && <AdvicePanel advice={adviceFor(view, 'issue')} />}
    {(confirmClose || (mode === 'decisions' && !embedded)) && (work.closedAt === null || (worker && !worker.stopConfirmed)) && <div className={styles.workActions}>
      {confirmClose && work.closedAt === null ? <div className={styles.closeConfirm} role="group" aria-label={t('topics.confirmClose')}
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) cancelClose() } }}>
        <p>{t('topics.closeConfirm')}</p>
        <div className={styles.confirmActions}>
          <button type="button" autoFocus disabled={busy} onClick={cancelClose}>{t('topics.cancel')}</button>
          <button type="button" className={styles.confirmCloseButton} disabled={busy} onClick={() => void run(async () => {
            await api.controlWork({ workspaceId: work.workspaceId, conversationId: worker?.conversationId ?? conversationId, workId: work.id, expectedRevision: work.revision, action: 'close' })
            setConfirmClose(false)
          })}>{t('topics.confirmClose')}</button>
        </div>
      </div> : actionButtons}
    </div>}
  </article>
}
import { WorkerPreviewActions } from './WorkerPreviewActions'
