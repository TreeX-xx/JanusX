// weave:agent-superagent-advice
import type { SuperAgentReport, SuperAgentWork } from './superagent'
import type { SuperAgentWorkerSnapshot } from './superagent-worker'
import type { SuperAgentScheduleEntry } from './superagent-scheduling'
import type { SuperAgentWorkflow } from './superagent-workflow'

export type AdviceSource = { kind: 'request' | 'goal' | 'question' | 'diagnostic' | 'report' | 'review' | 'knowledge'; text: string }
export interface AdviceResult {
  reason: string
  suggestion: string
  draft?: string
  sources: AdviceSource[]
}
export type AdviceEvent = {
  key: string
  workId: string
  kind: 'question' | 'failure' | 'gap'
  requestId?: string | number
  reportId?: string
}
export type WorkerAdvice = AdviceEvent & ({ status: 'thinking' | 'unavailable' } | { status: 'ready'; result: AdviceResult })

export interface AdviceState {
  work: SuperAgentWork
  report?: SuperAgentReport
  worker?: SuperAgentWorkerSnapshot
  schedule?: SuperAgentScheduleEntry
  workflow?: SuperAgentWorkflow
  /** Latest delivery identity, including supplements received during the same execution. */
  inputId?: string
}

// The host decides which events to analyze. The card checks the same identity again
// because native events and durable updates can reach the window in either order.
export function adviceEvents({ work, report, worker, schedule, workflow, inputId }: AdviceState): AdviceEvent[] {
  const { id: workId, workspaceId, latestExecutionId, assignment } = work
  if (work.closedAt !== null || worker?.restored || worker?.retiredAt !== undefined ||
    (workflow && (workflow.workspaceId !== workspaceId || ['paused', 'stopping', 'stopped', 'completed', 'interrupted'].includes(workflow.state) ||
      workflow.nodes.some(node => node.workId === workId && ['waiting', 'stopped'].includes(node.state)))) ||
    (schedule && (schedule.workspaceId !== workspaceId || schedule.workId !== workId || schedule.paused ||
      (schedule.executionId && schedule.executionId !== latestExecutionId) ||
      ['queued', 'paused', 'awaiting-approval', 'starting', 'stopping', 'stopped', 'cancelled', 'closed'].includes(schedule.status))) ||
    (worker && (worker.workspaceId !== workspaceId || worker.workId !== workId || worker.executionId !== latestExecutionId ||
      ['stopping', 'stopped'].includes(worker.phase) || worker.commitRequest?.status === 'pending' ||
      worker.conversation.approvals.length || worker.conversation.startup))) return []

  const prefix = [workspaceId, workId, latestExecutionId, assignment?.revision, inputId]
  const event = (kind: AdviceEvent['kind'], ...parts: unknown[]): AdviceEvent =>
    ({ kind, workId, key: JSON.stringify([...prefix, kind, ...parts]) })
  const questions = worker?.conversation.questions ?? []
  if (worker && !worker.stopConfirmed && questions.length && !['failed', 'interrupted'].includes(worker.phase)) {
    return questions.filter(request => (request.status ?? 'pending') === 'pending' && request.questions.length &&
      !request.questions.some(q => q.secret)).map(request => ({
      ...event('question', worker.conversation.threadId, request.turnId ?? worker.conversation.turnId, request.id, request.version),
      requestId: request.id,
    }))
  }
  const current = report && report.id === work.latestReportId && report.workspaceId === workspaceId &&
    report.workId === workId && report.executionId === latestExecutionId &&
    (report.assignmentRevision === undefined || report.assignmentRevision === assignment?.revision) &&
    (!inputId || !report.availableInputIds || report.availableInputIds.includes(inputId)) ? report : undefined
  if (current?.kind === 'failure' || schedule?.status === 'failed' || schedule?.status === 'interrupted' ||
      worker?.phase === 'failed' || worker?.phase === 'interrupted') {
    const reportId = current?.kind === 'failure' ? current.id : undefined
    return [{ ...event('failure', schedule?.inputId ?? assignment?.inputId, reportId), reportId }]
  }
  if (current?.kind === 'question' && !work.questionResponses?.some(row => row.reportId === current.id))
    return [{ ...event('question', current.id), reportId: current.id }]
  const review = work.review
  if (current?.kind === 'ready' && review?.reportId === current.id && review.assignmentRevision === assignment?.revision &&
      (review.state === 'needs_supplement' || (review.state === 'unverified' && review.criteria?.some(row => row.status === 'unverified')) ||
       (review.state === 'changes_requested' && (work.repairRound ?? 0) >= (assignment?.outcome?.maxRepairRounds ?? 0))))
    return [{ ...event('gap', current.id, review.state, review.updatedAt), reportId: current.id }]
  if (schedule?.status === 'blocked' && schedule.diagnostic?.trim() && !schedule.operationId)
    return [event('failure', schedule.inputId, schedule.order)]
  return []
}
