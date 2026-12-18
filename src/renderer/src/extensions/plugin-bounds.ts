import type { PluginBounds } from '../../../shared/ipc/plugins'

// weave:plugins-sdk — a native child view sits above the workspace's CSS clip.
export function pluginBounds(slot: HTMLElement, workspace: HTMLElement | null): PluginBounds {
  const { left: x, top: y, width, height, bottom } = slot.getBoundingClientRect()
  const bounds: PluginBounds = { x, y, width, height }
  if (!workspace || !width || !height) return bounds
  const edge = workspace.getBoundingClientRect()
  // Split panes can land on fractional CSS pixels. Only the pane touching both
  // edges owns the cutout. The shell already accounts for the rail and footer.
  if (Math.abs(x - edge.left) < 0.5 && Math.abs(bottom - edge.bottom) < 0.5) {
    const radius = parseFloat(getComputedStyle(workspace).borderBottomLeftRadius)
    if (radius > 0) bounds.bottomLeftRadius = Math.min(radius, width, height)
  }
  return bounds
}
