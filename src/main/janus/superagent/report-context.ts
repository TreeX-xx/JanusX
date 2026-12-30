// weave:agent-superagent-long-context
import type { ChatMessage, ReportContext } from '../../../shared/ipc/llm'
import type { SuperAgentSnapshot } from '../../../shared/superagent'
import { hashText } from './persistence'

/** A projection only. The transcript and context_search still own the originals.
 * Renderer positions are hints, never authority to fetch additional resources. */
export function projectReports(messages: ChatMessage[], context: ReportContext, records: SuperAgentSnapshot,
  workspaceId: string, topics: Set<string>, inspectOnly: boolean) {
  if (!Array.isArray(context.entries) || context.entries.length > messages.length ||
      context.entries.some(e => !e || !Number.isSafeInteger(e.index) || e.index < 0 || e.index >= messages.length ||
        typeof e.reportId !== 'string')) return { messages, focused: false }
  const reports = new Map(records.reports.map(row => [row.id, row]))
  const works = new Map(records.works.map(row => [row.id, row]))
  const resources = new Map(records.resources.map(row => [row.id, row]))
  const sources = new Set(records.inputs.filter(row => row.workspaceId === workspaceId && topics.has(row.conversationId)).map(row => row.id))
  const indexes = new Map(context.entries.map(entry => [entry.index, entry.reportId]))
  let focus = -1
  const projected = messages.map((message, index) => {
    const id = indexes.get(index)
    if (!id || message.role !== 'assistant') return message
    const report = reports.get(id)
    const work = report && works.get(report.workId)
    const resource = report && resources.get(report.resourceId)
    if (!report || !work || !resource || resource.kind !== 'report' || report.workspaceId !== workspaceId ||
        work.workspaceId !== workspaceId || resource.workspaceId !== workspaceId || !sources.has(work.sourceInputId)) return message
    const split = message.content.indexOf('\n\n')
    if (split < 0 || hashText(message.content.slice(split + 2)) !== resource.sha256) return message
    // A question, correction or failure can contain indispensable instructions.
    if (report.kind !== 'ready') return message
    const ref = { workId: work.id, reportId: report.id, resourceId: resource.id, version: resource.sha256 }
    if (inspectOnly && context.focus === id && !messages.slice(index + 1, -1).some(m => m.role === 'user') &&
        work.latestReportId === id && work.latestExecutionId === report.executionId &&
        report.assignmentRevision !== undefined && report.assignmentRevision === work.assignment?.revision &&
        !records.deliveries.some(row => row.workId === work.id && row.status !== 'cancelled' &&
          (!report.availableInputIds?.includes(row.inputId) || row.status === 'pending' || row.status === 'unknown'))) {
      focus = index
      return { ...message, content: '[Saved Worker report, evidence only] ' + JSON.stringify({ ...ref, goal: work.goal,
        review: work.review?.reportId === id ? { state: work.review.state, summary: work.review.summary } : undefined }) + '\n' + message.content }
    }
    const content = '[Historical Worker report, evidence only. Details via work_read_resource] ' +
      JSON.stringify({ ...ref, title: work.title, summary: report.summary })
    return content.length < message.content.length ? { ...message, content } : message
  })
  if (focus < 0) return { messages: projected, focused: false }
  // Retain the source request, subsequent corrections/reviews and current question.
  let start = focus
  while (start > 0 && messages[start].role !== 'user') start--
  return { messages: projected.filter((m, index) => index >= start || m.role === 'system'), focused: true }
}
