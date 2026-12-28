import React from 'react'
import ReactDOM from 'react-dom/client'
import { WorkspaceSidebarToggle } from '../../../src/renderer/src/components/WorkspaceSidebarToggle'
import { COMPACT_SIDEBAR_WIDTH, useWorkspaceSidebar } from '../../../src/renderer/src/hooks/useWorkspaceSidebar'
import { Sidebar } from '../../../src/renderer/src/components/Sidebar'
import { extensionRegistry } from '../../../src/renderer/src/extensions/registry'
import { useOnboardingStore } from '../../../src/renderer/src/stores/onboarding'
import { installElectronApiFallback } from '../../../src/renderer/src/lib/electron-api-fallback'
import { initI18n, changeLanguage } from '../../../src/renderer/src/i18n'
import { useWorkspaceStore } from '../../../src/renderer/src/stores/workspace'
import { useWorktreeStore } from '../../../src/renderer/src/stores/worktree'
import { useAppStore } from '../../../src/renderer/src/stores/app'
import { useThemeStore } from '../../../src/renderer/src/stores/theme'
import { useExperimentalStore } from '../../../src/renderer/src/stores/experimental'
import { createTerminalPaneContent } from '../../../src/renderer/src/lib/workspace-pane'
import type { Terminal } from '../../../src/renderer/src/types'
import type { WorktreeInfo } from '../../../src/shared/ipc/worktree'
import '../../../src/renderer/src/styles/globals.css'
import '../../../src/renderer/src/styles/themes.generated.css'

// 展示数据为隔离 fixture；所有列表、菜单、键盘与选择行为运行真实 Sidebar/store。
installElectronApiFallback()
const params = new URLSearchParams(location.search)
if (params.has('blueprint')) {
  extensionRegistry.register({ id: 'official.blueprint', views: [{
    id: 'blueprint', title: 'Blueprint', location: 'workspace', scope: 'project', component: () => null,
  }] })
}
if (params.has('tour')) useOnboardingStore.setState({ view: 'tour' })
useThemeStore.getState().applyExternal(params.get('theme') ?? 'planche')
useExperimentalStore.setState({ teamCollab: false, loaded: true })
Object.assign(window.electron.system, { getLanguage: async () => 'zh-CN', setLanguage: async () => undefined })
const workspaceNames = params.has('many') ? Array.from({ length: 24 }, (_, index) => ['JanusX', 'Janus Web', 'Janus Agent'][index] ?? `Project ${index}`) : ['JanusX', 'Agent runtime', 'Documentation']
const workspaces = workspaceNames.map((name, index) => ({
  id: `ws-${index}`, name, path: `C:/projects/${name}`, clis: [],
  layout: { mode: 'tabs' as const, positions: [] }, createdAt: '2026-10-15T00:00:00Z',
  ...(params.has('grouped') && index < Number(params.get('groupSize') ?? 2) ? { sidebarGroup: { id: 'development', name: 'Development' } } : {}),
}))
const root = workspaces[0].path
const worktrees: WorktreeInfo[] = [
  { id: 'main', workspaceId: 'ws-0', path: root, branch: 'main', isMain: true, detached: false, external: false },
  { id: 'feature', workspaceId: 'ws-0', path: root + '-sidebar', branch: 'feature/sidebar-design', startFrom: 'origin/main', isMain: false, detached: false, external: false },
]
const terminals: Terminal[] = [
  { id: 'review', workspaceId: 'ws-0', cwd: root, name: 'Review workspace design', preset: 'codex', status: 'needs-input' },
  { id: 'shell', workspaceId: 'ws-0', cwd: root, name: 'PowerShell', preset: 'shell', status: 'wait' },
  { id: 'feature-cli', workspaceId: 'ws-0', cwd: root + '-sidebar', name: 'Refine sidebar navigation', preset: 'claude', status: 'running' },
]
const background: Terminal = { id: 'background', workspaceId: 'ws-1', cwd: workspaces[1].path, name: 'Runtime validation', preset: 'codex', status: 'error' }
if (params.has('forks')) {
  const rows = [
    ['review', '优化工作区搜索'],
    ['incremental', '增量索引', 'review'],
    ['filter', '忽略生成目录', 'incremental'],
    ['batch', '合并连续保存事件', 'review'],
    ['shell', '排查登录回调'],
    ['feature-cli', '预热常用目录', 'review'],
  ]
  const sessions = rows.map(([id, title, parent]) => ({
    id: 'session-' + id, title, engine: 'codex', workspaceId: 'ws-0', firstPrompt: title,
    cwd: id === 'feature-cli' ? worktrees[1].path : root, providerSessionId: 'thread-' + id,
    mainline: id === 'incremental',
    fork: parent && {
      name: title, parentId: 'session-' + parent, parentThreadId: 'thread-' + parent,
      parentLabel: rows.find(row => row[0] === parent)![1], parentCwd: root,
      rootId: 'session-review', point: 'reply', createdAt: '2026-12-25T12:00:00Z',
    },
  }))
  terminals.splice(0, terminals.length, ...rows.map(([id], i) => ({
    ...terminals[0], id, name: 'codex', cwd: sessions[i].cwd, status: id === 'batch' ? 'needs-input' as const : 'wait' as const,
  })))
  Object.assign(window.electron.session, {
    recent: async () => ({ sessions, bindings: Object.fromEntries(rows.map(([id], i) => [id, sessions[i].id])) }),
    refreshLiveTitles: async () => {},
    onEvent: () => () => {},
  })
}
if (params.has('recognition')) {
  const ids = ['review', 'shell', 'third', 'fourth', 'fifth', 'sixth']
  terminals.splice(0, terminals.length, ...ids.map((id, index) => ({
    ...terminals[0], id, name: 'codex', status: index === 2 ? 'needs-input' as const : 'wait' as const,
  })))
  // The unmatched session still occupies its opening position in the main worktree.
  terminals[1].cwd = 'C:/temporary'
  const first = ['请帮我看一下登录回调失败，先不改代码', '', '终端焦点', '历史去重', '侧栏动画', '']
  const titles = ['登录回调', undefined, undefined, '历史去重', undefined, undefined]
  const listeners = new Set<() => void>()
  const calls: string[][] = []
  const update = () => { for (const listener of listeners) listener() }
  Object.assign(window.electron.session, {
    onEvent: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) },
    recent: async () => ({
      bindings: Object.fromEntries(ids.map(id => [id, 'native-' + id])),
      sessions: ids.map((id, i) => ({
        id: 'native-' + id, workspaceId: 'ws-0', engine: 'codex', cwd: root, firstPrompt: first[i], title: titles[i],
        conversationPreview: i === 4 && first[i] ? '继续检查折叠时的闪动' : undefined, updatedAt: '2026-11-25T03:00:00.000Z',
      })),
    }),
    refreshLiveTitles: async (active: string[]) => {
      calls.push(active)
      if (active.includes('sixth') && !titles[5]) { titles[5] = '安装包签名'; update() }
    },
  })
  Object.assign(window, { recognition: {
    calls,
    change: () => {
      useWorkspaceStore.getState().updateTerminal('sixth', { status: 'needs-approval' })
      useWorkspaceStore.getState().removeTerminal('shell')
    },
    append: () => useWorkspaceStore.getState().addTerminal({ ...terminals[0], id: 'new', name: '新增会话' }),
    reset: () => { first[4] = ''; update() },
  } })
}
let droppedTerminal = ''
Object.assign(window.electron.worktree, {
  list: async (id: string) => id === 'ws-0' ? worktrees : [],
  identity: async (path: string) => params.has('hosted') && path === root
    ? { host: 'github.com', owner: 'team', repo: 'JanusX', avatarUrl: 'https://example.invalid/team.png' }
    : null,
  avatar: async () => {
    document.body.dataset.avatarRequested = 'true'
    return { dataUrl: null }
  },
  unwatch: async () => undefined,
})
Object.assign(window.electron.workspace, { update: async () => undefined })
Object.assign(window.electron.fileTree, { load: async () => [] })
useWorktreeStore.setState({ worktreesByWorkspace: { 'ws-0': worktrees }, activePaths: { 'ws-0': root } })
useWorkspaceStore.setState({
  workspaces, activeWorkspaceId: 'ws-0', terminals, activeTerminalId: 'review',
  paneTree: { type: 'split', id: 'split', direction: 'horizontal', ratio: .5,
    first: { type: 'leaf', id: 'left', activeTabId: 'terminal:review', tabs: [createTerminalPaneContent('review', 'ws-0'), createTerminalPaneContent('shell', 'ws-0')] },
    second: { type: 'leaf', id: 'right', activeTabId: 'terminal:feature-cli', tabs: [createTerminalPaneContent('feature-cli', 'ws-0')] },
  },
  focusedPaneId: 'left', focusedTabId: 'terminal:review',
  terminalSnapshots: { 'ws-1': { terminals: [background], activeTerminalId: 'background', paneTree: null, focusedPaneId: null, focusedTabId: null } },
})
useWorkspaceStore.getState().setWorkspaces(workspaces)
const PreviewTerminalArea = params.has('split-preview')
  ? (await import('../../../src/renderer/src/components/TerminalArea')).TerminalArea : null
if (PreviewTerminalArea) {
  const sessions = [...terminals, background]
  window.electron.terminal.replay = async id => {
    const terminal = sessions.find(item => item.id === id)
    return { data: terminal ? `${terminal.cwd}> ` : '', seq: 1 }
  }
  useWorkspaceStore.getState().splitPaneWithTerminal(background.id, 'right', 'top')
  useAppStore.getState().setExpandedWorkspaceIds(() => ['ws-0', 'ws-1'])
}
Object.assign(window, { sidebarFixture: { state: () => {
  const state = useWorkspaceStore.getState()
  return { workspace: state.activeWorkspaceId, terminal: state.activeTerminalId, pane: state.focusedPaneId, tab: state.focusedTabId, terminals: state.terminals.length, scope: useWorktreeStore.getState().activePaths[state.activeWorkspaceId ?? ''], droppedTerminal, sidebarCollapsed: useAppStore.getState().sidebarCollapsed }
}, removeWorkspace: (id: string) => useWorkspaceStore.getState().removeWorkspace(id) } })
await initI18n()
await changeLanguage(params.has('en') ? 'en' : 'zh-CN')
function Preview() {
  const active = useWorkspaceStore(s => s.activeTerminalId)
  const sidebar = useWorkspaceSidebar()
  return <div className="workbench-shell h-screen" data-sidebar-folded={sidebar.collapsed || undefined} data-sidebar-narrow={sidebar.narrow || undefined} style={{
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    '--workbench-compact-width': COMPACT_SIDEBAR_WIDTH + 'px',
    color: 'var(--shell-text)',
  } as React.CSSProperties}>
    <header className="workbench-titlebar" data-collapsed={!sidebar.docked}>
      <WorkspaceSidebarToggle layout={sidebar} />
    </header>
    <div className="workbench-grid relative grid min-h-0 overflow-clip">
      <div className="workbench-sidebar-slot"><Sidebar layout={sidebar} /></div>
      {PreviewTerminalArea ? <PreviewTerminalArea workbench={{ sessionActionsHost: null }} /> :
        <div data-terminal-drop-target onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); droppedTerminal = event.dataTransfer.getData('application/x-janusx-terminal-id') }} style={{ padding: 32, flex: 1 }}><p style={{ fontSize: 12, color: 'var(--shell-muted)' }}>Sidebar preview · Fixture data</p><p data-selected-terminal>{active}</p></div>}
    </div>
  </div>
}
ReactDOM.createRoot(document.getElementById('root')!).render(<Preview />)
