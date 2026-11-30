import { clampInspectorWidth, INSPECTOR_MAX_WIDTH, INSPECTOR_MIN_WIDTH } from '@/right-tools/state'

export const CENTER_WORKSPACE_MIN_WIDTH = 320

interface RightDockLayoutInput {
  availableWidth: number
  panelCollapsed: boolean
  pinned?: boolean
  inspectorWidth?: number
  hasActiveTool: boolean
}

export interface RightDockLayout {
  effectiveCollapsed: boolean
  responsiveAutoCollapsed: boolean
  effectiveMaxWidth: number
  panelWidth: number
  dockWidth: number
}

export function getRightDockLayout({
  availableWidth,
  panelCollapsed,
  pinned = false,
  inspectorWidth = INSPECTOR_MIN_WIDTH,
  hasActiveTool,
}: RightDockLayoutInput): RightDockLayout {
  const effectiveMaxWidth = Math.min(INSPECTOR_MAX_WIDTH, availableWidth - CENTER_WORKSPACE_MIN_WIDTH)
  const responsiveAutoCollapsed = effectiveMaxWidth < INSPECTOR_MIN_WIDTH
  const effectiveCollapsed = panelCollapsed || !pinned || responsiveAutoCollapsed
  const panelWidth = clampInspectorWidth(inspectorWidth, effectiveMaxWidth)
  return {
    effectiveCollapsed, effectiveMaxWidth, responsiveAutoCollapsed, panelWidth,
    dockWidth: !effectiveCollapsed && hasActiveTool ? panelWidth : 0,
  }
}
