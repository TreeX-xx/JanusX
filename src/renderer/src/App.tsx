import { useWorktreeStore } from '@/stores/worktree'
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useConversationWallpaper } from '@/stores/conversation-wallpaper'
import { surfaceTransparency, useAppStore } from '@/stores/app'
import { useWorkspaceStore } from '@/stores/workspace'
import { useI18n } from '@/i18n/useI18n'
import { useRightToolStore } from '@/stores/right-tools'
import { invalidateEditorFileCache, useEditorStore } from '@/stores/editor'
import { WORKSPACE_BLUEPRINT } from '@/extensions/workspace-blueprint'
import { Titlebar } from '@/components/Titlebar'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useSessionEntryMotion } from '@/hooks/useSessionEntryMotion'
import { Sidebar } from '@/components/Sidebar'
import { COMPACT_SIDEBAR_WIDTH, useWorkspaceSidebar } from '@/hooks/useWorkspaceSidebar'
import { LocalCliSetup } from '@/components/LocalCliSetup'
import { BackgroundCliInstall } from '@/components/BackgroundCliInstall'
import appStyles from './App.module.css'
import type { ExternalCliToolId } from '../../shared/ipc/external-cli'
import { isExternalWorkspaceRuntime } from '../../shared/workspace-runtime'
import { WorkbenchErrorBoundary } from '@/components/WorkbenchErrorBoundary'
import { TerminalSelector } from '@/components/TerminalSelector'
import launcherStyles from '@/components/TerminalSelector.module.css'
import { Panel, RightDockLayoutProvider } from '@/components/Panel'
import { getAuxiliaryWorkspaceLayout, EDITOR_MIN_WIDTH } from '@/lib/auxiliary-layout'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { FileEditor } from '@/components/FileEditor'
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
import { DesignPanelHost, useDesignLauncher } from '@/design/launcher'
import { shouldRenderWorkspacePane } from '@/lib/workspace-front-surface'
import { OnboardingHost } from '@/components/onboarding/OnboardingHost'


const ProjectLauncher = lazy(() => import('@/components/ProjectLauncher'))
const AppSettingsModal = lazy(() => import('@/components/AppSettingsModal').then(m => ({ default: m.AppSettingsModal })))
const SessionPanel = lazy(() => import('@/components/SessionPanel').then(m => ({ default: m.SessionPanel })))
const RecentSessionReader = lazy(() => import('@/components/RecentSessionReader').then(m => ({ default: m.RecentSessionReader })))
const TerminalArea = lazy(() => import('@/components/TerminalArea').then(m => ({ default: m.TerminalArea })))

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
  cancelIdleCallback?: (id: number) => void
}

const EMBEDDED_EDITOR_MIN_WIDTH = EDITOR_MIN_WIDTH

function clampEmbeddedEditorWidth(width: number, maxWidth: number): number {
  return Math.max(EMBEDDED_EDITOR_MIN_WIDTH, Math.min(maxWidth, width))
}


interface EditorResizeSession {
  pointerId: number
  target: HTMLDivElement
  editorRightEdge: number
  maxWidth: number
}

export default function App() {
  const design = useDesignLauncher()
  const designOpen = design.session.open
  const { t } = useI18n()
  const workspaceReady = useWorkspaceBootstrap()
  useTerminalLifecycle()
  // ToB M2：启动即恢复团队会话（refresh 静默续期），失败即 guest 由挡板接管。
  useEffect(() => { void useTeamStore.getState().bootstrap() }, [])
  // 主题：首屏加载持久化值，并显式挂载活动主题。
  useEffect(() => {
    void import('@/stores/theme').then(({ useThemeStore }) => useThemeStore.getState().load())
  }, [])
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
    const sync = () => window.electron.theme.setSidebarTransparency?.(effects.matches ? transparency : 0, slot.getBoundingClientRect().right)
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
  const hasWorkspacePane = useWorkspaceStore((s) => s.paneTree !== null)
  const hasRetainedWorkspacePane = useWorkspaceStore((s) =>
    Object.values(s.terminalSnapshots).some((snapshot) => snapshot.paneTree !== null)
  )
  const hasGlobalToolsPane = useGlobalToolsStore((s) => s.paneTree !== null)
  const showWorkspacePane = shouldRenderWorkspacePane(hasWorkspacePane || hasGlobalToolsPane)
  const composing = page === 'compose'
  const blueprintOpen = useAppStore(s => s.activeWorkbench === WORKSPACE_BLUEPRINT) && page === 'workspace'
  const covered = detailOpen || page === 'history' || composing || blueprintOpen
  const workspaceHidden = (!showWorkspacePane && !designOpen) || covered
  useBrowserOcclusion(detailOpen || sidebar.floating)
  useBrowserOcclusion(!detailOpen && (composing || page === 'history' || blueprintOpen), 'workspace')
  const mountWorkspacePane = showWorkspacePane || hasRetainedWorkspacePane
  const hasSuperAgent = useHasOpenSuperAgent()
  const terminalLauncher = useSuperAgentUIStore(state => state.terminalLauncher)
  const pinned = useRightToolStore(s => s.pinned)
  const inspectorWidth = useRightToolStore(s => s.inspectorWidth)
  const rightToolActiveId = useRightToolStore((s) => s.activeToolId)
  const isEditorEmbedded = useEditorStore((s) => s.isEmbedded && s.isVisible)
  const hasEmbeddedFiles = useEditorStore((s) => s.isEmbedded && s.openFiles.length > 0)
  const toolsCollapsed = useGlobalToolsStore(s => s.collapsed)
  const projectTree = useWorkspaceStore(s => s.paneTree)
  const auxiliaryPriority = useAuxiliaryPanelsStore(s => s.priority)
  const editorCompact = useAuxiliaryPanelsStore(s => s.editorCompact)
  const embeddedEditorWidth = useEditorStore((s) => s.embeddedWidth)
  const [rightDockResizing, setRightDockResizing] = useState(false)
  const [editorResizing, setEditorResizing] = useState(false)
  const appGridRef = useRef<HTMLDivElement | null>(null)
  const centerWorkspaceRef = useRef<HTMLElement | null>(null)
  const editorWorkspaceRef = useRef<HTMLElement | null>(null)
  const editorResizeSessionRef = useRef<EditorResizeSession | null>(null)
  const editorBodyStyleRef = useRef<{ cursor: string; userSelect: string } | null>(null)
  const [appGridWidth, setAppGridWidth] = useState(() => window.innerWidth)
  // Docked sizing matches the CSS fallback. See .agents/notes/terminal/terminal-sidebar-states.md.
  const expandedWidth = Math.round(Math.min(280, Math.max(216, appGridWidth * 0.1875)))
  const sidebarWidth = sidebar.docked ? expandedWidth : sidebar.compact ? COMPACT_SIDEBAR_WIDTH : 0
  const { rightDockLayout, centerReserve, editorMaxWidth, editorVisible: showEmbeddedEditor, editorWidth: editorColumnWidth } = getAuxiliaryWorkspaceLayout({
    availableWidth: appGridWidth - sidebarWidth,
    panelCollapsed: panelCollapsed || detailOpen, pinned, inspectorWidth,
    hasActiveTool: rightToolActiveId !== null,
    hasProject: activeWorkspaceId !== null || projectTree !== null, projectTree,
    toolsRequested: hasGlobalToolsPane && !toolsCollapsed,
    editorRequested: isEditorEmbedded, editorWidth: embeddedEditorWidth,
    reserveToolsForDock: hasSuperAgent && (projectTree !== null || terminalLauncher),
    editorWasCompact: editorCompact, priority: auxiliaryPriority,
  })
  useLayoutEffect(() => {
    useAuxiliaryPanelsStore.setState({ editorCompact: isEditorEmbedded && !showEmbeddedEditor })
  }, [isEditorEmbedded, showEmbeddedEditor])

  useLayoutEffect(() => {
    const grid = appGridRef.current
    if (!grid) return
    const updateWidth = () => setAppGridWidth(grid.getBoundingClientRect().width)
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [])

  const finishEditorResize = useCallback((updateState = true) => {
    const session = editorResizeSessionRef.current
    if (session?.target.hasPointerCapture(session.pointerId)) {
      session.target.releasePointerCapture(session.pointerId)
    }
    editorResizeSessionRef.current = null
    if (updateState) setEditorResizing(false)
    if (editorBodyStyleRef.current) {
      document.body.style.cursor = editorBodyStyleRef.current.cursor
      document.body.style.userSelect = editorBodyStyleRef.current.userSelect
      editorBodyStyleRef.current = null
    }
  }, [])

  const handleEditorResizeStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !centerWorkspaceRef.current || !editorWorkspaceRef.current) return

    finishEditorResize()
    const editorRect = editorWorkspaceRef.current.getBoundingClientRect()
    const centerRect = centerWorkspaceRef.current.getBoundingClientRect()
    editorResizeSessionRef.current = {
      pointerId: event.pointerId,
      target: event.currentTarget,
      editorRightEdge: editorRect.right,
      maxWidth: Math.max(
        EMBEDDED_EDITOR_MIN_WIDTH,
        editorRect.width + centerRect.width - centerReserve,
      ),
    }
    editorBodyStyleRef.current = {
      cursor: document.body.style.cursor,
      userSelect: document.body.style.userSelect,
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    event.currentTarget.setPointerCapture(event.pointerId)
    setEditorResizing(true)
    event.preventDefault()
  }, [finishEditorResize, centerReserve])

  const handleEditorResizeMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const session = editorResizeSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return
    useEditorStore.getState().setEmbeddedWidth(
      clampEmbeddedEditorWidth(session.editorRightEdge - event.clientX, session.maxWidth),
    )
  }, [])

  const handleEditorResizeEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (editorResizeSessionRef.current?.pointerId !== event.pointerId) return
    finishEditorResize()
  }, [finishEditorResize])

  const handleEditorResizeKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const widthByKey: Partial<Record<string, number>> = {
      ArrowLeft: editorColumnWidth + 16,
      ArrowRight: editorColumnWidth - 16,
      Home: EMBEDDED_EDITOR_MIN_WIDTH,
      End: editorMaxWidth,
    }
    const nextWidth = widthByKey[event.key]
    if (nextWidth === undefined) return
    useEditorStore.getState().setEmbeddedWidth(clampEmbeddedEditorWidth(nextWidth, editorMaxWidth))
    event.preventDefault()
  }, [editorColumnWidth, editorMaxWidth])

  useEffect(() => () => finishEditorResize(false), [finishEditorResize])

  /*-- P0: 翻转容器 ref，拖拽时 direct DOM 操作 transform --*/


  // Note: .agents/notes/workbench/unified-file-window.md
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
    const idleWindow = window as IdleWindow
    const runWarmup = () => {
      warmDefaultShellCache()
      warmTerminalCreatePath()
    }

    if (idleWindow.requestIdleCallback) {
      const id = idleWindow.requestIdleCallback(runWarmup, { timeout: 2500 })
      return () => idleWindow.cancelIdleCallback?.(id)
    }

    const id = window.setTimeout(runWarmup, 1200)
    return () => window.clearTimeout(id)
  }, [])

  const loading = <div role="status">{t('common:status.loading')}</div>
  const openInstalledCli = async (preset: ExternalCliToolId) => {
    if (!activeWorkspace || isExternalWorkspaceRuntime(activeWorkspace.runtime)) return false
    const navigation = useWorkbenchNavigation.getState()
    const result = await launchTerminalPreset({
      preset, workspaceId: activeWorkspace.id, workspacePath: activeWorkspace.path, cwd: worktreePath,
    })
    if (result?.ok && useWorkbenchNavigation.getState() === navigation
      && useWorkspaceStore.getState().activeWorkspaceId === activeWorkspace.id) {
      if (useAppStore.getState().activeWorkbench === WORKSPACE_BLUEPRINT) useAppStore.getState().setActiveWorkbench(null)
      navigation.navigate('workspace', result.terminalId)
    }
    return result?.ok ?? false
  }

  return (
    <JanusChatProvider>
    <div
      ref={workbenchRef}
      className={`workbench-shell h-screen ${dockStyles.workbenchGrid} ${appStyles.shell}`}
      data-platform={window.electron.platform}
      data-resizing={rightDockResizing || editorResizing}
      data-sidebar-glass={transparency > 0 || undefined}
      data-conversation-wallpaper={wallpaper ? true : undefined}
      data-conversation-glass={conversationTransparency > 0 || undefined}
      data-sidebar-folded={sidebar.collapsed || undefined}
      data-sidebar-narrow={sidebar.narrow || undefined}
      style={{
        gridTemplateColumns: `auto minmax(0, 1fr) ${editorColumnWidth}px ${rightDockLayout.dockWidth}px`,
        '--workbench-compact-width': COMPACT_SIDEBAR_WIDTH + 'px',
        '--workbench-expanded-width': expandedWidth + 'px',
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
        <main ref={centerWorkspaceRef} data-workbench-covered={workspaceHidden} aria-hidden={workspaceHidden || undefined} {...(workspaceHidden ? { inert: '' } : {})} className="min-w-0 min-h-0 overflow-hidden relative flex" style={{ perspective: 1500, background: 'var(--workspace-layer, var(--bg-deep))' }}>
          <div className="flex-1 min-w-0 min-h-0 relative">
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
          <DesignPanelHost design={design} visible={!covered} />
        </main>

        {/*-- 槽位常驻：关闭时留 0px 空壳占位，网格自动排布才不会把右侧 Panel 挤错轨道 --*/}
        <section
          data-workbench-covered={covered}
          ref={editorWorkspaceRef}
          className={`relative min-w-0 overflow-hidden${showEmbeddedEditor ? ' border-l border-[var(--shell-border)]' : ''}`}
          style={{ background: 'var(--bg-app)' }}
          aria-label="Embedded file editor"
          aria-hidden={covered || !showEmbeddedEditor}
          {...(showEmbeddedEditor && !covered ? {} : { inert: '' })}
        >
          {hasEmbeddedFiles && (
            <>
              <div
                role="separator"
                aria-label="Resize embedded editor"
                aria-orientation="vertical"
                aria-valuemin={EMBEDDED_EDITOR_MIN_WIDTH}
                aria-valuemax={Math.round(editorMaxWidth)}
                aria-valuenow={Math.round(editorColumnWidth)}
                tabIndex={0}
                className={dockStyles.resizeHandle}
                data-resizing={editorResizing}
                style={{ zIndex: 60 }}
                onPointerDown={handleEditorResizeStart}
                onPointerMove={handleEditorResizeMove}
                onPointerUp={handleEditorResizeEnd}
                onPointerCancel={handleEditorResizeEnd}
                onLostPointerCapture={handleEditorResizeEnd}
                onKeyDown={handleEditorResizeKeyDown}
              />
              <FileEditor active={showEmbeddedEditor && !covered} />
            </>
          )}
        </section>
        <RightDockLayoutProvider
          effectiveCollapsed={rightDockLayout.effectiveCollapsed}
          effectiveMaxWidth={rightDockLayout.effectiveMaxWidth}
          forcedCollapsed={rightDockLayout.responsiveAutoCollapsed}
          onResizingChange={setRightDockResizing}
        >
          <div className="workbench-dock-slot" data-workbench-covered={detailOpen || blueprintOpen} aria-hidden={detailOpen || blueprintOpen || undefined} {...(detailOpen || blueprintOpen ? { inert: '' } : {})}>
            <Panel visible={!detailOpen && !blueprintOpen} />
          </div>
        </RightDockLayoutProvider>
        {page === 'history' && <section className="workbench-page workbench-history" aria-label={t('common:navigation.history')} hidden={detailOpen}>
          <Suspense fallback={loading}>
            <SessionPanel key={historyAll ? 'all' : 'workspace'} initialScope={historyAll ? 'all' : 'workspace'}
              active={!detailOpen} onOpenTerminal={terminalId => useWorkbenchNavigation.getState().navigate('workspace', terminalId)} />
          </Suspense>
        </section>}
        {sessionReader && <div className="workbench-page">
          <Suspense fallback={loading}>
            <RecentSessionReader key={JSON.stringify([sessionReader.session.id, sessionReader.lastTurnOnly])} destination={sessionReader} />
          </Suspense>
        </div>}
        {runConfig && <div className="workbench-page workbench-run-config">
          <Suspense fallback={loading}>
            <ProjectLauncher key={JSON.stringify([runConfig.workspaceId, runConfig.projectPath])} {...runConfig} />
          </Suspense>
        </div>}
        {settings && <div className="workbench-page workbench-settings">
          <Suspense fallback={loading}>
            <AppSettingsModal isOpen navigationRequest={settings} initialTab={settings.tab}
              initialIntegrationWorkspaceId={settings.integrationWorkspaceId} pluginConfiguration={settings.pluginConfiguration}
              pluginAuthorization={settings.pluginAuthorization} onClose={useWorkbenchNavigation.getState().closeSettings} />
          </Suspense>
        </div>}
        <BackgroundCliInstall host={installStatusHost} onOpenTerminal={activeWorkspace && !isExternalWorkspaceRuntime(activeWorkspace.runtime) ? openInstalledCli : undefined} />
      </div>
      {(composing || (!showWorkspacePane && !blueprintOpen && !designOpen)) && (
        <main className={`${launcherStyles.stage} ${appStyles.launcher}`} data-compose={composing || undefined} hidden={detailOpen || page === 'history'}>
          <TerminalSelector />
        </main>
      )}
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
