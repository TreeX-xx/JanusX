import { watchPreviewAnchors } from '@/lib/preview-anchors'
import { AuxiliaryPanelButtons, RightPanelToggle } from '@/components/right-tools/AuxiliaryPanelButtons'
import { RightDock } from '../../../src/renderer/src/components/right-tools/RightDock'
import { getWorkspaceDockLayout } from '../../../src/renderer/src/lib/auxiliary-layout'
import { connectEditorToolPane } from '@/lib/editor-tool-pane'
import { useEditorStore } from '../../../src/renderer/src/stores/editor'
import { useRightToolStore } from '../../../src/renderer/src/stores/right-tools'
import { useAppStore } from '../../../src/renderer/src/stores/app'
import dockStyles from '../../../src/renderer/src/components/right-tools/RightDock.module.css'
import React, { Profiler, useEffect, useLayoutEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { TerminalArea } from '../../../src/renderer/src/components/TerminalArea'
import { TitlebarToolGroup } from '../../../src/renderer/src/components/TitlebarToolGroup'
import { installElectronApiFallback } from '../../../src/renderer/src/lib/electron-api-fallback'
import { useWorkspaceStore } from '../../../src/renderer/src/stores/workspace'
import { useGlobalToolsStore } from '../../../src/renderer/src/stores/global-tools'
import { extensionRegistry, openExtensionView } from '../../../src/renderer/src/extensions'
import { useDraftCardStore } from '../../../src/renderer/src/stores/draft-card'
import { useBrowserStore } from '../../../src/renderer/src/stores/browser'
import { useThemeStore } from '../../../src/renderer/src/stores/theme'
import { changeLanguage, initI18n } from '../../../src/renderer/src/i18n'
import type { BrowserBounds, BrowserSurfaceState } from '../../../src/shared/ipc/browser'
import { Sidebar } from '@/components/Sidebar'
import { openBesideSuperAgent } from '@/lib/superagent-navigation'
import { JanusChatProvider } from '@/components/janus/JanusChatProvider'
import { SuperAgentWorkbenchProvider } from '@/components/janus/SuperAgentWorkersTool'
import { usePluginSnapshot } from '@/extensions/plugin-snapshot'
import { CODEX_CONVERSATION_CAPABILITIES } from '../../../src/shared/conversation-display'
import { openSuperAgent } from '@/lib/superagent-navigation'
import type { InstalledPlugin } from '@janusx/plugin-sdk'
import '../../../src/renderer/src/styles/globals.css'
import '../../../src/renderer/src/styles/themes.generated.css'
import '../../../src/renderer/src/styles/theme-hovers.css'
import '../../../src/renderer/src/components/janus/janus-island.css'

installElectronApiFallback()
if (new URLSearchParams(location.search).has('preview')) {
  const owners = new Set<string>()
  let notify: (owners: string[]) => void
  const preview = {
    open(owner: string) { owners.add(owner); notify([...owners]) },
    onOwners(listener: typeof notify) { notify = listener; return () => {} },
    layout(anchors: unknown[]) { Object.assign(window, { previewAnchors: anchors }) },
  }
  Object.assign(window.electron, { windowPreview: preview })
  watchPreviewAnchors(window.electron.windowPreview!)
}
const language = new URLSearchParams(location.search).get('lang') === 'zh-CN' ? 'zh-CN' : 'en'
Object.assign(window.electron.system, { getLanguage: async () => language, setLanguage: async () => undefined })
useThemeStore.getState().applyExternal(new URLSearchParams(location.search).get('theme') ?? 'planche')
const surface: BrowserSurfaceState = {
  surfaceId: 'browser', carrier: 'pane', tabs: [{ tabId: 'page', url: 'https://example.com/',
    title: 'Reference browser', isLoading: false, canGoBack: false, canGoForward: false }],
  activeTabId: 'page', agentControlled: false,
}
const bounds: BrowserBounds[] = []
Object.assign(window.electron.browser, {
  getState: async () => surface,
  setBounds: async (_id: string, value: BrowserBounds) => { bounds.push(value) },
})
useBrowserStore.getState().applySurfaceState(surface)
const workspace = useWorkspaceStore.getState()
const stressUsage = new URLSearchParams(location.search).has('stressUsage')
workspace.setWorkspaces(['A', 'B', 'Empty'].map((id) => ({ id, name: stressUsage && id === 'A' ? '很长的项目名称 — A project with a very long workspace name' : `Project ${id}`, path: `C:/${id}`, clis: [],
  layout: { mode: 'tabs', positions: [] }, createdAt: new Date().toISOString() })))
for (const id of ['A', 'B']) {
  workspace.setActiveWorkspace(id)
  workspace.addTerminal({ id: `${id}-1`, workspaceId: id, cwd: `C:/${id}`, preset: 'shell', name: `${id} one`, status: 'wait' })
  if (id === 'B') {
    workspace.splitPane(useWorkspaceStore.getState().focusedPaneId, 'horizontal')
    workspace.addTerminal({ id: 'B-2', workspaceId: id, cwd: `C:/${id}`, preset: 'shell', name: 'B two', status: 'wait' })
    workspace.resizePane(useWorkspaceStore.getState().paneTree!.id, .35)
  }
}
workspace.setActiveWorkspace('A')
if (stressUsage) {
  workspace.addTerminal({ id: 'A-2', workspaceId: 'A', cwd: 'C:/A', preset: 'shell', name: 'A two', status: 'wait' })
  workspace.setActiveTerminal('A-1')
}
workspace.updateTerminal('A-1', { preset: 'codex', detectedModel: 'a-very-long-model-name-with-a-large-context-window',
  contextTokens: 4000, contextWindowTokens: 200000, telemetryUpdatedAt: Date.now() })
if (new URLSearchParams(location.search).has('chat')) {
  window.electron.externalCli.detect = async toolId => ({ toolId, installed: true, runnable: true, version: '1.0' })
  Object.assign(window.electron.terminal, { create: async () => ({ pid: 43 }) })
  useAppStore.getState().setExpandedWorkspaceIds(() => ['A', 'B'])
  workspace.updateTerminal('A-1', { pid: 42, conversationEnabled: true, conversationInitialView: 'conversation' })
  window.electron.terminal.conversation = async id => ({
    id, engine: 'codex', capabilities: CODEX_CONVERSATION_CAPABILITIES, revision: 1, mode: 'conversation',
    controlEpoch: 0, connection: 'ready', threadId: id, turnId: null, submitting: false,
    items: [{ id: '1', turnId: '1', type: 'agentMessage', text: 'Session message', status: 'completed' }],
    approvals: [], needsTerminal: false, truncated: false, model: null, effort: null, models: [],
    modelsLoading: false, settingsUpdating: false,
  })
}
workspace.openMarkdownInWorkspace()
const draft = useDraftCardStore.getState().addDraft('A')
useDraftCardStore.getState().updateDraft('A', draft, { content: 'Document from project A', title: 'Project A notes' })
useGlobalToolsStore.getState().attachBrowser('browser')
const withSidebar = new URLSearchParams(location.search).has('sidebar')
const withCompanion = new URLSearchParams(location.search).has('companion')
if (withCompanion) {
  usePluginSnapshot.setState({ plugins: [{
    manifest: { id: 'official.superagent' }, source: { kind: 'official' }, projectScope: 'all', enabled: true, state: 'ready',
  } as InstalledPlugin] })
  extensionRegistry.register({ id: 'official.design', views: [{
    id: 'preview', title: 'Design', location: 'workspace', scope: 'application', component: () => <input aria-label="Design preview draft" />,
  }] })
  extensionRegistry.register({ id: 'official.figma', views: [{
    id: 'design', title: 'Figma', location: 'workspace', scope: 'project', component: () => <input aria-label="Figma preview draft" />,
  }] })
  useGlobalToolsStore.getState().setProjectRatio(.5)
  if (!withSidebar) openSuperAgent()
}
if (new URLSearchParams(location.search).has('overflow')) {
  const titles = ['Component design library', 'Plugin configuration editor', 'Container management']
  extensionRegistry.register({ id: 'fixture.tools', views: titles.map((title, index) => ({
    id: `view-${index}`, title, location: 'workspace', scope: 'application', component: () => <p>{title}</p>,
  })) })
  titles.forEach((_, index) => openExtensionView(`extension:fixture.tools/view-${index}`))
}
const renderWork: number[] = []
const draftInputs: string[] = []
Object.assign(window.electron.file, {
  read: async (path: string) => ({ content: path.endsWith('/long.md')
    ? 'Long document\n\n'.repeat(100)
    : '# File preview\n\nKeep this draft and its selected mode.' }),
  save: async () => ({ success: true }),
})
function MeasuredTerminalArea() {
  return <Profiler id="terminal-area" onRender={(_id, _phase, duration) => { renderWork.push(duration) }}><TerminalArea /></Profiler>
}
Object.assign(window, { toolsFixture: {
  prepareAgent: (chat: boolean) => {
    Object.assign(window.electron.terminal, {
      input: (_id: string, text: string) => draftInputs.push(text),
      conversation: async () => ({ mode: 'conversation' }),
    })
    workspace.updateTerminal('A-1', { conversationEnabled: chat, conversationDraft: 'Existing draft' })
  },
  agentInput: () => ({ draft: useWorkspaceStore.getState().terminals.find(row => row.id === 'A-1')?.conversationDraft, draftInputs }),
  openMarkdown: () => workspace.openMarkdownInWorkspace(),
  attachBrowser: () => useGlobalToolsStore.getState().attachBrowser('browser'),
  openPreview: (view: 'design' | 'figma') => openBesideSuperAgent(view === 'design' ? 'extension:official.design/preview' : 'extension:official.figma/design', 'A'),
  resizeTools: (ratio: number) => useGlobalToolsStore.getState().setProjectRatio(ratio),
  resetRenderWork: () => { renderWork.length = 0 },
  renderWork: () => renderWork,
  state: () => ({ project: useWorkspaceStore.getState().paneTree, tools: useGlobalToolsStore.getState().paneTree,
    terminals: useWorkspaceStore.getState().terminals.map(item => item.id),
    ratio: useGlobalToolsStore.getState().projectRatio, scope: useGlobalToolsStore.getState().markdownScopeId,
    bounds, collapsed: useGlobalToolsStore.getState().collapsed }),
  clearBounds: () => { bounds.length = 0 },
  switch: (id: string | null) => workspace.setActiveWorkspace(id),
  selectTerminal: (id: string) => workspace.setActiveTerminal(id),
  removeTerminal: (id: string) => workspace.removeTerminal(id),
  openEditor: (name = 'preview.md') => {
    const scope = 'C:/' + useWorkspaceStore.getState().activeWorkspaceId
    return useEditorStore.getState().openFile(scope + '/' + name, scope)
  },
  closeEditor: () => useEditorStore.getState().closePanel(),
  editorState: () => {
    const editor = useEditorStore.getState()
    return { files: editor.openFiles, activeFileId: editor.activeFileId }
  },
} })
const withDock = new URLSearchParams(location.search).has('dock')
// This harness exercises the reserved column alongside other resizable panes.
useRightToolStore.setState({ openToolIds: ['files'], activeToolId: 'files', inspectorWidth: 360, pinned: withDock })
useAppStore.setState({ panelCollapsed: true })
function WorkspaceWithDock() {
  const [width, setWidth] = useState(window.innerWidth)
  const [resizing, setResizing] = useState(false)
  const panelCollapsed = useAppStore(s => s.panelCollapsed)
  const { pinned, inspectorWidth, activeToolId } = useRightToolStore()
  const projectTree = useWorkspaceStore(s => s.paneTree)
  const projectId = useWorkspaceStore(s => s.activeWorkspaceId)
  useLayoutEffect(connectEditorToolPane, [])
  useLayoutEffect(() => { useEditorStore.getState().switchScope(projectId ? 'C:/' + projectId : null) }, [projectId])
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const layout = getWorkspaceDockLayout({
    availableWidth: width, panelCollapsed, pinned, inspectorWidth, hasActiveTool: !!activeToolId,
    hasProject: projectId !== null || projectTree !== null, projectTree,
  })
  return <div data-testid="combined-workspace" className={dockStyles.workbenchGrid} data-resizing={resizing}
    style={{ display: 'grid', flex: 1, minHeight: 0, gridTemplateColumns: `minmax(320px, 1fr) ${layout.dockWidth}px` }}>
    <div style={{ minWidth: 0, minHeight: 0 }}><TerminalArea auxiliaryControls /></div>
    <RightDock effectiveCollapsed={layout.effectiveCollapsed} effectiveMaxWidth={layout.effectiveMaxWidth}
      forcedCollapsed={layout.responsiveAutoCollapsed} onResizingChange={setResizing} />
  </div>
}
await initI18n()
await changeLanguage(language)
const workbench =
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--shell-canvas)', color: 'var(--shell-text)' }}>
      <nav style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 24, padding: 12 }}>
        {['A', 'B', 'Empty'].map((id) => <button key={id} onClick={() => workspace.setActiveWorkspace(id)}>Project {id}</button>)}
        <button onClick={() => workspace.setActiveWorkspace(null)}>No project</button>
        <TitlebarToolGroup />
        {withDock && <><RightPanelToggle /><AuxiliaryPanelButtons /></>}
        {withDock && <button onClick={() => useAppStore.getState().togglePanel()}>Toggle right workspace</button>}
      </nav>
      {withDock ? <WorkspaceWithDock /> : <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {withSidebar && <><style>{'.workspace-sidebar { width: 220px; }'}</style><Sidebar /></>}
        <div style={{ flex: 1, minWidth: 0 }}><MeasuredTerminalArea /></div>
      </div>}
    </div>
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{withCompanion
    ? <JanusChatProvider><SuperAgentWorkbenchProvider>{workbench}</SuperAgentWorkbenchProvider></JanusChatProvider>
    : workbench}</React.StrictMode>,
)
