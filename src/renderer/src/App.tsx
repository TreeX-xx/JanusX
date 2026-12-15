import { localExecutionPlatform } from '@/lib/execution-capabilities'
import { loadSessionPanel } from '@/lib/preload-session-history'
import { SessionListSkeleton } from '@/components/SessionHistoryState'
import { useWorktreeStore } from '@/stores/worktree'
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useConversationWallpaper } from '@/stores/conversation-wallpaper'
import { surfaceTransparency, useAppStore } from '@/stores/app'
import { useWorkspaceStore } from '@/stores/workspace'
import { useThemeStore } from '@/stores/theme'
import { useI18n } from '@/i18n/useI18n'
import { useRightToolStore } from '@/stores/right-tools'
import { invalidateEditorFileCache, useEditorStore } from '@/stores/editor'
import { Titlebar } from '@/components/Titlebar'
import { useSessionLauncherRequest, useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useSessionEntryMotion } from '@/hooks/useSessionEntryMotion'
import { AppSettingsModal } from '@/components/AppSettingsModal'
import { Sidebar } from '@/components/Sidebar'
import { COMPACT_SIDEBAR_WIDTH, useWorkspaceSidebar } from '@/hooks/useWorkspaceSidebar'
import { LocalCliSetup } from '@/components/LocalCliSetup'
import { BackgroundCliInstall } from '@/components/BackgroundCliInstall'
import appStyles from './App.module.css'
import type { ExternalCliToolId } from '../../shared/ipc/external-cli'
import { isExternalWorkspaceRuntime } from '../../shared/workspace-runtime'
import { WorkbenchErrorBoundary } from '@/components/WorkbenchErrorBoundary'
import { TerminalSelector } from '@/components/TerminalSelector'
import { Panel, RightDockLayoutProvider } from '@/components/Panel'
import { useWorkspaceDockLayout } from '@/hooks/useWorkspaceDockLayout'
import { connectEditorToolPane } from '@/lib/editor-tool-pane'
import { AgentNotificationHost } from '@/components/AgentNotificationHost'
import { useHasOpenSuperAgent } from '@/lib/superagent-plugin'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { SuperAgentWorkbenchProvider } from '@/components/janus/SuperAgentWorkersTool'
import { JanusChatProvider } from '@/components/janus/JanusChatProvider'
import { launchTerminalPreset, warmDefaultShellCache, warmTerminalCreatePath } from '@/lib/terminal-launch'
import dockStyles from '@/components/right-tools/RightDock.module.css'
import { useWorkspaceBootstrap } from '@/features/workspace/useWorkspaceBootstrap'
// Terminal event subscriptions live at app level, not inside TerminalArea:
// the area unmounts whenever the pane tree is null (empty workspace or after
// the last terminal closes), so a Continue/Resume-spawned terminal's
// `terminal:created` event would arrive with no subscriber and the workbench
// could never bootstrap its first terminal from a main-side launch.
import { useTerminalLifecycle } from '@/features/terminal/useTerminalLifecycle'
import { useTeamStore } from '@/stores/team'
import { TeamSetupGate } from '@/components/team/TeamSetupGate'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useDesignRequests } from '@/design/launcher'
import { findPaneContent, hasSelectedExtension, WORKSPACE_BLUEPRINT } from '@/lib/workspace-pane'
import { shouldRenderWorkspacePane } from '@/lib/workspace-front-surface'
import { OnboardingHost } from '@/components/onboarding/OnboardingHost'


const ProjectLauncher = lazy(() => import('@/components/ProjectLauncher'))
const SessionPanel = lazy(() => loadSessionPanel().then(m => ({ default: m.SessionPanel })))
const RecentSessionReader = lazy(() => import('@/components/RecentSessionReader').then(m => ({ default: m.RecentSessionReader })))
const TerminalArea = lazy(() => import('@/components/TerminalArea').then(m => ({ default: m.TerminalArea })))

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
  cancelIdleCallback?: (id: number) => void
}

export default function App() {
  useDesignRequests()
  const { t } = useI18n()
  const workspaceReady = useWorkspaceBootstrap()
  useTerminalLifecycle()
  // ToB M2：启动即恢复团队会话（refresh 静默续期），失败即 guest 由挡板接管。
  useEffect(() => { void useTeamStore.getState().bootstrap() }, [])
  const preloadOnIdle = useThemeStore(s => s.loaded && !s.preferences.memorySaver)
  useEffect(() => { void useThemeStore.getState().load() }, [])
  // P5: 细粒度 selector——App 是整树根组件，任意 store 字段变化都不应带动整树
  const sidebar = useWorkspaceSidebar()
  const [sessionActionsHost, setSessionActionsHost] = useState<HTMLDivElement | null>(null)
  const [installStatusHost, setInstallStatusHost] = useState<HTMLDivElement | null>(null)
  const wallpaper = useConversationWallpaper(s => s.url)
  useEffect(() => { void useConversationWallpaper.getState().load() }, [])
  const sidebarSlotRef = useRef<HTMLDivElement>(null)
  const transparency = useAppStore(s => surfaceTransparency(s.sidebarTransparency))
  const conversationTransparency = useAppStore(s => surfaceTransparency(s.conversationTransparency))
  useLayoutEffect(() => {
    const slot = sidebarSlotRef.current
    if (!slot || document.documentElement.dataset.sidebarMaterial !== 'native') return
    // The native frost ends at the sidebar, including during its width animation.
    const effects = matchMedia('(prefers-reduced-transparency: no-preference) and (forced-colors: none)')
    const setMaterial = window.electron.theme.setSidebarTransparency
    if (transparency === 0 || transparency === 100) {
      setMaterial?.(transparency, 0)
      return
    }
    let lastWidth = -1
    let lastScale = 0
    const sync = () => {
      const width = effects.matches ? slot.getBoundingClientRect().right : 0
      if (width === lastWidth && devicePixelRatio === lastScale) return
      lastWidth = width
      lastScale = devicePixelRatio
      setMaterial?.(effects.matches ? transparency : 0, width)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(slot)
    effects.addEventListener('change', sync)
    window.addEventListener('resize', sync)
    return () => {
      observer.disconnect()
      effects.removeEventListener('change', sync)
      window.removeEventListener('resize', sync)
    }
  }, [transparency])
  const workbenchRef = useSessionEntryMotion()
  const page = useWorkbenchNavigation(s => s.page)
  const settings = useWorkbenchNavigation(s => s.settings)
  const runConfig = useWorkbenchNavigation(s => s.runConfig)
  const sessionReader = useWorkbenchNavigation(s => s.sessionReader)
  const historyAll = useWorkbenchNavigation(s => s.historyAll)
  const detailOpen = !!(settings || runConfig || sessionReader)
  const panelCollapsed = useAppStore((s) => s.panelCollapsed)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId)
  const activeWorkspace = useWorkspaceStore(s => s.workspaces.find(item => item.id === s.activeWorkspaceId))
  const activeWorkspacePath = activeWorkspace?.path
  const worktreePath = useWorktreeStore(s => activeWorkspaceId ? s.activePaths[activeWorkspaceId] : undefined)
  const launcher = useSessionLauncherRequest(activeWorkspaceId)
  const hasWorkspacePane = useWorkspaceStore((s) => s.paneTree !== null)
  const hasRetainedWorkspacePane = useWorkspaceStore((s) =>
    Object.values(s.terminalSnapshots).some((snapshot) => snapshot.paneTree !== null)
  )
  const hasGlobalToolsPane = useGlobalToolsStore((s) => s.paneTree !== null)
  const showWorkspacePane = shouldRenderWorkspacePane(hasWorkspacePane || hasGlobalToolsPane || !!launcher?.compact
    || (hasRetainedWorkspacePane && (!!activeWorkspaceId || !!launcher)))
  const covered = detailOpen || page === 'history'
  useBrowserOcclusion(detailOpen || sidebar.floating)
  useBrowserOcclusion(!detailOpen && page === 'history', 'workspace')
  const mountWorkspacePane = showWorkspacePane || hasRetainedWorkspacePane
  const hasSuperAgent = useHasOpenSuperAgent()
  const terminalLauncher = useSuperAgentUIStore(state => state.terminalLauncher)
  const pinned = useRightToolStore(s => s.pinned)
  const inspectorWidth = useRightToolStore(s => s.inspectorWidth)
  const rightToolActiveId = useRightToolStore((s) => s.activeToolId)
  const hasFilePreview = useGlobalToolsStore(s => !!findPaneContent(s.paneTree, 'file-preview').paneId)
  const blueprintSelected = useGlobalToolsStore(s => hasSelectedExtension(s.paneTree, WORKSPACE_BLUEPRINT))
  const toolsCollapsed = useGlobalToolsStore(s => s.collapsed)
  const projectTree = useWorkspaceStore(s => s.paneTree)
  const [rightDockResizing, setRightDockResizing] = useState(false)
  const { gridRef: appGridRef, layout: rightDockLayout } = useWorkspaceDockLayout(sidebar.docked, sidebar.compact, {
    panelCollapsed: panelCollapsed || detailOpen, pinned, inspectorWidth,
    hasActiveTool: rightToolActiveId !== null,
    hasProject: !!launcher || activeWorkspaceId !== null || projectTree !== null, projectTree,
    reserveTools: hasGlobalToolsPane && !toolsCollapsed && (hasFilePreview || ((hasSuperAgent || blueprintSelected) && (!!launcher || projectTree !== null || terminalLauncher))),
  })
  useLayoutEffect(connectEditorToolPane, [])

  // Note: .agents/notes/workbench/files/unified-file-window.md
  useEffect(() => {
    const unsubscribe = window.electron.window.onEditorEmbedded(async payload => {
    try {
      await useEditorStore.getState().acceptDelivery(payload)
      if (payload.requestId) window.electron.window.editorReceived(payload.requestId, true)
    } catch {
      if (payload.requestId) window.electron.window.editorReceived(payload.requestId, false)
    }
    })
    window.electron.window.editorHostReady()
    return unsubscribe
  }, [])
  useEffect(() => window.electron.fileTree.onChanged(payload => {
    invalidateEditorFileCache(payload.workspacePath)
    void useEditorStore.getState().reloadOpenFiles(payload.workspacePath, payload.changedFilePath ?? null)
  }), [])
  useEffect(() => {
    useEditorStore.getState().switchScope(worktreePath ?? activeWorkspacePath ?? null)
  }, [activeWorkspaceId, activeWorkspacePath, worktreePath])

  useEffect(() => {
    if (!preloadOnIdle) return
    const idleWindow = window as IdleWindow
    const runWarmup = () => {
      if (useThemeStore.getState().preferences.memorySaver) return
      warmDefaultShellCache()
      warmTerminalCreatePath()
      void loadSessionPanel().catch(() => {})
    }

    if (idleWindow.requestIdleCallback) {
      const id = idleWindow.requestIdleCallback(runWarmup, { timeout: 2500 })
      return () => idleWindow.cancelIdleCallback?.(id)
    }

    const id = window.setTimeout(runWarmup, 1200)
    return () => window.clearTimeout(id)
  }, [preloadOnIdle])

  const loading = <div role="status">{t('common:status.loading')}</div>
  const openInstalledCli = async (preset: ExternalCliToolId) => {
    if (!activeWorkspace || isExternalWorkspaceRuntime(activeWorkspace.runtime)) return false
    const navigation = useWorkbenchNavigation.getState()
    const result = await launchTerminalPreset({
      preset, workspaceId: activeWorkspace.id, workspacePath: activeWorkspace.path, cwd: worktreePath,
    })
    if (result?.ok && useWorkbenchNavigation.getState() === navigation
      && useWorkspaceStore.getState().activeWorkspaceId === activeWorkspace.id) {
      navigation.navigate('workspace', result.terminalId)
    }
    return result?.ok ?? false
  }

  const reader = sessionReader && (
    <Suspense fallback={<SessionListSkeleton />}>
      <RecentSessionReader key={JSON.stringify([sessionReader.session.id, sessionReader.lastTurnOnly])} destination={sessionReader} />
    </Suspense>
  )

  return (
    <JanusChatProvider>
    <div
      ref={workbenchRef}
      className={`workbench-shell h-screen ${dockStyles.workbenchGrid} ${appStyles.shell}`}
      data-platform={localExecutionPlatform() ?? undefined}
      data-resizing={rightDockResizing}
      data-sidebar-glass={transparency > 0 || undefined}
      data-conversation-wallpaper={wallpaper ? true : undefined}
      data-conversation-glass={conversationTransparency > 0 || undefined}
      data-sidebar-folded={sidebar.collapsed || undefined}
      data-sidebar-narrow={sidebar.narrow || undefined}
      style={{
        gridTemplateColumns: `auto minmax(0, 1fr) ${rightDockLayout.dockWidth}px`,
        '--workbench-compact-width': COMPACT_SIDEBAR_WIDTH + 'px',
        '--conversation-image': wallpaper ? `url("${wallpaper}")` : undefined,
        '--sidebar-transparency': transparency + '%',
        '--conversation-transparency': conversationTransparency + '%',
        background: 'var(--window-canvas, var(--bg-app))',
        color: 'var(--text)',
      } as React.CSSProperties}
    >
      <Titlebar sidebar={sidebar} onSessionActionsHostChange={setSessionActionsHost} />
      <SuperAgentWorkbenchProvider>
      <div
        ref={appGridRef}
        className={`workbench-grid relative min-w-0 min-h-0 grid overflow-clip ${appStyles.workbench}`}
      >
        <div ref={sidebarSlotRef} className="workbench-sidebar-slot"><Sidebar layout={sidebar} /></div>

        {/* perspective 保留给 pane 拖拽预览的 fixed 包含块语义。 */}
        <main data-launcher-boundary="" data-workbench-covered={covered} aria-hidden={covered || undefined} {...(covered ? { inert: '' } : {})} className="min-w-0 min-h-0 overflow-hidden relative flex" style={{ perspective: 1500, background: 'var(--workspace-layer, var(--bg-deep))' }}>
          <div className="flex-1 min-w-0 min-h-0 relative">
            {!showWorkspacePane && <TerminalSelector key={activeWorkspaceId} />}
            {mountWorkspacePane && (
              <div
                className="absolute inset-0"
                style={{
                  display: showWorkspacePane ? 'block' : 'none',
                }}
                {...(!showWorkspacePane ? { inert: '' } : {})}
                aria-hidden={!showWorkspacePane}
              >
                <WorkbenchErrorBoundary>
                  <Suspense fallback={loading}>
                    <TerminalArea auxiliaryControls visible={showWorkspacePane && !covered}
                      workbench={{
                        sessionActionsHost: sidebar.docked ? sessionActionsHost : null,
                        onInstallStatusHostChange: setInstallStatusHost,
                      }} />
                  </Suspense>
                </WorkbenchErrorBoundary>
              </div>
            )}
          </div>
        </main>

        <RightDockLayoutProvider
          effectiveCollapsed={rightDockLayout.effectiveCollapsed}
          effectiveMaxWidth={rightDockLayout.effectiveMaxWidth}
          forcedCollapsed={rightDockLayout.responsiveAutoCollapsed}
          onResizingChange={setRightDockResizing}
        >
          <div className="workbench-dock-slot" data-workbench-covered={detailOpen} aria-hidden={detailOpen || undefined} {...(detailOpen ? { inert: '' } : {})}>
            <Panel visible={!detailOpen} />
          </div>
        </RightDockLayoutProvider>
        {page === 'history' ? (
          <section className="workbench-page workbench-history" aria-label={t('common:navigation.history')} hidden={!!(settings || runConfig)}>
            <div className="history-layout" data-reading={!!sessionReader || undefined}>
              <div className="history-list">
                <Suspense fallback={<SessionListSkeleton />}>
                  <SessionPanel key={historyAll ? 'all' : 'workspace'} initialScope={historyAll ? 'all' : 'workspace'}
                    active={!settings && !runConfig} onOpenTerminal={terminalId => useWorkbenchNavigation.getState().navigate('workspace', terminalId)} />
                </Suspense>
              </div>
              {reader}
            </div>
          </section>
        ) : reader && <div className="workbench-page">{reader}</div>}
        {runConfig && <div className="workbench-page workbench-run-config">
          <Suspense fallback={loading}>
            <ProjectLauncher key={JSON.stringify([runConfig.workspaceId, runConfig.projectPath])} {...runConfig} />
          </Suspense>
        </div>}
        {settings && <div className="workbench-page workbench-settings">
          <AppSettingsModal isOpen navigationRequest={settings} initialTab={settings.tab}
            initialIntegrationWorkspaceId={settings.integrationWorkspaceId} pluginConfiguration={settings.pluginConfiguration}
            pluginAuthorization={settings.pluginAuthorization} onClose={useWorkbenchNavigation.getState().closeSettings} />
        </div>}
        <BackgroundCliInstall host={installStatusHost} onOpenTerminal={activeWorkspace && !isExternalWorkspaceRuntime(activeWorkspace.runtime) ? openInstalledCli : undefined} />
      </div>
      </SuperAgentWorkbenchProvider>
      <AgentNotificationHost />
      <LocalCliSetup />
      {/* ToB M2：未登录/无组织时全屏挡板 */}
      <TeamSetupGate />
      <OnboardingHost workspaceReady={workspaceReady} />
    </div>
    </JanusChatProvider>
  )
}
