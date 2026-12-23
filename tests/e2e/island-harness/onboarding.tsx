import { repositoryExtension } from '@/extensions/builtins'
import { extensionRegistry } from '@/extensions/registry'
import { selectSessionHistory } from '../../../src/shared/session-history'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '../../../src/renderer/src/App'
import { StandaloneFileEditor } from '../../../src/renderer/src/components/StandaloneFileEditor'
import { installElectronApiFallback } from '../../../src/renderer/src/lib/electron-api-fallback'
import { initI18n, changeLanguage } from '../../../src/renderer/src/i18n'
import { CODEX_CONVERSATION_CAPABILITIES, type ConversationSnapshot } from '../../../src/shared/conversation-display'
import { createShellProfileSeed } from '../../../src/shared/shellProfiles'
import { useWorkspaceStore } from '../../../src/renderer/src/stores/workspace'
import { useRightToolStore } from '../../../src/renderer/src/stores/right-tools'
import { useWorktreeStore } from '../../../src/renderer/src/stores/worktree'
import { initBrowserEventSubscriptions } from '@/stores/browser'
import { useBrowserOcclusionStore } from '../../../src/renderer/src/stores/browser-occlusion'
import { useOnboardingStore } from '../../../src/renderer/src/stores/onboarding'
import { useAppStore } from '../../../src/renderer/src/stores/app'
import { useWorkbenchNavigation } from '../../../src/renderer/src/stores/workbench-navigation'
import type { AgentSessionSummary, RecentSessionQuery, SessionContinueInput, SessionHistoryRequest } from '../../../src/shared/ipc/session'
import '../../../src/renderer/src/styles/globals.css'
import '../../../src/renderer/src/styles/themes.generated.css'
import '../../../src/renderer/src/components/janus/janus-island.css'

// Real App, terminal layout, file tree, editor and learning components. Only IPC is replaced.
installElectronApiFallback()
const params = new URLSearchParams(location.search)
if (params.has('repository')) extensionRegistry.register(repositoryExtension.definition)
if (params.has('appearance-preview')) {
  document.documentElement.dataset.sidebarMaterial = 'native'
  useAppStore.setState({ sidebarTransparency: 75, conversationTransparency: 75 })
  useWorkbenchNavigation.getState().openSettings({ tab: 'appearance' })
}
const workspace = { id: 'intro-project', name: 'Intro project', path: 'C:/intro-project', clis: [], layout: { mode: 'tabs' as const, positions: [] }, createdAt: new Date().toISOString() }
const sandbox = { ...workspace, id: 'sandbox', name: 'Sandbox', path: 'C:/sandbox' }
const projects = params.has('launcher') ? [workspace, sandbox] : [workspace]
let hasWorkspace = params.has('existing') || localStorage.getItem('fixture:intro-project') === 'true'
const state = { creates: 0, cancel: params.has('cancel'), failTerminal: params.has('failTerminal'), failRead: params.has('failRead') }
const viewed = new Set<(payload: { filePath: string; workspacePath: string }) => void>()
Object.assign(window.electron.system, { getLanguage: async () => params.has('en') ? 'en' : 'zh-CN', setLanguage: async () => {}, getDefaultShell: async () => 'powershell.exe' })
Object.assign(window.electron.theme, { get: async () => params.get('theme') ?? 'planche' })
Object.assign(window.electron.experimental, { get: async () => ({ blueprint: false, persona: false, teamCollab: params.has('team') }) })
Object.assign(window.electron.workspace, {
  initialize: async () => ({ workspaces: hasWorkspace ? projects : [], activeWorkspaceId: hasWorkspace ? workspace.id : null, loadState: hasWorkspace ? 'no-terminal' : 'no-workspace' }),
  create: async () => { hasWorkspace = true; localStorage.setItem('fixture:intro-project', 'true'); return workspace },
  update: async () => workspace,
})
Object.assign(window.electron.dialog, { openDirectory: async () => ({ canceled: state.cancel, filePaths: state.cancel ? [] : [workspace.path] }) })
Object.assign(window.electron.shellProfiles, { list: async () => ({ entries: [createShellProfileSeed('win32')], hiddenCliPresets: [] }) })
if (params.has('projectReview')) {
  let show: (surfaceId: string) => void
  window.electron.browser.onShowRequested = cb => { show = cb; return () => {} }
  window.electron.browser.getState = async surfaceId => ({
    surfaceId, carrier: 'pane', activeTabId: 'page', agentControlled: false,
    tabs: [{ tabId: 'page', url: 'http://127.0.0.1/demo.html', title: 'demo.html', isLoading: false, canGoBack: false, canGoForward: false }],
  })
  window.electron.browser.setBounds = async () => {}
  initBrowserEventSubscriptions()
  Object.assign(window, { showBrowserPreview: () => show('preview') })
  window.electron.git.status = async () => ({ isRepo: true, clean: false,
    branch: { name: 'main', ahead: 0, behind: 0 },
    changes: [
      { path: 'README.md', status: 'M', staged: false, additions: 1, deletions: 1 },
      { path: 'src/Preview.tsx', status: 'A', staged: false, additions: 12, deletions: 0 },
    ],
  })
  window.electron.git.diff = async () => ({ content: '@@ -1 +1 @@\n-before\n+updated', truncated: false })
}
if (params.has('launcher')) {
  Object.assign(window, { activeLauncherTerminal: () => {
    const { terminals, activeTerminalId } = useWorkspaceStore.getState()
    return terminals.find(terminal => terminal.id === activeTerminalId)
  } })
  window.electron.externalCli.detect = async toolId => ({ toolId, installed: true, runnable: true, version: '1.0' })
  window.electron.terminal.conversation = async (id): Promise<ConversationSnapshot> => ({
    id, engine: 'codex', capabilities: CODEX_CONVERSATION_CAPABILITIES, revision: 1, mode: 'conversation',
    controlEpoch: 0, connection: 'ready', threadId: id, turnId: null, submitting: false,
    items: Array.from({ length: 40 }, (_, i) => ({
      id: String(i), turnId: String(i), type: 'agentMessage', text: 'Conversation paragraph ' + i, status: 'completed',
    })),
    approvals: [], needsTerminal: false, truncated: false, model: null, effort: null, models: [], modelsLoading: false, settingsUpdating: false,
  })
  Object.assign(window.electron.worktree, {
    list: async (workspaceId: string, path: string) => ['main', 'feature'].map((branch, i) => ({
      workspaceId, id: path + ':' + branch, path: i ? path + '-feature' : path, branch, isMain: !i, external: true, detached: false,
    })),
  })
}
if (params.has('installCli')) {
  let installed = false
  Object.assign(window.electron.externalCli, {
    detect: async (toolId: string) => ({ toolId, installed, runnable: installed }),
    install: async (toolId: string) => {
      await new Promise<void>(resolve => window.addEventListener('fixture:cli-installed', () => resolve(), { once: true }))
      installed = true
      return { toolId, success: true }
    },
  })
}
if (params.has('recentSessions')) {
  const base: AgentSessionSummary = {
    id: 'recent-closed', workspaceId: workspace.id, engine: 'claude', cwd: workspace.path, branch: 'main',
    title: '补齐工作台使用说明', firstPrompt: '补一下窄窗用法。', conversationPreview: '**已经补齐窄窗说明**',
    turnCount: 2, checkpointCount: 0, status: 'done', providerSessionId: 'verified-claude',
    createdAt: '2026-11-25T02:00:00.000Z', updatedAt: '2026-11-25T03:00:00.000Z', archived: false,
  }
  const noResume: AgentSessionSummary = { ...base, id: 'recent-readonly', title: '整理安装问题', engine: 'codex', providerSessionId: undefined }
  const live: AgentSessionSummary = { ...base, id: 'recent-live', title: undefined, engine: 'codex', status: 'active', providerSessionId: 'verified-codex' }
  const rows = [base, noResume, live]
  let restored: AgentSessionSummary | undefined
  const sessionAliases: Record<string, string> = {}
  let providerTitle: string | undefined = '优化后台安装提示'
  const sessionEvents = new Set<(event: { type: string; sessionId?: string }) => void>()
  const state = {
    opened: [] as string[],
    resumed: [] as SessionContinueInput[],
    setProviderTitle: (title?: string) => { providerTitle = title },
    historyScans: 0,
    addLive: () => {
      const store = useWorkspaceStore.getState()
      store.addTerminalForWorkspace({
        id: 'live-agent', workspaceId: workspace.id, name: 'Codex', cwd: workspace.path, preset: 'codex',
        shell: 'powershell.exe', pid: 203, status: 'running',
      })
      store.addTerminalForWorkspace({
        id: 'live-shell', workspaceId: workspace.id, name: 'PowerShell', cwd: workspace.path, preset: 'shell',
        shell: 'powershell.exe', pid: 204, status: 'wait',
      })
      store.setActiveTerminal('live-shell')
    },
    backgroundUpdate: () => useWorkspaceStore.getState().updateTerminal('live-agent', { status: 'needs-approval', updatedAt: Date.now() }),
    closeLive: () => useWorkspaceStore.getState().removeTerminal('live-agent'),
    closeRestored: () => useWorkspaceStore.getState().removeTerminal('recent-restored-' + state.resumed.length),
  }
  Object.assign(window, { recentSessionFixture: state })
  Object.assign(window.electron.externalCli, {
    detect: async (toolId: string) => ({ toolId, installed: true, runnable: true, version: '1.0.0' }),
  })
  Object.assign(window.electron.session, {
    list: async () => rows,
    historyPage: async (request: SessionHistoryRequest) => selectSessionHistory(rows, request, 0, row => row),
    onEvent: (listener: (event: { type: string; sessionId?: string }) => void) => {
      sessionEvents.add(listener)
      return () => sessionEvents.delete(listener)
    },
    scanExternal: async () => { state.historyScans++; return { scanned: 0, imported: 0, updated: 0, skipped: 0 } },
    refreshLiveTitles: async (ids: string[]) => {
      if (!ids.includes('live-agent') || providerTitle === live.title) return
      live.title = providerTitle
      for (const listener of sessionEvents) listener({ type: 'updated', sessionId: live.id })
    },
    recent: async (query: RecentSessionQuery) => {
      const terminals = useWorkspaceStore.getState().terminals
      const bindings = Object.fromEntries(query.terminalIds.flatMap(id => {
        const item = terminals.find(terminal => terminal.id === id)
        if (item?.preset === 'codex') return [[id, live.id]]
        if (item?.preset === 'claude') return [[id, restored?.id ?? base.id]]
        return []
      }))
      return {
        sessions: structuredClone(restored ? [restored, noResume, live] : rows),
        bindings, sessionAliases: { ...sessionAliases },
      }
    },
    get: async (id: string) => {
      state.opened.push(id)
      const row = rows.find(item => item.id === id)
      return row ? { ...row, terminalIds: [], turns: [
        { id: 'first', kind: 'done', prompt: '初版说明是什么？', excerpt: '先列出主要入口。', startedAt: row.createdAt, endedAt: row.createdAt },
        { id: 'last', kind: 'done', prompt: row.firstPrompt, excerpt: row.conversationPreview, startedAt: row.updatedAt, endedAt: row.updatedAt },
      ] } : null
    },
    continue: async (input: SessionContinueInput) => {
      state.resumed.push(input)
      const terminalId = 'recent-restored-' + state.resumed.length
      restored = { ...base, id: 'restored-session-' + state.resumed.length, continuedFrom: input.sessionId, status: 'active' }
      for (const row of rows) {
        if (row.providerSessionId === restored.providerSessionId) sessionAliases[row.id] = restored.id
      }
      rows.push(restored)
      useWorkspaceStore.getState().addTerminalForWorkspace({
        id: terminalId, workspaceId: workspace.id, name: 'Claude Code', cwd: workspace.path, preset: 'claude',
        shell: 'powershell.exe', pid: 201, status: 'wait',
      })
      return { terminalId, sessionId: restored.id }
    },
  })
}
Object.assign(window.electron.terminal, {
  create: async () => { state.creates++; if (state.failTerminal) throw new Error('Fixture terminal failure'); return { pid: 100 + state.creates } },
})
Object.assign(window.electron.fileTree, { load: async () => params.has('projectReview') ? [
  { name: 'src', path: 'src', type: 'directory', loaded: true, children: [
    { name: 'App.tsx', path: 'src/App.tsx', type: 'file' },
    { name: 'Preview.tsx', path: 'src/Preview.tsx', type: 'file' },
    { name: 'styles.css', path: 'src/styles.css', type: 'file' },
  ] },
  ...['demo.html', 'package.json', 'README.md'].map(name => ({ name, path: name, type: 'file' })),
] : [{ name: 'README.md', path: 'README.md', type: 'file' }], children: async () => [] })
Object.assign(window.electron.file, { read: async () => state.failRead ? { error: 'Fixture read failure' } : { content: '# Intro project\n\nA file to read during onboarding.' } })
Object.assign(window.electron.window, {
  onEditorViewed: (callback: typeof viewed extends Set<infer T> ? T : never) => { viewed.add(callback); return () => viewed.delete(callback) },
  reportEditorViewed: (payload: { filePath: string; workspacePath: string }) => window.opener?.postMessage({ type: 'fixture:editor-viewed', payload }, location.origin),
  openEditor: async (payload: { filePath: string; workspacePath: string }) => {
    const query = new URLSearchParams({ editor: '1', editorFile: payload.filePath, workspacePath: payload.workspacePath })
    if (state.failRead) query.set('failRead', '1')
    window.open(`/onboarding.html?${query}`, 'intro-editor')
    return { success: true }
  },
})
window.addEventListener('message', event => {
  if (event.origin === location.origin && event.data?.type === 'fixture:editor-viewed') viewed.forEach(callback => callback(event.data.payload))
})
Object.assign(window, {
  onboardingFixture: {
    state,
    removeProject: () => useWorkspaceStore.getState().setActiveWorkspace(null),
    switchWorktree: () => useWorktreeStore.setState({ activePaths: { [workspace.id]: 'C:/another-worktree' } }),
    progress: () => useOnboardingStore.getState().record,
    occlusion: () => useBrowserOcclusionStore.getState().count,
  },
})
if (params.get('inspector') === 'files') {
  const unsubscribe = useWorkspaceStore.subscribe(state => {
    if (!state.activeWorkspaceId) return
    unsubscribe()
    useRightToolStore.getState().openTool('files')
  })
}
if (params.has('workbenchLoad')) (await import('./workbench-load')).installWorkbenchLoad()
if (params.has('remote')) await import('./remote-control')
await initI18n()
await changeLanguage(params.has('en') ? 'en' : 'zh-CN')
ReactDOM.createRoot(document.getElementById('root')!).render(params.has('editor') ? <StandaloneFileEditor /> : <App />)
