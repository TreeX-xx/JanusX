// weave:workbench-overview
import { beforeEach, describe, expect, it } from 'vitest'
import { buildQuickSplit, quickSplitRows } from '../../src/renderer/src/lib/quick-split'
import { activePaneTab, createMarkdownPaneContent, getLeafPanes } from '../../src/renderer/src/lib/workspace-pane'
import { canRestoreQuickSplit, projectSizingTree, useWorkspaceStore } from '../../src/renderer/src/stores/workspace'
import { useGlobalToolsStore } from '../../src/renderer/src/stores/global-tools'
import type { Terminal, Workspace } from '../../src/renderer/src/types'

const state = useWorkspaceStore.getState
const terminal = (id: string, workspaceId = 'local'): Terminal => ({
  id, workspaceId, name: id, preset: 'codex', cwd: '/' + workspaceId, status: 'running',
})
const workspace = (id: string): Workspace => ({
  id, name: id, path: '/' + id, clis: [], layout: { mode: 'tabs', positions: [] }, createdAt: '', updatedAt: '',
})
const views = () => getLeafPanes(state().paneTree)
const active = () => views().map(leaf => activePaneTab(leaf)?.id)

describe('quick split', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      activeWorkspaceId: 'local', workspaces: [workspace('local'), workspace('remote')],
      terminals: [], activeTerminalId: null, paneTree: null, previousLayout: null,
      focusedPaneId: null, focusedTabId: null, terminalSnapshots: {},
    })
    for (const id of ['a', 'b', 'c', 'd']) state().addTerminal(terminal(id))
    state().addTerminalForWorkspace(terminal('foreign', 'remote'))
  })

  it('sizes a pair by project width and balances rows without omitting any session', () => {
    let next = 0
    const id = () => 'pane' + next++
    expect(quickSplitRows(2, 610)).toBe(2)
    expect(quickSplitRows(2, 611)).toBe(1)
    expect(quickSplitRows(4, 720)).toBe(2)
    expect(buildQuickSplit(null, 'local', ['a', 'b', 'c'], 800, id)).toMatchObject({
      direction: 'horizontal', ratio: 0.5, first: { type: 'leaf' },
      second: { direction: 'vertical', ratio: 0.5 },
    })
    for (const count of [2, 3, 4, 5, 6, 7, 8, 9, 17, 48]) {
      const ids = Array.from({ length: count }, (_, i) => String(i))
      for (const width of [260, 610, 611, 940, 941, 960, 1400, 3200]) {
        const tree = buildQuickSplit(null, 'local', ids, width, id)
        const leaves = getLeafPanes(tree)
        expect(leaves.map(leaf => leaf.activeTabId)).toEqual(ids.map(id => 'terminal:' + id))
        expect(new Set(leaves.map(leaf => leaf.id)).size).toBe(count)
      }
    }
  })

  it('atomically places all sessions in sidebar order, keeping other project tabs and tools', () => {
    const leaf = views()[0]
    const note = createMarkdownPaneContent('notes')
    useWorkspaceStore.setState({ paneTree: { ...leaf, tabs: [...leaf.tabs, note] } })
    const previous = state()
    const tools = useGlobalToolsStore.getState().paneTree
    let updates = 0
    const unsubscribe = useWorkspaceStore.subscribe(() => updates++)
    expect(state().applyQuickSplit('local', ['b', 'c', 'a', 'd'], 1210)).toBe(true)
    unsubscribe()
    expect(updates).toBe(1)
    expect(state().terminals).toBe(previous.terminals)
    expect(state().terminalSnapshots).toBe(previous.terminalSnapshots)
    expect(useGlobalToolsStore.getState().paneTree).toBe(tools)
    expect(state().activeTerminalId).toBe('d')
    expect(active()).toEqual(['terminal:b', 'terminal:c', 'terminal:a', 'terminal:d'])
    expect(views()[3].id).toBe(leaf.id)
    expect(views()[3].tabs).toContain(note)
    expect(views().flatMap(leaf => leaf.tabs.map(tab => tab.id)).sort()).toEqual(
      ['markdown:notes', 'terminal:a', 'terminal:b', 'terminal:c', 'terminal:d'])
    expect(views().flatMap(leaf => leaf.tabs)).toContain(note)
    expect(state().restoreQuickSplit('local')).toBe(true)
    expect(state().paneTree).toBe(previous.paneTree)
    expect(state().activeTerminalId).toBe(previous.activeTerminalId)
    expect(state().restoreQuickSplit('local')).toBe(false)
  })

  it('keeps the tool focus and sizes the dock against the original project tree', () => {
    useGlobalToolsStore.getState().setFocused(true)
    const tools = useGlobalToolsStore.getState()
    const previous = state().paneTree
    expect(state().applyQuickSplit('local', ['a', 'b', 'c', 'd'], 700)).toBe(true)
    expect(projectSizingTree(state())).toBe(previous)
    state().resizeQuickSplit(500)
    expect(projectSizingTree(state())).toBe(previous)
    expect(state().restoreQuickSplit('local')).toBe(true)
    expect(useGlobalToolsStore.getState()).toBe(tools)
    useGlobalToolsStore.getState().setFocused(false)
  })

  it('restores original dividers and focus while retaining live changes', () => {
    state().splitPaneWithTerminal('b', state().focusedPaneId!, 'bottom')
    state().resizePane(state().paneTree!.id, 0.37)
    const original = state()
    expect(state().applyQuickSplit('local', ['b', 'd', 'c', 'a'], 960)).toBe(true)
    expect(state().paneTree).toMatchObject({ direction: 'vertical' })
    state().resizePane(state().paneTree!.id, 0.64)
    state().setActiveTerminal('a')
    state().updateTerminal('b', { conversationDraft: 'new text' })
    expect(canRestoreQuickSplit(state())).toBe(true)
    expect(state().restoreQuickSplit('local')).toBe(true)
    expect(state().paneTree).toBe(original.paneTree)
    expect(state().focusedPaneId).toBe(original.focusedPaneId)
    expect(state().focusedTabId).toBe(original.focusedTabId)
    expect(state().terminals.find(t => t.id === 'b')?.conversationDraft).toBe('new text')
  })

  it('retains the active session after a resize and restores the original layout after a swap', () => {
    const original = state().paneTree
    state().applyQuickSplit('local', ['a', 'b', 'c', 'd'], 1200)
    state().swapPanes(views()[1].id)
    expect(active()).toEqual(['terminal:a', 'terminal:d', 'terminal:c', 'terminal:b'])
    expect(state().activeTerminalId).toBe('b')
    state().resizeQuickSplit(540)
    expect(state().previousLayout?.rows).toBe(4)
    expect(active()).toEqual(['terminal:a', 'terminal:d', 'terminal:c', 'terminal:b'])
    expect(state().restoreQuickSplit('local')).toBe(true)
    expect(state().paneTree).toBe(original)
  })

  it('rejects duplicates, disappeared sessions, wrong projects and foreign-only selections without mutation', () => {
    state().addTerminalForWorkspace(terminal('second', 'remote'))
    const before = state()
    for (const ids of [['a'], ['a', 'b', 'c', 'a'], ['a', 'b', 'c', 'gone'], ['a', 'b', 'c', 'foreign']]) {
      expect(state().applyQuickSplit('local', ids, 810)).toBe(false)
    }
    expect(state().applyQuickSplit('remote', ['c', 'b'], 810)).toBe(false)
    expect(state()).toBe(before)
  })

  it('does not undo across new or removed tabs, closed background sessions or project switches', () => {
    const apply = () => expect(state().applyQuickSplit('local', state().terminals.map(t => t.id), 810)).toBe(true)
    apply()
    state().addTerminal(terminal('new'))
    expect(state().restoreQuickSplit('local')).toBe(false)
    apply()
    state().removeTerminal('a')
    expect(state().restoreQuickSplit('local')).toBe(false)
    expect(views().flatMap(leaf => leaf.tabs).some(tab => tab.id === 'terminal:a')).toBe(false)
    state().splitPaneWithTerminal('foreign', state().focusedPaneId!, 'right')
    apply()
    state().removeTerminal('foreign')
    expect(state().restoreQuickSplit('local')).toBe(false)
    apply()
    state().setActiveWorkspace('remote')
    expect(state().restoreQuickSplit('local')).toBe(false)
    state().setActiveWorkspace('local')
    expect(canRestoreQuickSplit(state())).toBe(false)
    expect(views()).toHaveLength(1)
    expect(views()[0].tabs.map(tab => tab.id)).toEqual(['terminal:b', 'terminal:c', 'terminal:d', 'terminal:new'])
  })
})
