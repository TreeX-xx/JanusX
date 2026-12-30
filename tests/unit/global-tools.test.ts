import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGlobalToolsStore, GLOBAL_MARKDOWN_PANEL, removeToolExtensions } from '../../src/renderer/src/stores/global-tools'
import { useWorkspaceStore } from '../../src/renderer/src/stores/workspace'
import { extensionRegistry } from '../../src/renderer/src/extensions/registry'
import { useDraftCardStore } from '../../src/renderer/src/stores/draft-card'
import { initBrowserEventSubscriptions, useBrowserStore } from '../../src/renderer/src/stores/browser'
import { createTerminalPaneContent, getLeafPanes, type ExtensionPaneContent, type WorkspacePaneNode } from '../../src/renderer/src/lib/workspace-pane'
import type { BrowserSurfaceState } from '../../src/shared/ipc/browser'
import { useWorkbenchNavigation } from '../../src/renderer/src/stores/workbench-navigation'

const tools = () => useGlobalToolsStore.getState()
const workspace = () => useWorkspaceStore.getState()
const allTools = () => getLeafPanes(tools().paneTree).flatMap((leaf) => leaf.tabs)
const browser = {
  createSurface: vi.fn(async () => ({ success: true })),
  getState: vi.fn<(...args: unknown[]) => Promise<Partial<BrowserSurfaceState> | null>>(async () => null),
  openTab: vi.fn(async () => ({ success: true })),
  popOut: vi.fn(async () => ({ success: true })),
  onStateChanged: vi.fn(), onAgentControlChanged: vi.fn(() => () => {}),
}

function seedProject(id: string) {
  workspace().setActiveWorkspace(id)
  workspace().addTerminal({ id: `${id}-1`, workspaceId: id, cwd: '/', name: 'one', preset: 'shell', status: 'wait' })
  workspace().splitPane(workspace().focusedPaneId, 'horizontal')
  workspace().addTerminal({ id: `${id}-2`, workspaceId: id, cwd: '/', name: 'two', preset: 'shell', status: 'wait' })
  workspace().resizePane(workspace().paneTree!.id, 0.37)
  return workspace().paneTree!
}

beforeEach(() => {
  vi.clearAllMocks()
  browser.createSurface.mockResolvedValue({ success: true })
  browser.getState.mockResolvedValue(null)
  vi.stubGlobal('window', { electron: { browser } })
  useWorkbenchNavigation.setState({ superAgent: false })
  useWorkspaceStore.setState({ paneTree: null, activeWorkspaceId: null, terminals: [], terminalSnapshots: {},
    focusedPaneId: null, focusedTabId: null, activeTerminalId: null, workspaces: [] })
  useGlobalToolsStore.setState(useGlobalToolsStore.getInitialState())
  useDraftCardStore.getState().clearAll()
  useBrowserStore.setState({ surfaces: {} })
})
afterEach(() => vi.unstubAllGlobals())

describe('independent global tool layout', () => {
  const design: ExtensionPaneContent = { type: 'extension', id: 'design', viewId: 'extension:official.design/preview', scope: 'application', projectId: null }
  const figma: ExtensionPaneContent = { type: 'extension', id: 'figma', viewId: 'extension:official.figma/design', scope: 'project', projectId: null }

  it('restores tool selection, split ratios and collapse independently for sessions in the same project', () => {
    const project = seedProject('A')
    tools().attachBrowser('browser')
    tools().openMarkdown('A')
    tools().dropContent('browser:browser', tools().focusedPaneId!, 'left', 0.32)
    const original = tools().paneTree
    tools().setCollapsed(true)
    workspace().setActiveTerminal('A-1')
    expect(tools().paneTree).toBeNull()
    tools().openContent(design)
    tools().openContent(figma)
    tools().setPaneTab(tools().focusedPaneId!, design.id)
    const other = tools().paneTree
    workspace().setFocusedPane(getLeafPanes(project)[1].id)
    expect(tools().paneTree).toBe(original)
    expect(tools().collapsed).toBe(true)
    workspace().setActiveTerminal('A-1')
    expect(tools().paneTree).toBe(other)
    expect(tools().focusedTabId).toBe(design.id)
    expect(tools().collapsed).toBe(false)
    expect(tools().focused).toBe(false)
    workspace().removeTerminal('A-2')
    expect(tools().saved.has('terminal:A-2')).toBe(false)
  })

  it('gives SuperAgent a primary workspace with its own tools and keeps ordinary panes intact', () => {
    const project = seedProject('A')
    tools().openMarkdown('A')
    const original = tools().paneTree
    useWorkbenchNavigation.setState({ superAgent: true })
    expect(tools().paneTree).toBeNull()
    tools().openContent(design)
    tools().openContent(figma)
    tools().dropContent(design.id, tools().focusedPaneId!, 'bottom', 0.63)
    const previews = tools().paneTree
    expect(previews).toMatchObject({ direction: 'vertical', ratio: 0.63 })
    expect(workspace().paneTree).toBe(project)
    useWorkbenchNavigation.getState().navigate('workspace', 'A-2')
    expect(tools().paneTree).toBe(original)
    useWorkbenchNavigation.setState({ superAgent: true })
    expect(tools().paneTree).toBe(previews)
    expect(allTools().map(tab => tab.type)).toEqual(['extension', 'extension'])
    workspace().setActiveTerminal('A-2')
    expect(useWorkbenchNavigation.getState().superAgent).toBe(false)
    expect(tools().paneTree).toBe(original)
  })

  it('restores a borrowed tool’s previous selection and collapse state when unpinned', () => {
    seedProject('A')
    tools().openContent(design)
    tools().openContent(figma)
    tools().setPaneTab(tools().focusedPaneId!, design.id)
    tools().setCollapsed(true)
    workspace().setActiveTerminal('A-1')
    tools().attachBrowser('shared')
    tools().pinTool(allTools()[0])
    workspace().setActiveTerminal('A-2')
    expect(tools().focusedTabId).toBe('browser:shared')
    expect(tools().collapsed).toBe(false)
    tools().pinTool(null)
    expect(tools().focusedTabId).toBe(design.id)
    expect(tools().collapsed).toBe(true)
    expect(allTools()).toEqual([design, figma])
    workspace().setActiveTerminal('A-1')
    expect(tools().focusedTabId).toBe('browser:shared')
  })

  it('closes a workspace extension only in the selected session', () => {
    seedProject('A')
    tools().openContent(design)
    workspace().setActiveTerminal('A-1')
    tools().openContent(design)
    removeToolExtensions(tab => tab.viewId === design.viewId)
    expect(allTools()).toEqual([])
    workspace().setActiveTerminal('A-2')
    expect(allTools()).toEqual([design])
  })

  it('keeps a pinned browser across sessions and drops destroyed surfaces from parked layouts', () => {
    seedProject('A')
    tools().attachBrowser('shared')
    tools().pinTool(allTools()[0])
    workspace().setActiveTerminal('A-1')
    expect(tools().focusedTabId).toBe('browser:shared')
    tools().forgetBrowser('shared')
    expect(tools().pinnedTool).toBeNull()
    workspace().setActiveTerminal('A-2')
    expect(allTools()).toEqual([])
  })

  it('keeps the Figma design tool beside the selected project and out of restored terminal panes', () => {
    const view = 'extension:official.figma/design'
    const unregister = extensionRegistry.register({ id: 'official.figma', views: [
      { id: 'design', title: 'Figma', scope: 'project', location: 'workspace', component: () => null },
    ] })
    try {
      const project = seedProject('A')
      const terminalId = workspace().activeTerminalId
      workspace().openExtensionView(view)
      const [figma] = allTools()
      expect(figma).toMatchObject({ type: 'extension', viewId: view, scope: 'project' })
      expect(workspace().paneTree).toBe(project)
      expect(workspace().activeTerminalId).toBe(terminalId)
      tools().setCollapsed(true)
      workspace().openExtensionView(view)
      expect(allTools()).toEqual([figma])
      expect(tools().collapsed).toBe(false)

      const leaf = getLeafPanes(project)[0]
      const legacy = { type: 'extension', viewId: view, scope: 'project', projectId: 'A',
        id: 'extension-pane:extension:official.figma/design:project:A' } as const
      useWorkspaceStore.setState({ paneTree: { ...leaf, tabs: [...leaf.tabs, legacy], activeTabId: legacy.id } })
      workspace().setActiveWorkspace('B')
      workspace().openExtensionView(view)
      expect(allTools()).toEqual([figma])
      workspace().setActiveWorkspace('A')
      expect(getLeafPanes(workspace().paneTree)[0].tabs).toEqual(leaf.tabs)
      tools().attachBrowser('other')
      workspace().removeWorkspace('A')
      expect(tools().browserSurfaceId).toBe('other')
      workspace().openExtensionView(view)
      expect(allTools()).toHaveLength(0)
    } finally { unregister() }
  })

  it('preserves both project trees, independent tool layouts and outer ratio through A → B → A', () => {
    const b = seedProject('B')
    const a = seedProject('A')
    workspace().openMarkdownInWorkspace()
    tools().attachBrowser('browser')
    tools().dropContent('browser:browser', tools().focusedPaneId!, 'right', 0.6)
    tools().setProjectRatio(0.7)
    const globalTree = tools().paneTree
    workspace().setActiveWorkspace('B')
    expect(workspace().paneTree).toEqual(b)
    expect(tools().paneTree).toBeNull()
    expect(tools().projectRatio).toBe(0.7)
    workspace().setActiveWorkspace('A')
    expect(workspace().paneTree).toEqual(a)
    expect(tools().paneTree).toBe(globalTree)
    expect(tools().markdownScopeId).toBe('A')
    expect(Object.values(workspace().terminalSnapshots).every((snapshot) =>
      getLeafPanes(snapshot.paneTree).every((leaf) => leaf.tabs.every((tab) => tab.type === 'terminal')))).toBe(true)
  })

  it('discards parked layouts when a project is deleted', () => {
    seedProject('A')
    workspace().openMarkdownInWorkspace()
    workspace().setActiveTerminal('A-1')
    tools().attachBrowser('browser')
    workspace().removeWorkspace('A')
    expect(workspace().paneTree).toBeNull()
    expect(tools().paneTree).toBeNull()
    expect(tools().browserSurfaceId).toBe('browser')
    expect([...tools().saved.keys()]).not.toContain('terminal:A-2')
  })

  it('reopens the selected scope and retains drafts after closing the Markdown presentation', () => {
    workspace().setActiveWorkspace('A')
    workspace().openMarkdownInWorkspace()
    const drafts = useDraftCardStore.getState()
    const id = drafts.addDraft('A')
    drafts.updateDraft('A', id, { content: 'preserved' })
    tools().closePaneTab(tools().focusedPaneId!, `markdown:${GLOBAL_MARKDOWN_PANEL}`)
    workspace().setActiveWorkspace('B')
    workspace().openMarkdownInWorkspace()
    expect(tools().markdownScopeId).toBe('B')
    expect(useDraftCardStore.getState().drafts.A[0].content).toBe('preserved')
    tools().setCollapsed(true)
    workspace().openMarkdownInWorkspace()
    expect(tools().collapsed).toBe(false)
    expect(allTools()).toHaveLength(1)
  })

  it('rejects drops in both directions across region boundaries', () => {
    seedProject('A')
    workspace().openMarkdownInWorkspace()
    tools().attachBrowser('browser')
    const project = workspace().paneTree
    const globalTree = tools().paneTree
    const globalPane = tools().focusedPaneId!
    const projectPane = workspace().focusedPaneId!
    workspace().movePaneTabToIndex('terminal:A-1', globalPane, 0)
    workspace().moveTerminalToPane('A-1', globalPane)
    workspace().splitPaneWithTerminal('A-1', globalPane, 'right')
    workspace().movePaneContentToPane('browser:browser', projectPane)
    tools().dropContent('browser:browser', projectPane, 'right')
    tools().movePaneTabToIndex('terminal:A-1', globalPane, 0)
    tools().openContent(createTerminalPaneContent('A-1', 'A'))
    expect(workspace().paneTree).toBe(project)
    expect(tools().paneTree).toBe(globalTree)
  })

  it('splits, merges and closes tools without modifying project panes', () => {
    const project = seedProject('A')
    tools().openMarkdown('A')
    tools().attachBrowser('browser')
    const originalPane = tools().focusedPaneId!
    tools().dropContent('browser:browser', originalPane, 'bottom', 0.4)
    expect(getLeafPanes(tools().paneTree)).toHaveLength(2)
    tools().collapsePaneLayout()
    expect(getLeafPanes(tools().paneTree)).toHaveLength(1)
    expect(tools().focusedTabId).toBe('browser:browser')
    tools().closePaneTab(tools().focusedPaneId!, `markdown:${GLOBAL_MARKDOWN_PANEL}`)
    expect(allTools()).toHaveLength(1)
    expect(workspace().paneTree).toBe(project)
  })

  it('does not split a sole tool against itself', () => {
    tools().attachBrowser('browser')
    const tree = tools().paneTree
    tools().dropContent('browser:browser', tools().focusedPaneId!, 'right')
    expect(tools().paneTree).toBe(tree)
  })
})

describe('browser singleton lifetime', () => {
  it('deduplicates concurrent creation even across workspace switches and preserves additional URLs', async () => {
    let finish!: (value: { success: boolean }) => void
    browser.createSurface.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const first = tools().openBrowser('https://first.example')
    workspace().setActiveWorkspace('B')
    const second = tools().openBrowser('https://second.example')
    finish({ success: true })
    await Promise.all([first, second])
    expect(browser.createSurface).toHaveBeenCalledTimes(1)
    expect(browser.openTab).toHaveBeenCalledWith(tools().browserSurfaceId, 'https://second.example')
    expect(allTools()).toHaveLength(1)
    expect(workspace().paneTree).toBeNull()
  })

  it('routes a late browser creation to its original session without revealing it over SuperAgent', async () => {
    let finish!: (value: { success: boolean }) => void
    browser.createSurface.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const pending = tools().openBrowser()
    useWorkbenchNavigation.setState({ superAgent: true })
    finish({ success: true })
    await pending
    expect(tools().paneTree).toBeNull()
    useWorkbenchNavigation.setState({ superAgent: false })
    expect(allTools()).toMatchObject([{ type: 'browser', surfaceId: tools().browserSurfaceId }])
  })

  it('permits retry after a failed creation', async () => {
    browser.createSurface.mockResolvedValueOnce({ success: false })
    await tools().openBrowser()
    expect(tools().browserSurfaceId).toBeNull()
    await tools().openBrowser()
    expect(browser.createSurface).toHaveBeenCalledTimes(2)
    expect(allTools()).toHaveLength(1)
  })

  it('focuses the popped-out singleton instead of creating a second browser', async () => {
    tools().attachBrowser('browser')
    tools().closePaneTab(tools().focusedPaneId!, 'browser:browser')
    browser.getState.mockResolvedValue({ surfaceId: 'browser', carrier: 'window' })
    await tools().openBrowser()
    expect(browser.popOut).toHaveBeenCalledWith('browser', undefined)
    expect(browser.createSurface).not.toHaveBeenCalled()
    expect(tools().paneTree).toBeNull()
    expect(tools().browserSurfaceId).toBe('browser')
  })

  it('reattaches without a workspace, ignores unowned surfaces, and clears destroyed identity', () => {
    let onState!: (state: BrowserSurfaceState) => void
    browser.onStateChanged.mockImplementation((handler) => { onState = handler; return () => {} })
    const off = initBrowserEventSubscriptions()
    const state = { surfaceId: 'browser', carrier: 'window', tabs: [], activeTabId: null, agentControlled: false } as BrowserSurfaceState
    tools().attachBrowser('browser')
    tools().closePaneTab(tools().focusedPaneId!, 'browser:browser')
    onState(state)
    onState({ ...state, carrier: 'pane' })
    expect(allTools()).toHaveLength(1)
    expect(workspace().paneTree).toBeNull()
    const tree: WorkspacePaneNode | null = tools().paneTree
    onState({ ...state, surfaceId: 'integration:cpa' })
    onState({ ...state, surfaceId: 'integration:cpa', carrier: 'pane' })
    expect(tools().paneTree).toBe(tree)
    onState({ ...state, destroyed: true })
    expect(tools().paneTree).toBeNull()
    expect(tools().browserSurfaceId).toBeNull()
    off()
  })
})
