import { reviewUnavailable } from './deliveryStatus'
import { pendingReportQuestion } from '@janus-agent/janus-agent/superagent/contracts/superagent'
import { workflowDecisionState, type SuperAgentWorkflow, type SuperAgentWorkflowNode } from '../../../../shared/superagent-workflow'
import { projectWorkflowOrigin } from '../../../../shared/project-workflow'
import type { WorkView } from './useSuperAgentWorkFeed'
import { scopedWorkKey } from './SuperAgentPresentation'
import type { WorkGroup } from '../../../../shared/work-continuity'

export type BoardState = 'waiting' | 'queued' | 'paused' | 'starting' | 'running' | 'decision' | 'checking' | 'done' | 'blocked' | 'stopped'

export interface BoardItem {
  id: string
  title: string
  view?: WorkView
  node?: SuperAgentWorkflowNode
  dependencies: string[]
  state: BoardState
}

export interface BoardGroup {
  id: string
  flow?: SuperAgentWorkflow
  plan?: WorkGroup
  items: BoardItem[]
  createdAt: number
}

export function groupTitle(group: BoardGroup, fallback: string) {
  if (group.plan) return group.plan.title
  if (group.flow) return projectWorkflowOrigin(group.flow.key) ? group.flow.goal : group.flow.title || fallback
  return group.items.length === 1 ? group.items[0].title : group.items.slice(0, 2).map(item => item.title).join(' · ') || fallback
}

export function runNumber(group: BoardGroup, groups: BoardGroup[]) {
  const same = groups.filter(row => group.flow ? row.flow?.goal === group.flow.goal
    : !row.flow && groupTitle(row, '') === groupTitle(group, ''))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  return same.length > 1 ? same.findIndex(row => row.id === group.id) + 1 : undefined
}

export const gateId = (key: string) => 'decision:' + key

export function activeWorker(view: WorkView, worker = view.worker) {
  const execution = view.node?.executionId ?? view.detail.work.latestExecutionId
  return worker && !worker.restored && !worker.stopConfirmed && worker.retiredAt === undefined &&
    (!execution || execution === worker.executionId) && view.detail.work.closedAt === null &&
    !['stopping', 'failed', 'stopped', 'interrupted'].includes(worker.phase) ? worker : undefined
}

// Requests may follow each other without a change of turn or Worker status.
export function workerRequestKey({ detail: { work }, worker, operation }: WorkView) {
  const conversation = worker?.conversation
  return JSON.stringify(['requests', work.workspaceId, work.id, worker?.executionId, conversation?.threadId,
    conversation?.approvals.map(row => row.id), conversation?.questions?.map(row => [row.id, row.version]),
    worker?.commitRequest?.id, operation?.id, work.latestReportId])
}

// A waiting process alone is not evidence of an approval request. A report
// question, conversely, can still be answered after its native turn has ended.
export function workerRequest({ state, view }: Pick<BoardItem, 'state' | 'view'>) {
  if (state !== 'decision' || !view) return
  const active = activeWorker(view)
  const approval = !!(active?.conversation.approvals.length || active?.commitRequest?.status === 'pending' || view.operation)
  const answer = !!(active?.conversation.questions?.length || pendingReportQuestion(view.detail.work, view.detail.reports))
  if (approval && answer) return 'needsYou'
  if (approval) return 'waitingApproval'
  if (answer) return 'waitingAnswer'
}

export function boardStateKey(item: BoardItem) {
  if (!item.node && item.view) {
    const report = currentReport(item.view)
    if (item.state === 'blocked' && report?.kind === 'failure') return 'superagent.reportFailure'
    const review = item.view.detail.work.review
    if (review && review.reportId === report?.id) {
      if (item.state === 'done' && reviewUnavailable(review)) return 'board.delivered'
      if (item.state === 'blocked' && review.state === 'needs_supplement') return 'superagent.review.needs_supplement'
    }
  }
  const request = workerRequest(item)
  return request ? `orchestration.${request}` as const : `board.state.${item.state}` as const
}

export function runStatus({ flow, items }: BoardGroup) {
  const finished = flow ? ['completed', 'stopped'].includes(flow.state) : items.every(item => ['done','stopped'].includes(item.state))
  const gate = flow?.decisions?.find(gate => {
    const current = workflowDecisionState(flow, gate)
    return current.ready && !current.choice
  })
  const attention = items.find(item => item.state === 'decision' || item.state === 'blocked')
  const active = items.find(item => ['running','starting','checking'].includes(item.state))
  const waiting = items.filter(item => item.state === 'queued').sort((a, b) =>
    (a.view?.schedule?.queuePosition ?? Infinity) - (b.view?.schedule?.queuePosition ?? Infinity))[0]
  const held = items.find(item => item.state === 'paused')
  const current = attention ?? active ?? waiting ?? held ?? items.find(item => !['done', 'stopped'].includes(item.state))
  const question = current?.view && current.state === 'decision' && pendingReportQuestion(current.view.detail.work, current.view.detail.reports)
  const paused = flow?.state === 'paused' || flow?.state === 'interrupted' || flow?.state === 'blocked'
  const kind = finished ? 'done' : paused ? flow.state : gate ? 'pending'
    : attention?.state === 'blocked' ? 'blocked' : attention ? workerRequest(attention) ?? 'needsYou'
    : active ? 'running' : waiting ? 'queued' : held ? 'paused' : 'running'
  const bucket = finished ? 'done' : kind === 'queued' ? 'queued' : kind === 'running' ? 'running' : 'needsYou'
  return { finished, kind, bucket, current, gate, question, focus: gate && !paused ? gateId(gate.key) : current?.id,
    done: items.filter(item => item.state === 'done').length, position: waiting?.view?.schedule?.queuePosition } as const
}

export type OverviewRow = ReturnType<typeof runStatus> & { group: BoardGroup }

// Keep the switcher in its original order. Queue ranks belong to the scheduler,
// so filtering or grouping the overview must never renumber them.
export function boardOverview(groups: BoardGroup[]) {
  const runs: BoardGroup[] = []
  const sections: Record<'needsYou' | 'running' | 'queued', OverviewRow[]> = { needsYou: [], running: [], queued: [] }
  for (const group of groups) {
    const status = runStatus(group)
    if (status.bucket === 'done') continue
    runs.push(group)
    sections[status.bucket].push({ group, ...status })
  }
  sections.queued.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))
  return { runs, sections }
}

export function needsDecision(view: WorkView, worker = view.worker) {
  const active = activeWorker(view, worker)
  return !!(pendingReportQuestion(view.detail.work, view.detail.reports) || view.operation ||
    ['failed', 'blocked'].includes(view.schedule?.status ?? '') || worker?.phase === 'failed' ||
    (active && (active.conversation.approvals.length || active.conversation.questions?.length ||
      active.commitRequest?.status === 'pending' || active.conversation.startup || active.conversation.needsTerminal)))
}

// A prior report may still be readable during a repair or the next turn. Only
// associate it with the visible delivery if the host identities still agree.
export function currentReport(view: WorkView) {
  const { detail, worker, node } = view
  const { work } = detail
  const report = detail.reports.find(row => row.id === (node?.reportId ?? work.latestReportId))
  if (!report || (node && node.state !== 'done' && node.state !== 'running')) return
  const execution = node?.executionId ?? worker?.executionId ?? work.latestExecutionId
  if (execution && report.executionId !== execution) return
  if (work.assignment && (report.assignmentRevision !== work.assignment.revision ||
    !report.availableInputIds?.includes(work.assignment.inputId))) return
  return report
}

export function boardState(view?: WorkView, node = view?.node, flow = view?.workflow): BoardState {
  if (node?.state === 'done') return 'done'
  if (node?.state === 'stopped' || flow?.state === 'stopped') return 'stopped'
  // After a repair, waiting nodes may still carry the previous run's snapshot.
  if (node?.state === 'waiting') return flow?.state === 'paused' ? 'paused' : 'waiting'
  const worker = view?.worker, schedule = view?.schedule
  const status = schedule?.status
  if (view && !node && (!worker || worker.stopConfirmed)) {
    if (view.detail.work.closedAt !== null || status === 'closed' || status === 'cancelled' || status === 'stopped') return 'stopped'
    if (pendingReportQuestion(view.detail.work, view.detail.reports)) return 'decision'
    if (status === 'queued' || status === 'paused' || status === 'starting') return status
  }
  if (node?.state === 'blocked' || (status && ['failed','blocked','interrupted'].includes(status))
    || worker?.phase === 'failed' || worker?.phase === 'interrupted') return 'blocked'
  if (view && needsDecision(view)) return 'decision'
  if (status === 'paused' || status === 'queued') return status
  if (node?.state === 'queued' && !schedule?.occupiesSlot) return 'queued'
  if (worker && !worker.stopConfirmed && !worker.restored) {
    if (worker.phase === 'idle' && view && currentReport(view)?.kind === 'failure') return 'blocked'
    if (worker.phase === 'waiting') return 'decision'
    if (worker.phase === 'stopping' || worker.phase === 'ready' || (view && currentReport(view)?.kind === 'ready')) return 'checking'
    if (worker.phase === 'running') return 'running'
    return 'starting'
  }
  if (status === 'stopped' || status === 'closed' || status === 'cancelled' || (view && view.detail.work.closedAt !== null)) return 'stopped'
  if (node) return node.state === 'running' && worker?.stopConfirmed ? 'checking' : node.state === 'running' ? 'running' : 'starting'
  if (!view) return 'waiting'
  const report = currentReport(view)
  const review = report && view.detail.work.review?.reportId === report.id ? view.detail.work.review : undefined
  if (review && ['pending','reviewing','repairing'].includes(review.state)) return 'checking'
  if (review && !reviewUnavailable(review) && ['changes_requested','needs_supplement','unverified'].includes(review.state)) return 'blocked'
  if (report?.kind === 'failure') return 'blocked'
  if (report?.kind === 'ready' && (worker?.stopConfirmed || (!worker && status === 'ready'))) return 'done'
  if (status === 'running') return 'running'
  return worker?.stopConfirmed ? 'stopped' : 'starting'
}

export function canSupplement(item: BoardItem) {
  const { view, node, state } = item
  if (state === 'done') return !!view && !node && !view.workflow && view.detail.work.closedAt === null &&
    currentReport(view)?.kind === 'ready' && !needsDecision(view)
  const review = view?.detail.work.review
  const supplement = view && !node && review?.state === 'needs_supplement' && review.reportId === currentReport(view)?.id &&
    !needsDecision(view) && (!view.worker || view.worker.stopConfirmed) && !['interrupted','failed','blocked'].includes(view.schedule?.status ?? '')
  return view?.detail.work.closedAt === null && !workerRequest(item) && !['done','stopped'].includes(state) && (state !== 'blocked' || supplement)
    && (!node || !['done','blocked','stopped'].includes(node.state))
    && !['stopping','stopped','completed','blocked','interrupted'].includes(view.workflow?.state ?? '') && view.worker?.phase !== 'stopping'
}

// Only explicit per-project workflow, original input and delivery links place
// work on the current canvas. The work being inspected never changes routing.
export function groupsForConversation(ids: Set<string>, views: WorkView[], flows: SuperAgentWorkflow[], plans: WorkGroup[] = []): BoardGroup[] {
  const byKey = new Map(views.map(view => [scopedWorkKey(view.detail.work.workspaceId, view.detail.work.id), view]))
  const groups: BoardGroup[] = []
  for (const flow of flows) {
    if (!ids.has(flow.conversationId) || !flow.nodes.some(node => node.workId)) continue
    const key = (node: SuperAgentWorkflowNode) => scopedWorkKey(flow.workspaceId, node.workId ?? flow.id + '/' + node.key)
    const index = new Map(flow.nodes.map(node => [node.key, key(node)]))
    const items = flow.nodes.map(node => {
      const id = key(node), view = byKey.get(id)
      return { id, node, view, title: node.title || node.label,
        dependencies: node.dependencies.flatMap(dep => index.get(dep) ?? []), state: boardState(view, node, flow) }
    })
    groups.push({ id: scopedWorkKey(flow.workspaceId, flow.id), flow, items, createdAt: flow.createdAt })
  }
  // A follow-up can make a task visible here, but must never reparent it.
  // Separate project + original request pairs have independent lifetimes.
  const standalone = new Map<string, BoardGroup>()
  for (const [id, view] of byKey) {
    const { detail, worker, workflow, schedule } = view
    if (workflow || detail.work.closedAt !== null && (!worker || worker.stopConfirmed)) continue
    const related = new Set([detail.work.sourceInputId, ...detail.deliveries.map(row => row.inputId)])
    if (![worker?.conversationId, schedule?.conversationId].some(value => value && ids.has(value))
      && !detail.inputs.some(row => related.has(row.id) && ids.has(row.conversationId))) continue
    const { workspaceId, sourceInputId, title, createdAt } = detail.work
    const key = 'input:' + scopedWorkKey(workspaceId, view.analysis?.work.sourceInputId || sourceInputId || detail.work.id)
    const group: BoardGroup = standalone.get(key) ?? { id: key, items: [], createdAt }
    group.items.push({ id, title, view, dependencies: [], state: boardState(view) })
    group.createdAt = Math.min(group.createdAt, createdAt)
    standalone.set(key, group)
  }
  // Only declared dependencies in the same conversation can connect independent
  // Workers. A history reference or a matching title is not a running step.
  const available = new Map([...standalone.values()].flatMap(group => group.items.map(item => [item.id, item] as const)))
  for (const plan of plans) {
    if (!ids.has(plan.conversationId) || ['cancelled','stale','proposed'].includes(plan.state) ||
        plan.steps.length < 2) continue
    const members = new Map(plan.steps.flatMap(step => step.workId
      ? [[step.key, scopedWorkKey(step.workspaceId, step.workId)] as const] : []))
    const items: BoardItem[] = []
    for (const step of plan.steps) {
      const id = members.get(step.key), item = id && available.get(id)
      if (!item || (step.result && currentReport(item.view!)?.id !== step.result.reportId)) continue
      available.delete(item.id)
      items.push({ ...item, dependencies: step.dependencies.flatMap(key => members.get(key) ?? []) })
    }
    if (items.length) groups.push({ id: 'group:' + plan.id, plan, items, createdAt: plan.createdAt })
  }
  for (const group of standalone.values()) {
    group.items = group.items.filter(item => available.has(item.id))
    if (!group.items.length) continue
    group.items.sort((a, b) => a.view!.detail.work.createdAt - b.view!.detail.work.createdAt || a.id.localeCompare(b.id))
    groups.push(group)
  }
  const live = (group: BoardGroup) => group.items.some(item => !['done','stopped'].includes(item.state))
  return groups.sort((a, b) => Number(live(b)) - Number(live(a)) || b.createdAt - a.createdAt || a.id.localeCompare(b.id))
}

// weave:agent-superagent-parallel-view
// The canvas is a projection only. The overview and dispatch continue to use
// the real groups. Keep a finished sibling until the next batch starts.
export function parallelCanvas(groups: BoardGroup[], previous: string[], rootId: string) {
  const singles = groups.filter(group => !group.flow && !group.plan)
  const active = singles.filter(group => group.items.some(item =>
    !['done', 'stopped', 'blocked'].includes(item.state)))
  const old = new Set(previous)
  const joined = active.some(group => !old.has(group.id))
  // After reopening, restore only work whose execution actually overlapped
  // the latest one. A creation/update timestamp may be a queued or late review.
  const latestStart = previous.length || !singles.length ? 0 : Math.max(0, ...(active.length ? active : singles)
    .flatMap(group => group.items.map(({ view }) => view?.detail.executions.find(row =>
      row.id === view.detail.work.latestExecutionId)?.recordedAt ?? 0)))
  const members = singles.filter(group => (joined ? active.includes(group) : old.has(group.id)) ||
    latestStart && group.items.some(item => item.view && (currentReport(item.view)?.receivedAt ?? 0) >= latestStart))
    .sort((a,b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  const ids = members.map(row => row.id)
  const canvas: BoardGroup | undefined = members.length > 1
    ? { id: 'parallel:' + rootId, items: members.flatMap(row => row.items), createdAt: members.at(-1)!.createdAt }
    : members[0]
  return { ids, canvas, active: active.length > 0 }
}

/** Preserve dependency order even when the host lists a dependent first. */
export function orderedItems(items: BoardItem[]) {
  const remaining = new Map(items.map(item => [item.id, item]))
  const result: BoardItem[] = []
  while (remaining.size) {
    const peers = [...remaining.values()].filter(item => item.dependencies.every(id => !remaining.has(id)))
    if (!peers.length) return result.concat([...remaining.values()])
    for (const row of peers) { result.push(row); remaining.delete(row.id) }
  }
  return result
}

export function visibleItems(items: BoardItem[], limit: number, focus?: string, keepVisible?: (item: BoardItem) => boolean) {
  if (items.length <= limit) return items
  const selected = items.find(row => row.id === focus)
  const priority = new Set(keepVisible ? items.filter(keepVisible).map(row => row.id) : [])
  // A manual layout may have fewer slots than the work we must keep in view.
  // An explicit request to locate a card must still be able to reveal it.
  if (selected) priority.add(selected.id)
  const capacity = Math.max(limit, priority.size)
  if (selected) {
    const parents = items.filter(row => selected.dependencies.includes(row.id))
    const near = parents.find(row => row.state !== 'done') ?? parents[0] ?? items.find(row => row.dependencies.includes(selected.id))
    if (near) priority.add(near.id)
  }
  for (const item of items) if (item.state === 'decision' || item.state === 'blocked') priority.add(item.id)
  for (const item of items) if (['running','checking','starting'].includes(item.state)) priority.add(item.id)
  for (const item of items) priority.add(item.id)
  const visible = new Set([...priority].slice(0,capacity))
  return items.filter(item => visible.has(item.id))
}

export type BoardLinks = Array<[string, string[]]>

/** Keep a stable reading order in the DOM. On a wide canvas, place branching
 * and merging cards beside their neighbors to avoid crossing long connections.
 * Bounded local swaps handle at most eight workflow nodes, never token deltas. */
export function arrangeCards(links: BoardLinks, columns: number) {
  const order = links.map((_, i) => i)
  if (columns < 2 || links.length <= 3 || links.length > 8) return order
  const index = new Map(links.map(([id], i) => [id,i]))
  const edges = links.flatMap(([,deps],i) => deps.filter(key => index.has(key)).map(key => [index.get(key)!, i]))
  if (!edges.length) return order
  const score = (slots: number[]) => {
    let cost = 0
    const diagonals: [number,number,number][] = []
    for (const [from,to] of edges) {
      const a = slots[from], b = slots[to]
      const ax = a % columns, bx = b % columns
      const ay = Math.floor(a / columns), by = Math.floor(b / columns)
      const dx = bx - ax, dy = by - ay
      // Skipping a column/row consumes an extra routing lane. Prefer short
      // rightward links, but let split and merge points fan above and below.
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) cost += 70
      if (dx < 0) cost += 12
      if (dy < 0) cost += 3
      if (dx && dy) cost += 9
      if (dx) {
        const left = Math.min(ax, bx), y1 = dx > 0 ? ay : by, y2 = dx > 0 ? by : ay
        if (diagonals.some(([x,y,v]) => x === left && (y-y1)*(v-y2) < 0)) cost += 60
        diagonals.push([left,y1,y2])
      }
    }
    return cost + slots.reduce((sum, slot, i) => sum + Math.abs(i-slot) / 10,0)
  }
  let best = score(order)
  for (let pass = 0; pass < links.length; pass++) {
    let change: number[] | undefined
    for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length; b++) {
      const next = order.slice()
      next[a] = order[b]; next[b] = order[a]
      const candidate = score(next)
      if (candidate < best) { best = candidate; change = next }
    }
    if (!change) break
    order.splice(0,order.length,...change)
  }
  return order
}
