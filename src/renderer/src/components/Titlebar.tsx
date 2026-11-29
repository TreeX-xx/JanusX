import type { WorkspaceSidebarLayout } from '@/hooks/useWorkspaceSidebar'
import { useShallow } from 'zustand/react/shallow'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { providerLabel } from '@/lib/terminal-labels'
import { WorkspaceSidebarToggle } from './WorkspaceSidebarToggle'
import { WindowControls } from './WindowControls'
import { WorkspaceMigrationNotice, focusWorkspaceStorageSettings } from './WorkspaceStoragePanel'
import type { IslandControllerAction } from '@/components/janus/islandController'
import { useState, useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useRightToolStore } from '@/stores/right-tools'
import { useWorkspaceStore } from '@/stores/workspace'
import { WORKSPACE_BLUEPRINT } from '@/extensions/workspace-blueprint'
import { useAppStore } from '@/stores/app'
import { JanusIsland } from '@/components/janus'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { ArrowLeft, PanelRight, Search } from 'lucide-react'
import { PersonalMemoryWorkbench } from '@/components/knowledge'
import { UpdaterBadge } from '@/components/UpdaterBadge'
import { PromptDialog } from '@/components/common/PromptDialog'
import { WorkbenchSwitcher } from '@/components/WorkbenchSwitcher'
import { PluginWorkbenchHost } from '@/extensions/PluginWorkbenchHost'
import { PluginWorkspaceHandoffHost } from '@/extensions/PluginWorkspaceHandoffHost'
import { TitlebarToolSeparator } from '@/components/TitlebarToolGroup'
import { useJanusChatController } from '@/components/janus/JanusChatProvider'
import { useGlobalRunning } from '@/components/janus/useGlobalRunning'
import { JanusRunOrbs } from '@/components/janus/JanusRunOrbs'
import { TitlebarRunButton } from './TitlebarRunButton'
import { KNOWLEDGE_PEEK_TIMEOUT_MS } from '@/components/janus/islandKnowledgePeek'
import { useIslandStore } from '@/stores/island'
import { useExperimentalStore } from '@/stores/experimental'
import { useTeamStore } from '@/stores/team'
import { useWorkflowXDetection } from './janus/useWorkflowXDetection'
import { useI18n } from '@/i18n/useI18n'
import { PLUGIN_CONFIGURATION_EVENT, PLUGIN_MANAGEMENT_EVENT, PLUGIN_SETTINGS_EVENT, type PluginAuthorizationTarget, type PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'
import { extensionRegistry, isExtensionViewId } from '@/extensions/registry'
import { LOCAL_INTEGRATIONS_EVENT } from './local-integrations-navigation'
import { SUPERAGENT_SETTINGS_EVENT, SUPERAGENT_SETTINGS_TAB } from './worker-settings-navigation'

/* ════════════════════════════════════════════════════════════
   Titlebar �?标题栏（简化版�?
   灵动岛逻辑已提取至 janus/ 模块
   新增：LLM 配置隐藏触发器（参考神性设计原型）
   ════════════════════════════════════════════════════════════ */

export function Titlebar({ sidebar, onSessionActionsHostChange }: {
  sidebar: WorkspaceSidebarLayout
  onSessionActionsHostChange?: (host: HTMLDivElement | null) => void
}) {
  const { t } = useI18n('common')
  useGlobalRunning()
  useWorkflowXDetection()
  const islandStage = useIslandStore((state) => state.stage)
  const knowledgePeek = useIslandStore((state) => state.knowledge)
  // Stable wrapper: the store dispatch is created once, and a useCallback keeps
  // the effect/callback dependency arrays honest.
  const dispatchIsland = useCallback((action: IslandControllerAction) => useIslandStore.getState().dispatch(action), [])
  const page = useWorkbenchNavigation(s => s.page)
  const detailOpen = useWorkbenchNavigation(s => !!(s.settings || s.sessionReader))
  const { openSettings, closeSettings, closeSessionReader, navigate } = useWorkbenchNavigation.getState()
  const dockCollapsed = useAppStore(s => s.panelCollapsed)
  const activeTool = useRightToolStore(s => s.activeToolId)
  const [terminalPreset, customName] = useWorkspaceStore(useShallow(s => {
    const terminal = s.terminals.find(term => term.id === s.activeTerminalId)
    return [terminal?.preset, terminal?.name] as const
  }))
  const terminalType = terminalPreset && providerLabel(terminalPreset, t)
  const terminalName = customName || terminalType
  useEffect(() => {
    const openModels = () => openSettings({ tab: 'llm' })
    const openWorkers = () => openSettings({ tab: SUPERAGENT_SETTINGS_TAB })
    const openIntegrations = (event: Event) => {
      const id: unknown = (event as CustomEvent).detail
      if (typeof id === 'string' && useWorkspaceStore.getState().workspaces.some(ws => ws.id === id)) {
        openSettings({ tab: 'integrations', integrationWorkspaceId: id })
      }
    }
    const openConfiguration = (event: Event) => openSettings({ tab: 'plugins', pluginConfiguration: (event as CustomEvent<PluginConfigurationTarget>).detail })
    const openPluginPage = (event: Event) => {
      const id: unknown = (event as CustomEvent).detail
      if (typeof id === 'string' && isExtensionViewId(id) && extensionRegistry.getView(id)?.location === 'settings') openSettings({ tab: id })
    }
    const openPlugins = (event: Event) => {
      const target = (event as CustomEvent<PluginAuthorizationTarget | undefined>).detail
      openSettings({ tab: 'plugins', pluginAuthorization: target && typeof target.pluginId === 'string' && typeof target.projectId === 'string' ? target : undefined })
    }
    const shortcuts = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
      if (document.querySelector('[aria-modal="true"]')) return
      if (event.key === ',') { event.preventDefault(); openSettings() }
      if (event.key.toLowerCase() === 'n') { event.preventDefault(); navigate('compose') }
    }
    const events: Array<[string, EventListener]> = [
      ['janusx:open-llm-settings', openModels], [SUPERAGENT_SETTINGS_EVENT, openWorkers],
      [LOCAL_INTEGRATIONS_EVENT, openIntegrations], [PLUGIN_CONFIGURATION_EVENT, openConfiguration],
      [PLUGIN_SETTINGS_EVENT, openPluginPage], [PLUGIN_MANAGEMENT_EVENT, openPlugins], ['janusx:open-knowledge-settings', openPlugins],
    ]
    events.forEach(([name, handler]) => window.addEventListener(name, handler))
    window.addEventListener('keydown', shortcuts)
    return () => {
      events.forEach(([name, handler]) => window.removeEventListener(name, handler))
      window.removeEventListener('keydown', shortcuts)
    }
  }, [navigate, openSettings])
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)
  // 侧栏团队区请求打开设置 team 页（计数器变化即打开）。
  // 创新开关关闭时忽略请求：入口已隐藏，不应再弹出 team 页。
  const teamSettingsRequest = useTeamStore((s) => s.settingsRequest)
  const teamCollabEnabled = useExperimentalStore((s) => s.teamCollab)
  const lastTeamSettingsRequest = useRef(teamSettingsRequest)
  useEffect(() => {
    if (teamSettingsRequest !== lastTeamSettingsRequest.current) {
      lastTeamSettingsRequest.current = teamSettingsRequest
      if (!teamCollabEnabled) return
      openSettings({ tab: 'team' })
    }
  }, [teamSettingsRequest, teamCollabEnabled, openSettings])

  const conversationController = useJanusChatController()
  const {
    messages,
    pendingContent,
    isStreaming,
    error,
    modelOptions,
    activeModel,
    modelNotice,
    latestRecallTrace,
    toolTraces,
    resourceController,
    send: handleChatSend,
    rewrite: handleChatRewrite,
    stop: handleChatStop,
    retry: handleChatRetry,
    clear: handleChatClear,
    selectModel: handleChatSelectModel,
  } = conversationController

  const activeWorkbench = useAppStore((s) => s.activeWorkbench)
  const setActiveWorkbench = useAppStore((s) => s.setActiveWorkbench)
  const knowledgeEnabled = useExperimentalStore((s) => s.persona)
  const loadExperimental = useExperimentalStore((s) => s.load)

  useEffect(() => {
    void loadExperimental()
  }, [loadExperimental])
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId)
  const activeTerminalId = useWorkspaceStore((s) => s.activeTerminalId)
  const previousActiveWorkspaceId = useRef(activeWorkspaceId)
  // Note: old blueprint shortcuts lead to installation; downloaded plugins own their UI.
  useEffect(() => {
    if (activeWorkbench !== 'blueprint') return
    setActiveWorkbench(null)
    openSettings({ tab: 'plugins' })
  }, [activeWorkbench, setActiveWorkbench, openSettings])

  useEffect(() => {
    dispatchIsland({ type: 'trace', trace: latestRecallTrace })
  }, [dispatchIsland, latestRecallTrace])

  useEffect(() => {
    if (previousActiveWorkspaceId.current === activeWorkspaceId) return
    previousActiveWorkspaceId.current = activeWorkspaceId
    dispatchIsland({ type: 'invalidate' })

  }, [dispatchIsland, activeWorkspaceId])

  useEffect(() => {
    if (islandStage !== 'peek' || knowledgePeek.presentation === 'hidden') return
    const version = knowledgePeek.version
    const timer = window.setTimeout(() => {
      dispatchIsland({ type: 'timeout', version })
    }, KNOWLEDGE_PEEK_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [dispatchIsland, islandStage, knowledgePeek.presentation, knowledgePeek.version])

  // Note: product discovery and jumps retired — .agents/notes/workbench/unified-file-window.md
  const handleIslandSingleActivate = useCallback(() => dispatchIsland({ type: 'single-activate' }), [dispatchIsland])
  const handleIslandDoubleActivate = useCallback(() => dispatchIsland({ type: 'double-activate' }), [dispatchIsland])
  const handleIslandDismiss = useCallback((reason?: 'outside') => {
    dispatchIsland({ type: reason === 'outside' ? 'outside-dismiss' : 'dismiss' })
  }, [dispatchIsland])

  const handleChatClearAndInvalidatePeek = useCallback(() => {
    handleChatClear()
    dispatchIsland({ type: 'invalidate' })
  }, [dispatchIsland, handleChatClear])

  const previousActiveTerminalId = useRef(activeTerminalId)
  useEffect(() => {
    if (previousActiveTerminalId.current !== activeTerminalId) {
      previousActiveTerminalId.current = activeTerminalId
      dispatchIsland({ type: 'terminal-changed' })
    }
  }, [dispatchIsland, activeTerminalId])


  const handleCloseClick = useCallback(() => {
    setCloseConfirmOpen(true)
  }, [])

  const handleCloseConfirm = useCallback(() => {
    setCloseConfirmOpen(false)
    void window.electron.window.close()
  }, [])

  const handleCloseCancel = useCallback(() => {
    setCloseConfirmOpen(false)
  }, [])

  return (
    <div
      className="workbench-titlebar select-none"
      data-collapsed={!sidebar.docked}
      data-floating={sidebar.floating || undefined}
    >
      <WindowControls onClose={handleCloseClick} />
      <div className="workbench-titlebar-side">
        <button type="button" className="workbench-title-action workbench-sidebar-search"
          aria-hidden={!sidebar.visible} disabled={!sidebar.visible}
          onPointerEnter={sidebar.panelProps.onPointerEnter} onPointerLeave={sidebar.panelProps.onPointerLeave}
          onPointerDownCapture={sidebar.panelProps.onPointerDownCapture}
          aria-label={t('common:navigation.search')} title={t('common:navigation.search')} onClick={() => {
          navigate('history')
          sidebar.closeOverlay()
          requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.workbench-history input')?.focus())
        }}><Search /></button>
        <WorkspaceSidebarToggle layout={sidebar} />
      </div>
      <div className="workbench-location">
        {detailOpen ? <button type="button" aria-label={t('common:navigation.back')} title={t('common:navigation.back')} className="workbench-title-action" onClick={() => useWorkbenchNavigation.getState().sessionReader ? closeSessionReader() : closeSettings()}><ArrowLeft /></button>
          : page === 'workspace' && activeWorkbench !== WORKSPACE_BLUEPRINT && terminalPreset && <>
            <span data-session-name="" title={terminalName}>
              <TerminalPresetIcon preset={terminalPreset} alt={terminalType !== terminalName ? terminalType : undefined} />
              <span>{terminalName}</span>
            </span>
            {sidebar.docked && <div ref={onSessionActionsHostChange} className="titlebar-no-drag shrink-0" />}
          </>}
      </div>
      <UpdaterBadge onOpenSettings={() => openSettings({ tab: 'about' })} />
      <WorkspaceMigrationNotice onOpen={() => { focusWorkspaceStorageSettings(); openSettings({ tab: 'storage' }) }} />

      {createPortal(
        <PromptDialog
          open={closeConfirmOpen}
          confirmOnly
          tone="danger"
          title={t('common:titlebar.closeConfirmTitle')}
          description={t('common:titlebar.closeConfirmDesc')}
          confirmText={t('common:titlebar.closeConfirmExit')}
          cancelText={t('common:action.cancel')}
          onConfirm={handleCloseConfirm}
          onCancel={handleCloseCancel}
        />,
        document.body,
      )}

      {/*-- 右侧两组：全局工具（浏览器/Markdown）与工作台（蓝图/知识库），
           组间 12px 并由短竖分隔线隔开；无可见工作台时分隔线自动收起。
           学习入口归属设置与空工作区，见 .agents/notes/workbench/first-run-learning.md --*/}
      <div className="workbench-titlebar-tools titlebar-no-drag" hidden={detailOpen || activeWorkbench === WORKSPACE_BLUEPRINT}>
        <TitlebarRunButton />
        <button type="button" className="workbench-title-action workbench-dock-trigger" aria-label={t('common:navigation.dock')} title={t('common:navigation.dock')}
          aria-pressed={!dockCollapsed && activeTool !== null} onClick={() => {
            navigate('workspace')
            if (activeTool || !activeWorkspaceId) useAppStore.getState().togglePanel()
            else useRightToolStore.getState().openTool('files')
          }}><PanelRight /></button>
        <TitlebarToolSeparator />
        <WorkbenchSwitcher />
      </div>

      <PersonalMemoryWorkbench
        isOpen={knowledgeEnabled && activeWorkbench === 'knowledge'}
        onClose={() => setActiveWorkbench(null)}
      />
      <PluginWorkbenchHost />
      <PluginWorkspaceHandoffHost />

      {/* 灵动岛 + 运行球簇 */}
      <div
        className="titlebar-no-drag janus-island-cluster"
        style={{ zIndex: 2000 }}
      >
        <JanusIsland
          stage={islandStage}
          onSingleActivate={handleIslandSingleActivate}
          onDoubleActivate={handleIslandDoubleActivate}
          onDismiss={handleIslandDismiss}
          messages={messages}
          pendingContent={pendingContent}
          isStreaming={isStreaming}
          error={error}
          modelOptions={modelOptions}
          activeModel={activeModel}
          modelNotice={modelNotice}
          onChatSelectModel={handleChatSelectModel}
          onChatSend={handleChatSend}
          onChatRewrite={handleChatRewrite}
          onChatStop={handleChatStop}
          onChatRetry={handleChatRetry}
          onChatClear={handleChatClearAndInvalidatePeek}
          conversationController={conversationController}
          resourceController={resourceController}
          toolTraces={toolTraces}
          knowledgeTrace={knowledgePeek.trace}
          knowledgePeekActive={knowledgePeek.presentation !== 'hidden'}
          knowledgePeekEmpty={knowledgePeek.presentation === 'empty'}
        />
        <JanusRunOrbs />
      </div>

    </div>
  )
}
