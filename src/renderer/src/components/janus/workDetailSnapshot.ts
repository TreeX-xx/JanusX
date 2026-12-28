import { analysisPredecessor, type SuperAgentSnapshot, type SuperAgentWork, type SuperAgentWorkDetail } from '../../../../shared/superagent'

// Only fold a recorded, settled predecessor. A new execution, question,
// pending delivery or approval must always remain independently reachable.
export function implementationHistory(snapshot: SuperAgentSnapshot, protectedIds: Set<string>) {
  const works = new Map(snapshot.works.map(work => [work.id, work]))
  const reports = new Map((snapshot.reports ?? []).map(report => [report.id, report]))
  const pending = new Set((snapshot.deliveries ?? []).filter(d => d.status === 'pending' || d.status === 'unknown').map(d => d.workId))
  const folded = new Set<string>()
  const history = new Map<string, { work: SuperAgentWork; report: SuperAgentSnapshot['reports'][number] }>()
  for (const next of snapshot.works) {
    const id = analysisPredecessor(next)
    if (!id || protectedIds.has(id) || pending.has(id) || !next.assignment) continue
    const work = works.get(id)
    const report = work?.latestReportId && reports.get(work.latestReportId)
    if (!work || work.workspaceId !== next.workspaceId || work.workspaceId !== snapshot.workspaceId ||
      work.id === next.id || !report || report.workId !== id || report.kind === 'question' ||
      report.executionId !== work.latestExecutionId || report.assignmentRevision !== work.assignment?.revision ||
      report.receivedAt > next.createdAt) continue
    folded.add(id)
    history.set(next.id, { work, report })
  }
  return { folded, history }
}

function byWork<T extends { workspaceId: string; workId: string }>(workspaceId: string, rows: T[]) {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    if (row.workspaceId !== workspaceId) continue
    const group = groups.get(row.workId)
    if (group) group.push(row)
    else groups.set(row.workId, [row])
  }
  return groups
}

// Keep the same input and resource order as the durable store, even when a
// background input precedes the original instruction or appears in a delivery.
function byId<T extends { workspaceId: string; id: string }>(workspaceId: string, rows: T[]) {
  const index = new Map(rows.map((row, i) => [row.id, i]))
  return (ids: Set<string>) => [...ids].flatMap(id => index.get(id) ?? [])
    .sort((a, b) => a - b).map(i => rows[i]).filter(row => row.workspaceId === workspaceId)
}

/** The desktop sends a complete workspace snapshot. Build all visible cards
 * from that one published revision, without rereading records.json per card.
 * Summary-only hosts can still use workDetail. No original text is loaded. */
export function indexWorkDetails(snapshot: SuperAgentSnapshot, workspaceId: string) {
  if (!snapshot.deliveries || !snapshot.resources || !snapshot.executions || !snapshot.inputs || !snapshot.reports) return
  if (snapshot.workspaceId !== workspaceId) throw new Error('SuperAgent workspace changed while reading work')
  const deliveriesFor = byWork(workspaceId, snapshot.deliveries)
  const reportsFor = byWork(workspaceId, snapshot.reports)
  const executionsFor = byWork(workspaceId, snapshot.executions)
  const inputsFor = byId(workspaceId, snapshot.inputs)
  const resourcesFor = byId(workspaceId, snapshot.resources)
  return (work: SuperAgentWork): SuperAgentWorkDetail => {
    if (work.workspaceId !== workspaceId) throw new Error('Work belongs to another workspace')
    const deliveries = deliveriesFor.get(work.id) ?? [], reports = reportsFor.get(work.id) ?? []
    const inputs = inputsFor(new Set([work.sourceInputId, ...(work.assignment?.backgroundInputIds ?? []), ...deliveries.map(row => row.inputId)]))
    const resources = resourcesFor(new Set([...inputs, ...reports].map(row => row.resourceId)))
    return { workspaceId, revision: snapshot.revision, work, deliveries, inputs, reports, resources, executions: executionsFor.get(work.id) ?? [] }
  }
}
