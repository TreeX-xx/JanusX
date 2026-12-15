// Note: .agents/notes/workbench/conversation/conversation-tool-shortcuts.md
import { DESIGN_VIEW } from '../../../shared/design/plugin'
import { AUTOMATIONS_VIEW, type PaneContent, type WorkspacePaneLeaf, type WorkspacePaneNode, type WorkspacePaneSplit } from './workspace-pane'

export const SUPERAGENT_PREVIEW_MIN_WIDTH = 760
export const superAgentPreviewSplitElementId = (id: string) => `superagent-preview-split-${id}`

export function isSuperAgentPreviewTab(tab: PaneContent): boolean {
  return tab.type === 'extension' && (tab.viewId === DESIGN_VIEW || tab.viewId === 'extension:official.figma/design' || tab.viewId === AUTOMATIONS_VIEW)
}

export type SuperAgentPreviewSplit = WorkspacePaneSplit & { first: WorkspacePaneLeaf; second: WorkspacePaneLeaf }

export function findSuperAgentPreviewSplit(tree: WorkspacePaneNode | null, id: string | null): SuperAgentPreviewSplit | null {
  if (!id || tree?.type !== 'split') return null
  if (tree.id !== id) return findSuperAgentPreviewSplit(tree.first, id) ?? findSuperAgentPreviewSplit(tree.second, id)
  if (tree.first.type !== 'leaf' || tree.second.type !== 'leaf' || tree.direction !== 'horizontal'
    || !tree.first.tabs.some(tab => tab.type === 'superagent')
    || !tree.second.tabs.length || !tree.second.tabs.every(isSuperAgentPreviewTab)) return null
  return tree as SuperAgentPreviewSplit
}
