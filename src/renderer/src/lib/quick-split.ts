// weave:workbench-overview, weave:workbench-splits
import {
  activePaneTab, createTerminalPaneContent, getLeafPanes,
  type PaneSplitDirection, type WorkspacePaneLeaf, type WorkspacePaneNode,
} from './workspace-pane'

export type QuickSplitSize = 2 | 4 | 6
export function quickSplitSize(count: number): QuickSplitSize {
  return count <= 2 ? 2 : count <= 4 ? 4 : 6
}

// The original overview falls back to two columns at 940px and one at 610px.
// The selected size controls density, never which sessions are included.
export function quickSplitRows(count: number, width: number, size = quickSplitSize(count)): number {
  const columns = width <= 610 ? 1 : size === 6 && width > 940 ? 3 : 2
  return Math.ceil(count / columns)
}

export function buildQuickSplit(
  tree: WorkspacePaneNode | null,
  workspaceId: string,
  ids: string[],
  width: number,
  newId: (prefix?: string) => string,
): WorkspacePaneNode {
  const leaves = ids.map((id): WorkspacePaneLeaf => {
    const tab = createTerminalPaneContent(id, workspaceId)
    return { type: 'leaf', id: newId(), tabs: [tab], activeTabId: tab.id }
  })
  const bySession = new Map(ids.map((id, i) => [id, leaves[i]]))

  // Keep non-session project tabs with their original active sibling. A
  // foreign pane belongs to its own workspace and only returns on restore.
  for (const leaf of getLeafPanes(tree)) {
    const active = activePaneTab(leaf)
    const sibling = active?.type === 'terminal' && bySession.has(active.terminalId) ? active
      : leaf.tabs.find(tab => tab.type === 'terminal' && bySession.has(tab.terminalId))
    const target = sibling?.type === 'terminal' ? bySession.get(sibling.terminalId)! : leaves[0]
    if (sibling) target.id = leaf.id
    for (const tab of leaf.tabs) if (tab.type !== 'terminal') target.tabs.push(tab)
  }

  return arrangeQuickSplit(leaves, quickSplitRows(ids.length, width), newId)
}

export function arrangeQuickSplit(
  leaves: WorkspacePaneLeaf[], rows: number, newId: (prefix?: string) => string,
): WorkspacePaneNode {
  // Balanced binary cuts preserve the existing draggable divider model.
  function divide(start: number, count: number, groups: number, direction: PaneSplitDirection): WorkspacePaneNode {
    if (count === 1) return leaves[start]
    if (groups === 1) return divide(start, count, count, direction === 'horizontal' ? 'vertical' : 'horizontal')
    const half = Math.floor(groups / 2)
    const first = Math.floor(count * half / groups)
    return {
      type: 'split', id: newId('split'), direction, ratio: half / groups,
      first: divide(start, first, half, direction),
      second: divide(start + first, count - first, groups - half, direction),
    }
  }
  if (leaves.length === 3 && rows === 2) return divide(0, 3, 2, 'horizontal')
  return divide(0, leaves.length, rows, 'vertical')
}

// A resize or focus change keeps the same layout. Manual moves, opening a
// new tab, or closing a tab supersede the automatic arrangement.
export function sameQuickSplit(current: WorkspacePaneNode | null, applied: WorkspacePaneNode): boolean {
  if (current === applied) return true
  if (!current || current.id !== applied.id) return false
  if (current.type === 'leaf' && applied.type === 'leaf') {
    return current.tabs.length === applied.tabs.length && current.tabs.every((tab, i) => tab.id === applied.tabs[i].id)
  }
  return current.type === 'split' && applied.type === 'split'
    && sameQuickSplit(current.first, applied.first) && sameQuickSplit(current.second, applied.second)
}
