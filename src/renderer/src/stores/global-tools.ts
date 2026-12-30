// weave:workbench-splits — tool layouts follow sessions. Native resources still belong to the window.
import { create } from 'zustand'
import {
  activatePaneTab, addPaneContentToTree, closePaneTab, collapsePaneTree,
  createBrowserPaneContent, createMarkdownPaneContent, findLeafPane, findPaneContent,
  getLeafPanes, getPaneContentById, insertPaneContentAtIndex, isAvailableExtensionPane,
  removePaneContentFromTree, reorderPaneTab, resizeSplitPane, resolvePaneFocus, splitPaneTree, usesToolPane,
  type ExtensionPaneContent, type PaneContent, type PaneDropEdge, type WorkspacePaneNode,
} from '@/lib/workspace-pane'
import { createBrowserSurface, getBrowserSurfaceState, openBrowserTab, popOutBrowserSurface } from '@/services/browser'
import { extensionRegistry } from '@/extensions/registry'
import { GLOBAL_PANE_SCOPE } from '@/lib/workspace-front-surface'

export const GLOBAL_MARKDOWN_PANEL = 'global-markdown'
const newId = () => `tools-${crypto.randomUUID()}`
let browserOpening: Promise<string | undefined> | null = null

interface ToolLayout {
  paneTree: WorkspacePaneNode | null
  focusedPaneId: string | null
  focusedTabId: string | null
  collapsed: boolean
  markdownScopeId: string | null
  activeFileId: string | null
}
const emptyLayout: ToolLayout = {
  paneTree: null, focusedPaneId: null, focusedTabId: null, collapsed: false, markdownScopeId: null, activeFileId: null,
}

interface GlobalToolsStore extends ToolLayout {
  sessionId: string
  saved: Map<string, ToolLayout>
  focused: boolean
  projectRatio: number
  browserSurfaceId: string | null
  pinnedTool: PaneContent | null
  borrowedTool: Pick<ToolLayout, 'focusedPaneId' | 'focusedTabId' | 'collapsed'> | null
  pinTool: (tab: PaneContent | null) => void
  switchSession: (id: string, inherit?: boolean) => void
  discardSessions: (ids: string[]) => void
  openContent: (content: PaneContent, background?: boolean) => void
  openBrowser: (url?: string) => Promise<void>
  attachBrowser: (surfaceId: string, owner?: string) => void
  forgetBrowser: (surfaceId: string, detached?: boolean) => void
  openMarkdown: (scopeId: string | null) => void
  setMarkdownScope: (scopeId: string) => void
  setCollapsed: (collapsed: boolean) => void
  setProjectRatio: (ratio: number) => void
  setFocused: (focused: boolean) => void
  setFocusedPane: (paneId: string) => void
  setPaneTab: (paneId: string, tabId: string) => void
  closePaneTab: (paneId: string, tabId: string) => void
  collapsePaneLayout: () => void
  resizePane: (id: string, ratio: number) => void
  reorderPaneTab: (paneId: string, tabId: string, index: number) => void
  movePaneTabToIndex: (contentId: string, paneId: string, index: number) => void
  dropContent: (contentId: string, paneId: string, edge: PaneDropEdge | null, ratio?: number) => void
}

function treeState(paneTree: WorkspacePaneNode | null, paneId: string | null, tabId: string | null) {
  const focus = resolvePaneFocus(paneTree, paneId, tabId)
  return { paneTree, focusedPaneId: focus.paneId, focusedTabId: focus.tabId }
}

function layoutOf(state: ToolLayout): ToolLayout {
  const { paneTree, focusedPaneId, focusedTabId, collapsed, markdownScopeId, activeFileId } = state
  return { paneTree, focusedPaneId, focusedTabId, collapsed, markdownScopeId, activeFileId }
}

function removeTab(layout: ToolLayout, id: string): ToolLayout {
  if (!findPaneContent(layout.paneTree, id).paneId) return layout
  const tree = removePaneContentFromTree(layout.paneTree, id)
  return { ...layout, ...treeState(tree, layout.focusedPaneId, layout.focusedTabId) }
}

// A pinned tab is temporary in sessions that did not have it. Removing it
// restores the prior selection unless the user chose another tool meanwhile.
function localLayout(state: GlobalToolsStore): ToolLayout {
  const layout = layoutOf(state)
  const { borrowedTool, pinnedTool } = state
  if (!borrowedTool || !pinnedTool) return layout
  const local = removeTab(layout, pinnedTool.id)
  if (layout.focusedTabId !== pinnedTool.id) return local
  const { focusedPaneId, focusedTabId, collapsed } = borrowedTool
  const tree = focusedPaneId ? activatePaneTab(local.paneTree, focusedPaneId, focusedTabId) : local.paneTree
  return { ...local, ...treeState(tree, focusedPaneId, focusedTabId), collapsed: layout.collapsed || collapsed }
}

export const useGlobalToolsStore = create<GlobalToolsStore>((set, get) => ({
  ...emptyLayout, sessionId: 'workspace:', saved: new Map(), focused: false, projectRatio: 0.62,
  browserSurfaceId: null, pinnedTool: null, borrowedTool: null,
  pinTool: pinnedTool => set(state => ({ ...localLayout(state), pinnedTool, borrowedTool: null })),
  switchSession: (sessionId, inherit) => {
    const state = get()
    if (sessionId === state.sessionId) return
    const saved = new Map(state.saved)
    const outgoing = localLayout(state)
    if (!inherit) saved.set(state.sessionId, outgoing)
    let next = saved.get(sessionId) ?? (inherit ? outgoing : emptyLayout)
    saved.delete(sessionId)
    let borrowedTool = null
    const pin = state.pinnedTool
    if (pin && !(sessionId === 'workspace:' && pin.type === 'extension' && pin.scope === 'project')) {
      if (!findPaneContent(next.paneTree, pin.id).paneId) {
        const { focusedPaneId, focusedTabId, collapsed } = next
        borrowedTool = { focusedPaneId, focusedTabId, collapsed }
      }
      const { tree, focus } = addPaneContentToTree(next.paneTree, next.focusedPaneId, pin, newId())
      next = { ...next, ...treeState(tree, focus.paneId, pin.id), collapsed: false }
    }
    set({ ...next, sessionId, saved, borrowedTool, focused: false })
  },
  discardSessions: ids => {
    if (!ids.some(id => get().saved.has(id))) return
    const saved = new Map(get().saved)
    for (const id of ids) saved.delete(id)
    set({ saved })
  },
  openContent: (content, background = false) => {
    if (content.type === 'terminal' || (content.type === 'extension' && !usesToolPane(content.viewId, content.scope))) return
    const state = get()
    const result = addPaneContentToTree(state.paneTree, state.focusedPaneId, content, newId())
    if (background) {
      const previous = findLeafPane(state.paneTree, result.focus.paneId)
      const tree = previous?.activeTabId ? activatePaneTab(result.tree, previous.id, previous.activeTabId) : result.tree
      set(treeState(tree, state.focusedPaneId, state.focusedTabId))
    } else {
      set({ ...treeState(result.tree, result.focus.paneId, result.focus.tabId), focused: true, collapsed: false })
    }
  },
  openBrowser: async (url) => {
    const owner = get().sessionId
    if (browserOpening) {
      const pane = await browserOpening
      if (pane && get().browserSurfaceId === pane) get().attachBrowser(pane, owner)
      const id = get().browserSurfaceId
      if (url && id) await openBrowserTab(id, url)
      return
    }
    browserOpening = (async () => {
      const existing = get().browserSurfaceId
      if (existing) {
        const result = await getBrowserSurfaceState(existing)
        if (result && !result.destroyed) {
          if (result.carrier === 'window') await popOutBrowserSurface(existing)
          else get().attachBrowser(existing, owner)
          if (url) await openBrowserTab(existing, url)
          return result.carrier === 'window' ? undefined : existing
        }
        get().forgetBrowser(existing)
      }
      const id = crypto.randomUUID()
      const result = await createBrowserSurface(id, 'pane', url)
      if (!result.success) return
      get().attachBrowser(id, owner)
      return id
    })()
    try { await browserOpening } finally { browserOpening = null }
  },
  attachBrowser: (surfaceId, owner = get().sessionId) => {
    if (get().browserSurfaceId && get().browserSurfaceId !== surfaceId) return
    const content = createBrowserPaneContent(surfaceId)
    if (owner !== get().sessionId) {
      const saved = new Map(get().saved)
      const layout = saved.get(owner)
      if (layout) {
        const { tree, focus } = addPaneContentToTree(layout.paneTree, layout.focusedPaneId, content, newId())
        saved.set(owner, { ...layout, ...treeState(tree, focus.paneId, content.id), collapsed: false })
      }
      set({ browserSurfaceId: surfaceId, saved })
      return
    }
    set({ browserSurfaceId: surfaceId })
    get().openContent(content)
  },
  forgetBrowser: (surfaceId, detached = false) => {
    if (get().browserSurfaceId !== surfaceId) return
    removeMatchingTools(tab => tab.type === 'browser' && tab.surfaceId === surfaceId)
    if (!detached) set({ browserSurfaceId: null })
  },
  openMarkdown: (scopeId) => {
    if (get().markdownScopeId === null) set({ markdownScopeId: scopeId ?? GLOBAL_PANE_SCOPE })
    get().openContent(createMarkdownPaneContent(GLOBAL_MARKDOWN_PANEL))
  },
  setMarkdownScope: (markdownScopeId) => set({ markdownScopeId }),
  setCollapsed: (collapsed) => {
    set({ collapsed, focused: !collapsed })
  },
  setProjectRatio: (ratio) => { if (Number.isFinite(ratio)) set({ projectRatio: Math.max(0.2, Math.min(0.8, ratio)) }) },
  setFocused: (focused) => set({ focused }),
  setFocusedPane: (paneId) => {
    if (!findLeafPane(get().paneTree, paneId)) return
    set({ ...treeState(get().paneTree, paneId, null), focused: true })
  },
  setPaneTab: (paneId, tabId) => {
    if (!findLeafPane(get().paneTree, paneId)?.tabs.some((tab) => tab.id === tabId)) return
    set({ ...treeState(activatePaneTab(get().paneTree, paneId, tabId), paneId, tabId), focused: true })
  },
  // Detaching the browser pane for pop-out deliberately retains its singleton identity.
  closePaneTab: (paneId, tabId) => {
    const state = get()
    const paneTree = closePaneTab(state.paneTree, paneId, tabId)
    set({ ...treeState(paneTree, paneId, null), ...(!paneTree ? { focused: false } : {}),
      ...(tabId === state.pinnedTool?.id ? { pinnedTool: null, borrowedTool: null } : {}) })
  },
  collapsePaneLayout: () => {
    const state = get()
    const result = collapsePaneTree(state.paneTree, null)
    const paneId = findPaneContent(result.tree, state.focusedTabId ?? '').paneId
    set({ ...treeState(paneId ? activatePaneTab(result.tree, paneId, state.focusedTabId) : result.tree, paneId, state.focusedTabId) })
  },
  resizePane: (id, ratio) => set({ paneTree: resizeSplitPane(get().paneTree, id, ratio) }),
  reorderPaneTab: (paneId, tabId, index) => {
    const paneTree = reorderPaneTab(get().paneTree, paneId, tabId, index)
    set(treeState(paneTree, paneId, tabId))
  },
  movePaneTabToIndex: (contentId, paneId, index) => {
    const state = get()
    const content = getPaneContentById(state.paneTree, contentId)
    if (!content || !findLeafPane(state.paneTree, paneId)) return
    const result = insertPaneContentAtIndex(state.paneTree, paneId, content, index, newId())
    set({ ...treeState(result.tree, result.focus.paneId, contentId) })
  },
  dropContent: (contentId, paneId, edge, ratio = 0.5) => {
    const state = get()
    const content = getPaneContentById(state.paneTree, contentId)
    const target = findLeafPane(state.paneTree, paneId)
    if (!content || !target) return
    if (!edge) { get().movePaneTabToIndex(contentId, paneId, target.tabs.length); return }
    // A sole tab cannot split against itself; removing it would erase the target.
    if (target.tabs.length === 1 && target.tabs[0].id === contentId) return
    const removed = removePaneContentFromTree(state.paneTree, contentId)
    const split = splitPaneTree(removed, paneId,
      edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical', newId(), newId(),
      edge === 'left' || edge === 'top' ? 'before' : 'after', Math.max(0.15, Math.min(0.85, ratio)))
    const result = addPaneContentToTree(split.tree, split.focus.paneId, content, newId())
    set({ ...treeState(result.tree, result.focus.paneId, contentId), focused: true })
  },
}))

// Detachment and plugin unload also invalidate tabs parked in inactive sessions.
function removeMatchingTools(matches: (tab: PaneContent) => boolean, allSessions = true) {
  const state = useGlobalToolsStore.getState()
  function filter(layout: ToolLayout) {
    let result = layout
    for (const leaf of getLeafPanes(layout.paneTree)) {
      for (const tab of leaf.tabs) if (matches(tab)) result = removeTab(result, tab.id)
    }
    return result
  }
  const unpin = state.pinnedTool && matches(state.pinnedTool)
  const current = filter(unpin ? localLayout(state) : layoutOf(state))
  let saved = state.saved
  if (allSessions) for (const [key, layout] of state.saved) {
    const next = filter(layout)
    if (next === layout) continue
    if (saved === state.saved) saved = new Map(saved)
    saved.set(key, next)
  }
  if (current.paneTree !== state.paneTree || saved !== state.saved || unpin) {
    useGlobalToolsStore.setState({ ...current, saved, ...(!current.paneTree ? { focused: false } : {}),
      ...(unpin ? { pinnedTool: null, borrowedTool: null } : {}) })
  }
}

export function removeToolExtensions(matches: (tab: ExtensionPaneContent) => boolean): void {
  removeMatchingTools(tab => tab.type === 'extension' && matches(tab), false)
}

extensionRegistry.subscribe(() => removeMatchingTools(tab => tab.type === 'extension' && !isAvailableExtensionPane(tab)))
