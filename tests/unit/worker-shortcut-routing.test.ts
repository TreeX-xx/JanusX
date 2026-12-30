import { createCoordinator } from '../../plugins/superagent/src/coordinator'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { SuperAgentWorkflowStore } from '@janus-agent/janus-agent/superagent/workflow-store'
import type { JanusAgentMessage } from '@janus-agent/agent-core'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { implementationRequested, requestsFreshWorker } from '../../src/main/janus/superagent/worker-dispatch-intent'
import { analysisPredecessor } from '../../src/shared/superagent'
import { isAnalysis } from '../../src/main/janus/superagent/worker-access'
import { SuperAgentRemoval } from '../../src/main/janus/superagent/removal'
import type { NativePluginService } from '../../src/main/plugins/native-service'
import { createSuperAgentChatTurn } from '../../src/main/janus/superagent/desktop-chat-turn'
import { SuperAgentWorkers } from '../../src/main/janus/superagent/workers'
import { SuperAgentSchedulingStore } from '../../src/main/janus/superagent/scheduling-store'
import { WorkerSettingsStore } from '../../src/main/janus/superagent/worker-settings'
import { environmentFixture } from '../helpers/superagent-environment-fixture'
import type { ProjectWorkflowSelection } from '../../src/shared/project-workflow'
import { ProjectWorkflowLibrary } from '../../src/main/janus/superagent/project-workflow-library'
import { ManagedEngineFixture } from '../helpers/superagent-managed-fixture'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close() })
async function setup() {
  const f = await environmentFixture(); cleanups.push(f.dispose)
  const scope = f.workspace.workspaceId, entry = join(f.root, 'worker-mcp.js'), policy = new WorkerSettingsStore(f.root)
  await writeFile(entry, '')
  const engines: ManagedEngineFixture[] = []
  const workers = new SuperAgentWorkers(f.store, f.service, f.root, async backend => ({ backend: await policy.resolveBackend(backend), command: 'fixture', env: {}, mcpCommand: process.execPath, mcpEntry: entry }),
    (_id, publish) => { const engine = new ManagedEngineFixture(publish); engines.push(engine); return engine }, 60_000, () => 1000)
  const service = new DesktopSuperAgentService(f.store, async id => id === scope ? f.repo : undefined, f.service, workers)
  const coordinator = createCoordinator()
  const lifetime = new AbortController()
  service.activation = { signal: lifetime.signal, active: true, call: (method, value, signal) => coordinator.call(method, value, signal ?? lifetime.signal) }
  service.workerPolicy = policy; cleanups.push(() => service.close())
  await service.configureCapacity(3)
  const turn = async (backend?: 'codex' | 'claude', text = 'Implement a small change', projectWorkflow?: ProjectWorkflowSelection, conversationId = 'chat') => {
    const signal = new AbortController().signal, eventId = randomUUID()
    const host = await createSuperAgentChatTurn({ service, workspaceId: scope, conversationId, eventId, text, signal, workerBackend: backend, projectWorkflow })
    const ports = { localTools: [] } as unknown as ChatTurnPorts, context = await host.attach(ports)
    const messages: JanusAgentMessage[] = [{ role: 'system', content: context }, ...await host.prepareMessages([{ role: 'user', content: text }])]
    host.observeModelMessages(messages)
    const inputId = (await service.snapshot(scope)).inputs.find(row => row.eventId === eventId)!.id
    const call = async (name: string, args: any) => {
      if (name === 'work_route' && !['stop', 'close', 'stop-all'].includes(args.action)) {
        args = { ...args, context: { goal: text, constraints: [], backgroundInputIds: [],
          outcome: { target: text, acceptance: ['Requested behavior works'], assumptions: [], maxRepairRounds: 1 }, ...args.context } }
      }
      const result = await ports.localTools!.find(tool => tool.name === name)!.execute({ id: randomUUID(), name, arguments: args } as never, signal)
      if (result.isError) throw new Error(result.content)
      messages.push({ role: 'tool', content: result.content })
      host.observeModelMessages(messages)
      return JSON.parse(result.content)
    }
    return { host, eventId, inputId, call, planParameters: ports.localTools!.find(tool => tool.name === 'work_plan')!.parameters,
      observe: (message: JanusAgentMessage) => { messages.push(message); host.observeModelMessages(messages) },
      create: (key: string, workerBackend?: string, independentGoal?: string) => call('work_route', { inputId, action: 'new', key, title: key, goal: text, independentGoal, ...(workerBackend ? { workerBackend } : {}) }) }
  }
  return { ...f, scope, service, policy, engines, turn }
}

it('dispatches a new goal supplied in the structured context without asking the model to repeat it', async () => {
  const f = await setup()
  const first = await f.turn(undefined, '分析工作流转耗时')
  const work = await first.call('work_route', { action: 'new', inputId: first.inputId, key: 'latency',
    title: '耗时', accessMode: 'read-only', context: { goal: '分析工作流转耗时' } })
  expect((await f.service.snapshot(f.scope)).works.find(w => w.id === work.workId)?.goal).toBe('分析工作流转耗时')
})

it('keeps questions, negative instructions and hidden capability prompts out of implementation authorization', () => {
  expect(implementationRequested('计划如何调整呢？', '调整')).toBe(false)
  expect(implementationRequested('先不改分割线，只改模型提示', '只改模型提示')).toBe(true)
  expect(implementationRequested('先不改代码', '改代码')).toBe(false)
  expect(implementationRequested('分析\n\n[Capabilities selected for this request: design]\n\nUse Design', 'Use Design')).toBe(false)
  expect(implementationRequested('那就去调整一致', '调整一致')).toBe(true)
})

it.each(['failure', 'ready'] as const)('continues a %s analysis as one linked task without changing its access or replaying the handoff', async kind => {
  const f = await setup()
  await f.service.configureCapacity(1)
  const first = await f.turn(undefined, '分析切换模型时左下角提示突兀的问题')
  const analysis = await first.call('work_route', { action: 'new', key: 'feedback', inputId: first.inputId,
    title: '模型切换反馈', goal: '分析模型切换反馈', accessMode: 'read-only', context: { constraints: ['只读分析，不改代码'] } })
  const workId = analysis.workId
  await vi.waitFor(async () => expect((await f.service.workDetail(f.scope, workId)).deliveries[0]?.status).toBe('delivered'), { timeout: 10000 })
  const reportId = randomUUID()
  await f.engines[0].tool('report_work', { reportId, kind, summary: '左下角独立提示', text: '左下角独立提示' })
  f.engines[0].end()
  await vi.waitFor(async () => {
    const entry = (await f.service.scheduleSnapshot(f.scope)).entries.find(row => row.workId === workId)
    expect(entry?.status).toBe(kind === 'ready' ? 'ready' : 'idle')
    if (kind === 'ready') expect(entry?.occupiesSlot).toBe(false)
  }, { timeout: 10000 })
  const topic = kind === 'failure' ? 'other-topic' : 'chat'
  f.service.relatedTopics = (_, id) => id === 'outside' ? new Set([id]) : new Set(['chat', 'other-topic'])
  const text = '那就去调整一致'
  const follow = await f.turn(undefined, text, undefined, topic)
  await expect(follow.create('duplicate', undefined, text)).rejects.toThrow('continue')
  const card = await follow.call('work_read', { workId, view: 'dispatch' })
  expect(card.accessMode).toBe('read-only')
  const route = { action: 'continue', inputId: follow.inputId, workId, expectedRevision: card.work.revision,
    accessMode: 'write', implementationQuote: text, context: { goal: '使用现成会话界面的设计统一切换反馈' } }
  await expect(follow.call('work_route', { ...route, implementationQuote: '请修改别的项目' })).rejects.toThrow('implementationQuote')
  const outside = await f.turn(undefined, text, undefined, 'outside')
  await expect(outside.call('work_route', { ...route, inputId: outside.inputId })).rejects.toThrow('outside this conversation')
  const implementation = await follow.call('work_route', route)
  expect(implementation).toHaveProperty('workId')
  expect(implementation.workId).not.toBe(workId)
  expect((await follow.call('work_route', route)).workId).toBe(implementation.workId)
  const more = await f.turn(undefined, '再检查一下', undefined, topic)
  await expect(more.call('work_route', { ...route, inputId: more.inputId })).rejects.toThrow(implementation.workId)
  expect(await isAnalysis(f.store.directory, f.scope, workId)).toBe(true)
  expect(await isAnalysis(f.store.directory, f.scope, implementation.workId)).toBe(false)
  await vi.waitFor(async () => expect((await f.service.workDetail(f.scope, implementation.workId)).deliveries[0]?.status).toBe('delivered'), { timeout: 10000 })
  const records = await f.service.snapshot(f.scope)
  expect(records.works).toHaveLength(2)
  const next = records.works.find(row => row.id === implementation.workId)!
  expect(analysisPredecessor(next)).toBe(workId)
  expect(next.assignment?.constraints).toEqual([])
  expect(next.assignment?.goal).toContain('左下角独立提示')
  expect(next.assignment?.backgroundInputIds.includes(first.inputId)).toBe(topic === 'chat')
  expect(records.reports.find(row => row.id === reportId)?.kind).toBe(kind)
  expect(records.deliveries.filter(row => row.inputId === follow.inputId).map(row => row.workId)).toEqual([next.id])
}, 30_000)

it('preserves separate engines and dependencies for inline orchestration', async () => {
  const f = await setup()
  const turn = await f.turn(undefined, '[[engine:claude]] implement, then [[engine:codex]] test')
  const plan = { inputId: turn.inputId, key: 'mixed', title: 'Develop and test', goal: 'Implement and verify', nodes: [
    { key: 'dev', role: 'develop', label: 'Development', title: 'Develop', goal: 'Develop the feature', dependencies: [] },
    { key: 'test', role: 'test', label: 'Testing', title: 'Verify', goal: 'Test the implementation', dependencies: ['dev'] },
  ] }
  await expect(turn.call('work_plan', plan)).rejects.toThrow('engine label')
  const nodes = plan.nodes.map((node, index) => ({ ...node, engineLabel: index + 1 }))
  expect(turn.planParameters.parse({ ...plan, nodes }).nodes).toMatchObject([{ engineLabel: 1 }, { engineLabel: 2 }])
  await expect(turn.call('work_plan', { ...plan, nodes: [nodes[0], { ...nodes[1], engineLabel: 1 }] })).rejects.toThrow('engine label')
  await expect(turn.call('work_plan', { ...plan, nodes: [{ ...nodes[0], workerBackend: 'codex' }, nodes[1]] })).rejects.toThrow('disagree')
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(0)
  const flow = await turn.call('work_plan', { ...plan, nodes })
  expect(flow.nodes.map((node: any) => node.workerBackend)).toEqual(['claude', 'codex'])
  expect((await turn.call('work_plan', { ...plan, nodes })).id).toBe(flow.id)
  expect((await turn.call('work_plan', { ...plan, nodes: [{ ...plan.nodes[0], workerBackend: 'claude' },
    { ...plan.nodes[1], workerBackend: 'codex' }] })).id).toBe(flow.id)
  expect(flow.nodes[1].dependencies).toEqual(['dev'])
  expect((await f.policy.policy()).defaultBackend).toBe('codex')
  await expect(f.service.startWorker(f.scope, flow.nodes[1].workId)).rejects.toThrow('dependencies')
}, 30000)

it('blocks downstream dispatch when the native turn fails after its current ready report', async () => {
  const f = await setup(), turn = await f.turn(undefined, 'Use two Workers to develop and verify')
  const flow = await turn.call('work_plan', { inputId: turn.inputId, key: 'fail-after-report', title: 'Develop and verify', goal: 'Verify the change', nodes: reusableSteps })
  const developer = flow.nodes[0].workId
  await vi.waitFor(async () => expect((await f.service.workDetail(f.scope, developer)).deliveries.every(row => row.status === 'delivered')).toBe(true), { timeout: 6000 })
  const engine = f.engines[0]
  await engine.tool('report_work', { reportId: randomUUID(), kind: 'ready', summary: 'Ready', text: 'Reported before the native turn ended' })
  engine.options?.onEvent?.({ method: 'turn/completed', params: { threadId: engine.state.threadId,
    turn: { id: engine.state.turnId, status: 'failed', error: { message: 'Native failure after report' } } } })
  await vi.waitFor(async () => {
    const current = (await f.service.workflowSnapshot(f.scope)).workflows[0]
    expect(current).toMatchObject({ state: 'blocked', diagnostic: expect.stringContaining('Native failure after report'),
      nodes: [{ state: 'blocked' }, { state: 'waiting' }] })
    expect((await f.service.scheduleSnapshot(f.scope)).occupied).toBe(0)
  }, { timeout: 4000 })
  expect(f.engines).toHaveLength(1)
}, 15000)

it('binds a single inline label on work_route and requires distinct bindings for repeated labels in a plan', async () => {
  const f = await setup(), single = await f.turn(undefined, '[[engine:claude]] implement')
  await expect(single.create('wrong', 'codex')).rejects.toThrow('CONFLICT')
  const assigned = await single.create('right')
  expect(assigned.work.workerBackend).toBe('claude')
  const twice = await f.turn(undefined, '[[engine:codex]] develop, then [[engine:codex]] verify')
  await expect(twice.create('bypass')).rejects.toThrow('work_plan')
  const nodes = reusableSteps.map(node => ({ ...node, workerBackend: 'codex' }))
  const plan = { inputId: twice.inputId, key: 'two', title: 'Two steps', goal: 'Verify', nodes }
  await expect(twice.call('work_plan', plan)).rejects.toThrow('engine label')
  const flow = await twice.call('work_plan', { ...plan, nodes: nodes.map((node, i) => ({ ...node, engineLabel: i + 1 })) })
  expect(flow.nodes.map((node: any) => node.workerBackend)).toEqual(['codex', 'codex'])
}, 15000)

it('pins # selection even when the model omits it, preserves the default and rejects a conflicting route', async () => {
  const f = await setup()
  await (await f.turn()).create('default')
  const claude = await f.turn('claude', 'Fix the unrelated checkout bug')
  await expect(claude.create('conflict', 'codex', 'checkout bug')).rejects.toThrow('WORKER_BACKEND_CONFLICT')
  await claude.create('selected', undefined, 'checkout bug')
  await vi.waitFor(() => expect(f.engines).toHaveLength(2))
  const records = await f.service.snapshot(f.scope)
  expect(records.works.map(work => work.workerBackend)).toEqual(['codex', 'claude'])
  expect((await f.policy.policy()).defaultBackend).toBe('codex')
  const existing = records.works[0], card = await claude.call('work_read', { workId: existing.id })
  await expect(claude.call('work_route', { inputId: claude.inputId, action: 'continue', workId: existing.id, expectedRevision: card.work.revision })).rejects.toThrow('fixed')
  const eventId = randomUUID(), steering = await claude.host.steering(eventId, 'Use Codex for another independent change', 'codex')
  claude.observe({ role: 'user', content: steering })
  const inputId = (await f.service.snapshot(f.scope)).inputs.find(row => row.eventId === eventId)!.id
  await claude.call('work_route', { inputId, action: 'new', key: 'steered', title: 'Steered change', goal: 'Independent change', independentGoal: 'another independent change' })
  expect((await f.service.snapshot(f.scope)).works.find(row => row.title === 'Steered change')?.workerBackend).toBe('codex')
}, 45000)

it('rejects disabled engines at dispatch and continuation without replacing them or creating extra work', async () => {
  const f = await setup()
  await (await f.turn('claude')).create('existing')
  const work = (await f.service.snapshot(f.scope)).works[0]
  await f.policy.updatePolicy({ defaultBackend: 'codex', enabled: ['codex'] })
  await expect(f.turn('claude')).rejects.toThrow('disabled')
  const ordinary = await f.turn()
  await expect(ordinary.create('disabled', 'claude', 'Implement a small change')).rejects.toThrow('disabled')
  await expect(f.service.continueWorker({ workspaceId: f.scope, workId: work.id, conversationId: 'direct', eventId: randomUUID(), text: 'Add tests' })).rejects.toThrow('disabled')
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(1)
  expect((await f.service.workDetail(f.scope, work.id)).deliveries).toHaveLength(1)
}, 45000)

it('delivers direct supplements once with their original text and rejects closed work', async () => {
  const f = await setup()
  await (await f.turn()).create('existing')
  const work = (await f.service.snapshot(f.scope)).works[0]
  const input = { workspaceId: f.scope, workId: work.id, conversationId: 'direct', eventId: randomUUID(), text: 'Exact user text\n\nReferenced context: /fixture/tests.ts' }
  await f.service.continueWorker(input)
  await f.service.continueWorker(input)
  const detail = await f.service.workDetail(f.scope, work.id)
  const originals = detail.inputs.filter(row => row.eventId === input.eventId)
  expect(originals).toHaveLength(1)
  expect(detail.deliveries.filter(row => row.inputId === originals[0].id)).toHaveLength(1)
  expect((await f.service.readResource(f.scope, originals[0].resourceId)).text).toBe(input.text)
  await f.service.controlWork({ workspaceId: f.scope, workId: work.id, expectedRevision: detail.work.revision, conversationId: 'direct', action: 'close' })
  await expect(f.service.continueWorker({ ...input, eventId: randomUUID() })).rejects.toThrow()
}, 20000)

it('creates an idempotent workflow with # backend constraints and rejects a disabled role before allocating children', async () => {
  const f = await setup(), turn = await f.turn('claude', 'Use two Workers to develop and verify')
  const plan = { inputId: turn.inputId, key: 'workflow', title: 'Develop and test', goal: 'Implement and verify', nodes: [
    { key: 'dev', role: 'develop', label: 'Development', title: 'Develop', goal: 'Develop one feature', dependencies: [] },
    { key: 'test', role: 'test', label: 'Testing', title: 'Verify', goal: 'Verify the implementation', dependencies: ['dev'] },
  ] }
  const flow = await turn.call('work_plan', plan)
  expect(flow.nodes.map((node: any) => node.workerBackend)).toEqual(['claude', 'claude'])
  expect((await turn.call('work_plan', plan)).id).toBe(flow.id)
  await vi.waitFor(() => expect(f.engines).toHaveLength(1), { timeout: 10000 })
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(2)
  expect((await f.service.scheduleSnapshot(f.scope)).entries).toHaveLength(1)
  await expect(turn.call('work_plan', { ...plan, nodes: plan.nodes.map(node => ({ ...node, workerBackend: 'codex' })) })).rejects.toThrow('WORKER_BACKEND_CONFLICT')
  await expect(turn.call('work_plan', { ...plan, inputId: randomUUID() })).rejects.toThrow('INPUT_NOT_ADMITTED')
  await expect(f.service.startWorker(f.scope, flow.nodes[1].workId)).rejects.toThrow('dependencies')
  const input = { workspaceId: f.scope, workId: flow.nodes[1].workId, conversationId: 'direct', eventId: randomUUID(), text: 'Exact supplement for the future tester' }
  await f.service.continueWorker(input)
  expect(f.engines).toHaveLength(1)
  const detail = await f.service.workDetail(f.scope, flow.nodes[1].workId)
  expect(detail.deliveries.some(row => row.status === 'pending' && detail.inputs.some(source => source.id === row.inputId && source.eventId === input.eventId))).toBe(true)
  await f.service.controlWork({ workspaceId: f.scope, workId: flow.nodes[1].workId, expectedRevision: detail.work.revision, conversationId: 'direct', action: 'stop' })
  expect((await f.service.workflowSnapshot(f.scope)).workflows[0].state).toBe('blocked')
  await f.policy.updatePolicy({ defaultBackend: 'codex', enabled: ['codex'] })
  const ordinary = await f.turn(undefined, 'Use two Workers to develop and verify')
  await expect(ordinary.call('work_plan', { ...plan, key: 'disabled', inputId: ordinary.inputId, nodes: plan.nodes.map(node => ({ ...node, workerBackend: 'claude' })) })).rejects.toThrow('disabled')
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(2)
  await ordinary.call('work_route', { inputId: ordinary.inputId, action: 'stop-all', scope: 'workspace' })
  await vi.waitFor(async () => expect((await f.service.workflowSnapshot(f.scope)).workflows[0].state).toBe('stopped'), { timeout: 10000 })
}, 45000)

const reusableSteps = [
  { key: 'dev', role: 'develop' as const, label: 'Developer', title: 'Develop feature', goal: 'Implement the current assignment.', dependencies: [], workerBackend: 'claude' as const },
  { key: 'verify', role: 'test' as const, label: 'Reviewer', title: 'Independent review', goal: 'Run independently reproducible checks.', dependencies: ['dev'], workerBackend: 'codex' as const },
]

it('honors a fresh Worker for the same issue and never reopens work for a location question', async () => {
  const f = await setup()
  const previous = await f.turn(undefined, '分析重复调用')
  const old = await previous.create('investigate')
  const fresh = await f.turn(undefined, '新开一个worker 去处理刚刚的问题')
  const card = await fresh.call('work_read', { workId: old.workId, view: 'dispatch' })
  const target = { workId: old.workId, expectedRevision: card.work.revision }
  for (const action of ['continue', 'reopen']) {
    await expect(fresh.call('work_route', { ...target, inputId: fresh.inputId, action })).rejects.toThrow('fresh Worker')
  }
  const create = () => fresh.call('work_route', { inputId: fresh.inputId, action: 'new', key: 'separate',
    title: '复查重复调用', goal: '分析重复调用', context: { goal: '分析重复调用', backgroundInputIds: [previous.inputId] } })
  const next = await create()
  expect(next.workId).not.toBe(old.workId)
  expect((await create()).workId).toBe(next.workId)
  await expect(fresh.create('duplicate')).rejects.toThrow('already been assigned')
  const where = await f.turn(undefined, '在哪')
  for (const action of ['new', 'continue', 'reopen']) {
    await expect(where.call('work_route', { ...target, inputId: where.inputId, action })).rejects.toThrow('Location question')
  }
  expect((await where.call('work_read', { workId: old.workId, view: 'dispatch' })).work.id).toBe(old.workId)
  const records = await f.service.snapshot(f.scope)
  expect(records.works).toHaveLength(2)
  expect(records.deliveries.filter(d => d.inputId === fresh.inputId).map(d => d.workId)).toEqual([next.workId])
  expect(records.deliveries.some(d => d.inputId === where.inputId)).toBe(false)
}, 20000)

it('distinguishes direct fresh Worker requests from references, negations and questions', () => {
  for (const text of ['请另开一个 Worker 继续', '换个新的 worker', 'Start a fresh worker to retry']) expect(requestsFreshWorker(text)).toBe(true)
  for (const text of ['不要新开一个worker', '新开一个worker了吗？', '解释“新开一个worker”', '启动 Worker', '继续之前的工作']) expect(requestsFreshWorker(text)).toBe(false)
})

it('keeps related implementation and verification together even after tool search, and admits an unrelated goal separately', async () => {
  const f = await setup()
  const text = '帮我适配首页的手机和平板布局，优化首图加载，同时进行回归测试。'
  const request = await f.turn(undefined, text)
  await expect(request.call('work_plan', { inputId: request.inputId, key: 'home', title: 'Homepage', goal: text, nodes: reusableSteps }))
    .rejects.toThrow('No explicit Worker split')
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(0)
  const home = await request.create('home')
  expect((await request.create('home')).workId).toBe(home.workId)
  await expect(request.create('test')).rejects.toThrow('independentGoal')
  await expect(request.create('test', undefined, text)).rejects.toThrow('independentGoal')
  const extra = await f.turn(undefined, '再看一下这页的窄屏标题')
  await expect(extra.create('second')).rejects.toThrow('continue')
  await expect(extra.create('second', undefined, 'fix invoices')).rejects.toThrow('independentGoal')
  const card = await extra.call('work_read', { workId: home.workId, view: 'dispatch' })
  const followUp = await extra.call('work_route', { action: 'continue', inputId: extra.inputId,
    workId: home.workId, expectedRevision: card.work.revision })
  expect(followUp.workId).toBe(home.workId)
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(1)
  const separate = await f.turn(undefined, '另外修复退款接口重复扣款')
  const payment = await separate.create('payments', undefined, '修复退款接口重复扣款')
  expect(payment.workId).not.toBe(home.workId)
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(2)
  expect((await f.service.workflowSnapshot(f.scope)).workflows).toHaveLength(0)
}, 30_000)

// weave:agent-superagent-handoff — exercise the desktop admission guard, scheduler,
// persistent store, MCP bridge and real checkout with controllable native turns.
async function workflowQuestion(backend: 'claude' | 'codex' = 'claude') {
  const f = await setup(), workspaceId = f.scope
  f.service.removal = new SuperAgentRemoval(f.service, f.service.activation as NativePluginService)
  await f.service.configureCapacity(1)
  const turn = await f.turn(), verifier = backend === 'claude' ? 'codex' : 'claude'
  const flow = await f.service.createWorkflow(workspaceId, { inputId: turn.inputId, key: 'feature', title: 'Feature', goal: 'Implement and verify',
    nodes: [{ ...reusableSteps[0], workerBackend: backend }, { ...reusableSteps[1], workerBackend: verifier }] })
  const [workId, testId] = flow.nodes.map(node => node.workId!)
  const snapshot = async () => (await f.service.workflowSnapshot(workspaceId)).workflows.find(row => row.id === flow.id)!
  const detail = () => f.service.workDetail(workspaceId, workId)
  const schedule = () => f.service.scheduleSnapshot(workspaceId)
  await vi.waitFor(async () => {
    expect((await snapshot()).nodes[0].state).toBe('running')
    expect((await detail()).deliveries.at(-1)?.status).toBe('delivered')
  }, { timeout: 10000 })
  const engine = f.engines[0], reportId = randomUUID()
  await engine.tool('report_work', { reportId, kind: 'question', summary: 'Keyboard?', text: 'Should the dialog support keyboard use?' })
  const answer = { workspaceId, conversationId: 'chat', workId, eventId: randomUUID(), replyToReportId: reportId, text: 'Escape must restore focus to the opener.' }
  const control = async (action: 'stop' | 'pause' | 'resume') => f.service.controlWorkflow({
    workspaceId, workflowId: flow.id, expectedRevision: (await snapshot()).revision, action,
  })
  return { ...f, workId, testId, snapshot, detail, schedule, engine, answer, verifier, control }
}

async function finishTurn(engine: ManagedEngineFixture, kind: 'ready' | 'failure' = 'ready') {
  await engine.tool('report_work', { reportId: randomUUID(), kind, summary: kind, text: 'See the current checkout.' })
  engine.end()
}

it.each(['claude', 'codex'] as const)('continues an answered %s workflow question after native exit exactly once', async backend => {
  const f = await workflowQuestion(backend)
  const thread = f.engine.state.threadId
  f.engine.end()
  const observed: string[] = []
  const unsubscribe = f.service.workflows!.subscribe(() => { void f.snapshot().then(row => observed.push(row.state)) })
  try {
    const receipt = await f.service.continueWorker(f.answer)
    await f.service.continueWorker(f.answer)
    await vi.waitFor(async () => {
      const current = await f.snapshot()
      expect([current.state, current.diagnostic, (await f.detail()).deliveries.at(-1)?.status]).toEqual(['running', undefined, 'delivered'])
    }, { timeout: 6000 })
    expect(observed).not.toContain('blocked')
    expect(f.engines).toHaveLength(2)
    expect(f.engines[1].state).toMatchObject({ engine: backend, threadId: thread })
    expect(f.engines[1].inputs).toHaveLength(1)
    expect(f.engines[1].inputs[0].text).toContain(f.answer.text)
    expect((await f.detail()).work.questionResponses).toEqual([{ reportId: f.answer.replyToReportId, inputId: receipt.receipt.input.id }])
    expect((await f.snapshot()).nodes[1].state).toBe('waiting')
    expect((await f.schedule()).occupied).toBe(1)
    await finishTurn(f.engines[1])
    await vi.waitFor(() => expect(f.engines[2]?.inputs).toHaveLength(1), { timeout: 10000 })
    expect(f.engines[2].state.engine).toBe(f.verifier)
    expect(f.engines[2].inputs[0].text).not.toContain(f.answer.text)
    await expect(f.engines[2].tool('read_resource', { resourceId: receipt.receipt.input.resourceId })).rejects.toThrow()
    await finishTurn(f.engines[2])
    await vi.waitFor(async () => expect((await f.snapshot()).state).toBe('completed'), { timeout: 10000 })
    expect((await f.schedule()).occupied).toBe(0)
  } finally { unsubscribe() }
}, 40000)

it('queues the answer behind a different run at capacity and resumes the original question exactly once', async () => {
  const f = await workflowQuestion(), workspaceId = f.scope
  const other = await f.turn(undefined, 'Implement and verify', undefined, 'parallel')
  const parallel = await f.service.createWorkflow(workspaceId, { inputId: other.inputId, key: 'feature', title: 'Feature',
    goal: 'Implement and verify', nodes: reusableSteps })
  const parallelId = parallel.nodes[0].workId!
  const entry = async (id: string) => (await f.schedule()).entries.find(row => row.workId === id)
  await vi.waitFor(async () => expect(await entry(parallelId)).toMatchObject({ status: 'queued', waitReason: 'capacity' }))
  await f.service.scheduler!.control({ workspaceId, workId: parallelId, expectedVersion: (await entry(parallelId))!.queueVersion!,
    action: 'priority', priority: 'high' })
  const firstThread = f.engine.state.threadId
  f.engine.end()
  const answer = { ...f.answer, shareWithWorkIds: [f.testId] }
  const { receipt } = await f.service.continueWorker(answer)
  await vi.waitFor(async () => {
    expect(await entry(parallelId)).toMatchObject({ occupiesSlot: true })
    expect(f.engines[1]?.inputs).toHaveLength(1)
    expect(await entry(f.workId)).toMatchObject({ inputId: receipt.input.id, status: 'queued', queuePosition: 1,
      occupiesSlot: false, waitReason: 'capacity' })
  }, { timeout: 10000 })
  expect(f.engines[1].inputs[0].text).not.toContain(f.answer.text)
  expect((await f.detail()).deliveries.at(-1)?.status).toBe('pending')
  expect((await f.snapshot()).state).toBe('running')
  await f.service.continueWorker(answer)
  expect((await f.schedule()).occupied).toBe(1)
  expect(f.engines).toHaveLength(2)
  await finishTurn(f.engines[1])
  await vi.waitFor(() => expect(f.engines[2]?.inputs[0]?.text).toContain(f.answer.text), { timeout: 10000 })
  expect(f.engines[2].state.threadId).toBe(firstThread)
  expect(f.engines[2].inputs).toHaveLength(1)
  expect((await f.detail()).work.questionResponses).toEqual([{ reportId: f.answer.replyToReportId, inputId: receipt.input.id }])
  expect((await f.detail()).deliveries.at(-1)?.status).toBe('delivered')
  expect((await f.schedule()).occupied).toBe(1)
}, 30000)

it.each(['pause', 'stop', 'close'] as const)('honours %s while an answered workflow turn is draining', async action => {
  const f = await workflowQuestion()
  let release!: () => void, notify!: () => void
  const draining = new Promise<void>(resolve => { notify = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  f.engine.exit = () => { notify(); return gate }
  f.engine.end()
  try {
    const { receipt } = await f.service.continueWorker(f.answer)
    await draining
    const old = (await f.detail()).work.latestExecutionId
    expect((await f.schedule()).entries[0]).toMatchObject({ workId: f.workId, inputId: receipt.input.id,
      status: 'queued', executionId: old, occupiesSlot: true, waitReason: 'previous-execution' })
    // A new host seeing the same on-disk reservation cannot auto-replay it.
    if (action === 'pause') {
      expect((await new SuperAgentSchedulingStore(f.root).snapshot()).entries[0]).toMatchObject({
        workId: f.workId, inputId: receipt.input.id, status: 'interrupted',
      })
      expect((await new SuperAgentWorkflowStore(f.root).snapshot()).workflows[0].state).toBe('interrupted')
    }
    if (action === 'close') {
      await f.service.controlWork({ workspaceId: f.scope, workId: f.workId, conversationId: 'chat',
        action, expectedRevision: (await f.detail()).work.revision })
    } else await f.control(action)
    expect((await f.schedule()).occupied).toBe(1)
    release()
    await vi.waitFor(async () => expect((await f.schedule()).occupied).toBe(0))
    await f.service.scheduler!.kick()
    expect(f.engines).toHaveLength(1)
    if (action === 'pause') {
      expect((await f.snapshot()).state).toBe('paused')
      expect((await f.detail()).deliveries.at(-1)?.status).toBe('pending')
      await f.control('resume')
      await vi.waitFor(() => expect(f.engines[1]?.inputs[0]?.text).toContain(f.answer.text), { timeout: 6000 })
    } else {
      await vi.waitFor(async () => expect((await f.snapshot()).state).toBe(action === 'close' ? 'blocked' : 'stopped'))
      expect((await f.detail()).deliveries.at(-1)?.status).toBe('cancelled')
      expect((await f.schedule()).entries[0].status).toBe(action === 'close' ? 'closed' : 'stopped')
    }
  } finally { release() }
}, 25000)

it('does not transfer a reservation if native exit cannot be confirmed', async () => {
  const f = await workflowQuestion()
  const draining = Promise.withResolvers<void>(), exit = Promise.withResolvers<void>()
  f.engine.exit = async () => { draining.resolve(); await exit.promise; throw new Error('process still running') }
  try {
    f.engine.end()
    await f.service.continueWorker(f.answer)
    await draining.promise
    const { receipt } = await f.service.continueWorker({ workspaceId: f.scope, workId: f.workId,
      eventId: randomUUID(), conversationId: 'chat', text: 'Please also check touch input.' })
    const queued = (await f.schedule()).entries[0]
    exit.resolve()
    await vi.waitFor(() => expect(f.service.workers!.snapshots(f.scope)[0].phase).toBe('failed'))
    expect(queued).toMatchObject({ status: 'queued', inputId: receipt.input.id, executionId: (await f.detail()).work.latestExecutionId })
    await vi.waitFor(async () => expect(await f.snapshot()).toMatchObject({ state: 'blocked',
      diagnostic: expect.stringContaining('process still running') }), { timeout: 5000 })
    expect(await f.schedule()).toMatchObject({ occupied: 1, entries: [{ status: 'failed' }] })
    expect(f.engines).toHaveLength(1)
  } finally {
    exit.resolve()
    f.engine.exit = async () => {}
    await f.service.workers!.stopWork(f.scope, f.workId)
  }
}, 15000)

it('does not replay an unconfirmed workflow reply or accept a stale question', async () => {
  const f = await workflowQuestion('codex')
  const reportId = randomUUID()
  await f.engine.tool('report_work', { reportId, kind: 'question', summary: 'Which states?', text: 'Which states to check?' })
  await expect(f.service.continueWorker(f.answer)).rejects.toThrow(/question/i)
  const next = { ...f.answer, eventId: randomUUID(), replyToReportId: reportId }
  await expect(f.service.continueWorker({ ...next, eventId: randomUUID(), workId: f.testId })).rejects.toThrow(/question/i)
  await expect(f.service.continueWorker({ ...next, eventId: randomUUID(), conversationId: 'unrelated' })).rejects.toThrow(/conversation/i)
  f.engine.deliveryError = true
  await f.service.continueWorker(next)
  await vi.waitFor(async () => expect((await f.schedule()).entries[0].diagnostic).toMatch(/receipt lost/), { timeout: 4000 })
  await f.service.continueWorker(next)
  await expect(f.service.continueWorker({ ...next, eventId: randomUUID() })).rejects.toThrow(/answered/i)
  expect((await f.detail()).deliveries.at(-1)?.status).toBe('unknown')
  expect(f.engine.inputs).toHaveLength(2)
  expect((await f.snapshot()).nodes[1].state).toBe('waiting')
}, 15000)

it('delivers only an explicitly shared answer to verification and repair when the report omits it', async () => {
  const f = await workflowQuestion()
  const shared = { ...f.answer, shareWithWorkIds: [f.testId] }
  const turnId = f.engine.state.turnId
  expect(turnId).toBeTruthy()
  const { receipt } = await f.service.continueWorker(shared)
  await vi.waitFor(() => expect(f.engine.inputs).toHaveLength(2), { timeout: 6000 })
  expect(f.engine.inputs[1].turn).toBe(turnId)
  expect(f.engines).toHaveLength(1)
  await finishTurn(f.engine)
  for (const [i, kind] of (['failure', 'ready', 'ready'] as const).entries()) {
    await vi.waitFor(() => expect(f.engines[i + 1]?.inputs).toHaveLength(1), { timeout: 10000 })
    const worker = f.engines[i + 1]
    expect(worker.inputs[0].text).toContain(f.answer.text)
    expect(await worker.tool('read_resource', { resourceId: receipt.input.resourceId })).toMatchObject({ text: f.answer.text })
    await finishTurn(worker, kind)
  }
  await vi.waitFor(async () => expect((await f.snapshot()).state).toBe('completed'), { timeout: 10000 })
}, 45000)

it('does not steer a completed turn if the terminal event arrives before its final snapshot', async () => {
  const f = await workflowQuestion()
  const turn = { id: f.engine.state.turnId, status: 'completed' }
  f.engine.options?.onEvent?.({ method: 'turn/completed', params: { threadId: f.engine.state.threadId, turn } })
  const append = vi.spyOn(f.service.workers!, 'append')
  await f.service.continueWorker(f.answer)
  await append.mock.results[0].value
  expect(f.engine.inputs).toHaveLength(1)
  f.engine.state.turnId = null
  f.engine.changed()
  await vi.waitFor(() => expect(f.engines[1]?.inputs[0]?.text).toContain(f.answer.text), { timeout: 6000 })
  expect((await f.snapshot()).state).toBe('running')
}, 15000)

it('waits for the native outcome when a turn disappears before reporting failure', async () => {
  const f = await workflowQuestion('codex')
  const id = f.engine.state.turnId
  f.engine.state.turnId = null
  f.engine.changed()
  await f.service.continueWorker(f.answer)
  expect((await f.detail()).deliveries.at(-1)?.status).toBe('pending')
  expect(f.engine.inputs).toHaveLength(1)
  f.engine.options?.onEvent?.({ method: 'turn/completed', params: { threadId: f.engine.state.threadId,
    turn: { id: randomUUID(), status: 'completed' } } })
  f.engine.options?.onEvent?.({ method: 'turn/completed', params: { threadId: f.engine.state.threadId,
    turn: { id, status: 'failed', error: { message: 'Late native failure' } } } })
  await vi.waitFor(async () => {
    expect(await f.snapshot()).toMatchObject({ state: 'blocked', diagnostic: expect.stringContaining('Late native failure') })
    expect((await f.schedule()).occupied).toBe(0)
  }, { timeout: 5000 })
  expect(f.engines).toHaveLength(1)
  expect((await f.snapshot()).nodes[1].state).toBe('waiting')
}, 15000)

it('binds a shared receipt to one run and excludes the original from recent context in other work', async () => {
  const f = await workflowQuestion()
  const another = await f.turn()
  const flow = await f.service.createWorkflow(f.scope, { inputId: another.inputId, key: 'feature', title: 'Feature',
    goal: 'Implement and verify', nodes: reusableSteps })
  for (const shareWithWorkIds of [[f.workId], [flow.nodes[1].workId!], [f.testId, f.testId]]) {
    await expect(f.service.continueWorker({ ...f.answer, shareWithWorkIds })).rejects.toThrow(/verification/i)
  }
  await expect(f.service.continueWorker({ ...f.answer, replyToReportId: undefined, shareWithWorkIds: [f.testId] })).rejects.toThrow(/question/i)
  expect((await f.service.snapshot(f.scope)).inputs.some(input => input.eventId === f.answer.eventId)).toBe(false)
  const { receipt } = await f.service.continueWorker({ ...f.answer, shareWithWorkIds: [f.testId] })
  await expect(f.service.continueWorker(f.answer)).rejects.toThrow(/identity conflict/i)
  const fresh = await f.turn(undefined, 'Fix the unrelated invoice export')
  await fresh.create('other-work', undefined, 'invoice export')
  const work = (await f.service.snapshot(f.scope)).works.find(row => row.sourceInputId === fresh.inputId)!
  expect((await f.service.workDetail(f.scope, work.id)).inputs.map(row => row.id)).not.toContain(receipt.input.id)
  await expect(f.store.routeInput(f.scope, receipt.input.id, work.id)).rejects.toThrow(/original work/i)
  expect((await f.detail()).work.questionResponses).toHaveLength(1)
}, 20000)

it('restores a long shared original from its versioned continuation after the report omits it', async () => {
  const f = await workflowQuestion('codex')
  const text = '验收时保留焦点🔎'.repeat(2500) + '检查最后一个控件。'
  const { receipt } = await f.service.continueWorker({ ...f.answer, text, shareWithWorkIds: [f.testId] })
  await vi.waitFor(async () => expect((await f.detail()).deliveries.at(-1)?.status).toBe('delivered'), { timeout: 6000 })
  await finishTurn(f.engine)
  await vi.waitFor(() => expect(f.engines[1]?.inputs).toHaveLength(1), { timeout: 10000 })
  const verifier = f.engines[1], prompt = verifier.inputs[0].text
  const record = await f.createStore().store.workDetail(f.scope, f.testId)
  expect(record.work.assignment?.requirementInputIds).toEqual([receipt.input.id])
  expect(record.inputs.find(input => input.id === receipt.input.id)?.answerTo).toEqual({
    reportId: f.answer.replyToReportId, workId: f.workId, shareWithWorkIds: [f.testId],
  })
  const match = prompt.match(/Continue with read_resource (\{[^\n]+?\}) before dependent actions/)
  expect(match).toBeTruthy()
  let cursor = JSON.parse(match![1])
  expect(cursor).toMatchObject({ resourceId: receipt.input.resourceId, version: expect.stringMatching(/^[0-9a-f]{64}$/) })
  expect(cursor.offset).toBeGreaterThan(0)
  let original = text.slice(0, cursor.offset)
  expect(prompt).toContain(original)
  expect(prompt).not.toContain('检查最后一个控件。')
  while (cursor) {
    const page = await verifier.tool('read_resource', cursor) as { text: string; continuation: unknown }
    expect(page.text.length).toBeGreaterThan(0)
    original += page.text
    cursor = page.continuation
  }
  expect(original).toBe(text)
}, 30000)

it('keeps earlier originals traceable and applies only explicit replacements for the same recipients', async () => {
  const f = await workflowQuestion()
  const shared = { ...f.answer, shareWithWorkIds: [f.testId] }
  const { receipt: first } = await f.service.continueWorker(shared)
  await vi.waitFor(async () => expect((await f.detail()).deliveries.at(-1)?.status).toBe('delivered'), { timeout: 6000 })
  const nextQuestion = async (text: string) => {
    const reportId = randomUUID()
    await f.engine.tool('report_work', { reportId, kind: 'question', summary: 'More detail?', text: 'Any more detail?' })
    return { ...shared, eventId: randomUUID(), replyToReportId: reportId, text }
  }
  const second = await nextQuestion('Keep focus inside the dialog after Escape.')
  await expect(f.service.continueWorker({ ...second, replacesInputId: randomUUID() })).rejects.toThrow(/same recipients/i)
  const { receipt: replacement } = await f.service.continueWorker({ ...second, replacesInputId: first.input.id })
  await vi.waitFor(async () => expect((await f.detail()).deliveries.at(-1)?.status).toBe('delivered'), { timeout: 6000 })
  const extra = await nextQuestion('Also verify a visible focus ring.')
  await expect(f.service.continueWorker({ ...extra, replacesInputId: first.input.id })).rejects.toThrow(/same recipients/i)
  const { receipt: addition } = await f.service.continueWorker(extra)
  await vi.waitFor(async () => expect((await f.detail()).deliveries.at(-1)?.status).toBe('delivered'), { timeout: 6000 })
  expect(await f.engine.tool('read_work', {})).toMatchObject({ inputs: expect.arrayContaining([
    expect.objectContaining({ id: first.input.id, supersededByInputId: replacement.input.id }),
  ]) })
  expect(await f.engine.tool('read_resource', { resourceId: first.input.resourceId })).toMatchObject({ text: f.answer.text })
  await finishTurn(f.engine)
  await vi.waitFor(() => expect(f.engines[1]?.inputs).toHaveLength(1), { timeout: 10000 })
  const verifier = f.engines[1]
  expect(verifier.inputs[0].text).not.toContain(f.answer.text)
  expect(verifier.inputs[0].text).toContain(second.text)
  expect(verifier.inputs[0].text).toContain(extra.text)
  const verification = await f.service.workDetail(f.scope, f.testId)
  expect(verification.work.assignment?.requirementInputIds).toEqual([replacement.input.id, addition.input.id])
  await expect(verifier.tool('read_resource', { resourceId: first.input.resourceId })).rejects.toThrow()
}, 30000)

it('blocks the dependent check if the shared original becomes unreadable', async () => {
  const f = await workflowQuestion()
  const { receipt } = await f.service.continueWorker({ ...f.answer, shareWithWorkIds: [f.testId] })
  await vi.waitFor(async () => expect((await f.detail()).deliveries.at(-1)?.status).toBe('delivered'), { timeout: 6000 })
  const read = f.store.readResource.bind(f.store)
  vi.spyOn(f.store, 'readResource').mockImplementation((workspaceId, id) => {
    if (id === receipt.input.resourceId) throw new Error('Missing original answer')
    return read(workspaceId, id)
  })
  await finishTurn(f.engine)
  await vi.waitFor(async () => expect(await f.snapshot()).toMatchObject({
    state: 'blocked', diagnostic: expect.stringContaining('Missing original answer'), nodes: [{ state: 'done' }, { state: 'blocked' }],
  }), { timeout: 10000 })
  expect(f.engines).toHaveLength(1)
  expect((await f.schedule()).occupied).toBe(0)
}, 20000)

it('requires a new report after a verifier receives additional scope and retains shared requirements', async () => {
  const f = await workflowQuestion()
  const { receipt } = await f.service.continueWorker({ ...f.answer, shareWithWorkIds: [f.testId] })
  await vi.waitFor(async () => expect((await f.detail()).deliveries.at(-1)?.status).toBe('delivered'), { timeout: 6000 })
  await finishTurn(f.engine)
  await vi.waitFor(() => expect(f.engines[1]?.inputs).toHaveLength(1), { timeout: 10000 })
  const verifier = f.engines[1], older = randomUUID()
  await verifier.tool('report_work', { reportId: older, kind: 'ready', summary: 'Keyboard checked', text: 'Checked the keyboard.' })
  const check = () => f.service.workDetail(f.scope, f.testId)
  const previous = (await check()).work.assignment!.revision
  const { receipt: addition } = await f.service.continueWorker({ workspaceId: f.scope, workId: f.testId,
    conversationId: 'chat', eventId: randomUUID(), text: 'Also check the on-screen keyboard.' })
  await vi.waitFor(async () => expect((await check()).deliveries.at(-1)?.status).toBe('delivered'), { timeout: 6000 })
  expect((await check()).work.assignment).toMatchObject({
    revision: previous + 1, inputId: addition.input.id, requirementInputIds: [receipt.input.id],
  })
  expect((await f.snapshot()).state).toBe('running')
  await finishTurn(verifier)
  await vi.waitFor(async () => expect((await f.snapshot()).state).toBe('completed'), { timeout: 10000 })
  const final = (await f.snapshot()).nodes[1]
  expect(final.reportId).not.toBe(older)
  expect((await check()).reports.find(report => report.id === final.reportId)?.availableInputIds).toContain(addition.input.id)
  await expect(f.service.continueWorker({ ...f.answer, eventId: randomUUID() })).rejects.toThrow(/question|answered/i)
}, 30000)

it('saves a one-off plan and reuses its immutable version across chats with real Worker admission', async () => {
  const f = await setup(), workspaceId = f.scope
  const original = await f.turn(undefined, 'Use two Workers to implement the first fixture and verify it')
  const run = await original.call('work_plan', { inputId: original.inputId, key: 'once', title: 'Fixture work', goal: 'Fix first.ts', nodes: reusableSteps.map(node => ({ ...node, goal: node.goal + ' See first.ts.' })), maxRepairRounds: 0 })
  const save = await f.turn(undefined, 'Save this division as Build and check', { workspaceId, id: run.id, name: run.title, action: 'save' })
  const authoring = { inputId: save.inputId, sourceWorkflowId: run.id, name: 'Build and check', nodes: reusableSteps }
  await expect(save.create('unexpected-work')).rejects.toThrow('selected')
  await expect(save.call('project_workflow_save', { ...authoring, description: run.goal })).rejects.toThrow('run-specific')
  await expect(save.call('project_workflow_save', { ...authoring, description: run.nodes[0].workId })).rejects.toThrow('run-specific')
  await expect(save.call('project_workflow_save', { ...authoring, nodes: [reusableSteps[0], { ...reusableSteps[1], dependencies: [] }] })).rejects.toThrow('Preserve')
  const v1 = await save.call('project_workflow_save', authoring)
  expect((await save.call('project_workflow_save', authoring)).id).toBe(v1.id)
  expect((await f.service.snapshot(workspaceId)).works).toHaveLength(2)
  const task = await f.turn(undefined, 'Use Build and check to implement second.ts', undefined, 'other-chat')
  expect(await task.call('project_workflow_read', { name: 'build and check' })).toMatchObject({ workflows: [{ id: v1.id, version: 1 }] })
  const saved = await task.call('project_workflow_read', { id: v1.id })
  expect(saved).toMatchObject({ nodes: reusableSteps, maxRepairRounds: 0 })
  expect(JSON.stringify(saved)).not.toMatch(/first\.ts|workId|reportId|checkout/)
  const invocation = { inputId: task.inputId, id: v1.id, version: 1, goal: 'Implement second.ts', overrides: [{ key: 'verify', instruction: 'This time also verify keyboard access.' }] }
  const [next, retry] = await Promise.all([task.call('project_workflow_run', invocation), task.call('project_workflow_run', invocation)])
  expect(next.id).toBe(retry.id)
  expect(next.conversationId).toBe('other-chat')
  expect(next.nodes[0].workId).not.toBe(run.nodes[0].workId)
  expect(next.nodes[1]).toMatchObject({ workerBackend: 'codex', dependencies: ['dev'], goal: expect.stringContaining('keyboard access') })
  expect(JSON.stringify(next)).not.toContain('first.ts')
  const revised = await f.turn(undefined, 'Always include performance checks', { workspaceId, action: 'edit', id: v1.id, version: 1, name: v1.name })
  const nodes = [reusableSteps[0], { ...reusableSteps[1], goal: 'Always check performance.' }]
  const edit = { inputId: revised.inputId, id: v1.id, expectedVersion: 1, name: v1.name, nodes, maxRepairRounds: 0 }
  await expect(revised.call('project_workflow_run', { ...invocation, inputId: revised.inputId })).rejects.toThrow('selected')
  expect((await revised.call('project_workflow_save', edit)).version).toBe(2)
  expect((await task.call('project_workflow_run', invocation)).id).toBe(next.id)
  const oldRun = (await f.service.workflowSnapshot(workspaceId)).workflows.find(row => row.id === next.id)!
  expect(oldRun.nodes[1].goal).toBe(next.nodes[1].goal)
  await expect(task.call('project_workflow_run', { ...invocation, version: 2 })).rejects.toThrow('version changed')
  const stale = await f.turn(undefined, 'Run v1', { workspaceId, action: 'run', id: v1.id, version: 1, name: v1.name })
  await expect(stale.call('project_workflow_run', { ...invocation, inputId: stale.inputId })).rejects.toThrow('version changed')
  const mixed = await f.turn(undefined, '[[engine:codex]] develop, then [[engine:claude]] verify', { workspaceId, action: 'run', id: v1.id, version: 2, name: v1.name })
  await expect(mixed.call('project_workflow_run', { inputId: mixed.inputId, id: v1.id, version: 2, goal: 'Third task' })).rejects.toThrow('each inline engine label')
  const latest = await mixed.call('project_workflow_run', { inputId: mixed.inputId, id: v1.id, version: 2, goal: 'Third task',
    overrides: [{ key: 'dev', workerBackend: 'codex' }, { key: 'verify', workerBackend: 'claude' }] })
  expect(latest.nodes.map((node: typeof reusableSteps[number]) => node.workerBackend)).toEqual(['codex', 'claude'])
  expect(latest.nodes[1].goal).toBe('Always check performance.')
  expect(await task.call('project_workflow_read', { id: v1.id, version: 1 })).toEqual(saved)
  const reopened = new ProjectWorkflowLibrary(f.store.directory)
  expect((await reopened.read(workspaceId, v1.id)).nodes).toEqual(nodes)
  expect(await reopened.list('another-project')).toEqual([])
  await expect(reopened.read('another-project', v1.id)).rejects.toThrow('not found')
}, 60000)

it('keeps project edits scoped, detects concurrent conflicts and rejects withdrawn or invalid inputs', async () => {
  const f = await setup(), workspaceId = f.scope
  const create = await f.turn(undefined, 'Create Develop and verify')
  const args = { name: 'Develop and verify', nodes: reusableSteps, inputId: create.inputId }
  await expect(create.call('project_workflow_save', { ...args, inputId: randomUUID() })).rejects.toThrow('INPUT_NOT_ADMITTED')
  await expect(create.call('project_workflow_save', { ...args, nodes: [{ ...reusableSteps[0], dependencies: ['verify'] }, reusableSteps[1]] })).rejects.toThrow('cycle')
  const saved = await create.call('project_workflow_save', args)
  const selection = { workspaceId, id: saved.id, version: 1, name: saved.name, action: 'edit' as const }
  await expect(f.turn(undefined, 'Edit', { ...selection, workspaceId: 'another-project' })).rejects.toThrow('another workspace')
  const left = await f.turn(undefined, 'Change rules', selection), right = await f.turn(undefined, 'Change other rules', selection, 'other')
  await expect(left.call('project_workflow_save', { ...args, id: randomUUID(), inputId: left.inputId, expectedVersion: 1 })).rejects.toThrow('selected')
  const results = await Promise.allSettled([left, right].map((turn, i) => turn.call('project_workflow_save', { ...args, id: saved.id, inputId: turn.inputId, name: 'Revision ' + i, expectedVersion: 1 })))
  expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1)
  expect(String(results.find(row => row.status === 'rejected')?.reason)).toContain('changed')
  const missing = await f.turn(undefined, 'Use this workflow', { ...selection, version: 2, action: 'run' })
  await expect(missing.call('project_workflow_run', { inputId: missing.inputId, id: saved.id, version: 2, goal: 'Invented' })).rejects.toThrow('goal')
  const run = await f.turn(undefined, 'Use this workflow to verify login', { ...selection, version: 2, action: 'run' })
  await expect(run.call('work_plan', { inputId: run.inputId, key: 'bypass', title: 'New', goal: 'Goal', nodes: reusableSteps })).rejects.toThrow('selected')
  await expect(run.call('project_workflow_run', { inputId: run.inputId, id: saved.id, version: 2, goal: 'Goal', overrides: [{ key: 'another-step', instruction: 'override' }] })).rejects.toThrow('distinct steps')
  await f.policy.updatePolicy({ defaultBackend: 'codex', enabled: ['codex'] })
  await expect(run.call('project_workflow_run', { inputId: run.inputId, id: saved.id, version: 2, goal: 'Goal' })).rejects.toThrow('disabled')
  expect((await f.service.snapshot(workspaceId)).works).toHaveLength(0)
  create.host.revoke(create.eventId)
  await expect(create.call('project_workflow_save', args)).rejects.toThrow('INPUT_NOT_ADMITTED')
  await left.host.close()
  await expect(left.call('project_workflow_read', {})).rejects.toThrow()
}, 30000)

it('requires the received input to reach the model before a project rule edit, including steering', async () => {
  const f = await setup(), turn = await f.turn(undefined, 'Make a reusable workflow')
  const source = await turn.call('project_workflow_save', { inputId: turn.inputId, name: 'Backend checks', nodes: reusableSteps, maxRepairRounds: 0 })
  const eventId = randomUUID()
  const instruction = await turn.host.steering(eventId, 'Always verify keyboard navigation', undefined,
    { action: 'edit', workspaceId: f.scope, id: source.id, name: source.name, version: 1 })
  const inputId = (await f.service.snapshot(f.scope)).inputs.find(row => row.eventId === eventId)!.id
  const args = { inputId, id: source.id, name: source.name, expectedVersion: 1, nodes: [reusableSteps[0], { ...reusableSteps[1], goal: 'Verify keyboard navigation.' }] }
  expect(await turn.call('project_workflow_save', args)).toMatchObject({ blocked: true, reasonCode: 'context-missing' })
  expect((await f.service.projectWorkflows.read(f.scope, source.id)).version).toBe(1)
  turn.observe({ role: 'user', content: instruction })
  expect((await turn.call('project_workflow_save', args)).version).toBe(2)
  expect((await f.service.projectWorkflows.read(f.scope, source.id)).maxRepairRounds).toBe(0)
  turn.host.revoke(eventId)
  await expect(turn.call('project_workflow_save', args)).rejects.toThrow('INPUT_NOT_ADMITTED')
  const other = await f.turn(undefined, 'Create another flow')
  await expect(other.call('project_workflow_save', { inputId: other.inputId, name: 'ＢＡＣＫＥＮＤ checks', nodes: reusableSteps })).rejects.toThrow('already has this name')
  expect(await other.call('project_workflow_read', { name: 'ＢＡＣＫＥＮＤ' })).toMatchObject({ workflows: [{ id: source.id, version: 2 }] })
}, 30000)

it('pins the named rule to the admitted Chinese request and protects deletion across identical names', async () => {
  const f = await setup(), workspaceId = f.scope
  const teach = await f.turn(undefined, '把 Claude 开发、Codex 验收存为「开发验收」')
  const name = '开发验收', body = { name, nodes: reusableSteps, description: '先开发，再独立验收' }
  const v1 = await teach.call('project_workflow_save', { ...body, inputId: teach.inputId })
  const draft = { id: v1.id, version: 1, goal: '登录页' }
  for (const phrase of ['开发验收怎么做？', '开发验收', '按开发验收', '删除开发验收吗？', '不要删除开发验收', '按失效流程做登录页', '启动项目', '把页面保存到本地']) {
    const check = await f.turn(undefined, phrase)
    await expect(check.call('project_workflow_save', { ...body, name: '意外保存', inputId: check.inputId })).rejects.toThrow(/selected|goal|Clarify/)
    if (!['启动项目', '把页面保存到本地'].includes(phrase)) await expect(check.create('bypass')).rejects.toThrow(/selected/)
    await expect(check.call('project_workflow_run', { ...draft, inputId: check.inputId })).rejects.toThrow(/selected|goal|Clarify/)
    await expect(check.call('project_workflow_delete', { inputId: check.inputId, id: v1.id, name, expectedVersion: 1 })).rejects.toThrow(/selected|goal|Clarify/)
  }
  const temporary = await f.turn(undefined, '开发验收这次再检查键盘操作')
  await expect(temporary.create('accidental-run')).rejects.toThrow('selected')
  await expect(temporary.call('project_workflow_save', { ...body, id: v1.id, expectedVersion: 1, inputId: temporary.inputId })).rejects.toThrow('Clarify')
  const oldDelete = await f.turn(undefined, '删除开发验收')
  const edit = await f.turn(undefined, '开发验收以后都检查键盘操作')
  const v2 = await edit.call('project_workflow_save', { ...body, id: v1.id, expectedVersion: 1, description: '长期检查键盘', inputId: edit.inputId })
  expect(v2.version).toBe(2)
  await expect(oldDelete.call('project_workflow_delete', { id: v1.id, name, expectedVersion: 1, inputId: oldDelete.inputId })).rejects.toThrow('changed')
  await expect(oldDelete.call('project_workflow_delete', { id: v1.id, name, expectedVersion: 2, inputId: oldDelete.inputId })).rejects.toThrow('selected')
  expect((await f.service.snapshot(workspaceId)).works).toHaveLength(0)
  const run = await f.turn(undefined, '按开发验收做登录页', undefined, 'another-chat')
  const started = await run.call('project_workflow_run', { ...draft, version: 2, inputId: run.inputId })
  const local = await f.turn(undefined, '以后都检查窄屏', undefined, 'another-chat')
  expect(local.host.projectOperation).toBe('edit')
  const unknown = await f.turn(undefined, '以后都按不存在的流程做登录页', undefined, 'another-chat')
  expect(unknown.host.projectOperation).toBe('clarify')
  const unrelated = await f.turn(undefined, '以后都检查窄屏', undefined, 'different-chat')
  await expect(unrelated.call('project_workflow_save', { ...body, id: v1.id, expectedVersion: 2, inputId: unrelated.inputId })).rejects.toThrow('selected')
  const supplement = await f.turn(undefined, '这次再检查键盘操作', undefined, 'another-chat')
  expect(supplement.host.projectOperation).toBe('supplement')
  await expect(supplement.create('unrelated')).rejects.toThrow('selected')
  const stale = await f.turn(undefined, '按开发验收做订单页')
  const remove = await f.turn(undefined, '删除常驻流程「开发验收」')
  const deletion = { id: v1.id, name, expectedVersion: 2, inputId: remove.inputId }
  expect(await remove.call('project_workflow_delete', deletion)).toMatchObject({ deleted: true })
  const reopened = new ProjectWorkflowLibrary(f.store.directory)
  expect(await reopened.list(workspaceId)).toEqual([])
  const missing = await f.turn(undefined, '按开发验收做订单页')
  await expect(missing.create('bypass')).rejects.toThrow('selected')
  await expect(missing.call('project_workflow_run', { ...draft, version: 2, inputId: missing.inputId })).rejects.toThrow('Clarify')
  await expect(reopened.read(workspaceId, v1.id)).rejects.toThrow('not found')
  expect((await reopened.read(workspaceId, v1.id, 2)).description).toBe('长期检查键盘')
  const replacement = await f.service.editProjectWorkflow('save', { ...body, workspaceId, eventId: randomUUID() })
  expect(replacement!.id).not.toBe(v1.id)
  await expect(stale.call('project_workflow_run', { ...draft, version: 2, goal: '订单页', inputId: stale.inputId })).rejects.toThrow('not found')
  await expect(stale.call('project_workflow_run', { ...draft, id: replacement!.id, inputId: stale.inputId })).rejects.toThrow('selected')
  expect(await remove.call('project_workflow_delete', deletion)).toMatchObject({ deleted: true })
  expect(await reopened.list(workspaceId)).toMatchObject([{ id: replacement!.id, version: 1 }])
  expect((await f.service.workflowSnapshot(workspaceId)).workflows).toMatchObject([{ id: started.id, goal: '登录页', key: 'project-' + v1.id + '-v2' }])
}, 30000)

it('keeps a supplement on the admitted run and asks before picking between simultaneous copies', async () => {
  const f = await setup(), workspaceId = f.scope
  const definition = await f.service.editProjectWorkflow('save', { workspaceId, eventId: randomUUID(), name: '开发验收', nodes: reusableSteps })
  const start = async (goal: string) => {
    const t = await f.turn(undefined, '按开发验收做' + goal, undefined, 'multi')
    return t.call('project_workflow_run', { inputId: t.inputId, id: definition!.id, version: 1, goal })
  }
  const first = await start('首页')
  const once = await f.turn(undefined, '这次再检查键盘操作', undefined, 'multi')
  expect(once.host.projectOperation).toBe('supplement')
  const second = await start('登录页')
  expect(first.nodes[0].workId).not.toBe(second.nodes[0].workId)
  await expect(once.call('work_route', { inputId: once.inputId, action: 'continue', workId: second.nodes[0].workId, expectedRevision: 1 })).rejects.toThrow('selected')
  const workId = first.nodes[0].workId, card = await once.call('work_read', { workId })
  await once.call('work_route', { inputId: once.inputId, action: 'continue', workId, expectedRevision: card.work.revision })
  expect((await f.service.workDetail(workspaceId, workId)).inputs.some(input => input.id === once.inputId)).toBe(true)
  expect((await f.service.workDetail(workspaceId, second.nodes[0].workId)).inputs.some(input => input.id === once.inputId)).toBe(false)
  const ambiguous = await f.turn(undefined, '开发验收这次再检查键盘操作', undefined, 'multi')
  expect(ambiguous.host.projectOperation).toBe('clarify')
  await expect(ambiguous.call('work_route', { inputId: ambiguous.inputId, action: 'continue', workId: first.nodes[0].workId, expectedRevision: 1 })).rejects.toThrow('selected')
  await f.service.editProjectWorkflow('save', { workspaceId, eventId: randomUUID(), id: definition!.id, expectedVersion: 1, name: '开发', nodes: reusableSteps })
  const old = await f.turn(undefined, '按开发验收做设置页', undefined, 'multi')
  expect(old.host.projectOperation).toBe('clarify')
  const current = await f.turn(undefined, '按开发做设置页', undefined, 'multi')
  expect(current.host.projectOperation).toBe('run')
}, 30000)

it('accepts exact editor receipts only once and serializes versioned mutations without executing tasks', async () => {
  const f = await setup(), workspaceId = f.scope
  const create = { name: '开发验收', nodes: reusableSteps, eventId: randomUUID(), workspaceId, weaveRefs: ['weave:agent-superagent-orchestration#reuse'] }
  const [first, retry] = await Promise.all([create, create].map(body => f.service.editProjectWorkflow('save', body)))
  expect(first).toEqual(retry)
  await expect(f.service.editProjectWorkflow('save', { ...create, name: '改名' })).rejects.toThrow()
  const id = first!.id, action = { name: create.name, workspaceId, id, expectedVersion: 1 }
  const results = await Promise.allSettled([
    f.service.editProjectWorkflow('save', { ...create, ...action, name: '交付', eventId: randomUUID() }),
    f.service.editProjectWorkflow('delete', { ...action, eventId: randomUUID() }),
  ])
  expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected'])
  const current = await f.service.projectWorkflows.read(workspaceId, id)
  expect(current).toMatchObject({ version: 2, name: '交付', weaveRefs: create.weaveRefs })
  const other = await f.service.editProjectWorkflow('save', { ...create, eventId: randomUUID() })
  const ambiguous = await f.turn(undefined, '按交付或开发验收做登录页')
  await expect(ambiguous.call('project_workflow_run', { id, version: 2, inputId: ambiguous.inputId, goal: '登录页' })).rejects.toThrow('Clarify')
  const del = { ...action, name: current.name, expectedVersion: 2, eventId: randomUUID() }
  await f.service.editProjectWorkflow('delete', del)
  await f.service.editProjectWorkflow('delete', del)
  expect(await f.service.projectWorkflows.list(workspaceId)).toMatchObject([{ id: other!.id }])
  expect((await f.service.snapshot(workspaceId)).works).toEqual([])
  expect(f.engines).toEqual([])
}, 15000)

it('keeps a split proposal inert until approved and joins its current reports through the managed scheduler', async () => {
  const f = await setup()
  const turn = await f.turn(undefined, '先给我分工建议，先不执行。')
  const nodes = [
    { ...reusableSteps[0], writePaths: ['src/client'] },
    { ...reusableSteps[0], key: 'api', title: 'API', writePaths: ['src/server'] },
    { ...reusableSteps[1], writePaths: [], dependencies: [] },
  ]
  const inputId = turn.inputId
  const request = { kind: 'plan', goal: 'Implement login', title: 'Login', reason: 'Separate owners', nodes }
  await expect(turn.create('immediate')).rejects.toThrow('Preview only')
  await expect(turn.call('work_plan', { inputId, key: 'wrong', title: request.title, goal: request.goal, nodes })).rejects.toThrow('No explicit')
  const proposal = await turn.call('work_parallel', { inputId, request })
  expect(proposal.status).toBe('proposed')
  expect(proposal.steps[2].dependencies).toEqual(['dev', 'api'])
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(0)
  await turn.host.close()
  const [item] = await f.service.parallel.list(f.scope)
  await f.service.parallel.control({ id: item.id, workspaceId: f.scope, revision: item.revision, action: 'approve' })
  const [workflow] = (await f.service.workflowSnapshot(f.scope)).workflows
  expect(workflow.nodes[0].goal).toContain('src/client')
  expect(workflow.nodes[1].dependencies).toEqual([])
  await vi.waitFor(() => expect(f.engines.filter(e => e.inputs.length)).toHaveLength(2), { timeout: 9000 })
  const workIds = workflow.nodes.slice(0, 2).map(n => n.workId!)
  const summary = await f.turn(undefined, '汇总这两项开发的结果')
  const join = await summary.call('work_parallel', { inputId: summary.inputId, request: { kind: 'join', workIds } })
  const read = () => summary.call('work_activity', { id: join.id })
  expect((await read()).status).toBe('waiting')
  for (const [i, engine] of f.engines.slice(0, 2).entries()) {
    await engine.tool('report_work', { reportId: randomUUID(), kind: 'ready', summary: 'Report ' + i, text: 'Verified with fixtures' })
    expect((await read()).status).toBe('waiting')
    engine.end()
  }
  await vi.waitFor(async () => expect((await read()).status).toBe('done'), { timeout: 9000 })
  expect((await read()).reports.map((r: any) => r.workId)).toEqual(workIds)
  await vi.waitFor(() => expect(f.engines[2]?.state.turnId).toBeTruthy(), { timeout: 9000 })
}, 35000)

it('does not dispatch a proposal twice or approve an old instruction after a same-topic correction', async () => {
  const f = await setup()
  const turn = await f.turn(undefined, 'Build a login page')
  const request = { kind: 'plan', goal: 'Login', title: 'Login', reason: 'UI and testing', nodes: reusableSteps }
  const proposal = await turn.call('work_parallel', { inputId: turn.inputId, request })
  await expect(turn.create('duplicate')).rejects.toThrow('already exists')
  const single = await f.turn(undefined, '只用一个 Worker 执行这个目标。')
  await expect(single.call('work_parallel', { inputId: single.inputId, request })).rejects.toThrow('single Worker')
  await expect(f.service.parallel.control({ workspaceId: f.scope, id: proposal.id, revision: 1, action: 'approve' }))
    .rejects.toThrow('superseded')
  expect((await f.service.parallel.list(f.scope))[0].status).toBe('failed')
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(0)
}, 15000)

it('adds a reviewed prerequisite to an active workflow without reassigning a live Worker', async () => {
  const f = await setup()
  const turn = await f.turn(undefined, 'Use two Workers to develop and verify')
  const start = await turn.call('work_plan', { inputId: turn.inputId, key: 'web', title: 'Launch web',
    goal: 'Implement a homepage', nodes: reusableSteps })
  const snapshot = async () => (await f.service.workflowSnapshot(f.scope)).workflows[0]
  await vi.waitFor(async () => expect((await snapshot()).nodes[0].state).toBe('running'), { timeout: 10000 })
  const revise = await f.turn(undefined, '在当前编排中新增文案检查，验证要等它结束。', undefined, 'side-topic')
  const version = (await snapshot()).revision
  const change = { workflowId: start.id, expectedRevision: version, links: [{ target: 'verify', requires: 'copy' }] }
  const request = { kind: 'plan', change, goal: 'Check copy', title: 'Copy', reason: 'Confirm labels',
    nodes: [{ key: 'copy', role: 'other', title: 'Copy review', label: 'Copy', goal: 'Check text', dependencies: [], writePaths: [] }] }
  const pending = await revise.call('work_parallel', { inputId: revise.inputId, request })
  expect(pending.status).toBe('proposed')
  expect((await snapshot()).nodes).toHaveLength(2)
  expect((await f.service.parallel.list(f.scope))[0].targetTitle).toEqual(start.title)
  await f.service.parallel.control({ id: pending.id, workspaceId: f.scope, revision: 1, action: 'approve' })
  const flow = await snapshot()
  expect(flow.nodes[0].workId).toBe(start.nodes[0].workId)
  expect(flow.nodes[1].dependencies).toEqual(['dev', 'copy'])
  expect(flow.amendments?.[0]).toMatchObject({ ...change, eventId: pending.id })
  await vi.waitFor(() => expect(f.engines[1]?.state.turnId).toBeTruthy(), { timeout: 9000 })
  expect(f.engines).toHaveLength(2)
}, 30000)
