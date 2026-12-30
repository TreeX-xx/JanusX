import { randomUUID } from 'node:crypto'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SUPERAGENT_CHANNELS, type SuperAgentAPI } from '../../src/shared/ipc/superagent'
import { SuperAgentService } from '../../src/main/janus/superagent/service'
import { registerSuperAgentHandlers } from '../../src/main/ipc/superagent-handlers'
import { WorkerModelCatalog } from '../../src/main/janus/superagent/worker-model-catalog'
import { WorkerSettingsStore, WorkerSettingsEngines } from '../../src/main/janus/superagent/worker-settings'
import { createWork, otherWorkspace, recordExecution, submission, superAgentFixture, workspace } from '../helpers/superagent-fixture'

const mocks = vi.hoisted(() => ({ handle: vi.fn(), invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn(), expose: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: vi.fn() },
  ipcMain: { handle: mocks.handle },
  contextBridge: { exposeInMainWorld: mocks.expose },
  ipcRenderer: { invoke: mocks.invoke, on: mocks.on, removeListener: mocks.removeListener, send: vi.fn() },
}))

describe('SuperAgent host admission and IPC', () => {
  let fixture: Awaited<ReturnType<typeof superAgentFixture>>
  let service: SuperAgentService
  const scope = workspace.workspaceId
  beforeEach(async () => {
    vi.clearAllMocks()
    fixture = await superAgentFixture()
    service = new SuperAgentService(fixture.store, async id => [workspace, otherWorkspace].find(row => row.workspaceId === id)?.workspacePath)
  })
  afterEach(async () => { await fixture.dispose() })

  it('uses registered workspace paths and captures submission values before asynchronous lookup', async () => {
    const lookup = Promise.withResolvers<string>()
    service = new SuperAgentService(fixture.store, () => lookup.promise)
    const input = submission('Original text')
    const pending = service.submitInput(input)
    input.text = 'Mutated text'; input.workspaceId = otherWorkspace.workspaceId
    lookup.resolve(workspace.workspacePath)
    const receipt = await pending
    expect(receipt.input).toMatchObject(workspace)
    expect((await fixture.store.readResource(scope, receipt.input.resourceId)).text).toBe('Original text')
  })

  it('rejects unknown workspaces, empty input and forged host fields without writing', async () => {
    await expect(service.submitInput({ ...submission(), workspaceId: 'missing' })).rejects.toThrow('not registered')
    await expect(service.submitInput(submission('  '))).rejects.toThrow()
    for (const extra of [{ workspacePath: 'C:/forged' }, { workId: 'forged' }, { status: 'delivered' }]) {
      await expect(service.submitInput({ ...submission(), ...extra })).rejects.toThrow()
    }
    expect((await fixture.store.snapshot(scope)).inputs).toEqual([])
  })

  function register(workerSettings?: WorkerSettingsEngines, weaveEnabled = () => false) {
    const frame = {}
    const send = vi.fn()
    const contents = { id: 10, mainFrame: frame, isDestroyed: () => false, send }
    const window = { isDestroyed: () => false, webContents: contents }
    const closedWindow = { isDestroyed: () => true, webContents: { ...contents, id: 11, send: vi.fn() } }
    const options = { weaveEnabled, getAllowedWindows: () => [window, closedWindow] as unknown as BrowserWindow[], resolveWorkspaceRoot: async (id: string) => [workspace, otherWorkspace].find(row => row.workspaceId === id)?.workspacePath, workerSettings }
    const host = registerSuperAgentHandlers(options, service)
    const handlers = new Map(mocks.handle.mock.calls.map(([channel, callback]) => [channel, callback]))
    const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent
    return { handlers, event, send, closedWindow, host }
  }

  it('offers model-specific effort IDs to new settings views and keeps the old flat catalog', async () => {
    const { host } = register(new WorkerSettingsEngines(new WorkerSettingsStore(fixture.root)))
    const get = vi.spyOn(WorkerModelCatalog.prototype, 'get').mockResolvedValue([{
      model: 'astra', isDefault: true, displayName: 'Astra', description: 'internal', defaultEffort: 'medium',
      efforts: ['medium', 'persistent'].map(effort => ({ effort, description: 'internal' })),
    }])
    try {
      await expect(host.pluginCall('superagent.settings.read', { workspaceId: scope })).resolves.toMatchObject({ modelEfforts: true })
      const method = 'superagent.settings.models'
      expect(await host.pluginCall(method, { workspaceId: scope, input: 'codex' })).toEqual(['astra'])
      expect(await host.pluginCall(method, { workspaceId: scope, input: { backend: 'codex', details: true } }))
        .toEqual([{ model: 'astra', isDefault: true, defaultEffort: 'medium', efforts: ['medium', 'persistent'] }])
      expect(get).toHaveBeenLastCalledWith('codex')
    } finally { get.mockRestore() }
  })

  it('checks the current Weave plugin state before enabling the Worker default', async () => {
    let enabled = false
    const { host } = register(new WorkerSettingsEngines(new WorkerSettingsStore(fixture.root)), () => enabled)
    const save = (weave: boolean) => host.pluginCall('superagent.settings.save', {
      workspaceId: null, input: { defaultBackend: 'codex', enabled: ['codex'], weave },
    })
    await expect(save(true)).rejects.toThrow('Enable the Weave plugin first')
    enabled = true
    await expect(save(true)).resolves.toMatchObject({ weave: true })
    enabled = false
    await expect(save(false)).resolves.toMatchObject({ weave: false })
  })

  it('only lists advice for authorized workspaces and applies explicit opt-out immediately', async () => {
    const desktop = new DesktopSuperAgentService(fixture.store, async () => workspace.workspacePath)
    const defaults = desktop.workerPolicy = new WorkerSettingsStore(fixture.root)
    service = desktop
    const { handlers, event, host, send } = register(new WorkerSettingsEngines(defaults))
    const list = handlers.get(SUPERAGENT_CHANNELS.advice)
    await expect(list({ ...event, senderFrame: {} }, scope)).rejects.toThrow('main frames')
    await expect(list(event, 'missing')).rejects.toThrow('unavailable')
    await expect(host.pluginCall('superagent.settings.read', { workspaceId: scope })).resolves.toMatchObject({ proactive: false })
    const save = (proactive: boolean) => host.pluginCall('superagent.settings.save', {
      workspaceId: null, input: { defaultBackend: 'codex', enabled: ['codex'], proactive },
    })
    await save(true)
    desktop.advice.register(scope, 'conversation-a', async () => ({ reason: 'Context', suggestion: 'Try A', sources: [] }))
    const work = await createWork(fixture.store), execution = await recordExecution(fixture.store, work.id)
    const delivery = await fixture.store.routeInput(scope, work.sourceInputId, work.id)
    await fixture.store.updateDelivery(scope, { deliveryId: delivery.id, executionId: execution.id, status: 'delivered' })
    await fixture.store.recordReport(scope, { reportId: randomUUID(), executionId: execution.id, kind: 'question', summary: 'Choose', text: 'Which?' })
    await expect.poll(() => list(event, scope)).toMatchObject([{ kind: 'question', status: 'ready' }])
    expect(send).toHaveBeenCalledWith(SUPERAGENT_CHANNELS.adviceChanged, { workspaceId: scope })
    expect(await list(event, otherWorkspace.workspaceId)).toEqual([])
    await save(false)
    expect(await list(event, scope)).toEqual([])
    await host.close()
  })

  it('authorizes saved reply reads and binds them to the exact project, work and report', async () => {
    const desktop = new DesktopSuperAgentService(fixture.store, async () => workspace.workspacePath)
    service = desktop
    const { handlers, event } = register()
    const read = handlers.get(SUPERAGENT_CHANNELS.workerReply)!
    const work = await createWork(fixture.store), execution = await recordExecution(fixture.store, work.id)
    const report = await fixture.store.recordReport(scope, { executionId: execution.id, reportId: randomUUID(),
      kind: 'ready', summary: 'Internal summary', text: 'Private evidence' })
    desktop.replies.observe({ workspaceId: scope, workId: work.id, executionId: execution.id, phase: 'ready', report,
      conversation: { threadId: execution.providerSessionId, turnId: null, items: [
        { id: 'final', type: 'agentMessage', text: 'Public reply', phase: 'final_answer', status: 'completed', turnId: execution.nativeTurnId },
      ] } } as never)
    await expect(read({ ...event, senderFrame: {} }, scope, work.id, report.id)).rejects.toThrow('main frames')
    await expect(read(event, otherWorkspace.workspaceId, work.id, report.id)).rejects.toThrow()
    await expect(read(event, scope, work.id, randomUUID())).resolves.toBeUndefined()
    await expect(read(event, scope, work.id, report.id)).resolves.toEqual({ text: 'Public reply', truncated: false, progress: [] })
  })

  it('limits activity listing and approval to the authorized project and displayed identity', async () => {
    service = new DesktopSuperAgentService(fixture.store, async () => workspace.workspacePath)
    const { handlers, event } = register()
    const list = handlers.get(SUPERAGENT_CHANNELS.parallel), control = handlers.get(SUPERAGENT_CHANNELS.controlParallel)
    const choice = { workspaceId: scope, id: randomUUID(), revision: 1, action: 'approve' }
    await expect(list({ ...event, senderFrame: {} }, scope)).rejects.toThrow('main frames')
    await expect(control({ ...event, senderFrame: {} }, choice)).rejects.toThrow('main frames')
    await expect(list(event, 'missing')).rejects.toThrow('unavailable')
    expect(await list(event, scope)).toEqual([])
    await expect(control(event, choice)).rejects.toThrow('Activity changed')
    await expect(control(event, { ...choice, request: { kind: 'scan' } })).rejects.toThrow()
    expect((await fixture.store.snapshot(scope)).inputs).toHaveLength(0)
  })

  it('reads and invalidates only the requested project library through authorized IPC', async () => {
    const desktop = new DesktopSuperAgentService(fixture.store, async () => workspace.workspacePath)
    service = desktop
    const { handlers, event, send } = register()
    const list = handlers.get(SUPERAGENT_CHANNELS.projectWorkflows), read = handlers.get(SUPERAGENT_CHANNELS.projectWorkflow)
    await expect(list({ ...event, senderFrame: {} }, scope)).rejects.toThrow('main frames')
    await expect(list(event, 'missing')).rejects.toThrow('unavailable')
    expect(await list(event, scope)).toEqual([])
    const definition = await desktop.projectWorkflows.save(scope, { inputId: randomUUID(), name: 'Release checks',
      nodes: [{ key: 'code', role: 'develop', label: 'Implement', title: 'Implement', goal: 'Implement the feature.', dependencies: [] },
        { key: 'qa', role: 'test', label: 'Test', title: 'Test', goal: 'Run independent checks.', dependencies: ['code'] }] }, () => {})
    expect(send).toHaveBeenCalledWith(SUPERAGENT_CHANNELS.projectWorkflowsChanged, { workspaceId: scope })
    expect(await list(event, scope)).toEqual([{ id: definition.id, name: definition.name, version: 1, steps: 2, hasDecision: false }])
    expect(await read(event, scope, definition.id, 1)).toEqual(definition)
    await expect(read(event, otherWorkspace.workspaceId, definition.id)).rejects.toThrow('not found')
    for (const channel of [SUPERAGENT_CHANNELS.saveProjectWorkflow, SUPERAGENT_CHANNELS.deleteProjectWorkflow,
      SUPERAGENT_CHANNELS.projectWorkflowTopics, SUPERAGENT_CHANNELS.projectWorkflowSources, SUPERAGENT_CHANNELS.decideWorkflow]) {
      await expect(handlers.get(channel)({ ...event, senderFrame: {} }, { workspaceId: scope })).rejects.toThrow('main frames')
    }
    await expect(handlers.get(SUPERAGENT_CHANNELS.projectWorkflowSources)(event, 'missing', ['weave:agent-superagent-handoff'])).rejects.toThrow('unavailable')
    const edit = { workspaceId: scope, eventId: randomUUID(), id: definition.id, expectedVersion: 1,
      name: definition.name, nodes: definition.nodes, description: 'Check milestones.' }
    const save = handlers.get(SUPERAGENT_CHANNELS.saveProjectWorkflow)
    await expect(save(event, edit)).resolves.toMatchObject({ id: definition.id, version: 2 })
    await expect(save(event, edit)).resolves.toMatchObject({ id: definition.id, version: 2 })
    const remove = handlers.get(SUPERAGENT_CHANNELS.deleteProjectWorkflow)
    await remove(event, { workspaceId: scope, eventId: randomUUID(), id: definition.id, expectedVersion: 2, name: definition.name })
    expect(await list(event, scope)).toEqual([])
    expect(await read(event, scope, definition.id, 2)).toMatchObject({ description: 'Check milestones.' })
    expect((await desktop.snapshot(scope)).works).toHaveLength(0)
  })

  it('registers IPC and closes an unused host without constructing an execution service', async () => {
    // This fixture supplies no app data path. Constructing the default service would fail.
    const sender = { id: 10, mainFrame: {}, isDestroyed: () => false }
    const window = { webContents: sender, isDestroyed: () => false } as unknown as BrowserWindow
    const event = { sender, senderFrame: sender.mainFrame }
    const host = registerSuperAgentHandlers({ getAllowedWindows: () => [window], resolveWorkspaceRoot: async () => undefined })
    const available = mocks.handle.mock.calls.find(([channel]) => channel === SUPERAGENT_CHANNELS.available)![1]
    expect(await available(event)).toBe(false)
    expect(() => available({ ...event, senderFrame: {} })).toThrow('main frames')
    const snapshot = mocks.handle.mock.calls.find(([channel]) => channel === SUPERAGENT_CHANNELS.snapshot)![1]
    await expect(snapshot({ sender: {}, senderFrame: {} }, scope)).rejects.toThrow('main frames')
    await host.close()
    expect(await available(event)).toBe(false)
  })

  it('permits only allowed main frames and broadcasts minimal changes after saving', async () => {
    const { handlers, event, send, closedWindow } = register()
    const submit = handlers.get(SUPERAGENT_CHANNELS.submitInput)!
    await expect(handlers.get(SUPERAGENT_CHANNELS.codexModels)!({ ...event, senderFrame: {} })).rejects.toThrow('main frames')
    expect(() => handlers.get(SUPERAGENT_CHANNELS.routeWorkspace)!({ ...event, senderFrame: {} }, {})).toThrow('main frames')
    await expect(submit({ ...event, sender: { id: 99 } }, submission())).rejects.toThrow('main frames')
    await expect(submit({ ...event, senderFrame: {} }, submission())).rejects.toThrow('main frames')
    expect(send).not.toHaveBeenCalled()
    const input = submission()
    const receipt = await submit(event, input)
    expect(send).toHaveBeenCalledExactlyOnceWith(SUPERAGENT_CHANNELS.changed, { workspaceId: scope, revision: 1, kind: 'input' })
    expect(closedWindow.webContents.send).not.toHaveBeenCalled()
    expect((await handlers.get(SUPERAGENT_CHANNELS.readResource)!(event, scope, receipt.input.resourceId)).text).toBe(input.text)
    await submit(event, input)
    expect(send).toHaveBeenCalledTimes(1)
    expect([...handlers.keys()]).toEqual([
      SUPERAGENT_CHANNELS.available, SUPERAGENT_CHANNELS.searchHistory, SUPERAGENT_CHANNELS.inspectHistory,
      SUPERAGENT_CHANNELS.planHistory, SUPERAGENT_CHANNELS.workGroups, SUPERAGENT_CHANNELS.controlWorkGroup,
      SUPERAGENT_CHANNELS.routeWorkspace, SUPERAGENT_CHANNELS.codexModels, SUPERAGENT_CHANNELS.workerModels,
      SUPERAGENT_CHANNELS.workerDefaults, SUPERAGENT_CHANNELS.workerPolicy, SUPERAGENT_CHANNELS.updateWorkerPolicy, SUPERAGENT_CHANNELS.updateWorkerIdleTimeoutMinutes, SUPERAGENT_CHANNELS.workerIdleTimeoutMinutes, SUPERAGENT_CHANNELS.updateWorkerDefaults, SUPERAGENT_CHANNELS.workerSettings,
      SUPERAGENT_CHANNELS.configureWorker, SUPERAGENT_CHANNELS.refreshWorkerModels,
      SUPERAGENT_CHANNELS.submitInput, SUPERAGENT_CHANNELS.snapshot, SUPERAGENT_CHANNELS.workDetail, SUPERAGENT_CHANNELS.readResource,
      SUPERAGENT_CHANNELS.inbox, SUPERAGENT_CHANNELS.acknowledgeInbox,
      SUPERAGENT_CHANNELS.environments, SUPERAGENT_CHANNELS.decideEnvironmentOperation,
      SUPERAGENT_CHANNELS.prepareWorker, SUPERAGENT_CHANNELS.startWorker, SUPERAGENT_CHANNELS.appendWorker, SUPERAGENT_CHANNELS.continueWorker,
      SUPERAGENT_CHANNELS.workers, SUPERAGENT_CHANNELS.controlWorker, SUPERAGENT_CHANNELS.workerLog, SUPERAGENT_CHANNELS.workerReply,
      SUPERAGENT_CHANNELS.schedule, SUPERAGENT_CHANNELS.advice, SUPERAGENT_CHANNELS.parallel, SUPERAGENT_CHANNELS.controlParallel,
      SUPERAGENT_CHANNELS.projectWorkflows, SUPERAGENT_CHANNELS.projectWorkflow,
      SUPERAGENT_CHANNELS.saveProjectWorkflow, SUPERAGENT_CHANNELS.deleteProjectWorkflow,
      SUPERAGENT_CHANNELS.projectWorkflowTopics, SUPERAGENT_CHANNELS.projectWorkflowSources,
      SUPERAGENT_CHANNELS.workflows, SUPERAGENT_CHANNELS.controlWorkflow, SUPERAGENT_CHANNELS.decideWorkflow,
      SUPERAGENT_CHANNELS.configureCapacity, SUPERAGENT_CHANNELS.controlWork, SUPERAGENT_CHANNELS.controlQueue,
    ])
  })

  it('does not expose history, planning or group controls outside the allowed main frames', () => {
    const { handlers, event } = register()
    for (const name of ['searchHistory', 'inspectHistory', 'planHistory', 'workGroups', 'controlWorkGroup'] as const) {
      const handle = handlers.get(SUPERAGENT_CHANNELS[name])!
      expect(() => handle({ ...event, senderFrame: {} }, {})).toThrow('main frames')
      expect(() => handle({ ...event, sender: { id: 11, mainFrame: event.senderFrame } }, {})).toThrow('main frames')
    }
  })

  it('authorizes inbox reads and receipts without admitting work or accepting foreign identities', async () => {
    const { handlers, event, send } = register()
    const list = handlers.get(SUPERAGENT_CHANNELS.inbox), ack = handlers.get(SUPERAGENT_CHANNELS.acknowledgeInbox)
    const work = await createWork(fixture.store), execution = await recordExecution(fixture.store, work.id)
    await fixture.store.recordReport(scope, { reportId: randomUUID(), executionId: execution.id, kind: 'ready', summary: 'Finished', text: 'Full text' })
    for (const handler of [list, ack]) {
      await expect(handler({ ...event, senderFrame: {} }, scope)).rejects.toThrow('main frames')
      await expect(handler(event, 'missing')).rejects.toThrow('unavailable')
    }
    const [item] = await list(event, scope)
    const confirm = { received: [], read: [item.id] }
    await expect(ack(event, scope, { ...confirm, readAt: 0 })).rejects.toThrow()
    await ack(event, otherWorkspace.workspaceId, confirm)
    expect((await list(event, scope))[0].readAt).toBeUndefined()
    await ack(event, scope, confirm)
    await ack(event, scope, confirm)
    expect(send).toHaveBeenCalledExactlyOnceWith(SUPERAGENT_CHANNELS.inboxChanged, { workspaceId: scope })
    expect((await list(event, scope))[0].readAt).toEqual(expect.any(Number))
  })

  it('enforces workspace scoping through IPC even when the foreign workspace is registered', async () => {
    const { handlers, event } = register()
    const work = await createWork(fixture.store)
    const detail = await handlers.get(SUPERAGENT_CHANNELS.workDetail)!(event, scope, work.id)
    expect(detail.work.id).toBe(work.id)
    await expect(handlers.get(SUPERAGENT_CHANNELS.workDetail)!(event, otherWorkspace.workspaceId, work.id)).rejects.toThrow('not found')
    await expect(handlers.get(SUPERAGENT_CHANNELS.readResource)!(event, otherWorkspace.workspaceId, detail.inputs[0].resourceId)).rejects.toThrow('not found')
    expect((await handlers.get(SUPERAGENT_CHANNELS.snapshot)!(event, scope)).works).toHaveLength(1)
  })

  it('authorizes queue controls before calling the scheduler and validates their public shape', async () => {
    const { handlers, event } = register(), control = handlers.get(SUPERAGENT_CHANNELS.controlQueue)!
    const value = { workspaceId: scope, workId: '00000000-0000-4000-8000-000000000123', expectedVersion: 1, action: 'pause' }
    const dispatch = vi.spyOn(service, 'controlQueue')
    await expect(control({ ...event, senderFrame: {} }, value)).rejects.toThrow('main frames')
    expect(dispatch).not.toHaveBeenCalled()
    await expect(control(event, { ...value, action: 'priority', priority: 'urgent' })).rejects.toThrow()
    await expect(control(event, { ...value, workspaceId: 'missing' })).rejects.toThrow('not registered')
  })

  it('requires the trusted main frame for user Git decisions and rejects replacement operation targets', async () => {
    const { handlers, event } = register()
    const decide = handlers.get(SUPERAGENT_CHANNELS.decideEnvironmentOperation)!
    const decision = { workspaceId: scope, operationId: '00000000-0000-4000-8000-000000000123', approved: true }
    const dispatch = vi.spyOn(service, 'decideEnvironmentOperation')
    await expect(decide({ ...event, senderFrame: {} }, decision)).rejects.toThrow('main frames')
    expect(dispatch).not.toHaveBeenCalled()
    await expect(decide(event, { ...decision, targetPath: 'C:/forged' })).rejects.toThrow()
    dispatch.mockResolvedValueOnce({ id: decision.operationId, status: 'rejected' } as any)
    expect(await decide(event, decision)).toMatchObject({ id: decision.operationId, status: 'rejected' })
    expect(dispatch).toHaveBeenLastCalledWith(decision)
    dispatch.mockRestore()
  })

  it('authorizes settings IPC, validates saved preferences and resolves only the current execution instance', async () => {
    const state = { selection: { terminal: 'codex', model: null, effort: null }, inherited: true, pending: false }
    const engine = { state: vi.fn(() => state), configure: vi.fn(async () => state), refreshModels: vi.fn(async () => state) }
    const adapter = { defaults: new WorkerSettingsStore(fixture.root), get: vi.fn(() => engine) } as unknown as WorkerSettingsEngines
    const worker = { workspaceId: scope, workId: 'work', executionId: 'execution', instanceId: 'native-instance', phase: 'running', stopConfirmed: false }
    Object.defineProperty(service, 'workers', { value: { snapshots: (workspaceId: string) => workspaceId === scope ? [worker] : [], subscribe: () => () => {} } })
    const { handlers, event } = register(adapter)
    const identity = { workspaceId: scope, workId: 'work', executionId: 'execution' }
    for (const channel of [SUPERAGENT_CHANNELS.workerModels, SUPERAGENT_CHANNELS.workerPolicy, SUPERAGENT_CHANNELS.updateWorkerPolicy, SUPERAGENT_CHANNELS.workerDefaults, SUPERAGENT_CHANNELS.updateWorkerIdleTimeoutMinutes, SUPERAGENT_CHANNELS.workerIdleTimeoutMinutes, SUPERAGENT_CHANNELS.updateWorkerDefaults, SUPERAGENT_CHANNELS.workerSettings, SUPERAGENT_CHANNELS.configureWorker, SUPERAGENT_CHANNELS.refreshWorkerModels]) {
      await expect(handlers.get(channel)!({ ...event, senderFrame: {} }, identity, null)).rejects.toThrow('main frames')
    }
    const defaults = { terminal: 'codex', model: 'alternate', effort: 'high' }
    expect(await handlers.get(SUPERAGENT_CHANNELS.updateWorkerDefaults)!(event, defaults)).toEqual(defaults)
    expect(await handlers.get(SUPERAGENT_CHANNELS.workerDefaults)!(event)).toEqual(defaults)
    expect(await handlers.get(SUPERAGENT_CHANNELS.workerPolicy)!(event)).toEqual({ defaultBackend: 'codex', enabled: ['codex', 'claude'] })
    await handlers.get(SUPERAGENT_CHANNELS.updateWorkerPolicy)!(event, { defaultBackend: 'codex', enabled: ['codex'] })
    expect(await handlers.get(SUPERAGENT_CHANNELS.workerPolicy)!(event)).toEqual({ defaultBackend: 'codex', enabled: ['codex'] })
    await expect(handlers.get(SUPERAGENT_CHANNELS.updateWorkerPolicy)!(event, { defaultBackend: 'claude', enabled: ['codex'] })).rejects.toThrow('must be enabled')
    expect(await handlers.get(SUPERAGENT_CHANNELS.workerIdleTimeoutMinutes)!(event)).toBe(30)
    expect(await handlers.get(SUPERAGENT_CHANNELS.updateWorkerIdleTimeoutMinutes)!(event, 60)).toBe(60)
    expect(await handlers.get(SUPERAGENT_CHANNELS.workerIdleTimeoutMinutes)!(event)).toBe(60)
    await expect(handlers.get(SUPERAGENT_CHANNELS.updateWorkerIdleTimeoutMinutes)!(event, 0)).rejects.toThrow('Invalid Worker idle timeout')
    await expect(handlers.get(SUPERAGENT_CHANNELS.updateWorkerDefaults)!(event, { ...defaults, terminal: 'shell' })).rejects.toThrow('Unsupported Worker backend')
    expect(await handlers.get(SUPERAGENT_CHANNELS.configureWorker)!(event, identity, defaults)).toBe(state)
    expect(adapter.get).toHaveBeenLastCalledWith('native-instance')
    expect(engine.configure).toHaveBeenLastCalledWith(defaults)
    await handlers.get(SUPERAGENT_CHANNELS.configureWorker)!(event, identity, null)
    expect(engine.configure).toHaveBeenLastCalledWith(null)
    await handlers.get(SUPERAGENT_CHANNELS.refreshWorkerModels)!(event, identity)
    expect(engine.refreshModels).toHaveBeenCalledOnce()
    for (const forged of [{ ...identity, executionId: 'old' }, { ...identity, workspaceId: 'other' }, { ...identity, instanceId: 'forged' }]) {
      await expect(handlers.get(SUPERAGENT_CHANNELS.configureWorker)!(event, forged, defaults)).rejects.toThrow()
    }
    worker.phase = 'stopping'
    await expect(handlers.get(SUPERAGENT_CHANNELS.configureWorker)!(event, identity, defaults)).rejects.toThrow('unavailable')
    expect(engine.configure).toHaveBeenCalledTimes(2)
  })
})

describe('SuperAgent preload contract', () => {
  let api: SuperAgentAPI
  beforeAll(async () => {
    await import('../../src/preload/index')
    api = mocks.expose.mock.calls.find(([name]) => name === 'electron')![1].superAgent
  })
  beforeEach(() => { mocks.invoke.mockClear(); mocks.on.mockClear(); mocks.removeListener.mockClear() })

  it('exposes the typed host input and query methods with unchanged identities', async () => {
    const input = submission()
    await api.submitInput(input)
    await api.snapshot(workspace.workspaceId)
    await api.inbox(workspace.workspaceId)
    await api.acknowledgeInbox(workspace.workspaceId, { received: ['one'], read: [] })
    await api.workDetail(workspace.workspaceId, 'work')
    await api.readResource(workspace.workspaceId, 'resource')
    await api.environments(workspace.workspaceId)
    const decision = { workspaceId: workspace.workspaceId, operationId: 'operation', approved: true }
    await api.decideEnvironmentOperation(decision)
    expect(mocks.invoke.mock.calls).toEqual([
      [SUPERAGENT_CHANNELS.submitInput, input], [SUPERAGENT_CHANNELS.snapshot, workspace.workspaceId],
      [SUPERAGENT_CHANNELS.inbox, workspace.workspaceId], [SUPERAGENT_CHANNELS.acknowledgeInbox, workspace.workspaceId, { received: ['one'], read: [] }],
      [SUPERAGENT_CHANNELS.workDetail, workspace.workspaceId, 'work'], [SUPERAGENT_CHANNELS.readResource, workspace.workspaceId, 'resource'],
      [SUPERAGENT_CHANNELS.environments, workspace.workspaceId], [SUPERAGENT_CHANNELS.decideEnvironmentOperation, decision],
    ])
  })

  it('hides native Electron events and unsubscribes the exact listener', () => {
    const callback = vi.fn()
    const unsubscribe = api.onChanged(callback)
    const [channel, listener] = mocks.on.mock.calls[0]
    const change = { workspaceId: workspace.workspaceId, revision: 1, kind: 'input' }
    listener({ sender: 'private Electron event' }, change)
    expect(callback).toHaveBeenCalledExactlyOnceWith(change)
    unsubscribe()
    expect(mocks.removeListener).toHaveBeenCalledWith(channel, listener)
    const environmentCallback = vi.fn()
    const off = api.onEnvironmentsChanged(environmentCallback)
    const [environmentChannel, environmentListener] = mocks.on.mock.calls[1]
    environmentListener({ sender: 'private' }, { workspaceId: workspace.workspaceId, revision: 1 })
    expect(environmentCallback).toHaveBeenCalledWith({ workspaceId: workspace.workspaceId, revision: 1 })
    off()
    expect(mocks.removeListener).toHaveBeenCalledWith(environmentChannel, environmentListener)
  })

  it('forwards scoped history operations and review revisions without allowing a renderer to dispatch group steps', async () => {
    const ref = { workspaceId: 'scope', workId: 'id' }
    const query = { query: 'Login', workspaceId: ref.workspaceId }
    const plan = { ...ref, eventId: 'event', revision: 7, conversationId: 'chat', action: 'extend' as const, target: 'current' as const, instruction: 'Add an account' }
    const choice = { id: 'row', revision: 2, action: 'approve' as const }
    await api.searchHistory(query); await api.inspectHistory(ref); await api.planHistory(plan)
    await api.workGroups(); await api.controlWorkGroup(choice)
    expect(mocks.invoke.mock.calls).toEqual([[SUPERAGENT_CHANNELS.searchHistory, query], [SUPERAGENT_CHANNELS.inspectHistory, ref],
      [SUPERAGENT_CHANNELS.planHistory, plan], [SUPERAGENT_CHANNELS.workGroups], [SUPERAGENT_CHANNELS.controlWorkGroup, choice]])
    const listener = vi.fn(), off = api.onWorkGroupsChanged(listener), [channel, callback] = mocks.on.mock.calls[0]
    expect(channel).toBe(SUPERAGENT_CHANNELS.workGroupsChanged)
    callback({ sender: 'private' }, {})
    expect(listener).toHaveBeenCalledExactlyOnceWith({})
    off()
    expect(mocks.removeListener).toHaveBeenCalledWith(channel, callback)
  })

  it('exposes a read-only advice list and scoped change events through preload', async () => {
    await api.advice('scope')
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith(SUPERAGENT_CHANNELS.advice, 'scope')
    const listener = vi.fn(), off = api.onAdviceChanged(listener), [channel, callback] = mocks.on.mock.calls[0]
    expect(channel).toBe(SUPERAGENT_CHANNELS.adviceChanged)
    callback({ sender: 'private' }, { workspaceId: 'scope' })
    expect(listener).toHaveBeenCalledExactlyOnceWith({ workspaceId: 'scope' })
    off()
    expect(mocks.removeListener).toHaveBeenCalledWith(channel, callback)
  })

  it('forwards parallel activity controls and removes their listener through preload', async () => {
    const choice = { workspaceId: 'scope', id: 'row', revision: 2, action: 'cancel' as const }
    await api.parallel('scope')
    await api.controlParallel(choice)
    expect(mocks.invoke.mock.calls).toEqual([[SUPERAGENT_CHANNELS.parallel, 'scope'], [SUPERAGENT_CHANNELS.controlParallel, choice]])
    const listener = vi.fn(), off = api.onParallelChanged(listener), [channel, callback] = mocks.on.mock.calls[0]
    callback({}, { workspaceId: 'scope' })
    expect(listener).toHaveBeenCalledWith({ workspaceId: 'scope' })
    off()
    expect(mocks.removeListener).toHaveBeenCalledWith(channel, callback)
  })

  it('preserves queue versions and priority controls through preload', async () => {
    const control = { workspaceId: 'scope', workId: 'work', expectedVersion: 4, action: 'priority' as const, priority: 'background' as const }
    await api.controlQueue(control)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith(SUPERAGENT_CHANNELS.controlQueue, control)
  })
  it('preserves scoped workflow identities, revisions and event unsubscribe through preload', async () => {
    const control = { workspaceId: 'scope', workflowId: 'flow', expectedRevision: 4, action: 'pause' as const }
    await api.projectWorkflows('scope'); await api.projectWorkflow('scope', 'rules', 2)
    await api.workflows('scope'); await api.controlWorkflow(control)
    const create = { workspaceId: 'scope', name: 'Rules', eventId: 'create', nodes: [], maxRepairRounds: 1 }
    const remove = { workspaceId: 'scope', name: 'Rules', eventId: 'delete', id: 'rules', expectedVersion: 2 }
    const choice = { workspaceId: 'scope', workflowId: 'flow', expectedRevision: 4, eventId: 'choice', reportIds: ['proposal'], decisionKey: 'key', optionKey: 'a' }
    await api.saveProjectWorkflow(create); await api.deleteProjectWorkflow(remove)
    await api.projectWorkflowTopics('scope', 'query'); await api.projectWorkflowSources('scope', ['weave:agent-superagent-handoff#scope'])
    await api.decideWorkflow(choice)
    expect(mocks.invoke.mock.calls).toEqual([
      [SUPERAGENT_CHANNELS.projectWorkflows, 'scope'], [SUPERAGENT_CHANNELS.projectWorkflow, 'scope', 'rules', 2],
      [SUPERAGENT_CHANNELS.workflows, 'scope'], [SUPERAGENT_CHANNELS.controlWorkflow, control],
      [SUPERAGENT_CHANNELS.saveProjectWorkflow, create], [SUPERAGENT_CHANNELS.deleteProjectWorkflow, remove],
      [SUPERAGENT_CHANNELS.projectWorkflowTopics, 'scope', 'query'], [SUPERAGENT_CHANNELS.projectWorkflowSources, 'scope', ['weave:agent-superagent-handoff#scope']],
      [SUPERAGENT_CHANNELS.decideWorkflow, choice],
    ])
    const listener = vi.fn(), off = api.onWorkflowsChanged(listener), [channel, callback] = mocks.on.mock.calls[0]
    callback({}, { workspaceId: 'scope' }); expect(listener).toHaveBeenCalledWith({ workspaceId: 'scope' })
    off(); expect(mocks.removeListener).toHaveBeenCalledWith(channel, callback)
  })

  it('passes settings and exact execution identity through preload without rewriting null restores', async () => {
    const identity = { workspaceId: 'scope', workId: 'work', executionId: 'execution' }
    const settings = { terminal: 'codex' as const, model: 'alternate', effort: 'high' }
    await api.codexModels()
    await api.workerModels('claude')
    await api.workerDefaults(); await api.workerIdleTimeoutMinutes(); await api.updateWorkerIdleTimeoutMinutes(60); await api.updateWorkerDefaults(settings)
    await api.workerSettings(identity); await api.configureWorker(identity, settings)
    await api.configureWorker(identity, null); await api.refreshWorkerModels(identity)
    expect(mocks.invoke.mock.calls).toEqual([
      [SUPERAGENT_CHANNELS.codexModels],
      [SUPERAGENT_CHANNELS.workerModels, 'claude'],
      [SUPERAGENT_CHANNELS.workerDefaults], [SUPERAGENT_CHANNELS.workerIdleTimeoutMinutes], [SUPERAGENT_CHANNELS.updateWorkerIdleTimeoutMinutes, 60], [SUPERAGENT_CHANNELS.updateWorkerDefaults, settings],
      [SUPERAGENT_CHANNELS.workerSettings, identity], [SUPERAGENT_CHANNELS.configureWorker, identity, settings],
      [SUPERAGENT_CHANNELS.configureWorker, identity, null], [SUPERAGENT_CHANNELS.refreshWorkerModels, identity],
    ])
  })
})
