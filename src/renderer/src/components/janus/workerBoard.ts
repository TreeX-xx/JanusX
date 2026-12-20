import { pendingReportQuestion } from '@janus-agent/janus-agent/superagent/contracts/superagent'
import type { SuperAgentWorkflow, SuperAgentWorkflowNode } from '../../../../shared/superagent-workflow'
import type { WorkView } from './useSuperAgentWorkFeed'
import { scopedWorkKey } from './SuperAgentPresentation'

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
  items: BoardItem[]
  createdAt: number
}

export function needsDecision(view: WorkView, worker = view.worker) {
  return !!(pendingReportQuestion(view.detail.work, view.detail.reports) || view.operation ||
    ['failed', 'blocked'].includes(view.schedule?.status ?? '') || worker?.phase === 'failed' ||
    (worker && !worker.restored && !worker.stopConfirmed &&
      (worker.conversation.approvals.length || worker.conversation.questions?.length ||
        worker.commitRequest?.status === 'pending' || worker.conversation.startup || worker.conversation.needsTerminal)))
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
  if (node?.state === 'blocked' || (status && ['failed','blocked','interrupted'].includes(status))
    || worker?.phase === 'failed' || worker?.phase === 'interrupted') return 'blocked'
  if (view && needsDecision(view)) return 'decision'
  if (status === 'paused' || status === 'queued') return status
  if (node?.state === 'queued' && !schedule?.occupiesSlot) return 'queued'
  if (worker && !worker.stopConfirmed && !worker.restored) {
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
  if (review && ['changes_requested','unverified'].includes(review.state)) return 'blocked'
  if (report?.kind === 'failure') return 'blocked'
  if (report?.kind === 'ready' && (worker?.stopConfirmed || (!worker && status === 'ready'))) return 'done'
  if (status === 'running') return 'running'
  return worker?.stopConfirmed ? 'stopped' : 'starting'
}

export function canSupplement({ view, node }: BoardItem) {
  return view?.detail.work.closedAt === null && (!node || !['done','blocked','stopped'].includes(node.state))
    && !['stopping','stopped','completed','blocked','interrupted'].includes(view.workflow?.state ?? '') && view.worker?.phase !== 'stopping'
}

// Only explicit per-project workflow, original input and delivery links place
// work on the current canvas. The work being inspected never changes routing.
export function groupsForConversation(ids: Set<string>, views: WorkView[], flows: SuperAgentWorkflow[]): BoardGroup[] {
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
  const single: BoardItem[] = []
  for (const [id, view] of byKey) {
    const { detail, worker, workflow, schedule } = view
    if (workflow || detail.work.closedAt !== null && (!worker || worker.stopConfirmed)) continue
    const related = new Set([detail.work.sourceInputId, ...detail.deliveries.map(row => row.inputId)])
    if (![worker?.conversationId, schedule?.conversationId].some(value => value && ids.has(value))
      && !detail.inputs.some(row => related.has(row.id) && ids.has(row.conversationId))) continue
    single.push({ id, title: detail.work.title, view, dependencies: [], state: boardState(view) })
  }
  if (single.length) {
    single.sort((a, b) => a.view!.detail.work.createdAt - b.view!.detail.work.createdAt)
    groups.push({ id: 'independent', items: single, createdAt: single.at(-1)!.view!.detail.work.createdAt })
  }
  const live = (group: BoardGroup) => group.items.some(item => !['done','stopped'].includes(item.state))
  return groups.sort((a, b) => Number(live(b)) - Number(live(a)) || b.createdAt - a.createdAt)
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

export function visibleItems(items: BoardItem[], limit: number, focus?: string) {
  if (items.length <= limit) return items
  const selected = items.find(row => row.id === focus)
  const priority = new Set<string>()
  if (selected) {
    priority.add(selected.id)
    const parents = items.filter(row => selected.dependencies.includes(row.id))
    const near = parents.find(row => row.state !== 'done') ?? parents[0] ?? items.find(row => row.dependencies.includes(selected.id))
    if (near) priority.add(near.id)
  }
  for (const item of items) if (item.state === 'decision' || item.state === 'blocked') priority.add(item.id)
  for (const item of items) if (['running','checking','starting'].includes(item.state)) priority.add(item.id)
  for (const item of items) priority.add(item.id)
  const visible = new Set([...priority].slice(0,limit))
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
