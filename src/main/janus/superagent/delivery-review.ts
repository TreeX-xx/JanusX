// weave:agent-superagent-delivery-review
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { createReportReviewer } from '@janus-agent/janus-agent/superagent/report-reviewer'
import type { ReportReviewer } from '@janus-agent/janus-agent/superagent/reviews'
import { capabilityPromptParts } from '../../../shared/conversation-capabilities'

type ReviewPorts = Pick<ChatTurnPorts, 'model' | 'streamTextFn'>
// Only the current user instruction can opt in. Ordinary testing belongs to the Worker.
export function requestsEvidenceReview(input: string) {
  const independent = /(?:独立|深度|单独)(?:地|再)?(?:进行|做)?(?:一次)?(?:复核|验收|验证|检查|核实|审查)|(?:independent(?:ly)?|in[- ]depth|deep)\s+(?:verif\w+|check|review|audit|inspect|validation)/iu
  const required = /(?:请|需要|要求|必须|完成后再?)验收|(?:必须|务必)(?:通过|跑通)(?:(?:全部|所有)的?)?测试|(?:测试|检查)(?:必须)?(?:都|全部)?通过(?:后)?才(?:能|可)交付|\b(?:must pass all tests|all tests must pass)\b/iu
  const negated = /(?:不用|不必|不要|无需|不需要|跳过|取消|禁止|不做|不要求|关闭|别|\b(?:no|not|without|skip|don't)\b).{0,32}$|不$/iu
  return input.split(/[。！？；，,\n.!?;]/u).some(clause => {
    const match = independent.exec(clause) ?? required.exec(clause)
    if (!match) return false
    const prefix = clause.slice(0, match.index)
    return !negated.test(prefix) && !/(?:为什么|什么是|是否|如何|怎么|例如|比如|[“「"])\s*$/u.test(prefix)
  })
}

export function createDeliveryReviewer(ports: ReviewPorts, deep: ReportReviewer = createReportReviewer(ports)): ReportReviewer {
  return async (request, signal) => {
    const { detail, report, context } = request
    const { work } = detail, assignment = work.assignment
    if (!assignment || work.closedAt !== null || report.workId !== work.id || report.workspaceId !== work.workspaceId ||
      report.kind !== 'ready' || report.id !== work.latestReportId ||
      report.executionId !== work.latestExecutionId || report.assignmentRevision !== assignment.revision ||
      !report.availableInputIds?.includes(assignment.inputId)) throw new Error('Stale delivery')
    if (!assignment.outcome || assignment.outcomeInputId !== assignment.inputId)
      throw new Error('Independent review requires current acceptance criteria')
    // Recheck persisted assignments made by older clients, which always supplied outcomes.
    if (!work.repairRound) {
      const input = detail.inputs.find(row => row.id === assignment.inputId)
      if (!input) throw new Error('Missing review input')
      const page = await context.read(work.workspaceId, { resourceId: input.resourceId }, 32_000, work.id)
      if (page.status !== 'available' || page.truncated || !requestsEvidenceReview(capabilityPromptParts(page.text).text))
        throw new Error('Independent review was not requested')
    }
    signal.throwIfAborted()
    return deep(request, signal)
  }
}
