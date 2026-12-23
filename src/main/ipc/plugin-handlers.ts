import { app, dialog, ipcMain, safeStorage, type BrowserWindow } from 'electron'
import { join, basename } from 'node:path'
import { stopDesignPreviews } from '../design/services'
import { DESIGN_PLUGIN } from '../../shared/design/plugin'
import { NativeDesktop } from '../plugins/native-desktop'
import { remoteSessions, REMOTE_PLUGIN } from '../plugins/remote-sessions'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { PluginError, messageSchema } from '@janusx/plugin-sdk'
import { PLUGIN_CHANNELS, type PluginManageRequest, type PluginHostResult } from '../../shared/ipc/plugins'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { listRegisteredWorkspaces, resolveRegisteredWorkspace } from '../companion/workspace-registry'
import { connectRemoteNotifications } from '../remote-notifications/dispatcher'
import { hasPluginProjectAccess } from '../../shared/plugin-project-access'
import type { NativeHandler } from '@janusx/plugin-sdk'
import { PluginService } from '../plugins/service'
import { homedir } from 'node:os'
import { externalWorkflowClients } from '../plugins/mcp-clients'
import { stablePluginMcp } from '../plugins/stable-mcp'
import { PluginRuntime } from '../plugins/runtime'
import { hostPluginModelBackend } from '../plugins/model-backend'
import { listWorktrees } from '../git/worktrees'
import { promises as originalFiles } from 'original-fs'
import { configurePluginFileSystem } from '../plugins/files'
import { PluginWindowLayout } from '../plugins/window-layout'
import { PluginDistributionService } from '../plugins/distribution/service'
import { downloadHostAsset } from '../lib/download'
import officialTrust from '../../../plugins/catalog/trust.json'
import { createOfficialNativeService } from '../plugins/native-process'
import { PERSONAL_PROFILE_PLUGIN } from '../../shared/personal-profile-plugin'
import { connectProfilePlugin } from '../personal-profile/port'
import { syncProfileTools } from '../agent/runtime/tools/user-memory-tools'
import { reportProfileTerminalEvent } from '../personal-profile/terminal'
import { alternateProfileSource } from '../personal-profile/legacy-source'
import { updateProfileSettings } from '../personal-profile/settings'
import { configService } from '../config/service'
import { workspaceAgentRuntime } from '../agent/runtime/shell-runtime'
import { appShutdown } from '../shutdown/AppShutdown'
import { installLocalDevelopmentPlugin, type LocalPluginBuild } from '../plugins/local-development'
import { readPluginImport } from '../plugins/distribution/import'

declare const __JANUSX_LOCAL_PLUGIN__: LocalPluginBuild | null

const text = z.string().min(1).max(256)
const nullableText = z.string().max(4096).nullable()
const instance = { instanceId: text, binding: text }
const inputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('windowOpen'), id: text, view: text, projectId: text.nullable(), scopePath: nullableText }).strict(),
  z.object({ type: z.literal('windowCover'), covered: z.boolean() }).strict(),
  z.object({ type: z.literal('remoteFocus'), terminalId: text.nullable() }).strict(),
  z.object({ type: z.literal('taskStart'), id: text, task: text, projectId: text.nullable(), scopePath: nullableText, input: messageSchema }).strict(),
  z.object({ type: z.literal('taskCancel'), runId: z.string().uuid() }).strict(),
  z.object({ type: z.literal('credentialStatus'), id: text, slot: text, projectId: text.nullable(), scopePath: nullableText }).strict(),
  z.object({ type: z.literal('credentialSet'), id: text, slot: text, projectId: text.nullable(), scopePath: nullableText, value: z.string().min(1).max(4096).nullable() }).strict(),
  z.object({ type: z.literal('list') }).strict(),
  z.object({ type: z.literal('catalogRefresh') }).strict(),
  z.object({ type: z.literal('installCancel') }).strict(),
  z.object({ type: z.literal('installOfficial'), id: text }).strict(),
  z.object({ type: z.literal('updateOfficial'), id: text, digest: z.string().regex(/^[a-f0-9]{64}$/), version: text }).strict(),
  z.object({ type: z.literal('importPackage') }).strict(),
  z.object({ type: z.literal('development'), enabled: z.boolean() }).strict(),
  z.object({ type: z.literal('import'), kind: z.enum(['linked', 'copied']) }).strict(),
  z.object({ type: z.literal('enable'), id: text, projects: z.array(text).max(256).optional() }).strict(),
  ...(['disable', 'reload', 'uninstall', 'deleteData', 'rollback'] as const).map(type => z.object({ type: z.literal(type), id: text }).strict()),
  z.object({ type: z.literal('context'), projectId: text.nullable(), scopePath: nullableText, locale: z.string().max(32),
    theme: z.object({ id: z.string().max(256), tokens: z.record(z.string().max(512)).refine(tokens => Object.keys(tokens).length <= 512) }).strict() }).strict(),
  z.object({ type: z.literal('mount'), id: text, view: text, projectId: text.nullable(), scopePath: nullableText,
    instanceKey: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    document: z.object({ viewer: text, path: z.string().min(1).max(4096) }).strict().optional() }).strict(),
  ...(['close', 'devtools', 'freeze'] as const).map(type => z.object({ type: z.literal(type), ...instance }).strict()),
  z.object({ type: z.literal('bounds'), ...instance, bounds: z.object({
    x: z.number().finite(), y: z.number().finite(), width: z.number().finite().nonnegative(), height: z.number().finite().nonnegative(),
    bottomLeftRadius: z.number().finite().nonnegative().optional(),
  }).strict() }).strict(),
  z.object({ type: z.literal('active'), ...instance, active: z.boolean() }).strict(),
  z.object({ type: z.literal('call'), ...instance, packet: z.unknown() }).strict(),
  z.object({ type: z.literal('documentEditResult'), ...instance, editId: text, applied: z.boolean() }).strict(),
  z.object({ type: z.literal('documentDraftResult'), ...instance, editId: text, draft: z.object({
    text: z.string().max(1024 * 1024).refine(value => Buffer.byteLength(value) <= 1024 * 1024 && !value.includes('\0')),
    revision: z.number().int().nonnegative(), version: z.string().regex(/^[a-f0-9]{64}$/), dirty: z.boolean(), externalChanged: z.boolean(),
  }).strict().nullable() }).strict(),
  z.object({ type: z.literal('configurationGet'), id: text, projectId: text.nullable(), scopePath: nullableText }).strict(),
  z.object({ type: z.literal('configurationUpdate'), id: text, projectId: text.nullable(), scopePath: nullableText,
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/), reset: z.boolean(), migrate: z.boolean().optional(),
    patch: z.record(z.union([z.string().max(4096), z.number().finite(), z.boolean(), z.null()])).refine(value => Object.keys(value).length <= 64) }).strict(),
  z.object({ type: z.literal('islandAction'), pluginId: text, id: text, instanceId: text, command: text }).strict(),
])

export function registerPluginHandlers(getWindow: () => BrowserWindow | null, resolveRoot: ResolveWorkspaceRoot, superAgentCall?: import('@janusx/plugin-sdk').NativeHandler, prepareRemoval?: (choose: import('../janus/superagent/removal').ChooseRemoval) => Promise<boolean>): PluginService {
  configurePluginFileSystem(originalFiles)
  const send = (channel: string, payload?: unknown) => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(channel, payload) }
  const resolvePluginProject = async (id: string, scopePath: string | null) => {
    const registered = await resolveRoot(id)
    if (!registered) throw new PluginError('CONTEXT_UNAVAILABLE', 'Project is not registered.')
    let root = await realpath(registered)
    if (scopePath) {
      const requested = await realpath(scopePath)
      if (requested !== root) {
        const known = await Promise.all((await listWorktrees(id, root)).map(item => realpath(item.path).catch(() => '')))
        if (!known.includes(requested)) throw new PluginError('CONTEXT_UNAVAILABLE', 'Worktree is not registered.')
        root = requested
      }
    }
    const workspace = await resolveRegisteredWorkspace(join(app.getPath('userData'), 'janusx', 'workspaces'), id).catch(() => undefined)
    return { root, name: workspace?.name ?? basename(registered) }
  }
  let pendingMemories = 0
  const pluginDirectory = join(app.getPath('userData'), 'janusx', 'plugins')
  const weaveLaunch = stablePluginMcp('official.weave', 'weave')
  const workflowClients = externalWorkflowClients(pluginDirectory, homedir(), process.env, weaveLaunch)
  const legacyClients = externalWorkflowClients(pluginDirectory, homedir(), process.env,
    stablePluginMcp('official.workflowx', 'workflowx'), 'workflowx')
  const service = new PluginService({
    removeMcpClients: async id => {
      if (id === 'official.weave') await workflowClients.removeOwned()
      if (id === 'official.workflowx') await legacyClients.removeOwned()
    },
    migrateWeaveClients: async legacyInstalled => {
      if (!legacyInstalled && !await workflowClients.hasStandaloneRegistration()) return true
      const { openWorkflowChat } = await import('../plugins/workflow-chat')
      const probe = await openWorkflowChat(weaveLaunch, AbortSignal.timeout(15_000))
      await probe.close()
      return workflowClients.migrateFrom(legacyClients)
    },
    modelBackend: hostPluginModelBackend,
    directory: pluginDirectory,
    official: { keys: officialTrust.keys, nativePlugins: officialTrust.nativePlugins, hostVersion: app.getVersion(), platform: `${process.platform}-${process.arch}` },
    createNativeService: (record, directory, stopped, credentials) => {
      let remoteHost: NativeHandler | undefined
      const desktop = new NativeDesktop(record, () => runtime, () => native, url => send(PLUGIN_CHANNELS.openBrowser, url))
      const native = createOfficialNativeService(record, directory, code => { desktop.dispose(); stopped(code) }, resolvePluginProject, credentials, async (method, value, signal) => {
        if (['official.blueprint', 'official.superagent'].includes(record.manifest.id) && record.enabled && (method === 'weave.status' || method === 'weave.open')) {
          signal.throwIfAborted()
          const pluginId = 'official.weave'
          const installed = service.snapshot().plugins.find(plugin => plugin.manifest.id === pluginId)
          if (method === 'weave.status') return installed?.enabled ? 'enabled' : installed ? 'installed' : 'available'
          const packet = installed?.enabled ? { type: 'openView', pluginId, viewId: 'settings' } : { type: 'openPluginListing', pluginId }
          send(PLUGIN_CHANNELS.event, { instanceId: '', packet })
          return null
        }
        if (record.manifest.id === 'official.weave' && record.enabled && record.manifest.native?.mcp?.command === 'weave') {
          signal.throwIfAborted()
          if (method === 'mcp.clients.status') return workflowClients.status()
          if (method === 'mcp.clients.change') { await workflowClients.change(value); return null }
        }
        if (record.manifest.id === 'official.feishu' && method.startsWith('remote.')) {
          if (native.signal.aborted || !record.enabled || !record.manifest.permissions.some(p => p.name === 'remote.sessions')) {
            throw new PluginError('PERMISSION_DENIED', 'Remote sessions require an enabled official plugin.')
          }
          const { createRemoteSessionHost } = await import('../companion/plugin-channel')
          remoteHost ??= createRemoteSessionHost(() => !native.signal.aborted && record.enabled,
            projectId => hasPluginProjectAccess(record, projectId))
          return remoteHost(method, value, signal)
        }
        if (record.manifest.id === 'official.superagent' && method.startsWith('superagent.') && superAgentCall) {
          if (!native.active) throw new PluginError('PERMISSION_DENIED', 'Inactive SuperAgent plugin.')
          return superAgentCall(method, value, signal)
        }
        if (record.manifest.id === PERSONAL_PROFILE_PLUGIN && method.startsWith('profile.')) {
          if (native.signal.aborted || !record.manifest.permissions.some(permission => permission.name === 'memory.personal')) {
            throw new PluginError('PERMISSION_DENIED', 'Personal memory access requires activation.')
          }
          if (method === 'profile.settings.read') return { ...await configService.getPersonalMemorySettings() }
          if (method === 'profile.settings.update') return { ...await updateProfileSettings(value) }
          if (method === 'profile.processing.read') return JSON.parse(JSON.stringify(await configService.getKnowledgeSettings()))
          if (method === 'profile.badge.update') {
            const count = z.number().int().nonnegative().parse(value)
            if (count !== pendingMemories) { pendingMemories = count; send(PLUGIN_CHANNELS.changed) }
            return null
          }
          if (method === 'profile.terminal-event') {
            const event = z.object({ type: z.enum(['captured', 'skipped', 'failed']), hookEvent: text, reason: text.optional(),
              engine: z.enum(['claude', 'codex', 'opencode', 'pi']).optional(), terminalId: text.optional(),
              workspaceId: text.optional(), workspacePath: z.string().optional(), observationId: text.optional() }).parse(value)
            reportProfileTerminalEvent(event)
            return null
          }
        }
        return desktop.call(method, value, signal)
      })
      return native
    },
    encryption: {
      encrypt: value => {
        if (!safeStorage.isEncryptionAvailable() || process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') throw new Error('Encryption unavailable')
        return safeStorage.encryptString(value)
      },
      decrypt: value => {
        if (!safeStorage.isEncryptionAvailable() || process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') throw new Error('Encryption unavailable')
        return safeStorage.decryptString(value)
      },
    },
    async resetHostData(id) {
      if (id === 'official.feishu') {
        const { DEFAULT_AGENT_NOTIFICATION_SETTINGS } = await import('../../shared/notifications')
        await configService.updateNotificationSettings({ remote: DEFAULT_AGENT_NOTIFICATION_SETTINGS.remote }, { clearStoredSecret: true })
        const { rm } = await import('node:fs/promises')
        const directory = join(app.getPath('userData'), 'janusx', 'companion')
        await Promise.all(['bindings.json', 'dedupe.json', 'audit.jsonl'].map(file => rm(join(directory, file), { force: true })))
      }
    },
    protectedDirectories: [app.getPath('userData'), app.getPath('sessionData')],
    legacyCredentials: { 'official.blueprint': [{ slot: 'jev', origin: 'https://api.typesafe.ai', path: join(app.getPath('userData'), 'janusx', 'knowledge-jev.credential') }] },
    resolveProject: resolvePluginProject,
    listProjects: async () => (await listRegisteredWorkspaces(join(app.getPath('userData'), 'janusx', 'workspaces'))).map(project => project.id),
    worktrees: async id => {
      const project = await resolvePluginProject(id, null)
      const entries = await listWorktrees(id, project.root)
      const roots = (await Promise.all(entries.filter(entry => !entry.prunable).slice(0, 128).map(async entry => ({
        root: await realpath(entry.path), name: basename(entry.path), branch: entry.branch, isMain: entry.isMain,
      })).map(result => result.catch(() => null)))).filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      return roots.length ? roots : [{ root: project.root, name: project.name, branch: null, isMain: true }]
    },
    revoked: id => { if (id === DESIGN_PLUGIN) stopDesignPreviews() },
    changed: () => {
      syncProfileTools(workspaceAgentRuntime.registry)
      if (!service.officialNative(PERSONAL_PROFILE_PLUGIN)) pendingMemories = 0
      send(PLUGIN_CHANNELS.changed)
    },
    event: (instanceId, packet) => { runtime?.send(instanceId, packet); send(PLUGIN_CHANNELS.event, { instanceId, packet }) },
    workspaceHandoff: packet => send(PLUGIN_CHANNELS.event, { instanceId: '', packet }),
    workbenchAction: (instanceId, packet) => send(PLUGIN_CHANNELS.event, { instanceId, packet }),
    closed: instanceId => runtime?.close(instanceId),
    openView: (pluginId, viewId, instanceKey) => send(PLUGIN_CHANNELS.event, { instanceId: '', packet: { type: 'openView', pluginId, viewId, ...(instanceKey ? { instanceKey } : {}) } }),
    toast: (pluginId, message, level) => send(PLUGIN_CHANNELS.event, { instanceId: '', packet: { type: 'toast', pluginId, message, level } }),
  })
  connectRemoteNotifications(projectId => service.officialNative('official.feishu', projectId, 'remote.sessions'))
  remoteSessions.configure({
    backend: projectId => service.officialNative(REMOTE_PLUGIN, projectId),
    project: resolvePluginProject,
    pick: async (direction, filename) => {
      const window = getWindow()
      if (!window || window.isDestroyed()) return
      if (direction === 'upload') {
        const selection = await dialog.showOpenDialog(window, { properties: ['openFile'] })
        return selection.canceled ? undefined : selection.filePaths[0]
      }
      const selection = await dialog.showSaveDialog(window, { defaultPath: basename(filename) })
      return selection.canceled ? undefined : selection.filePath
    },
    badge: (terminalId, label, environment, pending) => send(PLUGIN_CHANNELS.event,
      { instanceId: '', packet: { type: 'remoteBadge', terminalId, label, environment, pending } }),
  })
  connectProfilePlugin(projectId => service.officialNative(PERSONAL_PROFILE_PLUGIN, projectId, 'memory.personal'))
  const runtime = new PluginRuntime(service, getWindow, new PluginWindowLayout(join(app.getPath('userData'), 'janusx', 'plugins', 'window-layout.json'), () => service.log('STORAGE_UNAVAILABLE')))
  const host = getWindow()!
  host.webContents.on('did-start-navigation', (_event, _url, _inPlace, mainFrame) => { if (mainFrame) service.closeAll() })
  host.webContents.on('render-process-gone', () => service.closeAll())
  host.on('closed', () => service.closeAll())
  const distribution = new PluginDistributionService({
    directory: join(app.getPath('userData'), 'janusx', 'plugins'), catalogUrl: officialTrust.catalogUrl, keys: officialTrust.keys,
    hostVersion: app.getVersion(), platform: `${process.platform}-${process.arch}`,
    download: downloadHostAsset, install: (bytes, release, update) => service.installOfficial(bytes, release, update), changed: () => send(PLUGIN_CHANNELS.changed),
  })
  const ready = Promise.all([service.initialize(), distribution.initialize()]).then(async () => {
    syncProfileTools(workspaceAgentRuntime.registry)
    if (typeof __JANUSX_LOCAL_PLUGIN__ !== 'undefined' && __JANUSX_LOCAL_PLUGIN__) {
      await installLocalDevelopmentPlugin(service, __JANUSX_LOCAL_PLUGIN__, { packaged: app.isPackaged, profile: app.getPath('userData') })
    }
  })
  appShutdown.configure({ stopPlugins: async () => { distribution.dispose(); const stopping = service.dispose(); runtime.dispose(); await stopping } })
  // Observe rejection immediately; management requests still report the original error.
  void ready.catch(() => service.log('STORAGE_UNAVAILABLE'))
  ipcMain.handle(PLUGIN_CHANNELS.manage, async (event, input: unknown): Promise<PluginHostResult> => {
    try {
      const window = getWindow()
      if (!window || window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
        throw new PluginError('INVALID_SENDER', 'Plugin management requires the main window.')
      }
      await ready
      const checked = inputSchema.safeParse(input)
      if (!checked.success) throw new PluginError('INVALID_REQUEST', 'Invalid plugin management request.')
      const request = checked.data as PluginManageRequest
      let data: unknown = null
      if (['disable', 'reload', 'uninstall', 'updateOfficial'].includes(request.type) && 'id' in request && request.id === 'official.superagent' && prepareRemoval) {
        const activation = service.officialNative(request.id)
        if (activation) {
          const proceed = await prepareRemoval(async works => {
            const zh = app.getLocale().startsWith('zh')
            const { response } = await dialog.showMessageBox(window, {
              type: 'question', title: 'SuperAgent', message: zh ? '如何处理未结束的工作？' : 'How should unfinished work be handled?',
              detail: works.join('\n'), buttons: zh ? ['等待运行中的工作', '立即停止', '取消'] : ['Wait for running work', 'Stop now', 'Cancel'],
              defaultId: 2, cancelId: 2,
            })
            return response === 0 ? 'wait' : response === 1 ? 'stop' : 'cancel'
          })
          if (!proceed || service.officialNative(request.id) !== activation) return { ok: true, data: null }
        }
      }
      switch (request.type) {
        case 'windowOpen': await runtime.openWindow(request.id, request.view, request.projectId, request.scopePath); break
        case 'windowCover': runtime.setCovered(request.covered); break
        case 'taskStart': case 'taskCancel': case 'credentialStatus': case 'credentialSet': data = await service.backgroundManage(request); break
        case 'list': data = { ...service.snapshot(), pendingMemories: service.officialNative(PERSONAL_PROFILE_PLUGIN) ? pendingMemories : 0, distribution: distribution.snapshot() }; break
        case 'catalogRefresh': await distribution.refresh(); break
        case 'installCancel': distribution.cancel(); break
        case 'installOfficial': await distribution.install(request.id); break
        case 'updateOfficial': await distribution.install(request.id, { digest: request.digest, version: request.version }); break
        case 'importPackage': {
          if (!service.snapshot().developmentMode) throw new PluginError('DEVELOPMENT_MODE_REQUIRED', 'Enable development mode to import a local package.')
          const selection = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'JanusX plugin', extensions: ['jxp'] }] })
          if (selection.canceled || !selection.filePaths[0]) { data = { imported: false }; break }
          const id = await service.installPackage(await readPluginImport(selection.filePaths[0]))
          data = { imported: true, id }
          break
        }
        case 'development': await service.setDevelopment(request.enabled); break
        case 'import': {
          if (!service.snapshot().developmentMode) throw new PluginError('DEVELOPMENT_MODE_REQUIRED', 'Enable development mode to import a local directory.')
          const selection = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
          if (selection.canceled || !selection.filePaths[0]) { data = { imported: false }; break }
          await service.import(selection.filePaths[0], request.kind)
          data = { imported: true }
          break
        }
        case 'enable': {
          const other = request.id === PERSONAL_PROFILE_PLUGIN && await alternateProfileSource(
            app.getPath('userData'), app.getPath('appData'), process.env.JANUSX_KNOWLEDGE_ROOT)
          let source: string | undefined
          if (other) {
            const zh = app.getLocale().startsWith('zh')
            const { response } = await dialog.showMessageBox(window, { type: 'question',
              message: zh ? '导入标准版 JanusX 的旧个人画像？' : 'Import personal memories from the standard JanusX profile?',
              detail: other, buttons: zh ? ['使用当前用户目录', '导入旧画像', '取消'] : ['Use this profile', 'Import old memories', 'Cancel'],
              defaultId: 0, cancelId: 2 })
            if (response === 2) break
            if (response === 1) source = other
          }
          await service.enable(request.id, request.projects, source)
          break
        }
        case 'disable': await service.disable(request.id); break
        case 'reload': await service.reload(request.id, true); break
        case 'rollback': await service.rollback(request.id); break
        case 'uninstall': await service.uninstall(request.id); break
        case 'deleteData': await service.deleteData(request.id); break
        case 'remoteFocus': remoteSessions.select(request.terminalId); break
        case 'context': await service.setContext(request.projectId, request.scopePath, request.locale, request.theme); break
        case 'mount': {
          const mount = await service.mount(request.id, request.view, request.projectId, request.scopePath, request.document, request.instanceKey)
          try { await runtime.create(request.id, mount); data = mount }
          catch (cause) { service.close(mount.instanceId); throw cause }
          break
        }
        case 'devtools': {
          const snapshot = service.snapshot()
          if (!snapshot.developmentMode) throw new PluginError('DEVELOPMENT_MODE_REQUIRED', 'Local development mode is off.')
          runtime.inspect(request.instanceId, request.binding); break
        }
        case 'freeze': data = await runtime.freeze(request.instanceId, request.binding); break
        case 'bounds': runtime.setBounds(request.instanceId, request.binding, request.bounds); break
        case 'close': service.close(request.instanceId, request.binding); break
        case 'active': service.active(request.instanceId, request.binding, request.active); break
        case 'call': data = await service.call(request.instanceId, request.binding, request.packet); break
        case 'documentEditResult': service.documentEditResult(request.instanceId, request.binding, request.editId, request.applied); break
        case 'documentDraftResult': service.documentDraftResult(request.instanceId, request.binding, request.editId, request.draft); break
        case 'configurationGet': data = await service.getConfiguration(request.id, request.projectId, request.scopePath); break
        case 'configurationUpdate': data = await service.updateConfiguration(request); break
        case 'islandAction': service.islandAction(request.pluginId, request.id, request.instanceId, request.command); break
      }
      return { ok: true, data }
    } catch (cause) {
      const distributionRequest = typeof input === 'object' && input !== null && 'type' in input
        && ['catalogRefresh', 'installOfficial', 'updateOfficial', 'importPackage', 'installCancel', 'rollback'].includes(String(input.type))
      const code = cause instanceof PluginError ? cause.code : distributionRequest && cause instanceof Error && /^[A-Z_]+$/.test(cause.message) ? cause.message : 'INTERNAL_ERROR'
      service.log(code)
      return { ok: false, code, message: code }
    }
  })
  return service
}
