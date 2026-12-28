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
const setup = async (inputText = '分析工具箱如何预览设计') => {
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
    outcome: { target: 'Design', acceptance: ['Model suggestion'], assumptions: ['Extra UI test'], maxRepairRounds: 1 } })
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
  return { detail, context, report, current, start, repair, store, background, fixture,
    hold() { settling = true }, finish() { settling = false; settled(scope, work.id) } }
}

// weave:agent-superagent-continuity
it('reviews a native ready receipt once after the scheduler finishes its transient stopped phase', async () => {
  const f = await setup()
  const { review, streamTextFn } = mock('{"state":"report_passed","summary":"Reviewed"}')
  f.hold()
  f.start(review)
  expect((await f.current()).review?.state).toBe('pending')
  expect(streamTextFn).not.toHaveBeenCalled()
  f.finish()
  await expect.poll(async () => (await f.current()).review?.state).toBe('report_passed')
  expect(streamTextFn).toHaveBeenCalledTimes(1)
})

function mock(text: string) {
  const streamTextFn = vi.fn(async (_options: Record<string, unknown>) => ({ textStream: (async function* () { yield text })() }))
  const deep = vi.fn<ReportReviewer>(async () => ({ state: 'unverified', criteria: [], findings: [], summary: 'missing evidence' }))
  const review = createDeliveryReviewer({ model: { resolve: async () => ({ modelId: 'fixture', model: {} }), getMaxTurns: () => 12 }, streamTextFn }, deep)
  return { review, streamTextFn, deep }
}

it.each([
  ['{"state":"report_passed","summary":"具体说明了查看步骤"}', 'report_passed'],
  ['{"state":"needs_supplement","summary":"没有回答查看方式"}', 'needs_supplement'],
  ['plain answer', 'unavailable'],
  ['{"state":"passed","summary":"independent verification"}', 'unavailable'],
])('saves a bounded report verdict without independent evidence or repair %s', async (response, state) => {
  const f = await setup()
  const { review, streamTextFn, deep } = mock(response)
  f.start(review)
  await expect.poll(async () => (await f.current()).review?.state).toBe(state)
  expect(streamTextFn).toHaveBeenCalledTimes(1)
  const options = streamTextFn.mock.calls[0][0]
  expect(options.tools).toBeUndefined()
  expect(options.maxRetries).toBe(0)
  expect(JSON.stringify(options.messages)).toContain('分析工具箱如何预览设计')
  expect(JSON.stringify(options.messages)).toContain('未进行桌面实测')
  expect(JSON.stringify(options.messages)).not.toMatch(/Model suggestion|Extra UI test|PRIVATE UNRELATED/)
  expect(deep).not.toHaveBeenCalled()
  expect(f.repair).not.toHaveBeenCalled()
  const reloaded = await f.fixture.createStore().store.workDetail(scope, f.detail.work.id)
  expect(reloaded.work.review).toMatchObject({ state, criteria: [] })
  expect(reloaded.reports).toHaveLength(1)
})

it.each([new Error('Provider unavailable'), new DOMException('Timed out', 'TimeoutError')])('keeps a delivered report after a review error %s', async error => {
  const f = await setup()
  const { review, streamTextFn } = mock('')
  streamTextFn.mockRejectedValueOnce(error)
  f.start(review)
  await expect.poll(async () => (await f.current()).review?.state).toBe('unavailable')
  expect((await f.current()).latestReportId).toBe(f.report.id)
  expect(streamTextFn).toHaveBeenCalledOnce()
  expect(f.repair).not.toHaveBeenCalled()
})

it('routes explicit verification to the evidence reviewer and ignores ordinary tests, suggestions and negation', async () => {
  const f = await setup('完成以后再独立检查一下是否真的正确')
  const { review, deep, streamTextFn } = mock('')
  await review(f, new AbortController().signal)
  expect(deep).toHaveBeenCalledOnce()
  expect(streamTextFn).not.toHaveBeenCalled()
  for (const input of ['不用独立验收','实现并测试','do not independently verify','分析如何预览设计']) expect(requestsEvidenceReview(input)).toBe(false)
  for (const input of ['请独立核实证据','需要深度验收','请独立做一次验收','independently verify the output']) expect(requestsEvidenceReview(input)).toBe(true)
})

it('does not overwrite a newer instruction or accept a mismatched execution', async () => {
  const f = await setup()
  const { review, streamTextFn } = mock('{"state":"report_passed","summary":"ok"}')
  await expect(review({ ...f, report: { ...f.report, executionId: 'old' } }, new AbortController().signal)).rejects.toThrow('Stale')
  expect(streamTextFn).not.toHaveBeenCalled()
  const pending = Promise.withResolvers<void>()
  streamTextFn.mockImplementationOnce(async () => { await pending.promise; return { textStream: (async function* () { yield '{"state":"report_passed","summary":"ok"}' })() } })
  f.start(review)
  await expect.poll(() => streamTextFn.mock.calls.length).toBe(1)
  await f.store.prepareDispatch(scope, f.detail.work.id, f.background.input.id, { goal: 'Another question', constraints: [], backgroundInputIds: [] })
  pending.resolve()
  expect((await f.current()).review).toBeUndefined()
})
