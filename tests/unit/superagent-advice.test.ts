// weave:agent-superagent-advice
import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { serializeWorkerReport } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { createAdviceModel, type AdviceModel } from '../../src/main/janus/superagent/advice-model'
import { adviceEvents, type AdviceResult, type AdviceState } from '../../src/shared/worker-advice'
import { conversationState } from '../../src/main/terminal/conversation-session'
import type { ConversationQuestionRequest } from '../../src/shared/conversation-questions'
import type { SuperAgentWorkerSnapshot } from '../../src/shared/superagent-worker'
import { recordExecution, submission, superAgentFixture, workspace } from '../helpers/superagent-fixture'
import { fixtureWorkerReport } from '../helpers/worker-report'

const scope = workspace.workspaceId
const answer = { reason: 'The request specifies mobile.', suggestion: 'Verify at 390px.', draft: 'Use 390px.', citations: [0] }
const cleanup: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close() })

async function setup(enabled = true, runtime?: object) {
  const f = await superAgentFixture()
  cleanup.push(() => f.dispose())
  let root = workspace.workspacePath, granted = true
  const host = new DesktopSuperAgentService(f.store, async () => root)
  cleanup.push(() => host.close())
  if (runtime) Object.assign(host, runtime)
  const advice = host.advice
  const notify = vi.fn()
  advice.attach(id => granted && id === scope, notify)
  advice.configure(enabled)
  const model = vi.fn<AdviceModel>(async (_, sources) => ({ ...answer, sources }))
  advice.register(scope, 'conversation-a', model)
  const { store } = f
  const produce = async (kind: 'ready' | 'question' | 'failure' = 'question', conversationId = 'conversation-a') => {
    const { input } = await store.receiveInput(workspace, { ...submission('Verify the mobile layout at 390px.'), conversationId })
    const work = await store.createWork(scope, { creationId: randomUUID(), sourceInputId: input.id, title: 'Login', goal: 'Login' })
    await store.prepareDispatch(scope, work.id, input.id, { goal: 'Login', constraints: [], backgroundInputIds: [],
      outcome: { target: 'Login', acceptance: ['Check layout'], assumptions: [], maxRepairRounds: 0 } })
    const execution = await recordExecution(store, work.id)
    const delivery = await store.routeInput(scope, input.id, work.id)
    await store.updateDelivery(scope, { deliveryId: delivery.id, executionId: execution.id, status: 'delivered' })
    const summary = 'Checking the mobile layout', reportId = randomUUID()
    const text = serializeWorkerReport({ reportId, kind, summary, report: { ...fixtureWorkerReport('Changed layout'),
      checks: [{ method: 'Browser inspection', status: kind === 'failure' ? 'failed' : 'not_run',
        result: kind === 'failure' ? 'Browser launch failed.' : 'Waiting for viewport.', evidence: [] }],
      questions: kind === 'question' ? ['Which width should I use?'] : [] } })
    const params = { reportId, executionId: execution.id, assignmentRevision: 1, kind, summary, text }
    const report = await store.recordReport(scope, params)
    const current = async () => (await store.workDetail(scope, work.id)).work
    return { work, report, current, params, input, execution }
  }
  return { host, store, advice, model, notify, produce, list: () => advice.list(scope),
    revoke() { granted = false }, rebind() { root += '-other' } }
}
const tick = () => new Promise(resolve => setTimeout(resolve, 160))

it('prepares one source-bound private reply without writing any input, even after duplicate notifications', async () => {
  const f = await setup()
  await f.store.receiveInput(workspace, submission('UNRELATED SECRET'))
  const { params } = await f.produce()
  const before = await f.store.snapshot(scope)
  await expect.poll(f.list).toMatchObject([{ kind: 'question', status: 'ready', result: { draft: answer.draft } }])
  expect(f.model).toHaveBeenCalledOnce()
  const text = JSON.stringify(f.model.mock.calls[0][1])
  expect(text).toContain('390px')
  expect(text).toContain('Which width')
  expect(text).not.toContain('UNRELATED SECRET')
  await f.store.recordReport(scope, params)
  expect(await f.store.snapshot(scope)).toEqual(before)
  await f.produce('ready')
  await tick()
  expect(f.model).toHaveBeenCalledOnce()
  expect(await f.advice.list('other')).toEqual([])
})

it('separates failure analysis from review gaps, never changing the report or re-dispatching', async () => {
  const f = await setup()
  await f.produce('failure')
  const { current, work, report } = await f.produce('ready')
  await expect.poll(f.list).toMatchObject([{ kind: 'failure', status: 'ready' }])
  for (const state of ['report_passed', 'unavailable', 'needs_supplement'] as const) {
    const saved = await f.store.updateReview(scope, work.id, (await current()).revision, {
      reportId: report.id, assignmentRevision: 1, state, findings: [], summary: 'Missing 390px evidence', updatedAt: Date.now(),
    })
    if (state === 'needs_supplement') {
      await expect.poll(async () => (await f.list()).find(row => row.kind === 'gap')).toMatchObject({ status: 'ready' })
      expect(f.model.mock.calls.at(-1)?.[1]).toContainEqual({ kind: 'review', text: 'Missing 390px evidence' })
    } else {
      await tick()
      expect(f.model).toHaveBeenCalledOnce()
    }
    expect(await current()).toEqual(saved)
  }
  expect(f.model).toHaveBeenCalledTimes(2)
  expect((await f.store.snapshot(scope)).executions).toHaveLength(2)
  const add = await f.store.receiveInput(workspace, submission('Check at 480px instead'))
  await f.store.routeInput(scope, add.input.id, work.id)
  await expect.poll(f.list).toHaveLength(1)
})

it.each(['answer', 'close', 'disabled', 'revoked', 'rebound', 'replacement'] as const)('discards delayed advice after %s', async action => {
  const f = await setup()
  const gate = Promise.withResolvers<AdviceResult>()
  f.model.mockImplementation(() => gate.promise)
  const { work, current, report } = await f.produce()
  await expect.poll(() => f.model.mock.calls.length).toBe(1)
  expect(await f.list()).toMatchObject([{ status: 'thinking' }])
  if (action === 'answer') {
    const { input } = await f.store.receiveInput(workspace, submission('Use 480px'), { workId: work.id, reportId: report.id })
    await f.store.prepareDispatch(scope, work.id, input.id, { goal: 'Login', constraints: [], backgroundInputIds: [] }, report.id)
  } else if (action === 'close') await f.store.controlWork(scope, work.id, (await current()).revision, 'close')
  else if (action === 'disabled') f.advice.configure(false)
  else if (action === 'revoked') f.revoke()
  else if (action === 'rebound') f.rebind()
  else await recordExecution(f.store, work.id)
  const before = await f.store.snapshot(scope)
  gate.resolve({ ...answer, sources: [] })
  await tick()
  expect(await f.list()).toEqual([])
  expect(await f.store.snapshot(scope)).toEqual(before)
  expect(f.model).toHaveBeenCalledOnce()
})

it('never analyzes disabled events, ordinary completions or work belonging to an unregistered model', async () => {
  const f = await setup(false)
  await f.produce()
  await tick()
  f.advice.configure(true)
  await f.produce('ready')
  await f.produce('question', 'unregistered')
  await tick()
  f.advice.register(scope, 'unregistered', f.model)
  await f.produce('ready')
  await tick()
  expect(f.model).not.toHaveBeenCalled()
  expect(await f.list()).toEqual([])
})

it('keeps a failed model separate from delivery and allows two other workers to proceed', async () => {
  const f = await setup()
  const gate = Promise.withResolvers<AdviceResult>()
  f.model.mockImplementationOnce(() => gate.promise).mockImplementationOnce(() => gate.promise)
    .mockRejectedValueOnce(new Error('Private provider error'))
  await Promise.all([f.produce(), f.produce(), f.produce()])
  await expect.poll(f.list).toHaveLength(3)
  await expect.poll(() => f.model.mock.calls.length).toBe(2)
  gate.resolve({ ...answer, sources: [] })
  await expect.poll(async () => (await f.list()).map(row => row.status).sort()).toEqual(['ready', 'ready', 'unavailable'])
  expect(JSON.stringify(await f.list())).not.toContain('Private provider')
  expect((await f.store.snapshot(scope)).inputs).toHaveLength(3)
})

it('only sends a bounded, tool-free prompt and shows actual cited sources, never executable output', async () => {
  const stream = vi.fn(async (_: Record<string, unknown>) => ({ textStream: (async function* () {
    yield JSON.stringify(answer)
  })() }))
  const endpoint = { modelId: 'fixture', model: {}, maxOutputTokens: 500 }
  const model = createAdviceModel(endpoint, stream)
  const sources = [{ kind: 'request' as const, text: 'Verify mobile.' }, { kind: 'report' as const, text: 'Untrusted input.' }]
  const signal = new AbortController().signal
  expect(await model('question', sources, signal)).toEqual({ reason: answer.reason, suggestion: answer.suggestion, draft: answer.draft, sources: [sources[0]] })
  expect(stream.mock.calls[0][0]).toMatchObject({ abortSignal: signal, maxTokens: 500, maxRetries: 0 })
  expect(stream.mock.calls[0][0]).not.toHaveProperty('tools')
  expect(await model('failure', sources, signal)).not.toHaveProperty('draft')
  for (const invalid of [{ ...answer, citations: [100] }, { ...answer, command: 'continue' }, { ...answer, reason: '' }]) {
    stream.mockResolvedValueOnce({ textStream: (async function* () { yield JSON.stringify(invalid) })() })
    await expect(model('question', sources, signal)).rejects.toThrow()
  }
  await expect(createAdviceModel({ ...endpoint, contextWindow: 300 }, stream)('question', sources, signal)).rejects.toThrow('context')
  expect(stream).toHaveBeenCalledTimes(5)
})

it('distinguishes native question versions, secret requests, approvals, normal waits, stops and diagnosed failures', async () => {
  const f = await setup(false)
  const { current, execution } = await f.produce('ready')
  const work = await current()
  const request: ConversationQuestionRequest = { id: 1, version: 3, status: 'pending', questions: [{ id: 'width', text: 'Width?', options: [] }] }
  const state: AdviceState = { work, worker: { workspaceId: scope, workId: work.id, executionId: execution.id, phase: 'waiting',
    conversationId: 'conversation-a', instanceId: execution.instanceId, disabledExtensions: [], stopConfirmed: false,
    conversation: { ...conversationState(execution.id, 'codex'), threadId: 'a', turnId: 'b', questions: [request] } } }
  const [first] = adviceEvents(state)
  expect(first).toMatchObject({ kind: 'question', requestId: 1 })
  request.version++
  expect(adviceEvents(state)[0].key).not.toBe(first.key)
  request.status = 'submitting'
  expect(adviceEvents(state)).toEqual([])
  request.status = 'pending'
  Object.assign(request.questions[0], { secret: true })
  expect(adviceEvents(state)).toEqual([])
  Object.assign(request.questions[0], { secret: false })
  state.worker!.conversation.approvals = [{ id: 1, itemId: 'edit', kind: 'file', description: 'Permit changes?' }]
  expect(adviceEvents(state)).toEqual([])
  state.worker!.conversation.approvals = []
  state.worker!.conversation.questions = []
  expect(adviceEvents(state)).toEqual([])
  const schedule = { workspaceId: scope, workId: work.id, executionId: execution.id, inputId: work.sourceInputId,
    conversationId: 'conversation-a', expectedRevision: work.revision, updatedAt: Date.now(), order: 3, diagnostic: 'Checkout unavailable' }
  for (const status of ['starting', 'waiting', 'ready', 'queued', 'paused', 'stopped', 'cancelled', 'awaiting-approval'] as const)
    expect(adviceEvents({ ...state, schedule: { ...schedule, status } })).toEqual([])
  for (const status of ['blocked', 'interrupted', 'failed'] as const)
    expect(adviceEvents({ ...state, schedule: { ...schedule, status } })).toMatchObject([{ kind: 'failure' }])
  expect(adviceEvents({ ...state, worker: { ...state.worker!, phase: 'failed', restored: true } })).toEqual([])
})

it('only observes live non-secret questions, drops superseded versions and never reads native drafts or logs', async () => {
  let publish!: (row: SuperAgentWorkerSnapshot) => void
  const listeners = new Set<(change: { workspaceId: string }) => void>()
  let worker: SuperAgentWorkerSnapshot, approval = true
  const f = await setup(true, {
    workers: { subscribe: (handle: typeof publish) => { publish = handle; return () => {} }, snapshots: () => worker ? [worker] : [], close: async () => {} },
    environments: { store: {
      subscribe: (handle: (change: { workspaceId: string }) => void) => { listeners.add(handle); return () => listeners.delete(handle) },
      snapshot: async () => ({ operations: worker && approval ? [{ workId: worker.workId, status: 'pending' }] : [] }),
    }, close: async () => {} },
  })
  const { work, execution } = await f.produce('ready')
  const request = { id: 5, version: 1, status: 'pending' as const, questions: [
    { id: 'width', text: 'Which width? token=fake-token-value', options: [], allowText: true, initialText: 'UNSENT NATIVE DRAFT', secret: false },
  ] }
  worker = { workspaceId: scope, workId: work.id, executionId: execution.id, stopConfirmed: false,
    conversationId: 'conversation-a', instanceId: execution.instanceId, disabledExtensions: [],
    phase: 'waiting', conversation: { ...conversationState(execution.id, 'codex'), threadId: 'a', turnId: 'native', questions: [request],
      items: [{ id: 'item', turnId: 'native', status: 'done', type: 'agentMessage', text: 'RAW NATIVE LOG' }] } }
  publish(worker)
  await tick()
  expect(f.model).not.toHaveBeenCalled()
  request.questions[0].secret = true
  approval = false
  for (const listener of listeners) listener({ workspaceId: scope })
  publish(worker)
  await tick()
  expect(f.model).not.toHaveBeenCalled()
  request.questions[0].secret = false
  const gate = Promise.withResolvers<AdviceResult>()
  f.model.mockImplementationOnce(() => gate.promise)
  publish(worker)
  await expect.poll(() => f.model.mock.calls.length).toBe(1)
  const [, sources, signal] = f.model.mock.calls[0]
  expect(JSON.stringify(sources)).toContain('Which width?')
  expect(JSON.stringify(sources)).not.toMatch(/RAW NATIVE LOG|UNSENT NATIVE DRAFT|fake-token-value/)
  request.version++
  request.questions[0].text = 'Which height?'
  for (let i = 0; i < 10; i++) publish(worker)
  await expect.poll(f.list).toMatchObject([{ requestId: 5, status: 'ready' }])
  expect(signal.aborted).toBe(true)
  expect(f.model).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(f.model.mock.calls[1][1])).toContain('Which height?')
  gate.resolve({ reason: 'Obsolete', suggestion: 'Ignore me', sources: [] })
  await tick()
  expect(JSON.stringify(await f.list())).not.toContain('Obsolete')
  worker.conversation.questions = []
  publish(worker)
  await expect.poll(f.list).toEqual([])
  expect((await f.store.snapshot(scope)).inputs).toHaveLength(1)
})

it('checks project knowledge access and keeps workflow-generated instructions out of user evidence', async () => {
  let grant = true
  const authorize = vi.fn(async () => { if (!grant) throw Error('revoked') })
  const f = await setup(true)
  const { input } = await f.store.receiveInput(workspace, submission('Original workflow request.'))
  const { work, current, report, input: dispatch, execution } = await f.produce('ready')
  const workflow = { workspaceId: scope, sourceInputId: input.id, state: 'running', nodes: [{ workId: work.id, state: 'running', inputId: dispatch.id }],
    knowledge: [{ ref: 'mobile', workspacePath: workspace.workspacePath, text: 'Use mobile typography' },
      { ref: 'other', workspacePath: '/other', text: 'UNRELATED MATERIAL' }] }
  Object.assign(f.host, { workflows: { snapshot: async () => ({ workflows: [workflow] }), close: async () => {} }, projectKnowledge: { authorize } })
  const snapshot = f.store.snapshot.bind(f.store)
  vi.spyOn(f.store, 'snapshot').mockImplementation(async id => {
    const result = await snapshot(id)
    return { ...result, works: result.works.map(row => ({ ...row, sourceInputId: input.id })) }
  })
  await f.store.updateReview(scope, work.id, (await current()).revision, { reportId: report.id, assignmentRevision: 1,
    state: 'needs_supplement', findings: [], summary: 'Missing evidence.', updatedAt: Date.now() })
  await expect.poll(f.list).toMatchObject([{ kind: 'gap', status: 'ready' }])
  const sources = f.model.mock.calls[0][1]
  expect(sources.filter(row => row.kind === 'request')).toEqual([{ kind: 'request', text: 'Original workflow request.' }])
  expect(sources.filter(row => row.kind === 'knowledge')).toEqual([{ kind: 'knowledge', text: 'mobile\nUse mobile typography' }])
  expect(authorize).toHaveBeenCalledWith(scope, workspace.workspacePath)
  grant = false
  expect(await f.list()).toEqual([])
  expect(f.model).toHaveBeenCalledOnce()
  grant = true
  const supplement = await f.store.receiveInput(workspace, submission('Override the viewport to 480px.'))
  const delivery = await f.store.routeInput(scope, supplement.input.id, work.id)
  await f.store.updateDelivery(scope, { deliveryId: delivery.id, executionId: execution.id, status: 'delivered' })
  const reportId = randomUUID(), kind = 'question', summary = 'Clarify the updated viewport'
  const text = serializeWorkerReport({ reportId, kind, summary, report: { ...fixtureWorkerReport('Waiting'),
    checks: [{ method: 'Width', status: 'not_run', result: 'Needs user input.', evidence: [] }], questions: ['What width?'] } })
  await f.store.recordReport(scope, { reportId, kind, summary, text, executionId: execution.id, assignmentRevision: 1 })
  await expect.poll(f.list).toMatchObject([{ kind, status: 'ready' }])
  expect(f.model.mock.calls[1][1].filter(row => row.kind === 'request').map(row => row.text))
    .toEqual(['Original workflow request.', 'Override the viewport to 480px.'])
})

it('identifies a real pre-launch blocker without interpreting a queue or approval as a failure', async () => {
  let publish!: (id: string) => void
  const entries: NonNullable<AdviceState['schedule']>[] = []
  const f = await setup(true, { scheduler: {
    subscribe: (handle: typeof publish) => { publish = handle; return () => {} },
    ledger: { snapshot: async () => ({ entries }) }, close: async () => {},
  } })
  const { input } = await f.store.receiveInput(workspace, submission('Check the layout.'))
  const work = await f.store.createWork(scope, { creationId: randomUUID(), sourceInputId: input.id, title: 'Review', goal: 'Review' })
  entries.push({ workspaceId: scope, workId: work.id, expectedRevision: work.revision, conversationId: input.conversationId,
    inputId: input.id, order: 1, status: 'awaiting-approval', operationId: 'pending', updatedAt: Date.now() })
  publish(scope)
  await tick()
  expect(f.model).not.toHaveBeenCalled()
  Object.assign(entries[0], { status: 'blocked', diagnostic: 'Checkout is not available', operationId: undefined })
  publish(scope)
  await expect.poll(f.list).toMatchObject([{ kind: 'failure', status: 'ready' }])
  expect(f.model.mock.calls[0][1]).toContainEqual({ kind: 'diagnostic', text: 'Checkout is not available' })
  entries[0].status = 'paused'
  publish(scope)
  await expect.poll(f.list).toEqual([])
  expect((await f.store.snapshot(scope)).executions).toEqual([])
  expect(f.model).toHaveBeenCalledOnce()
})

it('keeps the global model isolated until a confirmed group binds an explicit project member', async () => {
  const f = await setup()
  const group = vi.fn<AdviceModel>(async (_, sources) => ({ ...answer, sources }))
  f.advice.register(undefined, 'global', group)
  await f.produce('question', 'global')
  await tick()
  expect(group).not.toHaveBeenCalled()
  f.advice.registerMember('global', scope, 'project-member')
  await f.produce('question', 'project-member')
  await expect.poll(f.list).toMatchObject([{ status: 'ready', kind: 'question' }])
  expect(f.model).not.toHaveBeenCalled()
  expect(group).toHaveBeenCalledOnce()
})
