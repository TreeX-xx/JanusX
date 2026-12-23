import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import type { WorkView } from '../../src/renderer/src/components/janus/useSuperAgentWorkFeed'
import { indexWorkDetails } from '../../src/renderer/src/components/janus/workDetailSnapshot'
import { boardOverview, boardState, boardStateKey, parallelCanvas, canSupplement, currentReport, incompleteVerification, groupsForConversation, groupTitle, needsDecision, orderedItems, runStatus, visibleItems, workerRequest, type BoardItem } from '../../src/renderer/src/components/janus/workerBoard'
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

it('keeps a failed assertion distinct from missing verification after a completed change', () => {
  const check = (status: 'failed' | 'not_run', result: string, completed = ['Updated the page']) =>
    incompleteVerification({ schema: 'janus-worker-report/1', kind: 'failure', summary: 'Issue', report: {
      completed, checks: [{ method: 'Browser test', status, result, evidence: [] }],
      artifacts: [], limitations: ['Check failed'], details: '', questions: [],
    } })
  expect(check('failed', 'Expected dark, got light')).toBe(false)
  expect(check('not_run', 'Browser not available')).toBe(true)
  expect(check('failed', 'MachPortRendezvousServer bootstrap_check_in Permission denied')).toBe(true)
  expect(check('not_run', 'Could not start work', [])).toBe(false)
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
