import { BUILTIN_RIGHT_EXTENSIONS, repositoryExtension } from '@/extensions/builtins'
import { TitlebarToolGroup } from '@/components/TitlebarToolGroup'
import { selectSessionHistory } from '../../../src/shared/session-history'
import type { SessionHistoryRequest } from '../../../src/shared/ipc/session'
import { RightDockToggle } from '@/components/right-tools/RightDockToggle'
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SessionPanel } from '../../../src/renderer/src/components/SessionPanel'
import { useWorkbenchNavigation } from '../../../src/renderer/src/stores/workbench-navigation'
import { Sidebar } from '../../../src/renderer/src/components/Sidebar'
import { RightDock } from '../../../src/renderer/src/components/right-tools/RightDock'
import { ThemedTooltip } from '../../../src/renderer/src/components/ui/ThemedTooltip'
import { useWorkspaceStore } from '../../../src/renderer/src/stores/workspace'
import { useRightToolStore } from '../../../src/renderer/src/stores/right-tools'
import { useGlobalToolsStore } from '../../../src/renderer/src/stores/global-tools'
import { getLeafPanes } from '../../../src/renderer/src/lib/workspace-pane'
import { useAppStore } from '../../../src/renderer/src/stores/app'
import { getRightDockLayout } from '../../../src/renderer/src/components/right-tools/layout'
import dockStyles from '../../../src/renderer/src/components/right-tools/RightDock.module.css'
import { useGitStore } from '../../../src/renderer/src/stores/git'
import { installElectronApiFallback } from '../../../src/renderer/src/lib/electron-api-fallback'
import { useThemeStore } from '../../../src/renderer/src/stores/theme'
import { extensionRegistry, manifestContribution, openExtensionView } from '../../../src/renderer/src/extensions'
import { parsePluginManifest } from '@janusx/plugin-sdk'
import blueprint from '../../../plugins/blueprint/manifest.json'
import automations from '../../../plugins/automations/manifest.json'
import repository from '../../../plugins/repository/manifest.json'
import figma from '../../../plugins/figma/manifest.json'
import { initI18n, changeLanguage } from '../../../src/renderer/src/i18n'
import '../../../src/renderer/src/styles/globals.css'
import '../../../src/renderer/src/styles/themes.generated.css'

installElectronApiFallback()
Object.assign(window.electron.system, { getLanguage: async () => 'zh-CN', setLanguage: async () => undefined })
const sessionListeners = new Set<unknown>()
const continuedSessions: string[] = []
const sessionFilters: unknown[] = []
let sessionScans = 0
const stagedPaths: string[][] = []
let terminalKills = 0
const killTerminal = window.electron.terminal.kill
window.electron.terminal.kill = async (...args) => { terminalKills++; return killTerminal(...args) }
const params = new URLSearchParams(location.search)
if (params.has('figma')) {
  for (const manifest of [figma, blueprint, automations, repository]) {
    extensionRegistry.register(manifestContribution(parsePluginManifest(JSON.stringify(manifest)), () => () => null))
  }
} else {
  extensionRegistry.register(repositoryExtension.definition)
}
const theme = params.get('theme') ?? 'planche'
const previewWidth = Number(params.get('panel')) || null
useThemeStore.getState().applyExternal(theme)
Object.assign(window.electron.worktree, { list: async () => [] })
Object.assign(window.electron.git, {
  status: async () => ({ branch: { name: 'main', upstream: 'origin/main', ahead: 1, behind: 0 }, clean: false, changes: [
    { path: 'src/renderer/RightDock.tsx', status: 'M', staged: false, additions: 12, deletions: 8 },
    { path: 'src/renderer/SessionPanel.tsx', status: 'M', staged: true, additions: 24, deletions: 15 },
  ] }),
  log: async () => [{ hash: 'palette-commit', shortHash: 'abc1234', message: 'Tooltip preview commit', author: 'JanusX', date: new Date().toISOString() }],
  history: async () => ({ commits: [{ hash: 'palette-commit', shortHash: 'abc1234', message: 'Tooltip preview commit', author: 'JanusX', date: new Date().toISOString(), parents: [], refs: [{ kind: 'head', name: 'HEAD' }, { kind: 'local', name: 'main' }] }], cursor: null }),
  diff: async () => ({ content: '@@ -1 +1 @@\n-before\n+after', truncated: false }),
  commitChanges: async () => [{ path: 'tooltip-preview.txt', status: 'M', additions: 2, deletions: 1 }],
  stage: async (cwd: string, paths: string[]) => { stagedPaths.push(paths); return window.electron.git.status(cwd) },
})
const historySessions = [{
  id: 'session-palette', workspaceId: 'palette', engine: 'codex', cwd: 'C:/palette',
  firstPrompt: '优化文件管理和工作区菜单的视觉层级', turnCount: 3, checkpointCount: 0,
  status: 'done', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), archived: false,
}, {
  id: 'session-review', workspaceId: 'palette', engine: 'claude', cwd: 'C:/palette',
  firstPrompt: '检查终端管理的交互细节，统一按钮、输入框和默认 Shell 的状态反馈', turnCount: 8, checkpointCount: 0,
  status: 'active', createdAt: new Date().toISOString(), updatedAt: new Date(Date.now() - 300000).toISOString(), archived: false,
}, {
  id: 'session-worktree', workspaceId: 'palette', engine: 'codex', cwd: 'C:/palette',
  firstPrompt: '修复工作树切换后的文件列表刷新', turnCount: 5, checkpointCount: 0,
  status: 'done', createdAt: new Date().toISOString(), updatedAt: new Date(Date.now() - 7200000).toISOString(), archived: false,
}].map(session => ({ ...session, title: session.firstPrompt }))
Object.assign(window.electron.session, {
  historyPage: async (request: SessionHistoryRequest) => selectSessionHistory(await window.electron.session.list(request.filter), request, 0, row => row),
  continue: async ({ sessionId }: { sessionId: string }) => {
    continuedSessions.push(sessionId)
    return { sessionId, terminalId: 'continued-terminal' }
  },
  scanExternal: async () => { sessionScans++; return { scanned: 0, imported: 0, updated: 0, skipped: 0 } },
  onEvent: (listener: unknown) => { sessionListeners.add(listener); return () => { sessionListeners.delete(listener) } },
  list: async (filter: unknown) => { sessionFilters.push(filter); return historySessions },
  get: async (id: string) => {
    const row = historySessions.find(item => item.id === id)
    return row && { ...row, terminalIds: [], turns: [] }
  },
})
useWorkspaceStore.setState({
  workspaces: [{ id: 'palette', name: 'JanusX', path: 'C:/palette', clis: [], layout: { mode: 'tabs', positions: [] }, createdAt: '', updatedAt: '' }],
  activeWorkspaceId: 'palette', terminals: [],
  fileTree: [{ name: 'README.md', path: 'README.md', type: 'file' }, { name: 'src', path: 'src', type: 'directory', children: [] }],
  fileTreeLoadState: 'idle',
})
await useGitStore.getState().fetchStatus('C:/palette')
// Files and Git normally live in workspace panes. For dock-specific tests,
// contribute their real views as right-side extensions under distinct IDs.
const rail = params.has('rail')
const extraTools = params.has('many') ? Array.from({ length: 16 }, (_, i) => ({
  id: 'tool-' + i, title: 'Inspector ' + i, location: 'right' as const, scope: 'application' as const,
  component: () => <input aria-label={'Inspector ' + i} data-rail-field={i} />,
})) : []
if (rail) extensionRegistry.register({
  id: 'fixture.rail',
  views: [...BUILTIN_RIGHT_EXTENSIONS.map(({ tool, definition }) => ({
    ...definition.views[0], id: tool.id, location: 'right' as const,
  })), ...extraTools],
})
useRightToolStore.setState({
  openToolIds: rail
    ? ['extension:fixture.rail/files', 'extension:fixture.rail/git', 'repository', ...extraTools.map(tool => `extension:fixture.rail/${tool.id}` as const)]
    : ['files', 'git', 'repository'],
  activeToolId: rail ? 'extension:fixture.rail/files' : 'files',
  ...(previewWidth ? { pinned: true, inspectorWidth: previewWidth } : {}),
})
useAppStore.setState({ panelCollapsed: false })
const toolActivations: Array<string | null> = []
useRightToolStore.subscribe((state, previous) => {
  if (state.activeToolId !== previous.activeToolId) toolActivations.push(state.activeToolId)
})
const extensionId = (id: string) => id === 'repository' ? repository.id : `janusx.${id}`
Object.assign(window, { builtinExtensionFixture: {
  largeGit: () => useGitStore.setState({ status: { branch: { name: 'main', ahead: 0, behind: 0 }, clean: false,
    changes: Array.from({ length: 500 }, (_, index) => ({ path: `src/large/file-${index}.tsx`, status: 'M', staged: false, additions: null, deletions: null })) } }),
  refreshGit: (changed: boolean) => {
    const status = useGitStore.getState().status!
    useGitStore.setState({ status: { ...status, changes: status.changes.map((file, index) => ({ ...file,
      ...(changed && index === 499 ? { status: 'A' as const } : {}) })) } })
  },
  close: (id: string) => useRightToolStore.getState().closeTool(id),
  collapse: () => useAppStore.getState().setPanelCollapsed(true),
  disable: (id: string) => extensionRegistry.disable(extensionId(id)),
  enable: (id: string) => extensionRegistry.enable(extensionId(id)),
  open: (id: string) => openExtensionView(`extension:${extensionId(id)}/panel`),
  selectProject: (id: string) => useWorkspaceStore.setState({ activeWorkspaceId: id,
    workspaces: ['palette', 'other'].map((projectId) => ({ id: projectId, name: projectId, path: `C:/${projectId}`,
      clis: [], layout: { mode: 'tabs', positions: [] }, createdAt: '' })),
  }),
  state: () => ({ listeners: sessionListeners.size, sessionFilters, sessionScans, continuedSessions, terminalKills, stagedPaths,
    views: getLeafPanes(useGlobalToolsStore.getState().paneTree).flatMap(leaf =>
      leaf.tabs.flatMap(tab => tab.type === 'extension' ? [tab.viewId] : [])),
    active: useRightToolStore.getState().activeToolId, toolActivations,
    open: useRightToolStore.getState().openToolIds, inspectorWidth: useRightToolStore.getState().inspectorWidth }),
} })
await initI18n()
await changeLanguage('zh-CN')

function ToolPalette() {
  const history = useWorkbenchNavigation(s => s.page === 'history')
  const { pinned, inspectorWidth, activeToolId } = useRightToolStore()
  const panelCollapsed = useAppStore((state) => state.panelCollapsed)
  const [resizing, setResizing] = useState(false)
  const layout = getRightDockLayout({
    availableWidth: window.innerWidth - 220,
    pinned, inspectorWidth, panelCollapsed,
    hasActiveTool: activeToolId !== null,
  })
  return (
  <>
  <header style={{height:48,display:'flex',alignItems:'center',justifyContent:'flex-end',gap:6,paddingInline:16}}>
    <TitlebarToolGroup />
    <RightDockToggle />
  </header>
  <main className={dockStyles.workbenchGrid} data-resizing={resizing} style={{ display: 'grid', gridTemplateColumns: `220px minmax(0, 1fr) ${layout.dockWidth}px`, height: 'calc(100vh - 48px)', background: 'var(--shell-canvas)' }}>
    <Sidebar />
    <section hidden={history} style={{ padding: 32, color: 'var(--shell-text)', position: 'relative' }}>
      <h1 style={{ fontSize: 20 }}>JanusX</h1><p style={{ marginTop: 12 }}>中央内容保留暖纸色，工具与菜单使用更浅的中性色。</p>
      <button id="preview-underlay" style={{ position: 'absolute', right: 0, top: 80, bottom: 0, width: 288 }} onClick={(event) => { event.currentTarget.textContent = 'Underlay clicked' }}>Preview underlay</button>
      <div style={{ position: 'fixed', left: 0, bottom: 0 }}>
        <ThemedTooltip label={'Long edge tooltip '.repeat(30)} placement="bottom"><button id="edge-tooltip">Edge tooltip</button></ThemedTooltip>
      </div>
    </section>
    <div style={{ display: history ? 'none' : 'contents' }}><RightDock visible={!history} effectiveCollapsed={layout.effectiveCollapsed} effectiveMaxWidth={layout.effectiveMaxWidth} forcedCollapsed={layout.responsiveAutoCollapsed} onResizingChange={setResizing} /></div>
    {history && <section className="workbench-history" aria-label="会话历史" style={{ gridArea: '1 / 2 / 2 / -1', minHeight: 0 }}>
      <SessionPanel />
    </section>}
  </main>
  </>
  )
}
if (!location.pathname.endsWith('/git-workbench.html')) createRoot(document.getElementById('root')!).render(<ToolPalette />)
