// Note: .agents/notes/workbench/requirements/auxiliary-panels-preview-controls.md
import type { WorkspacePaneNode } from './workspace-pane'
import { getRightDockLayout, CENTER_WORKSPACE_MIN_WIDTH } from '@/components/right-tools/layout'

export const TOOLS_MIN_WIDTH = 320
export const TOOLS_DIVIDER_WIDTH = 9
export const PANEL_RESTORE_MARGIN = 24

export function projectMinimumWidth(tree: WorkspacePaneNode | null): number {
  if (!tree || tree.type === 'leaf') return 240
  const first = projectMinimumWidth(tree.first)
  const second = projectMinimumWidth(tree.second)
  return tree.direction === 'horizontal'
    ? Math.max(first / tree.ratio, second / (1 - tree.ratio)) + TOOLS_DIVIDER_WIDTH
    : Math.max(first, second)
}

export function auxiliaryToolsReserve(hasProject: boolean, tree: WorkspacePaneNode | null): number {
  return hasProject ? projectMinimumWidth(tree) + TOOLS_MIN_WIDTH + TOOLS_DIVIDER_WIDTH : TOOLS_MIN_WIDTH
}

// The file preview shares the tools column. Only a pinned inspector reserves another track.
export function getWorkspaceDockLayout(input: Parameters<typeof getRightDockLayout>[0] & {
  hasProject: boolean
  projectTree: WorkspacePaneNode | null
  reserveTools?: boolean
}) {
  const projectReserve = input.hasProject ? projectMinimumWidth(input.projectTree) : 0
  const reserve = input.reserveTools ? auxiliaryToolsReserve(input.hasProject, input.projectTree) + PANEL_RESTORE_MARGIN : projectReserve
  return getRightDockLayout({ ...input,
    availableWidth: input.availableWidth - Math.max(0, reserve - CENTER_WORKSPACE_MIN_WIDTH),
  })
}
