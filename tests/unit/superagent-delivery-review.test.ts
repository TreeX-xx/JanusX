import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { SuperAgentContext } from '@janus-agent/janus-agent/superagent/context'
import { SuperAgentReviews, type ReportReviewer } from '@janus-agent/janus-agent/superagent/reviews'
import { serializeWorkerReport } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { createDeliveryReviewer, requestsEvidenceReview } from '../../src/main/janus/superagent/delivery-review'
import { recordExecution, submission, superAgentFixture, workspace } from '../helpers/superagent-fixture'

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close() })
const scope = workspace.workspaceId
const setup = async (inputText = '分析工具箱如何预览设计', includeOutcome = true) => {
  const fixture = await superAgentFixture()
  cleanups.push(() => fixture.dispose())
  const { store } = fixture
  const { input } = await store.receiveInput(workspace, submission(inputText))
  const background = await store.receiveInput(workspace, submission('PRIVATE UNRELATED'))
  const work = await store.createWork(scope, { creationId: randomUUID(), sourceInputId: input.id, title: 'Design', goal: 'Investigate' })
  const context = new SuperAgentContext(store)
  let notify!: (worker: unknown) => void
  let settled!: (workspaceId: string, workId: string) => void
  let settling = false
  const repair = vi.fn()
  const reviews = new SuperAgentReviews(store, { subscribe(cb: typeof notify) { notify = cb; return () => {} } } as never,
    { snapshot: async () => ({ entries: settling ? [{ workId: work.id, status: 'stopped' }] : [] }),
      isSettling: () => settling, subscribeSettled(cb: typeof settled) { settled = cb; return () => {} } } as never,
    context, async () => false, repair)
  cleanups.push(() => reviews.close())
  await store.prepareDispatch(scope, work.id, input.id, { goal: 'Design', constraints: [], backgroundInputIds: [],
    outcome: includeOutcome ? { target: 'Design', acceptance: ['Model suggestion'], assumptions: ['Extra UI test'], maxRepairRounds: 1 } : undefined })
  const execution = await recordExecution(store, work.id)
  const delivery = await store.routeInput(scope, input.id, work.id)
  await store.updateDelivery(scope, { deliveryId: delivery.id, executionId: execution.id, status: 'delivered' })
  const summary = '从工具箱打开 Design，选择项目页面。'
  const reportId = randomUUID()
  const text = serializeWorkerReport({ reportId, kind: 'ready', summary,
    report: { completed: [summary], artifacts: [], checks: [{ method: 'Electron', status: 'not_run', result: '只读分析', evidence: [] }],
      questions: [], limitations: ['未进行桌面实测'], details: '具体路径' } })
  const report = await store.recordReport(scope, { executionId: execution.id, assignmentRevision: 1, reportId, kind: 'ready', summary, text })
  const detail = await store.workDetail(scope, work.id)
  const current = async () => (await store.workDetail(scope, work.id)).work
  const start = (review: ReportReviewer) => {
    reviews.register(scope, input.conversationId, review)
    notify({ workspaceId: scope, workId: work.id, phase: 'ready', stopConfirmed: true })
  }
  return { detail, context, report, current, start, repair, store, background, fixture, reviews,
    hold() { settling = true }, finish() { settling = false; settled(scope, work.id) } }
}

function mock() {
  const streamTextFn = vi.fn()
  const deep = vi.fn<ReportReviewer>(async () => ({ state: 'unverified', findings: [], summary: 'Missing evidence',
    criteria: [{ criterion: 'Model suggestion', status: 'unverified', evidence: [] }] }))
  const review = createDeliveryReviewer({ model: { resolve: async () => ({ modelId: 'fixture', model: {} }), getMaxTurns: () => 12 }, streamTextFn }, deep)
  return { review, streamTextFn, deep }
}

it.each([true, false])('settles ordinary reports without pending review, model or repair (supplied outcome: %s)', async include => {
  const f = await setup(undefined, include)
  const reviewer = vi.fn<ReportReviewer>()
  expect(f.detail.work.review).toBeUndefined()
  f.start(reviewer)
  await f.reviews.close()
  expect(reviewer).not.toHaveBeenCalled()
  expect(f.repair).not.toHaveBeenCalled()
  const reloaded = await f.fixture.createStore().store.workDetail(scope, f.detail.work.id)
  expect(reloaded.work.review).toBeUndefined()
  expect(reloaded.work.latestReportId).toBe(f.report.id)
  expect((await f.store.readResource(scope, f.report.resourceId)).text).toContain('未进行桌面实测')
})

it('allows an empty checks array when no tests apply', () => {
  expect(serializeWorkerReport({ reportId: randomUUID(), kind: 'ready', summary: 'Analysis complete',
    report: { completed: ['Read the source'], artifacts: [], checks: [], limitations: [], questions: [], details: '' } })).toContain('"checks": []')
})

// weave:agent-superagent-continuity
it('starts an explicit evidence review only after the native ready receipt settles', async () => {
  const f = await setup('完成以后再独立检查一下是否真的正确')
  const { review, deep, streamTextFn } = mock()
  f.hold()
  f.start(review)
  expect((await f.current()).review?.state).toBe('pending')
  expect(deep).not.toHaveBeenCalled()
  f.finish()
  await expect.poll(async () => (await f.current()).review?.state).toBe('unverified')
  expect(deep).toHaveBeenCalledOnce()
  expect(streamTextFn).not.toHaveBeenCalled()
  expect(f.repair).not.toHaveBeenCalled()
})

it('uses the original acceptance request when the coordinator omits criteria', async () => {
  const input = '必须通过所有测试才能交付'
  const f = await setup(input, false)
  expect(f.detail.work.assignment?.outcome).toMatchObject({ acceptance: [input], maxRepairRounds: 0 })
  expect(f.detail.work.review?.state).toBe('pending')
})

it.each([new Error('Provider unavailable'), new DOMException('Timed out', 'TimeoutError')])('keeps delivery after explicit review fails %s', async error => {
  const f = await setup('请独立核实证据')
  const { review, deep } = mock()
  deep.mockRejectedValueOnce(error)
  f.start(review)
  await expect.poll(async () => (await f.current()).review?.state).toBe('unavailable')
  expect((await f.current()).latestReportId).toBe(f.report.id)
  expect(f.repair).not.toHaveBeenCalled()
})

it('distinguishes ordinary tests and negation from explicit verification', () => {
  for (const input of ['不用独立验收','实现并测试','do not independently verify','分析如何预览设计','不需要验收','不要独立检查一遍','如何关闭独立验收','为什么需要验收','把“独立复核”改成“复核”']) expect(requestsEvidenceReview(input)).toBe(false)
  for (const input of ['请独立核实证据','需要深度验收','请独立做一次验收','independently verify the output','必须通过所有测试才能交付','不用实机测试，完成后独立复核']) expect(requestsEvidenceReview(input)).toBe(true)
})

it('rejects stale executions and does not carry review into a new ordinary instruction', async () => {
  const f = await setup('请独立核实证据')
  const { review, deep } = mock()
  await expect(review({ ...f, report: { ...f.report, executionId: 'old' } }, new AbortController().signal)).rejects.toThrow('Stale')
  expect(deep).not.toHaveBeenCalled()
  const pending = Promise.withResolvers<void>()
  deep.mockImplementationOnce(async () => { await pending.promise; throw new Error('Late result') })
  f.start(review)
  await expect.poll(() => deep.mock.calls.length).toBe(1)
  await f.store.prepareDispatch(scope, f.detail.work.id, f.background.input.id, { goal: 'Another question', constraints: [], backgroundInputIds: [] })
  pending.resolve()
  await f.reviews.close()
  expect((await f.current()).review).toBeUndefined()
  expect((await f.current()).assignment?.outcome).toBeUndefined()
})
