import { arrangeWorkers, foldCard, putBack, type WorkerLayout } from '../../src/renderer/src/components/janus/workerCanvas'
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import type { WorkView } from '../../src/renderer/src/components/janus/useSuperAgentWorkFeed'
import { implementationHistory, indexWorkDetails } from '../../src/renderer/src/components/janus/workDetailSnapshot'
import { implementationPrefix, type SuperAgentSnapshot } from '../../src/shared/superagent'
import { boardOverview, boardState, boardStateKey, parallelCanvas, canSupplement, currentReport, groupsForConversation, groupTitle, needsDecision, orderedItems, runStatus, visibleItems, workerRequest, type BoardItem } from '../../src/renderer/src/components/janus/workerBoard'
import { createWork, recordExecution, submission, superAgentFixture, workspace } from '../helpers/superagent-fixture'

it('projects six cards exactly as the persistent store does without fetching their original text', async () => {
  const f = await superAgentFixture()
  try {
    const id = workspace.workspaceId
    for (let i = 0; i < 6; i++) {
      const work = await createWork(f.store, 'Card ' + i)
      const execution = await recordExecution(f.store, work.id)
      const { input } = await f.store.receiveInput(workspace, submission('Additional context ' + i))
      await f.store.routeInput(id, input.id, work.id)
      await f.store.recordReport(id, { reportId: randomUUID(), executionId: execution.id,
        kind: 'ready', summary: 'Work finished', text: 'Original report body ' + i })
    }
    const snapshot = await f.store.snapshot(id)
    const project = indexWorkDetails(snapshot, id)!
    for (const work of snapshot.works) expect(project(work)).toEqual(await f.store.workDetail(id, work.id))
    expect(() => indexWorkDetails(snapshot, 'other')).toThrow()
    expect(() => project({ ...snapshot.works[0], workspaceId: 'other' })).toThrow()
    expect(indexWorkDetails({ works: [] } as never, id)).toBeUndefined()
    const [a, b] = snapshot.works
    const crossReference = { ...b, assignment: { inputId: b.sourceInputId, revision: 1, backgroundInputIds: [a.sourceInputId, b.sourceInputId], goal: b.goal, constraints: [] } }
    const linked = project(crossReference)
    expect(linked.inputs.filter(row => row.id === b.sourceInputId)).toHaveLength(1)
    expect(linked.inputs[0].id).toBe(a.sourceInputId)
    expect(JSON.stringify(linked)).not.toContain('Original report body')
    expect(groupsForConversation(new Set(['unrelated']), [{ detail: linked }], [])).toHaveLength(0)
  } finally { await f.dispose() }
})

const view = (workspaceId = 'studio', topic = 'alpine'): WorkView => ({
  detail: { work: { id: 'hero', workspaceId, title: 'Hero', sourceInputId: 'a', createdAt: 4, closedAt: null, latestReportId: 'result',
    latestExecutionId: 'new', assignment: { revision: 2, inputId: 'b' } },
    inputs: [{ id: 'a', conversationId: topic }, { id: 'b', conversationId: 'background' }], deliveries: [],
    reports: [{ id: 'result', kind: 'ready', executionId: 'new', assignmentRevision: 2, availableInputIds: ['a','b'] }] },
  worker: { phase: 'running', executionId: 'new', stopConfirmed: false, conversation: { approvals: [], questions: [] } },
} as unknown as WorkView)

it('keeps switcher order but ranks queued groups by the first actual slot and accounts for paused and mixed work', () => {
  const task = (state: BoardItem['state'], queuePosition?: number): BoardItem => ({
    id: state, title: state, dependencies: [], state,
    view: queuePosition ? { ...view(), schedule: { queuePosition } } as WorkView : undefined,
  })
  const groups = [
    [task('queued')], [task('queued', 8)], [task('queued', 7), task('queued', 3)],
    [task('paused')], [task('queued', 1), task('running')], [task('done'), task('stopped')], [task('blocked'), task('running')],
  ].map((items, index) => ({ id: String(index), items, createdAt: index }))
  const { runs, sections } = boardOverview(groups)
  expect(runs.map(group => group.id)).toEqual(['0', '1', '2', '3', '4', '6'])
  expect(sections.queued.map(row => row.position)).toEqual([3, 8, undefined])
  expect(sections.needsYou.map(row => row.kind)).toEqual(['paused', 'blocked'])
  expect(sections.running.map(row => row.group.id)).toEqual(['4'])
})

it('groups by source and delivery without promoting background references, including colliding IDs in different projects', () => {
  const left = view(), right = view('archive', 'other')
  expect(groupsForConversation(new Set(['background']), [left, right], [])).toEqual([])
  expect(groupsForConversation(new Set(['alpine']), [left, right], [])[0].items.map(item => item.view)).toEqual([left])
  right.detail.deliveries.push({ inputId: 'b' } as never)
  expect(groupsForConversation(new Set(['background']), [left, right], [])[0].items.map(item => item.view)).toEqual([right])
  const groups = groupsForConversation(new Set(['alpine','other']), [left, right], [])
  expect(new Set(groups.map(group => group.id)).size).toBe(2)
  expect(new Set(groups.flatMap(group => group.items.map(item => item.id))).size).toBe(2)
})

it('draws only declared group dependencies scoped to the correct conversation and project', () => {
  const first = view(), second = view('docs'), unrelated = view('other')
  const group = { id: 'publish', title: 'Publish', conversationId: 'alpine', createdAt: 1, state: 'running',
    steps: [{ key: 'a', workspaceId: 'studio', workId: 'hero', dependencies: [] },
      { key: 'b', workspaceId: 'docs', workId: 'hero', dependencies: ['a'] }] } as import('../../src/shared/work-continuity').WorkGroup
  const groups = (conversationId: string) => groupsForConversation(new Set(['alpine']), [first, second, unrelated], [],
    [{ ...group, conversationId }])
  expect(groups('elsewhere').every(row => !row.plan)).toBe(true)
  const linked = groups('alpine').find(row => row.plan)!
  expect(groupTitle(linked, '')).toBe('Publish')
  expect(linked.items.map(item => item.dependencies)).toEqual([[], [linked.items[0].id]])
  expect(groups('alpine').filter(row => !row.plan).flatMap(row => row.items).map(item => item.view)).toEqual([unrelated])
})

it('keeps one stable board group with the previous analysis and never suppresses a pending request', () => {
  const analysis = view(), implementation = view(), other = view()
  const id = randomUUID()
  Object.assign(analysis.detail.work, { id, title: '模型切换反馈' })
  Object.assign(analysis.detail.reports[0], { workId: id, kind: 'failure', receivedAt: 4, summary: '此前分析失败' })
  Object.assign(implementation.detail.work, { id: 'next', title: '模型切换反馈', sourceInputId: 'new', createdAt: 5,
    creationId: 'new:' + implementationPrefix + id })
  implementation.detail.inputs[0].id = 'new'
  Object.assign(other.detail.work, { id: 'unrelated', sourceInputId: 'another', title: '模型切换反馈' })
  other.detail.inputs[0].id = 'another'
  const snapshot = { workspaceId: 'studio', works: [analysis.detail.work, implementation.detail.work, other.detail.work],
    reports: analysis.detail.reports, deliveries: [] } as unknown as SuperAgentSnapshot
  const scope = new Set(['alpine'])
  const original = groupsForConversation(scope, [analysis], [])[0].id
  const { folded, history } = implementationHistory(structuredClone(snapshot), new Set())
  expect([...folded]).toEqual([id])
  implementation.analysis = history.get('next')
  expect(implementation.analysis?.report.summary).toBe('此前分析失败')
  const groups = groupsForConversation(scope, [analysis, implementation, other].filter(row => !folded.has(row.detail.work.id)), [])
  expect(groups).toHaveLength(2)
  expect(groups.find(group => group.id === original)?.items.map(row => row.view?.detail.work.id)).toEqual(['next'])
  expect(implementationHistory(snapshot, new Set([id])).folded.size).toBe(0)
  snapshot.deliveries.push({ workId: id, status: 'pending' } as never)
  expect(implementationHistory(snapshot, new Set()).folded.size).toBe(0)
  snapshot.deliveries = []
  snapshot.reports[0].kind = 'question'
  expect(implementationHistory(snapshot, new Set()).folded.size).toBe(0)
})

it('keeps original request groups stable through follow-ups and removes only the closed group', () => {
  const hero = view(), speed = view(), order = view()
  Object.assign(speed.detail.work, { id: 'speed', title: 'Images', createdAt: 5 })
  Object.assign(order.detail.work, { id: 'orders', sourceInputId: 'orders-input', title: 'Refunds', createdAt: 6 })
  order.detail.inputs[0].id = 'orders-input'
  const groups = () => groupsForConversation(new Set(['alpine']), [speed, order, hero], [])
  const [refunds, home] = groups()
  expect(groupTitle(refunds, '')).toBe('Refunds')
  expect(home.items.map(item => item.title)).toEqual(['Hero', 'Images'])
  hero.detail.deliveries.push({ inputId: 'orders-input' } as never)
  expect(groups().map(group => group.id)).toEqual([refunds.id, home.id])
  order.detail.work.closedAt = 10
  order.worker!.stopConfirmed = true
  expect(groups().map(group => group.id)).toEqual([home.id])
})

it('never credits an old execution, an earlier assignment or a withdrawn handoff', () => {
  const fresh = view()
  expect(boardState(fresh)).toBe('checking')
  expect(currentReport(fresh)?.id).toBe('result')
  fresh.worker!.executionId = 'old'
  expect(currentReport(fresh)).toBeUndefined()
  fresh.worker!.executionId = 'new'
  fresh.detail.work.assignment!.revision++
  expect(currentReport(fresh)).toBeUndefined()
  fresh.detail.work.assignment!.revision--
  fresh.detail.reports[0].availableInputIds = ['a']
  expect(currentReport(fresh)).toBeUndefined()
  fresh.node = { state: 'waiting' } as never
  fresh.worker!.phase = 'failed'
  expect(boardState(fresh)).toBe('waiting')
  fresh.workflow = { state: 'paused' } as never
  expect(boardState(fresh)).toBe('paused')
  fresh.node!.state = 'done'
  expect(canSupplement({ view: fresh, node: fresh.node } as BoardItem)).toBe(false)
  expect(boardState(fresh)).toBe('done')
})

it('distinguishes real approvals, native and reported questions from waiting with no request', () => {
  const work = view(), worker = work.worker!
  const group = () => groupsForConversation(new Set(['alpine']), [work], [])[0]
  const item = () => group().items[0]
  worker.phase = 'waiting'
  expect(workerRequest(item())).toBeUndefined()
  expect(runStatus(group()).kind).toBe('needsYou')
  worker.conversation.questions = [{ id: 0, version: 1, status: 'pending', questions: [] }]
  expect(runStatus(group()).kind).toBe('waitingAnswer')
  expect(canSupplement(item())).toBe(false)
  worker.conversation.approvals = [{ id: 0, itemId: 'command', kind: 'command', description: 'npm test' }]
  expect(workerRequest(item())).toBe('needsYou')
  worker.conversation.questions = []
  expect(runStatus(group()).kind).toBe('waitingApproval')
  worker.stopConfirmed = true
  work.detail.reports[0].kind = 'question'
  expect(runStatus(group()).kind).toBe('waitingAnswer')
  work.detail.work.questionResponses = [{ reportId: 'result', inputId: 'answer' }]
  expect(workerRequest(item())).toBeUndefined()
})

it('keeps native questions visible through submission and uncertainty without replaying a restored process', () => {
  const work = view()
  for (const status of ['pending', 'submitting', 'unknown'] as const) {
    work.worker!.conversation.questions = [{ id: 3, version: 1, status, questions: [] }]
    expect(needsDecision(work)).toBe(true)
    expect(boardState(work)).toBe('decision')
  }
  work.worker!.restored = true
  work.worker!.stopConfirmed = true
  work.worker!.phase = 'interrupted'
  expect(needsDecision(work)).toBe(false)
  expect(boardState(work)).toBe('blocked')
})

it('keeps the selected step and an unfinished parent together in two-card mode', () => {
  const row = (id: string, state: BoardItem['state'], dependencies: string[] = []): BoardItem => ({ id, state, dependencies, title: id })
  const items = orderedItems([row('verify', 'waiting', ['a','b']), row('a','done'), row('c','decision'), row('b','running')])
  expect(items.at(-1)?.id).toBe('verify')
  expect(visibleItems(items,2).map(item => item.id)).toEqual(['c','b'])
  expect(visibleItems(items,2,'verify').map(item => item.id)).toEqual(['b','verify'])
})

it('uses the current failure report even when there is no live Worker', () => {
  const item = view()
  item.worker = undefined
  item.detail.reports[0].kind = 'failure'
  const state = boardState(item)
  expect(state).toBe('blocked')
  expect(boardStateKey({ view: item, state } as BoardItem)).toBe('superagent.reportFailure')
})

it('keeps closure and a new queued request ahead of stale interruption evidence', () => {
  const item = view()
  Object.assign(item.worker!, { restored: true, stopConfirmed: true, phase: 'interrupted' })
  expect(boardState(item)).toBe('blocked')
  item.schedule = { status: 'queued' } as WorkView['schedule']
  expect(boardState(item)).toBe('queued')
  item.detail.work.closedAt = 123
  expect(boardState(item)).toBe('stopped')
})

it('projects concurrent work without changing its real groups or mixing previous results after restart', () => {
  const single = (id: string, start: number, end?: number) => {
    const row = view()
    Object.assign(row.detail.work, { id, sourceInputId: id, createdAt: start })
    row.detail.inputs[0].id = id
    row.detail.executions = [{ id: 'new', recordedAt: start }] as never
    if (end) {
      Object.assign(row.worker!, { stopConfirmed: true, phase: 'ready' })
      Object.assign(row.detail.reports[0], { receivedAt: end })
    } else row.detail.work.latestReportId = null
    return row
  }
  const a = single('a', 3), b = single('b', 4), old = single('old', 1, 2)
  const all = (...views: WorkView[]) => groupsForConversation(new Set(['alpine']), views, [])
  const start = parallelCanvas(all(a, old), [], 'root')
  const groups = all(a, b, old)
  const pair = parallelCanvas(groups, start.ids, 'root')
  expect(pair.canvas?.items.map(row => row.view)).toEqual([a, b])
  expect(boardOverview(groups).runs).toHaveLength(2)
  expect(groups.every(row => row.items.length === 1)).toBe(true)
  const doneA = single('a', 3, 6), doneB = single('b', 4, 5)
  expect(parallelCanvas(all(a, doneB, old), pair.ids, 'root').canvas?.items.map(row => row.state)).toEqual(['running', 'done'])
  expect(parallelCanvas(all(doneA, doneB, old), [], 'root').ids).toEqual(pair.ids)
  expect(parallelCanvas(all(doneA, doneB, single('other', 7)), pair.ids, 'root').canvas?.items).toHaveLength(1)
})

it('keeps delivery visible after a reviewer fault, without suppressing genuine gaps or accepting failures', () => {
  const worker = view()
  Object.assign(worker.worker!, { phase: 'ready', stopConfirmed: true })
  const work = worker.detail.work
  const review = work.review = { state: 'unverified', summary: 'Evidence review could not finish.',
    assignmentRevision: 2, reportId: 'result', findings: [], criteria: [], updatedAt: 1 } as NonNullable<typeof work.review>
  const group = () => groupsForConversation(new Set(['alpine']), [worker], [])[0]
  const item = () => group().items[0]
  expect(item().state).toBe('done')
  expect(boardStateKey(item())).toBe('board.delivered')
  expect(boardOverview([group()]).sections.needsYou).toHaveLength(0)
  review.state = 'unavailable'
  expect(boardStateKey(item())).toBe('board.delivered')
  review.state = 'needs_supplement'
  expect(boardStateKey(item())).toBe('superagent.review.needs_supplement')
  expect(canSupplement(item())).toBe(true)
  expect(boardOverview([group()]).sections.needsYou).toHaveLength(1)
  review.state = 'unverified'
  review.summary = 'Missing required check'
  expect(item().state).toBe('blocked')
  review.state = 'report_passed'
  expect(boardStateKey(item())).toBe('board.state.done')
  worker.detail.reports[0].kind = 'failure'
  expect(item().state).toBe('blocked')
})

// weave:agent-superagent-worker-results

const card = (id: string, state: BoardItem['state'], retired = false): BoardItem => {
  const result = view()
  result.detail.executions = []
  result.detail.reports[0].receivedAt = 100
  if (retired) result.worker = undefined
  return { id, title: id, state, dependencies: [], view: result }
}
const layout = (items: BoardItem[], previous?: WorkerLayout, protect: string[] = [], capacity = 3) =>
  arrangeWorkers([{ id: 'source', items, createdAt: 1 }], previous, capacity, new Set(protect), item => item.id.startsWith('read'))
const order = (result: WorkerLayout) => result.cards.map(c => c.id)

it('makes room only at launch, preferring a read card and keeping its siblings in place', () => {
  const siblings = [card('working', 'running'), card('unread', 'done'), card('read', 'done')]
  const base = layout(siblings)
  const queued = layout([...siblings, card('next', 'queued')], base)
  const starting = layout([...siblings, card('next', 'starting')], queued)
  expect(queued.recent).toEqual([])
  expect(starting.recent).toEqual([])
  const running = [...siblings, card('next', 'running')]
  const joined = layout(running, starting)
  expect(order(joined)).toEqual(['working', 'unread', 'next'])
  expect(joined.recent).toEqual(['read'])
  expect(order(layout(running, joined))).toEqual(order(joined))
  expect(order(layout(running, base, [], 4))).toEqual(['working','unread','read','next'])
  expect(order(layout([...siblings.slice(0, 2), card('read', 'running')], base))).toEqual(order(base))
  const resuming = layout([...siblings.slice(0, 2), card('read', 'queued')], base)
  expect(layout([...siblings.slice(0, 2), card('read', 'running')], resuming, [], 2).recent).toEqual([])
  expect(canSupplement(siblings[1])).toBe(true)
})

it('protects reading, zoom, pin and directed drafts, even when nothing else can fold', () => {
  const siblings = ['reading','zoom','draft','pinned'].map(id => card(id, 'done'))
  const initial = { ...layout(siblings), pins: ['pinned'] }
  const all = [...siblings, card('next', 'running')]
  const next = layout(all, initial, ['reading','zoom','draft'])
  expect(order(next)).toEqual(['reading','zoom','draft','pinned','next'])
  expect(next.recent).toEqual([])
  const released = layout(all, { ...initial, pins: [] }, ['reading','zoom','draft'])
  expect(released.recent).toEqual(['pinned'])
  expect(order(putBack(released, siblings[3]))).toContain('pinned')
})

it('folds only a read unprotected retirement while another task runs, and remembers the last group', () => {
  const tasks = [card('a', 'running'), card('read', 'done'), card('unread', 'done'), card('read-pinned', 'done')]
  const before = { ...layout(tasks), pins: ['read-pinned'] }
  const retired = tasks.map(item => card(item.id, item.state, true))
  const mixed = layout(retired, before)
  expect(mixed.recent).toEqual(['read'])
  expect(order(mixed)).toEqual(['a','unread','read-pinned'])
  expect(layout(retired, before, ['read']).recent).toEqual([])
  const finished = tasks.map(item => card(item.id, 'done', true))
  const last = layout(finished, before)
  expect(order(last)).toEqual(order(before))
  let folded = last
  for (const task of tasks) folded = foldCard(folded, task.id)
  const restored = layout(finished, JSON.parse(JSON.stringify(folded)))
  expect(restored.cards).toEqual([])
  expect(restored.recent).toEqual(['read-pinned', 'unread', 'read'])
  expect(restored.folded).toEqual(['read-pinned', 'unread', 'read', 'a'])
  expect(order(putBack(restored, tasks[0]))).toEqual(['a'])
  const back = [...finished].reverse().reduce((state, item) => putBack(state, item), restored)
  expect(order(back)).toEqual(order(last))
  expect(back.folded).toEqual([])
  const old = layout(finished, { ...restored, folded: undefined })
  expect(old.folded).toContain('a')
  const resumed = layout([{ ...finished[0], state:'running' }, ...finished.slice(1)], old)
  expect(resumed.folded).not.toContain('a')
  expect(order(resumed)).toEqual(['a'])
  expect(putBack(old, tasks[0], true).cards).toEqual([])
})
