import { createCoordinator } from '../../plugins/superagent/src/coordinator'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import type { JanusAgentMessage } from '@janus-agent/agent-core'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { createSuperAgentChatTurn } from '../../src/main/janus/superagent/desktop-chat-turn'
import { SuperAgentWorkers } from '../../src/main/janus/superagent/workers'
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
      create: (key: string, workerBackend?: string) => call('work_route', { inputId, action: 'new', key, title: key, goal: text, ...(workerBackend ? { workerBackend } : {}) }) }
  }
  return { ...f, scope, service, policy, engines, turn }
}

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
  const f = await setup(), turn = await f.turn()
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
  const claude = await f.turn('claude')
  await expect(claude.create('conflict', 'codex')).rejects.toThrow('WORKER_BACKEND_CONFLICT')
  await claude.create('selected')
  await vi.waitFor(() => expect(f.engines).toHaveLength(2))
  const records = await f.service.snapshot(f.scope)
  expect(records.works.map(work => work.workerBackend)).toEqual(['codex', 'claude'])
  expect((await f.policy.policy()).defaultBackend).toBe('codex')
  const existing = records.works[0], card = await claude.call('work_read', { workId: existing.id })
  await expect(claude.call('work_route', { inputId: claude.inputId, action: 'continue', workId: existing.id, expectedRevision: card.work.revision })).rejects.toThrow('fixed')
  const eventId = randomUUID(), steering = await claude.host.steering(eventId, 'Use Codex for another independent change', 'codex')
  claude.observe({ role: 'user', content: steering })
  const inputId = (await f.service.snapshot(f.scope)).inputs.find(row => row.eventId === eventId)!.id
  await claude.call('work_route', { inputId, action: 'new', key: 'steered', title: 'Steered change', goal: 'Independent change' })
  expect((await f.service.snapshot(f.scope)).works.find(row => row.title === 'Steered change')?.workerBackend).toBe('codex')
}, 45000)

it('rejects disabled engines at dispatch and continuation without replacing them or creating extra work', async () => {
  const f = await setup()
  await (await f.turn('claude')).create('existing')
  const work = (await f.service.snapshot(f.scope)).works[0]
  await f.policy.updatePolicy({ defaultBackend: 'codex', enabled: ['codex'] })
  await expect(f.turn('claude')).rejects.toThrow('disabled')
  const ordinary = await f.turn()
  await expect(ordinary.create('disabled', 'claude')).rejects.toThrow('disabled')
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
  const f = await setup(), turn = await f.turn('claude')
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
  const ordinary = await f.turn()
  await expect(ordinary.call('work_plan', { ...plan, key: 'disabled', inputId: ordinary.inputId, nodes: plan.nodes.map(node => ({ ...node, workerBackend: 'claude' })) })).rejects.toThrow('disabled')
  expect((await f.service.snapshot(f.scope)).works).toHaveLength(2)
  await ordinary.call('work_route', { inputId: ordinary.inputId, action: 'stop-all', scope: 'workspace' })
  await vi.waitFor(async () => expect((await f.service.workflowSnapshot(f.scope)).workflows[0].state).toBe('stopped'), { timeout: 10000 })
}, 45000)

const reusableSteps = [
  { key: 'dev', role: 'develop' as const, label: 'Developer', title: 'Develop feature', goal: 'Implement the current assignment.', dependencies: [], workerBackend: 'claude' as const },
  { key: 'verify', role: 'test' as const, label: 'Reviewer', title: 'Independent review', goal: 'Run independently reproducible checks.', dependencies: ['dev'], workerBackend: 'codex' as const },
]

it('saves a one-off plan and reuses its immutable version across chats with real Worker admission', async () => {
  const f = await setup(), workspaceId = f.scope
  const original = await f.turn(undefined, 'Implement the first fixture and verify it')
  const run = await original.call('work_plan', { inputId: original.inputId, key: 'once', title: 'Fixture work', goal: 'Fix first.ts', nodes: reusableSteps.map(node => ({ ...node, goal: node.goal + ' See first.ts.' })), maxRepairRounds: 0 })
  const save = await f.turn(undefined, 'Save this division as Build and check', { workspaceId, id: run.id, name: run.title, action: 'save' })
  const authoring = { inputId: save.inputId, sourceWorkflowId: run.id, name: 'Build and check', nodes: reusableSteps }
  await expect(save.create('unexpected-work')).rejects.toThrow('selected')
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
  const run = await f.turn(undefined, 'Use this workflow', { ...selection, version: 2, action: 'run' })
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
