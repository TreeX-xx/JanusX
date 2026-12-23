import { registerElementPickerHandlers } from './element-picker-handlers'
import { registerKnowledgeHandlers } from './knowledge-handlers'
import type { BrowserWindow } from 'electron'
import { registerAutomationHandlers } from '../automations/host'
import type { OfficeArtifactIndex } from '../office/office-artifact-index'
import type { OfficeWatchPool } from '../office/office-watch-pool'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { createProductionOfficeOperations } from '../office/office-handler-operations'
import type { BrowserSurfaceManager } from '../browser/surface-manager'
import { registerAgentHandlers } from './janus-runner-handlers'
import { registerBrowserHandlers } from './browser-handlers'
import { resetComputer } from '../computer/control'
import { initializeBrowserControl, stopBrowserControl } from '../browser/control-service'
import { registerPluginHandlers } from './plugin-handlers'
import { configureWorkflowMcp } from '../plugins/session-mcp'
import { configureBlueprintViews } from '../plugins/workflow-chat'
import { stablePluginMcp } from '../plugins/stable-mcp'
import { registerCheckpointHandlers } from './checkpoint-handlers'
import { registerSessionHandlers } from './session-handlers'
import { disposeWorktreeWatchers, registerWorktreeHandlers } from './worktree-handlers'
import { registerHostedHandlers } from './hosted-handlers'
import { registerFileHandlers } from './file-handlers'
import { registerGitHandlers } from './git-handlers'
import { disposeWorkspaceWatchers, registerWorkspaceHandlers } from './handlers'
import { registerJanusHandlers } from './janus-handlers'
import { registerHarnessHandlers } from './harness-handlers'
import { registerBlueprintReviewHandlers } from './blueprint-review-handlers'
import { registerJanusChatHandlers } from './janus-chat-handlers'
import { registerSuperAgentHandlers } from './superagent-handlers'
import { registerMemoHandlers } from './memo-handlers'
import { registerRoundtableHandlers } from './roundtable-handlers'
import { registerLanguageHandlers } from './language-handlers'
import { registerAppearanceHandlers } from '../windows/appearance'
import { registerLlmHandlers } from './llm-handlers'
import { registerOfficeHandlers } from './office-handlers'
import { registerProjectHandlers } from './project-handlers'
import { registerRuntimeTelemetryHandlers } from './runtime-telemetry-handlers'
import { registerSettingsHandlers } from './settings-handlers'
import { registerLocalIntegrationHandlers } from './local-integrations-handlers'
import { initializeBrowserTerminalClients } from '../browser/terminal-service'
import { registerSubAgentRunHandlers } from './subagent-run-handlers'
import { registerTeamHandlers } from './team-handlers'
import { registerUpdaterHandlers } from './updater-handlers'
import { registerPeerHandlers, registerRemoteHandlers } from './remote-handlers'
import { handleTerminalHostWindowClosed, registerTerminalHandlers } from './terminal-handlers'
import { appShutdown } from '../shutdown/AppShutdown'
import { terminalManager } from '../terminal/manager'
import { subAgentRunRegistry } from '../janus-runner/subagent-run-registry'
import { ipcMain } from 'electron'
import { registerAgentRuntimeHandlers } from './agent-runtime-handlers'
import { registerExternalCliHandlers } from './external-cli-handlers'
import { registerWorkspaceRuntimeHandlers } from './workspace-runtime-handlers'
import { registerDesignHandlers, stopDesignPreviews } from './design-handlers'
import { registerWorkspaceStorageHandlers, syncWorkspaceStorageRecords } from './workspace-storage-handlers'
export interface RegisterApplicationIpcOptions {
  mainWindow: BrowserWindow
  getAllowedWindows: () => BrowserWindow[]
  resolveWorkspaceRoot: ResolveWorkspaceRoot
  officeWatchPool: OfficeWatchPool
  officeArtifactIndex: OfficeArtifactIndex
  browserSurfaces: BrowserSurfaceManager
}

/** 幂等守卫：重复调用不再触发 "Attempted to register a second handler"。 */
let applicationIpcRegistered = false
let pluginService: ReturnType<typeof registerPluginHandlers> | undefined

/**
 * 当前主窗口。handler 通过 getter 读取，而非按值捕获——
 * macOS activate / second-instance 重建窗口后，旧闭包不再持有已销毁窗口，
 * 新窗口也能继续收到 terminal/janus-agent/checkpoint 事件（audit M1）。
 */
let currentMainWindow: BrowserWindow | null = null

function getCurrentMainWindow(): BrowserWindow | null {
  return currentMainWindow && !currentMainWindow.isDestroyed() ? currentMainWindow : null
}

export function registerApplicationIpc(options: RegisterApplicationIpcOptions): void {
  const { mainWindow, officeWatchPool, officeArtifactIndex } = options
  initializeBrowserControl(options.browserSurfaces)

  // 每次窗口重建都重绑窗口级引用与生命周期监听；幂等守卫只拦 handler 注册。
  currentMainWindow = mainWindow
  subAgentRunRegistry.setMainWindow(mainWindow)
  mainWindow.on('closed', () => {
    resetComputer()
    void stopBrowserControl()
    pluginService?.closeAll()
    if (currentMainWindow === mainWindow) currentMainWindow = null
    subAgentRunRegistry.setMainWindow(null)
    // Also disposed from AppShutdown; function is idempotent.
    disposeWorkspaceWatchers()
    disposeWorktreeWatchers()
    handleTerminalHostWindowClosed()
  })

  registerAgentRuntimeHandlers(getCurrentMainWindow, ipcMain, options.resolveWorkspaceRoot, () => pluginService)
  mainWindow.webContents.on('render-process-gone', stopDesignPreviews)
  mainWindow.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) stopDesignPreviews()
  })
  mainWindow.once('closed', stopDesignPreviews)
  if (applicationIpcRegistered) {
    mainWindow.webContents.on('did-start-navigation', (_event, _url, _inPlace, mainFrame) => { if (mainFrame) pluginService?.closeAll() })
    mainWindow.webContents.on('render-process-gone', () => pluginService?.closeAll())
    return
  }
  applicationIpcRegistered = true
  registerWorkspaceStorageHandlers(options.getAllowedWindows)

  registerWorkspaceHandlers(getCurrentMainWindow, {
    storageChanged: syncWorkspaceStorageRecords,
    getAllowedWindows: options.getAllowedWindows,
    beforeWorkspaceDelete: async (workspaceId) => {
      // 删除工作区前先回收其全部终端，避免 pty 子进程变孤儿；onExit 负责状态清理。
      terminalManager.killByWorkspace(workspaceId)
      const { getProjectRunner } = await import('../project/runner/service')
      const runner = getProjectRunner()
      for (const [id, task] of runner.getAllRunning()) if (task.workspaceId === workspaceId) await runner.stop(id)
      await officeWatchPool.stopUnderRoot(workspaceId)
      officeArtifactIndex.dispose(workspaceId)
    },
  })
  registerWorkspaceRuntimeHandlers(options.getAllowedWindows)
  registerTerminalHandlers(getCurrentMainWindow, options.resolveWorkspaceRoot)
  registerBrowserHandlers(getCurrentMainWindow, options.browserSurfaces)
  registerElementPickerHandlers(getCurrentMainWindow, options.getAllowedWindows, options.browserSurfaces)
  pluginService = registerPluginHandlers(getCurrentMainWindow, options.resolveWorkspaceRoot, (method, value) => superAgent.pluginCall(method, value), choose => superAgent.prepareRemoval(choose))
  configureBlueprintViews((id, root, extended) => pluginService?.blueprintViews(id, root, extended))
  configureWorkflowMcp(async workspaceId => {
    const command = await pluginService?.projectMcpCommand('official.weave', workspaceId)
    return command && await options.resolveWorkspaceRoot(workspaceId) ? stablePluginMcp('official.weave', command) : undefined
  })
  registerDesignHandlers(getCurrentMainWindow, options.resolveWorkspaceRoot, pluginService)
  initializeBrowserTerminalClients(registerLocalIntegrationHandlers(options.getAllowedWindows, options.resolveWorkspaceRoot, () => pluginService))
  registerGitHandlers()
  registerAgentHandlers(getCurrentMainWindow)
  registerAutomationHandlers(getCurrentMainWindow, options.resolveWorkspaceRoot)
  registerCheckpointHandlers()
  registerSessionHandlers(getCurrentMainWindow)
  registerWorktreeHandlers(getCurrentMainWindow)
  registerHostedHandlers()
  registerFileHandlers()
  registerProjectHandlers()
  registerLlmHandlers()
  registerExternalCliHandlers({ getAllowedWindows: options.getAllowedWindows })
  registerJanusHandlers()
  registerHarnessHandlers(getCurrentMainWindow)
  registerBlueprintReviewHandlers()
  registerJanusChatHandlers()
  const superAgent = registerSuperAgentHandlers({ ...options,
    weaveEnabled: () => !!pluginService?.snapshot().plugins.some(plugin => plugin.manifest.id === 'official.weave' && plugin.enabled),
    activation: workspaceId => pluginService?.officialNative('official.superagent', workspaceId),
    getOccupiedPaths: () => terminalManager.listInstances().map(instance => instance.config.cwd),
  })
  appShutdown.configure({ flushSuperAgentRecords: () => superAgent.close() })
  registerMemoHandlers()
  registerRoundtableHandlers(getCurrentMainWindow, pluginService)
  registerRuntimeTelemetryHandlers()
  registerKnowledgeHandlers()
  registerSettingsHandlers(options.getAllowedWindows)
  registerAppearanceHandlers()
  registerLanguageHandlers()
  registerSubAgentRunHandlers()
  registerTeamHandlers()
  registerUpdaterHandlers()
  registerRemoteHandlers()
  registerPeerHandlers()
  registerOfficeHandlers({
    getAllowedWindows: options.getAllowedWindows,
    resolveWorkspaceRoot: options.resolveWorkspaceRoot,
    operations: createProductionOfficeOperations({ artifactIndex: officeArtifactIndex, watchPool: officeWatchPool }),
  })
}
