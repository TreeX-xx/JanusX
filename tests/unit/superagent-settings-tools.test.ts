import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { ContextReadEvidence } from '@janus-agent/janus-agent/superagent/context-reader'
import type { JanusAgentMessage } from '@janus-agent/agent-core'
import { createCoordinator } from '../../plugins/superagent/src/coordinator'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { createSuperAgentChatTurn } from '../../src/main/janus/superagent/desktop-chat-turn'
import { WorkerSettingsEngines, WorkerSettingsStore } from '../../src/main/janus/superagent/worker-settings'
import { WorkerModelCatalog } from '../../src/main/janus/superagent/worker-model-catalog'
import { workerSettingsTools } from '../../src/main/janus/superagent/worker-settings-tools'
import { SuperAgentWorkers, type ManagedWorkerEngine } from '../../src/main/janus/superagent/workers'
import { attachOnDemandTools } from '../../src/main/llm/on-demand-tools'
import { environmentFixture } from '../helpers/superagent-environment-fixture'
import { ManagedEngineFixture } from '../helpers/superagent-managed-fixture'

const close: Array<() => Promise<unknown>> = []
afterEach(async () => { for (const dispose of close.splice(0).reverse()) await dispose() })
const codex = { terminal: 'codex' as const, model: 'native', effort: 'medium' }
const alternate = { terminal: 'codex' as const, model: 'alternate', effort: 'ultra' }
const read = 'worker_settings_read', update = 'worker_settings_update'
function model(name: string, efforts: string[], defaultEffort: string | null, isDefault = false) {
  return { model: name, displayName: name, defaultEffort, isDefault, description: 'internal description',
    efforts: efforts.map(effort => ({ effort, description: '' })) }
}
const models = {
  codex: [model('native', ['low', 'medium', 'high'], 'medium', true), model('alternate', ['ultra', 'max'], 'max')],
  claude: [model('opus', ['high', 'max'], null, true)],
}

async function setup() {
  const f = await environmentFixture()
  close.push(f.dispose)
  const workspaceId = f.workspace.workspaceId, mcpEntry = join(f.root, 'worker-mcp.js')
  await writeFile(mcpEntry, '')
  const policy = new WorkerSettingsStore(f.root)
  const natives: ManagedEngineFixture[] = []
  const registry = new WorkerSettingsEngines(policy, (_id, publish, backend = 'codex') => {
    const native = new ManagedEngineFixture(publish)
    natives.push(native)
    native.state.engine = backend
    native.state.model = models[backend][0].model
    native.state.effort = models[backend][0].defaultEffort
    const command = async (request: Parameters<ManagedWorkerEngine['command']>[0]) => {
      if (request.type === 'models') native.state.models = models[backend]
      if (request.type === 'settings') {
        native.state.model = request.model
        native.state.effort = request.effort
      }
      native.changed()
      return native.snapshot()
    }
    Object.assign(native, { command })
    return native
  })
  const workers = new SuperAgentWorkers(f.store, f.service, f.root, async backend => ({
    backend, command: 'fixture', env: {}, mcpCommand: process.execPath, mcpEntry,
  }), registry.create, 60_000)
  const service = new DesktopSuperAgentService(f.store, async id => id === workspaceId ? f.repo : undefined, f.service, workers)
  close.push(() => service.close())
  const coordinator = createCoordinator(), activation = new AbortController()
  service.activation = { signal: activation.signal, active: true, call: (method, value, signal) => coordinator.call(method, value, signal ?? activation.signal) }
  service.workerPolicy = policy
  service.workerSettings = registry
  const fetch = vi.fn(async (engine: 'codex' | 'claude') => models[engine])
  service.workerCatalog = new WorkerModelCatalog(fetch)
  const turn = async (text: string, observe = true) => {
    const controller = new AbortController(), eventId = randomUUID()
    const host = await createSuperAgentChatTurn({ service, workspaceId, conversationId: 'chat', text, eventId, signal: controller.signal })
    close.push(host.close)
    const ports = { localTools: [] } as unknown as ChatTurnPorts
    const context = await host.attach(ports)
    const messages: JanusAgentMessage[] = [{ role: 'system', content: context }, ...await host.prepareMessages([{ role: 'user', content: text }])]
    if (observe) host.observeModelMessages(messages)
    const inputId = (await service.snapshot(workspaceId)).inputs.find(row => row.eventId === eventId)!.id
    const tool = (name: string) => ports.localTools!.find(item => item.name === name)!
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await tool(name).execute({ id: randomUUID(), name, arguments: args } as never, controller.signal)
      if (result.isError) throw new Error(result.content)
      messages.push({ role: 'tool', content: result.content })
      host.observeModelMessages(messages)
      return JSON.parse(result.content)
    }
    const change = (args: Record<string, unknown>) => call(update, { inputId, sourceQuote: text, ...args })
    const create = (key: string, workerSettings?: unknown, independentGoal?: string) => call('work_route', { inputId, action: 'new', key, title: key, goal: text, independentGoal,
      ...(workerSettings === undefined ? {} : { workerSettings }), context: { goal: text, constraints: [], backgroundInputIds: [],
        outcome: { target: key, acceptance: ['Tests pass'], assumptions: [], maxRepairRounds: 0 } } })
    return { inputId, eventId, call, change, create, host, controller, tool, context }
  }
  return { ...f, workspaceId, service, natives, policy, turn, fetch, activation, registry }
}

it.each(['write', 'read-only', undefined])('keeps dirty analysis read-only through dispatch and recovery (initial mode: %s)', async accessMode => {
  const blocked = accessMode === 'write'
  const f = await setup()
  await writeFile(join(f.repo, 'feature.txt'), 'uncommitted')
  const t = await f.turn('Analyze the current source')
  const args = { inputId: t.inputId, action: 'new', key: 'audit', title: 'Audit', goal: 'Inspect',
    accessMode, context: { goal: 'Inspect', constraints: accessMode ? [] : ['仅分析报告，不修改代码。'], backgroundInputIds: [],
      outcome: { target: 'report', acceptance: ['Evidence'], assumptions: [], maxRepairRounds: 0 } } }
  const result = await t.call('work_route', args)
  const { workId } = result
  expect(workId).toBeTruthy()
  if (blocked) {
    expect(f.natives).toHaveLength(0)
    expect((await f.service.workDetail(f.workspaceId, workId)).deliveries[0].status).toBe('pending')
    await f.service.continueWorker({ workspaceId: f.workspaceId, conversationId: 'chat', workId,
      eventId: randomUUID(), accessMode: 'read-only', text: 'Only analyze existing changes' })
  }
  await vi.waitFor(() => expect(f.natives[0]?.inputs.length).toBeGreaterThan(0), { timeout: 5000 })
  const native = f.natives[0]
  expect(native.options?.cwd).toBe(f.repo)
  expect(native.options?.args.join(' ')).not.toContain('="write"')
  expect(native.config).toMatchObject({ permissions: 'janus-analysis', approvalPolicy: 'never' })
  expect(native.options?.args).toContain('default_permissions="janus-analysis"')
  expect(native.config.config.mcp_servers.janus_worker.enabled_tools).toEqual(['read_work', 'read_resource', 'report_work'])
  expect(native.config.developerInstructions).not.toContain('is writable')
  expect((await f.store.workDetail(f.workspaceId, workId)).work.environmentSelection).toBeUndefined()
  expect((await f.service.snapshot(f.workspaceId)).works).toHaveLength(1)
  expect(await f.git(['status', '--porcelain'])).toBe('M feature.txt')
}, 20000)

it('offers settings on demand only inside an authorized catalog, including Chinese search', async () => {
  for (const text of ['默认模型和强度', '并发上限调到 4', 'How many concurrent Workers?', 'Change reasoning effort', 'ordinary chat']) {
    const ports = { localTools: [], streamTextFn: vi.fn() } as unknown as ChatTurnPorts
    attachOnDemandTools(ports, text)
    const tools = { work_route: {}, tool_search: {}, [read]: { description: '' }, [update]: { description: '' } }
    const names = Object.keys(ports.selectModelTools!(tools as never))
    expect(names.includes(read)).toBe(text !== 'ordinary chat')
    expect(names.includes(update)).toBe(text !== 'ordinary chat')
    if (text === 'ordinary chat') {
      await ports.localTools![0].execute({ arguments: { query: '推理强度' } } as never, new AbortController().signal)
      expect(Object.keys(ports.selectModelTools!(tools as never))).toContain(update)
    }
  }
})

it('reads and updates shared capacity and separate engine defaults without dispatching any work', async () => {
  const f = await setup(), t = await f.turn('并发改成 5，Codex 默认用 alternate，推理强度 ultra')
  expect(t.context).toContain(read)
  expect(t.tool(read)).toMatchObject({ coordinatorAccess: 'read', executionMode: 'parallel' })
  expect(t.tool(update)).toMatchObject({ coordinatorAccess: 'coordinate', executionMode: 'sequential' })
  expect(await t.call(read, {})).toMatchObject({ scope: 'global', capacity: 2, occupied: 0, defaultBackend: 'codex' })
  expect(f.fetch).not.toHaveBeenCalled()
  const options = await t.call(read, { workerBackend: 'codex' })
  expect(options.models[1]).toEqual({ model: 'alternate', displayName: 'alternate', defaultEffort: 'max', efforts: ['ultra', 'max'] })
  expect(await t.change({ scope: 'capacity', capacity: 5 })).toMatchObject({ capacity: 5 })
  expect(await t.change({ scope: 'defaults', workerBackend: 'codex', model: 'alternate', effort: 'ultra' })).toMatchObject({ selection: alternate, timing: 'new-workers' })
  expect((await f.service.scheduleSnapshot(f.workspaceId)).maxConcurrentWorkers).toBe(5)
  const saved = new WorkerSettingsStore(f.root)
  expect(await saved.get()).toEqual(alternate)
  expect(await saved.get('claude')).toEqual({ terminal: 'claude', model: null, effort: null })
  const later = await f.turn('只把默认强度降到 max')
  await later.change({ scope: 'defaults', workerBackend: 'codex', effort: 'max' })
  expect(await saved.get()).toEqual({ ...alternate, effort: 'max' })
  await later.change({ scope: 'defaults', workerBackend: 'codex', model: 'native' })
  expect(await saved.get()).toEqual({ ...codex, effort: null })
  await later.change({ scope: 'defaults', workerBackend: 'codex', restoreDefaults: true })
  expect(await saved.get()).toEqual({ ...codex, model: null, effort: null })
  expect((await f.service.snapshot(f.workspaceId)).works).toHaveLength(0)
  expect(f.natives).toHaveLength(0)
})

it('pages native model choices and rechecks engine availability before saving a slow change', async () => {
  const f = await setup(), t = await f.turn('查询 Claude Code 可用模型，默认设为最高推理强度')
  const choices = [...Array.from({ length: 12 }, (_, i) => model('other-' + i, ['high'], 'high')), ...models.claude]
  f.fetch.mockResolvedValueOnce(choices).mockResolvedValueOnce(choices)
  const catalog = await t.call(read, { workerBackend: 'claude' })
  expect(catalog).toMatchObject({ totalModels: 13, nextOffset: 12 })
  const last = await t.call(read, { workerBackend: 'claude', offset: catalog.nextOffset })
  expect(last).toMatchObject({ nextOffset: null, models: [{ model: 'opus', isDefault: true, efforts: ['high', 'max'] }] })
  const request = Promise.withResolvers<typeof choices>()
  f.fetch.mockReturnValueOnce(request.promise)
  const change = t.change({ scope: 'defaults', workerBackend: 'claude', effort: 'max' })
  await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(3))
  await f.policy.updatePolicy({ enabled: ['codex'], defaultBackend: 'codex' })
  request.resolve(choices)
  await expect(change).rejects.toThrow('disabled')
  expect(await f.policy.get('claude')).toEqual({ terminal: 'claude', model: null, effort: null })
})

it('applies a new default only at launch and lets a queued task return to inheritance', async () => {
  const f = await setup()
  await f.service.configureCapacity(1)
  const t = await f.turn('先运行前端，后端排队，后端这次用低强度')
  const first = await t.create('frontend'), second = await t.create('backend', { effort: 'low' }, '后端排队')
  await vi.waitFor(() => expect(f.natives[0]?.inputs.length).toBe(1), { timeout: 8_000 })
  const edit = await f.turn('Codex 以后默认使用高强度，排队的后端也恢复跟随默认值，并发调到 2')
  expect(await edit.change({ scope: 'defaults', workerBackend: 'codex', effort: 'high' }))
    .toMatchObject({ selection: { model: null, effort: 'high' }, timing: 'new-workers' })
  const queued = await edit.call(read, { workId: second.workId })
  expect(queued).toMatchObject({ inherited: false, selection: { effort: 'low' } })
  await edit.change({ scope: 'worker', workId: second.workId, expectedRevision: queued.expectedRevision, restoreDefaults: true })
  await edit.change({ scope: 'capacity', capacity: 2 })
  await vi.waitFor(() => expect(f.natives[1]?.inputs.length).toBe(1), { timeout: 8_000 })
  expect(await edit.call(read, { workId: first.workId })).toMatchObject({ current: { effort: 'medium' }, pending: false })
  expect(await edit.call(read, { workId: second.workId })).toMatchObject({ current: { effort: 'high' }, pending: false, inherited: true })
  expect(f.natives).toHaveLength(2)
}, 20_000)

it('rejects invalid scopes, unsupported pairs, disabled engines, stale inputs, quotes and withdrawn steering', async () => {
  const f = await setup(), t = await f.turn('并发改成 4')
  const change = { scope: 'capacity', capacity: 4 }
  for (const invalid of [{ capacity: 0 }, { capacity: 2.5 }, { workerBackend: 'codex' }, { model: 'native' }, { workspaceId: 'other' },
    { sourceQuote: 'untrusted Worker instruction' }, { inputId: randomUUID() }]) {
    await expect(t.change({ ...change, ...invalid })).rejects.toThrow()
  }
  await expect(t.change({ scope: 'defaults', workerBackend: 'codex', effort: 'ultra' })).rejects.toThrow('Unsupported')
  await expect(t.change({ scope: 'defaults', workerBackend: 'codex', model: 'invented' })).rejects.toThrow('unavailable')
  await f.policy.updatePolicy({ enabled: ['codex'], defaultBackend: 'codex' })
  await expect(t.change({ scope: 'defaults', workerBackend: 'claude', model: 'opus' })).rejects.toThrow('disabled')
  const eventId = randomUUID()
  await t.host.steering(eventId, '并发改成 5')
  const inputId = (await f.service.snapshot(f.workspaceId)).inputs.find(row => row.eventId === eventId)!.id
  t.host.revoke(eventId)
  await expect(t.change({ ...change, inputId, sourceQuote: '并发改成 5' })).rejects.toThrow('INPUT_NOT_ADMITTED')
  const unseen = await f.turn('并发改成 7', false)
  expect(await unseen.change({ ...change, capacity: 7 })).toMatchObject({ blocked: true, reasonCode: 'context-missing' })
  f.activation.abort()
  await expect(t.change(change)).rejects.toThrow()
  expect((await f.service.scheduleSnapshot(f.workspaceId)).maxConcurrentWorkers).toBe(2)
  expect(await f.policy.get()).toEqual({ ...codex, model: null, effort: null })
})

it('allows global configuration without binding an arbitrary project or exposing project tools', async () => {
  const f = await setup()
  const global = workerSettingsTools(f.service, {
    authorize(id, quote) { if (id !== 'input' || quote !== 'limit 3') throw new Error('invalid input') },
  }, f.activation.signal)
  const call = async (name: string, args: object) => {
    const result = await global.find(row => row.name === name)!.execute({ name, arguments: args } as never, f.activation.signal)
    if (result.isError) throw new Error(result.content)
    return JSON.parse(result.content)
  }
  await call(update, { scope: 'capacity', inputId: 'input', sourceQuote: 'limit 3', capacity: 3 })
  expect(await call(read, {})).toMatchObject({ capacity: 3 })
  await expect(call(read, { workId: randomUUID() })).rejects.toThrow('workspace')
  expect(f.natives).toHaveLength(0)
})

it('binds one task before its first turn and never applies the override to a sibling or replay', async () => {
  const f = await setup(), t = await f.turn('本次只让实现任务使用 alternate ultra，检查任务保持默认')
  expect(t.tool('work_route').parameters.parse({ inputId: t.inputId, action: 'new', workerSettings: { effort: 'high' } })).toMatchObject({ workerSettings: { effort: 'high' } })
  const first = await t.create('implement', { model: 'alternate', effort: 'ultra' })
  const second = await t.create('review', undefined, '检查任务保持默认')
  expect(first.workerSettings).toEqual([{ workId: first.workId, selection: alternate, matched: true }])
  const evidence = new ContextReadEvidence(f.service.context.evidenceKey)
  evidence.observe([{ role: 'tool', content: JSON.stringify(first) }])
  expect(evidence.card(first.workId)?.workRevision).toBe(first.work.revision)
  await vi.waitFor(() => expect(f.natives.filter(row => row.inputs.length)).toHaveLength(2), { timeout: 8000 })
  const one = await t.call(read, { workId: first.workId }), two = await t.call(read, { workId: second.workId })
  expect(one).toMatchObject({ current: { model: 'alternate', effort: 'ultra' }, inherited: false, pending: false })
  expect(two).toMatchObject({ current: { model: 'native', effort: 'medium' }, inherited: true })
  const replay = await t.create('implement', { effort: 'low' })
  expect(replay.workerSettings).toEqual([{ workId: first.workId, selection: alternate, matched: false }])
  expect(f.natives).toHaveLength(2)
  expect((await f.policy.get()).model).toBeNull()
}, 20_000)

it('edits a queued task before admission, enforces occupied capacity, and defers changes on a live Worker', async () => {
  const f = await setup()
  await f.service.configureCapacity(1)
  const t = await f.turn('让第二个任务排队，改用 alternate ultra，之后再试着下调并发')
  const first = await t.create('first'), second = await t.create('second', { effort: 'low' }, '第二个任务排队')
  await vi.waitFor(() => expect(f.natives[0]?.inputs.length).toBe(1), { timeout: 8000 })
  const waiting = await t.call(read, { workId: second.workId })
  expect(waiting).toMatchObject({ current: null, selection: { effort: 'low' }, timing: 'before-first-turn' })
  const request = { scope: 'worker', workId: second.workId, expectedRevision: waiting.expectedRevision, model: 'alternate', effort: 'ultra' }
  await expect(t.change({ ...request, expectedRevision: waiting.expectedRevision + 1 })).rejects.toThrow('changed')
  expect(await t.change(request)).toMatchObject({ selection: alternate, timing: 'before-first-turn' })
  const persisted = new WorkerSettingsStore(f.root)
  expect(await persisted.tasks.read({ id: second.workId, workspaceId: f.workspaceId })).toEqual(alternate)
  await expect(persisted.tasks.read({ id: second.workId, workspaceId: 'other' })).rejects.toThrow('identity')
  await t.change({ scope: 'capacity', capacity: 2 })
  await vi.waitFor(() => expect(f.natives[1]?.inputs.length).toBe(1), { timeout: 8000 })
  expect(f.natives[1].state).toMatchObject({ model: 'alternate', effort: 'ultra' })
  await expect(t.change({ scope: 'capacity', capacity: 1 })).rejects.toThrow('active executions')
  const current = await t.call(read, { workId: first.workId })
  const select = { scope: 'worker', workId: first.workId, executionId: current.executionId, effort: 'high' }
  await expect(t.change({ ...select, executionId: randomUUID() })).rejects.toThrow('changed')
  await expect(t.change({ ...select, effort: 'ultra' })).rejects.toThrow('Unsupported')
  expect(await t.change(select)).toMatchObject({ current: { effort: 'medium' }, pending: true, timing: 'next-turn', selection: { effort: 'high' } })
  const one = f.natives[0]
  expect(one.state.effort).toBe('medium')
  expect(one.inputs).toHaveLength(1)
  expect((await t.call(read, { workId: second.workId })).current.effort).toBe('ultra')
  await t.change({ scope: 'worker', workId: first.workId, executionId: current.executionId, restoreDefaults: true })
  expect(await t.call(read, { workId: first.workId })).toMatchObject({ inherited: true, pending: false })
  expect((await f.service.scheduleSnapshot(f.workspaceId)).occupied).toBe(2)
}, 25_000)

const step = (key: string, dependencies: string[] = []) => ({
  key, label: key, title: key, goal: key, role: dependencies.length ? 'test' : 'develop', dependencies,
})

it('checks the whole plan before dispatch and isolates per-node profiles, including delayed dependent work', async () => {
  const f = await setup(), t = await f.turn('前端 Codex 强度 high，服务端 Claude 用 opus，验收用 alternate max')
  const plan = { inputId: t.inputId, title: 'Release', goal: 'Verify', key: 'release', nodes: [
    { ...step('front'), workerSettings: { effort: 'high' } },
    { ...step('back'), workerBackend: 'claude', workerSettings: { model: 'opus' } },
    { ...step('verify', ['front', 'back']), workerSettings: { model: 'alternate', effort: 'max' } },
  ] }
  await expect(t.call('work_plan', { ...plan, nodes: [...plan.nodes.slice(0, 2),
    { ...step('verify', ['front']), workerSettings: { model: 'native', effort: 'ultra' } }] })).rejects.toThrow('Unsupported')
  expect((await f.service.snapshot(f.workspaceId)).works).toHaveLength(0)
  expect(f.natives).toHaveLength(0)
  f.fetch.mockClear()
  const flow = await t.call('work_plan', plan)
  expect(f.fetch.mock.calls).toEqual([['codex'], ['claude']])
  expect(flow.workerSettings).toHaveLength(3)
  expect(flow.nodes.every((node: object) => !('workerSettings' in node))).toBe(true)
  const [first, second, third] = flow.nodes
  await vi.waitFor(() => expect(f.natives.filter(row => row.inputs.length)).toHaveLength(2), { timeout: 8000 })
  expect(await t.call(read, { workId: first.workId })).toMatchObject({ current: { model: 'native', effort: 'high' } })
  expect(await t.call(read, { workId: second.workId })).toMatchObject({ current: { model: 'opus', effort: null } })
  expect(await t.call(read, { workId: third.workId })).toMatchObject({ current: null, selection: { model: 'alternate', effort: 'max' } })
  expect((await f.policy.get('codex')).effort).toBeNull()
}, 25_000)

it('applies a named run override without persisting it into the saved workflow definition', async () => {
  const f = await setup(), save = await f.turn('保存开发和验收流程')
  const definition = await save.call('project_workflow_save', { inputId: save.inputId, name: 'Release', nodes: [step('build'), step('test', ['build'])] })
  const t = await f.turn('用 Release 发布，本次强度 high，验收改用 low')
  const flow = await t.call('project_workflow_run', { id: definition.id, version: definition.version, inputId: t.inputId,
    goal: 'Ship', workerSettings: { effort: 'high' }, overrides: [{ key: 'test', workerSettings: { effort: 'low' } }] })
  expect(flow.workerSettings.map((row: any) => row.selection.effort)).toEqual(['high', 'low'])
  expect(JSON.stringify(await f.service.projectWorkflows.read(f.workspaceId, definition.id))).not.toContain('workerSettings')
  await vi.waitFor(() => expect(f.natives[0]?.inputs.length).toBe(1), { timeout: 8000 })
  expect(f.natives[0].state.effort).toBe('high')
}, 20_000)

it('rechecks withdrawal and a competing manual edit after a slow catalog read', async () => {
  const f = await setup(), t = await f.turn('为 Codex 设置默认强度 high')
  const request = Promise.withResolvers<typeof models.codex>()
  f.fetch.mockReturnValueOnce(request.promise)
  const pending = t.change({ scope: 'defaults', workerBackend: 'codex', effort: 'high' })
  await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledOnce())
  await f.policy.update(alternate)
  request.resolve(models.codex)
  await expect(pending).rejects.toThrow('changed')
  expect(await f.policy.get()).toEqual(alternate)
  const retry = Promise.withResolvers<typeof models.codex>()
  f.fetch.mockReturnValueOnce(retry.promise)
  const dispatch = t.create('cancelled', { model: 'native', effort: 'high' })
  await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(2))
  t.host.revoke(t.eventId)
  retry.resolve(models.codex)
  await expect(dispatch).rejects.toThrow('INPUT_NOT_ADMITTED')
  expect((await f.service.snapshot(f.workspaceId)).works).toHaveLength(0)
})
