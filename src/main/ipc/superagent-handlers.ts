import { observeWorkerPetRequests, clearWorkerPetRequests } from '../terminal/pet-requests'
import { runtimeCapability } from '../../shared/runtime/capabilities'
import { localRuntimeContext } from '../platform/runtime-context'
import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { access } from 'node:fs/promises'
import type { WorkerBackend } from '../../shared/superagent'
import { SUPERAGENT_CHANNELS } from '../../shared/ipc/superagent'
import { identity } from '../janus/superagent/schema'
import { SuperAgentPersistence } from '../janus/superagent/persistence'
import { SuperAgentService } from '../janus/superagent/service'
import { SuperAgentHistory } from '../janus/superagent/history'
import { WorkerInbox } from '../janus/superagent/worker-inbox'
import { SuperAgentStore } from '../janus/superagent/store'
import { janusChatStore } from '../janus/chat-store'
import { SuperAgentEnvironmentStore } from '../janus/superagent/environment-store'
import { SuperAgentEnvironments } from '../janus/superagent/environments'
import { SuperAgentWorkers } from '../janus/superagent/workers'
import { CliDetector } from '../external-cli/cli-detector'
import { managedCliEnv } from '../external-cli/managed-paths'
import { bindSuperAgentService, superAgentAvailable } from '../janus/superagent/host'
import { WorkerSettingsEngines, WorkerSettingsStore } from '../janus/superagent/worker-settings'
import { DesktopSuperAgentService, executionSettings as liveSettings } from '../janus/superagent/desktop-service'
import type { NativePluginService } from '../plugins/native-service'
import { SuperAgentRemoval, type ChooseRemoval } from '../janus/superagent/removal'
import { WorkerModelCatalog } from '../janus/superagent/worker-model-catalog'
import { WorkerPreviewBridge } from '../janus/superagent/worker-preview'
import { routeWorkspace } from '../janus/superagent/workspace-directory'
import { listSidebarWorkspaces } from '../workspace/runtime'
import { DESIGN_CHANNELS, type WorkerPreviewEvent } from '../../shared/ipc/design'

// weave:agent-superagent-entry — construct orchestration on first use.

interface SuperAgentHandlerOptions {
  weaveEnabled?(): boolean
  activation?(workspaceId?: string): NativePluginService | undefined
  getAllowedWindows(): readonly BrowserWindow[]
  resolveWorkspaceRoot(workspaceId: string): Promise<string | undefined>
  getOccupiedPaths?(): readonly string[]
  workerSettings?: WorkerSettingsEngines
}

function createService(options: SuperAgentHandlerOptions, settings: WorkerSettingsEngines, onPreview: (event: WorkerPreviewEvent) => void): SuperAgentService {
  const directory = join(app.getPath('userData'), 'janusx', 'superagent')
  const store = new SuperAgentStore(new SuperAgentPersistence(directory))
  const environments = new SuperAgentEnvironments(new SuperAgentEnvironmentStore(directory), store, options.resolveWorkspaceRoot, options.getOccupiedPaths)
  const launchForBackend = async (selected: WorkerBackend) => {
    const capability = runtimeCapability('managed-worker', selected, localRuntimeContext().identity)
    if (capability.status !== 'available') throw new Error(capability.message)
    const binary = await new CliDetector(selected).findCandidate()
    if (!binary) throw new Error(selected + ' is not installed. Use the existing terminal management setup first.')
    // IPC registration is emitted under main/chunks in both development and packaged builds.
    const mcpEntry = join(__dirname, '..', 'worker-mcp.js')
    try { await access(mcpEntry) } catch { throw new Error('The packaged Worker MCP entry is missing: ' + mcpEntry) }
    return { backend: selected, command: binary.path, env: managedCliEnv(), mcpCommand: process.execPath, mcpEntry }
  }
  // A plan has already validated all its backends against a single policy
  // snapshot. Always re-read policy when a queued Worker actually gets a slot.
  const resolveLaunch = async (backend?: WorkerBackend) => launchForBackend(await settings.defaults.resolveBackend(backend))
  const workerPreviews = new WorkerPreviewBridge(store, environments, onPreview)
  const workers = new SuperAgentWorkers(store, environments, directory, resolveLaunch,
    (id, publish, backend) => workerPreviews.attach(id, settings.create(id, publish, backend)),
    undefined, undefined, undefined, undefined, async () => (await settings.defaults.getIdleMinutes()) * 60_000)
  const service = new DesktopSuperAgentService(store, options.resolveWorkspaceRoot, environments, workers)
  service.relatedTopics = (workspaceId, id) => janusChatStore.relatedTopics(workspaceId, id)
  service.workerPolicy = settings.defaults
  service.bindProjectKnowledge(options.resolveWorkspaceRoot)
  service.workerSettings = settings
  service.workerPreviews = workerPreviews
  service.requireBackend = async backend => { await launchForBackend(backend) }
  return service
}

export function registerSuperAgentHandlers(options: SuperAgentHandlerOptions, injected?: SuperAgentService) {
  let service: SuperAgentService | undefined
  let draining: Promise<void> | undefined
  let removal: SuperAgentRemoval | undefined
  let stopError: unknown
  const retire = () => {
    if (!service || draining) return draining ?? Promise.resolve()
    const previous = service
    clearWorkerPetRequests()
    removal?.freeze()
    removal = undefined
    service = undefined
    draining = previous.close().catch(error => {
      stopError = error
      console.error('[superagent] execution shutdown was not confirmed', error)
      throw error
    }).finally(() => { draining = undefined })
    return draining
  }
  let settings = options.workerSettings
  let history: SuperAgentHistory | undefined
  const getHistory = () => injected ?? (history ??= new SuperAgentHistory(join(app.getPath('userData'), 'janusx', 'superagent'), options.resolveWorkspaceRoot))
  let closed = false
  let storedDefaults: WorkerSettingsStore | undefined
  const defaults = () => settings?.defaults ?? (storedDefaults ??= new WorkerSettingsStore(join(app.getPath('userData'), 'janusx', 'superagent')))
  const publish = (channel: string, change: unknown) => {
    for (const window of options.getAllowedWindows()) {
      if (window.isDestroyed() || window.webContents.isDestroyed()) continue
      try { window.webContents.send(channel, change) }
      catch (error) { console.error('[superagent] window notification failed', error) }
    }
  }
  const available = (workspaceId?: string) => !closed && !draining && !stopError && Boolean(injected || options.activation?.(workspaceId))
  const directory = async () => (await listSidebarWorkspaces()).filter(row => available(row.id)).map(({ id, name, path }) => ({ id, name, path }))
  const getService = (scope?: unknown) => {
    if (closed) throw new Error('SuperAgent is shutting down')
    const workspaceId = typeof scope === 'string' ? scope : scope && typeof scope === 'object' && 'workspaceId' in scope && typeof scope.workspaceId === 'string' ? scope.workspaceId : undefined
    const activation = options.activation?.(workspaceId)
    if (!available(workspaceId)) throw new Error('SuperAgent is unavailable')
    if (service) return service
    const current = injected ?? createService(options, settings ??= new WorkerSettingsEngines(defaults()), preview => publish(DESIGN_CHANNELS.workerPreview, preview))
    if (activation && current instanceof DesktopSuperAgentService) {
      current.workspaceDirectory = directory
      current.activation = activation
      removal = new SuperAgentRemoval(current, activation)
      current.removal = removal
      activation.ownCleanup(retire)
    }
    if (current instanceof DesktopSuperAgentService) {
      current.workerCatalog = modelCatalog
      current.advice.attach(id => service === current && available(id) && !removal?.admission.signal.aborted,
        workspaceId => publish(SUPERAGENT_CHANNELS.adviceChanged, { workspaceId }))
      current.workspaceDirectory ??= directory
      current.groups.subscribe(() => publish(SUPERAGENT_CHANNELS.workGroupsChanged, {}))
      current.parallel.subscribe(workspaceId => publish(SUPERAGENT_CHANNELS.parallelChanged, { workspaceId }))
      current.projectWorkflows.subscribe(workspaceId => publish(SUPERAGENT_CHANNELS.projectWorkflowsChanged, { workspaceId }))
    }
    current.store.subscribe(change => publish(SUPERAGENT_CHANNELS.changed, change))
    current.environments?.store.subscribe(change => publish(SUPERAGENT_CHANNELS.environmentsChanged, change))
    current.workers?.subscribe(snapshot => {
      if (service === current) observeWorkerPetRequests(snapshot)
      publish(SUPERAGENT_CHANNELS.workerChanged, snapshot)
    })
    current.scheduler?.subscribe(workspaceId => publish(SUPERAGENT_CHANNELS.scheduleChanged, { workspaceId }))
    current.workflows?.subscribe(workspaceId => publish(SUPERAGENT_CHANNELS.workflowsChanged, { workspaceId }))
    service = current
    return current
  }
  const admit = (scope?: unknown) => { removal?.assertAccepting(); return getService(scope) }
  const unbind = bindSuperAgentService(admit, (senderId, workspaceId) => available(workspaceId) && options.getAllowedWindows().some(window => !window.isDestroyed()
    && !window.webContents.isDestroyed() && window.webContents.id === senderId), workspaceId => {
      const signal = options.activation?.(workspaceId)?.signal
      return signal && removal ? AbortSignal.any([signal, removal.admission.signal]) : signal
    })
  const authorize = (event: IpcMainInvokeEvent): void => {
    const allowed = options.getAllowedWindows().some(window => !window.isDestroyed()
      && !window.webContents.isDestroyed() && window.webContents.id === event.sender.id)
    if (!allowed || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('SuperAgent records are only available to application main frames')
    }
  }
  ipcMain.handle(SUPERAGENT_CHANNELS.available, (event, workspaceId?: string) => { authorize(event); return superAgentAvailable(event.sender.id, workspaceId) })
  const continuity = (event: IpcMainInvokeEvent) => {
    authorize(event)
    const current = getService()
    if (!(current instanceof DesktopSuperAgentService)) throw new Error('Work history is unavailable')
    return current
  }
  ipcMain.handle(SUPERAGENT_CHANNELS.searchHistory, (event, value) => continuity(event).history.search(value))
  ipcMain.handle(SUPERAGENT_CHANNELS.inspectHistory, (event, value) => continuity(event).history.inspect(value, true))
  ipcMain.handle(SUPERAGENT_CHANNELS.planHistory, (event, value) => continuity(event).groups.forHistory(value))
  ipcMain.handle(SUPERAGENT_CHANNELS.workGroups, event => continuity(event).groups.list())
  ipcMain.handle(SUPERAGENT_CHANNELS.controlWorkGroup, (event, value) => continuity(event).groups.control(value))
  ipcMain.handle(SUPERAGENT_CHANNELS.routeWorkspace, (event, request: unknown) => {
    authorize(event)
    if (!available()) throw new Error('SuperAgent is unavailable')
    return routeWorkspace(request, directory, options.activation?.()?.signal)
  })
  const configureDefaults = () => {
    if (!available()) throw new Error('SuperAgent is unavailable')
    removal?.assertAccepting()
    return defaults()
  }
  const updatePolicy = (value: unknown) => {
    const store = configureDefaults()
    if (value && typeof value === 'object' && 'weave' in value && value.weave === true && !options.weaveEnabled?.()) {
      throw new Error('Enable the Weave plugin first.')
    }
    return store.updatePolicy(value).then(policy => {
      if (service instanceof DesktopSuperAgentService) service.advice.configure(policy.proactive === true)
      return policy
    })
  }
  const modelCatalog = new WorkerModelCatalog()
  ipcMain.handle(SUPERAGENT_CHANNELS.codexModels, async event => {
    authorize(event)
    if (!available()) throw new Error('SuperAgent is unavailable')
    return (await import('../janus/superagent/codex-engine')).codexModels()
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.workerModels, async (event, backend: unknown) => { authorize(event); return modelCatalog.get(backend) })
  const executionSettings = (value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Worker identity')
    const row = value as Record<string, unknown>
    if (Object.keys(row).some(key => !['workspaceId', 'workId', 'executionId'].includes(key))
      || !['workspaceId', 'workId', 'executionId'].every(key => typeof row[key] === 'string' && (row[key] as string).length > 0 && (row[key] as string).length <= 128)) throw new Error('Invalid Worker identity')
    return liveSettings(getService(row.workspaceId), settings, {
      workspaceId: row.workspaceId as string, workId: row.workId as string, executionId: row.executionId as string,
    })
  }
  ipcMain.handle(SUPERAGENT_CHANNELS.workerDefaults, async (event, backend) => { authorize(event); return defaults().get(backend) })
  ipcMain.handle(SUPERAGENT_CHANNELS.workerPolicy, async event => { authorize(event); return defaults().policy() })
  ipcMain.handle(SUPERAGENT_CHANNELS.updateWorkerPolicy, async (event, value) => { authorize(event); return updatePolicy(value) })
  ipcMain.handle(SUPERAGENT_CHANNELS.updateWorkerIdleTimeoutMinutes, async (event, minutes: unknown) => { authorize(event); return configureDefaults().updateIdleMinutes(minutes) })
  ipcMain.handle(SUPERAGENT_CHANNELS.workerIdleTimeoutMinutes, async event => { authorize(event); return defaults().getIdleMinutes() })
  ipcMain.handle(SUPERAGENT_CHANNELS.updateWorkerDefaults, async (event, value: unknown) => { authorize(event); return configureDefaults().update(value) })
  ipcMain.handle(SUPERAGENT_CHANNELS.workerSettings, async (event, identity: unknown) => { authorize(event); return executionSettings(identity).state() })
  ipcMain.handle(SUPERAGENT_CHANNELS.configureWorker, async (event, identity: unknown, value: unknown) => { authorize(event); return executionSettings(identity).configure(value) })
  ipcMain.handle(SUPERAGENT_CHANNELS.refreshWorkerModels, async (event, identity: unknown) => { authorize(event); return executionSettings(identity).refreshModels() })
  ipcMain.handle(SUPERAGENT_CHANNELS.submitInput, async (event, input: unknown) => {
    authorize(event); return admit(input).submitInput(input)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.snapshot, async (event, workspaceId: unknown) => {
    authorize(event); return getHistory().snapshot(workspaceId)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.workDetail, async (event, workspaceId: unknown, workId: unknown) => {
    authorize(event); return getHistory().workDetail(workspaceId, workId)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.readResource, async (event, workspaceId: unknown, resourceId: unknown) => {
    authorize(event); return getHistory().readResource(workspaceId, resourceId)
  })
  let inbox: WorkerInbox | undefined
  const inboxScope = async (event: IpcMainInvokeEvent, workspace: unknown) => {
    authorize(event)
    const id = identity.parse(workspace)
    const root = await options.resolveWorkspaceRoot(id)
    if (!root || !available(id)) throw new Error('SuperAgent inbox unavailable for this workspace')
    inbox ??= new WorkerInbox(injected?.store.directory ?? join(app.getPath('userData'), 'janusx', 'superagent'),
      scope => getHistory().snapshot(scope), () => service ?? injected)
    return { inbox, id, root }
  }
  ipcMain.handle(SUPERAGENT_CHANNELS.inbox, async (event, workspace: unknown) => {
    const { inbox, id, root } = await inboxScope(event, workspace)
    return inbox.list(id, root)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.acknowledgeInbox, async (event, workspace: unknown, ack: unknown) => {
    const { inbox, id } = await inboxScope(event, workspace)
    if (await inbox.acknowledge(id, ack)) publish(SUPERAGENT_CHANNELS.inboxChanged, { workspaceId: id })
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.environments, async (event, workspaceId: unknown) => {
    authorize(event); return getService(workspaceId).environmentSnapshot(workspaceId)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.decideEnvironmentOperation, async (event, value: unknown) => {
    authorize(event); return getService(value).decideEnvironmentOperation(value)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.prepareWorker, async (event, input) => { authorize(event); return admit(input).prepareWorker(input) })
  ipcMain.handle(SUPERAGENT_CHANNELS.startWorker, async (event, workspaceId, workId) => { authorize(event); return admit(workspaceId).startWorker(workspaceId, workId) })
  ipcMain.handle(SUPERAGENT_CHANNELS.appendWorker, async (event, input) => { authorize(event); return admit(input).appendWorker(input) })
  ipcMain.handle(SUPERAGENT_CHANNELS.continueWorker, async (event, input) => { authorize(event); return admit(input).continueWorker(input) })
  ipcMain.handle(SUPERAGENT_CHANNELS.workers, async (event, workspaceId) => { authorize(event); return getService(workspaceId).workerSnapshots(workspaceId) })
  ipcMain.handle(SUPERAGENT_CHANNELS.controlWorker, async (event, control) => { authorize(event); return getService(control).controlWorker(control) })
  ipcMain.handle(SUPERAGENT_CHANNELS.workerLog, async (event, workspaceId, executionId) => { authorize(event); return getService(workspaceId).workerLog(workspaceId, executionId) })
  ipcMain.handle(SUPERAGENT_CHANNELS.workerReply, async (event, workspaceId, workId, reportId) => {
    authorize(event)
    const current = getService(identity.parse(workspaceId))
    if (current instanceof DesktopSuperAgentService) {
      return current.replies.read(await current.workDetail(workspaceId, identity.parse(workId)), identity.parse(reportId),
        executionId => current.workerLog(workspaceId, executionId))
    }
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.schedule, async (event, workspaceId) => { authorize(event); return getService(workspaceId).scheduleSnapshot(workspaceId) })
  const projectService = async (event: IpcMainInvokeEvent, workspaceId: string) => {
    authorize(event)
    const current = getService(identity.parse(workspaceId))
    if (!(current instanceof DesktopSuperAgentService) || !await options.resolveWorkspaceRoot(workspaceId)) throw new Error('Project workflows are unavailable for this workspace')
    return current
  }
  ipcMain.handle(SUPERAGENT_CHANNELS.advice, async (event, scope) => (await projectService(event, scope)).advice.list(scope))
  ipcMain.handle(SUPERAGENT_CHANNELS.parallel, async (event, scope) => (await projectService(event, scope)).parallel.list(scope))
  ipcMain.handle(SUPERAGENT_CHANNELS.controlParallel, async (event, value) =>
    (await projectService(event, value?.workspaceId)).parallel.control(value))
  ipcMain.handle(SUPERAGENT_CHANNELS.projectWorkflows, async (event, workspaceId) => (await projectService(event, workspaceId)).projectWorkflows.list(workspaceId))
  ipcMain.handle(SUPERAGENT_CHANNELS.projectWorkflow, async (event, workspaceId, id, version) => (await projectService(event, workspaceId)).projectWorkflows.read(workspaceId, id, version))
  ipcMain.handle(SUPERAGENT_CHANNELS.saveProjectWorkflow, async (event, value) => (await projectService(event, value?.workspaceId)).editProjectWorkflow('save', value))
  ipcMain.handle(SUPERAGENT_CHANNELS.deleteProjectWorkflow, async (event, value) => (await projectService(event, value?.workspaceId)).editProjectWorkflow('delete', value))
  const knowledge = async (event: IpcMainInvokeEvent, workspaceId: string) => {
    const service = await projectService(event, workspaceId)
    if (!service.projectKnowledge) throw new Error('Weave is unavailable for this workspace')
    return { source: service.projectKnowledge, signal: service.activation?.signal ?? new AbortController().signal }
  }
  ipcMain.handle(SUPERAGENT_CHANNELS.projectWorkflowTopics, async (event, workspaceId, query) => {
    const { source, signal } = await knowledge(event, workspaceId)
    return source.search(workspaceId, query, signal)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.projectWorkflowSources, async (event, workspaceId, refs) => {
    const { source, signal } = await knowledge(event, workspaceId)
    return source.resolve(workspaceId, refs, signal)
  })
  ipcMain.handle(SUPERAGENT_CHANNELS.workflows, async (event, workspaceId) => { authorize(event); return getService(workspaceId).workflowSnapshot(workspaceId) })
  ipcMain.handle(SUPERAGENT_CHANNELS.controlWorkflow, async (event, control) => { authorize(event); return admit(control).controlWorkflow(control) })
  ipcMain.handle(SUPERAGENT_CHANNELS.decideWorkflow, async (event, selection) => { authorize(event); return admit(selection).decideWorkflow(selection) })
  ipcMain.handle(SUPERAGENT_CHANNELS.configureCapacity, async (event, value) => { authorize(event); return admit().configureCapacity(value) })
  ipcMain.handle(SUPERAGENT_CHANNELS.controlWork, async (event, value) => { authorize(event); return getService(value).controlWork(value) })
  ipcMain.handle(SUPERAGENT_CHANNELS.controlQueue, async (event, value) => { authorize(event); return admit(value).controlQueue(value) })
  return {
    async pluginCall(method: string, value: import('@janusx/plugin-sdk').JsonValue) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid SuperAgent request')
      const workspace = typeof value.workspaceId === 'string' ? value.workspaceId : undefined
      if (!available(workspace)) throw new Error('SuperAgent is unavailable')
      if (method === 'superagent.settings.read') {
        const [policy, codex, claude, idle, ledger] = await Promise.all([defaults().policy(), defaults().get('codex'), defaults().get('claude'),
          defaults().getIdleMinutes(), getService(workspace).scheduler?.ledger.snapshot()])
        return { ...policy, modelEfforts: true, weave: policy.weave ?? false, proactive: policy.proactive ?? false, profiles: { codex: { ...codex }, claude: { ...claude } }, idle, capacity: ledger?.maxConcurrentWorkers ?? null }
      }
      if (method === 'superagent.settings.save') return { ...await updatePolicy(value.input) }
      if (method === 'superagent.settings.model') return { ...await configureDefaults().update(value.input) }
      if (method === 'superagent.settings.models') {
        // Older signed plugins expect the flat string array.
        const query = value.input
        if (query && typeof query === 'object' && !Array.isArray(query) && query.details === true) {
          return (await modelCatalog.get(query.backend)).map(row => ({
            model: row.model, isDefault: !!row.isDefault, defaultEffort: row.defaultEffort,
            efforts: row.efforts.map(level => level.effort),
          }))
        }
        return (await modelCatalog.get(query)).map(row => row.model)
      }
      if (method === 'superagent.settings.capacity') return admit(workspace).configureCapacity(value.input)
      if (method === 'superagent.settings.idle') return configureDefaults().updateIdleMinutes(value.input)
      if (method === 'superagent.workers.list' && workspace) {
        const current = getService(workspace)
        const [list, records, queue] = await Promise.all([current.workerSnapshots(workspace), current.snapshot(workspace), current.scheduleSnapshot(workspace)])
        return queue.entries.map(row => {
          const worker = list.find(w => w.workId === row.workId && w.executionId === row.executionId)
          return { title: records.works.find(w => w.id === row.workId)?.title ?? row.workId,
            phase: worker?.phase ?? row.status, backend: worker?.conversation.engine ?? null, queuePosition: row.queuePosition ?? null }
        })
      }
      throw new Error('Unknown SuperAgent request')
    },
    prepareRemoval: (choose: ChooseRemoval) => removal?.prepare(choose) ?? Promise.resolve(true),
    async close() {
      closed = true
      unbind()
      await retire()
      if (stopError) throw stopError
    },
  }
}
