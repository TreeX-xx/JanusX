// weave:agent-superagent-orchestration
import { Check, CircleAlert, Clock3, CodeXml, MessageSquareText, Pause, RotateCcw, ScanLine, ShieldCheck, Terminal, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { workflowDecisionState, type SuperAgentWorkflow } from '../../../../shared/superagent-workflow'
import { boardStateKey, type BoardItem, type BoardState, type OverviewRow } from './workerBoard'
import { ProposalThumbnail } from './WorkflowDecision'
import { workflowGraph } from './workflowLayout'
import styles from './WorkflowOverview.module.css'

// A failed check resets the downstream steps before the host assigns their
// new round. Only mark repeat work when the previous delivery is recorded.
export function repeatStep(item?: BoardItem, flow?: SuperAgentWorkflow) {
  const node = item?.node
  if (!node) return item?.view?.detail.work.review?.state === 'repairing'
  if (node.role === 'other') return false
  return node.round > 0 || !!(flow?.repairRound && node.state === 'waiting' && node.workId &&
    flow.history.some(row => row.workId === node.workId && row.round < flow.repairRound))
}

type Step = {
  id: string; label: string; title: string; state: BoardState
  Icon: typeof Terminal; dependencies: string[]; repair?: boolean; proposals?: boolean
}

function StepBadge({ step }: { step: Step }) {
  const { state, Icon } = step
  const Badge = state === 'done' ? Check : state === 'queued' ? Clock3 : state === 'paused' ? Pause
    : state === 'blocked' ? CircleAlert : Icon
  return <span className={styles.step} data-step={state} title={step.title}>
    <i><Badge size={11} aria-hidden="true" /></i><span>{step.label}</span>
  </span>
}

/** A short window on the real graph. Adjacent independent tasks have no arrow.
 * Use the full thumbnail view for branches and edges outside this window. */
export function WorkflowTrace({ row }: { row: OverviewRow }) {
  const { t } = useTranslation('janus')
  const { group: { flow, items }, gate, current, kind } = row
  const pending = kind === 'pending' ? gate : undefined
  const steps: Step[] = []
  const addItem = (item: BoardItem, id: string, dependencies: string[]) => {
    const { node, state } = item
    const repeat = repeatStep(item, flow)
    const develop = node?.role === 'develop', test = node?.role === 'test'
    const label = develop ? t(repeat ? 'orchestration.runList.repair' : 'orchestration.develop')
      : test ? t(repeat ? 'orchestration.runList.retest' : 'orchestration.test') : node?.label || item.title
    const request = item === current && (kind === 'waitingAnswer' || kind === 'waitingApproval')
    let before = dependencies
    if (request) {
      const answering = kind === 'waitingAnswer'
      before = ['request/' + id]
      steps.push({ id: before[0], dependencies, label: t(answering ? 'orchestration.runList.answer' : 'orchestration.runList.approval'),
        title: t(`orchestration.${kind}`), Icon: answering ? MessageSquareText : ShieldCheck, state: 'decision' })
    } else if (repeat && develop && node?.workId && flow?.history.some(h => h.workId === node.workId && h.kind === 'ready' && h.round < flow.repairRound)) {
      const delivery = t('orchestration.runList.delivery')
      before = ['delivery/' + id]
      steps.push({ id: before[0], dependencies, label: delivery, title: delivery, Icon: Check, state: 'done' })
    }
    steps.push({ id, dependencies: before, label, title: item.title + ' · ' + t(boardStateKey(item)), state: request ? 'waiting' : state,
      Icon: develop ? repeat ? RotateCcw : CodeXml : test ? ScanLine : Terminal, repair: repeat && develop })
  }
  if (flow) {
    const byKey = new Map(items.map(item => [item.node?.key, item]))
    for (const node of workflowGraph(flow.nodes, flow.decisions)) {
      const item = byKey.get(node.key)
      if (node.gate) {
        const status = workflowDecisionState(flow, node.gate)
        const pair = node.gate === pending && node.gate.options.length === 2
        if (pair) steps.push({ id: 'options/' + node.key, dependencies: [], label: '', title: node.gate.question,
          Icon: UserRound, state: 'done', proposals: true })
        steps.push({ id: node.key, dependencies: pair ? ['options/' + node.key] : node.dependencies,
          label: t('orchestration.runList.choice'), title: node.gate.question, Icon: UserRound,
          state: status.choice ? 'done' : status.ready ? 'decision' : 'waiting' })
      } else if (item && !(pending?.options.length === 2 && pending.options.some(option => option.sourceKey === node.key))) {
        addItem(item, node.key, node.dependencies)
      }
    }
  } else {
    for (const item of items) addItem(item, item.id, item.dependencies)
  }
  const focus = pending?.key ?? current?.node?.key ?? current?.id
  const start = Math.max(0, Math.min(steps.length - 4, steps.findIndex(step => step.id === focus) - 1))
  const visible = steps.slice(start, start + 4)
  return <span className={styles.trace} data-workflow-trace="">
    {start > 0 && <small>…</small>}
    {visible.map((step, i) => <span key={step.id} className={styles.segment} data-phase={step.state}
      data-repair={step.repair || undefined}>
      {i > 0 && step.dependencies.includes(visible[i - 1].id) && <i className={styles.link} aria-hidden="true" />}
      {step.proposals && flow && pending
        ? <span className={styles.proposals} title={pending.options.map(option => option.label).join(' · ')} data-proposals="">
            {pending.options.map((option, index) => <ProposalThumbnail key={option.key} index={index} className={styles.thumb}
              item={items.find(item => item.node?.key === option.sourceKey)} conversationId={flow.conversationId} />)}
          </span>
        : <StepBadge step={step} />}
    </span>)}
    {steps.length > start + visible.length && <small>+{steps.length - start - visible.length}</small>}
  </span>
}
