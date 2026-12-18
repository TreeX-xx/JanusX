import type { Rectangle } from 'electron'

/** Renderer layout uses CSS pixels. Native child views use device-independent pixels. */
export function toViewBounds(rect: Rectangle, zoom: number): Rectangle {
  const x = Math.round(rect.x * zoom)
  const y = Math.round(rect.y * zoom)
  return { x, y, width: Math.round((rect.x + rect.width) * zoom) - x, height: Math.round((rect.y + rect.height) * zoom) - y }
}

// One inset per conversation, including stacked panes and displays with negative origins.
export function previewBounds(host: Rectangle, pane: Rectangle, picker: boolean): Rectangle | undefined {
  const right = Math.min(host.width, pane.x + pane.width) - 12
  const top = Math.max(0, pane.y) + 12
  const available = right - Math.max(0, pane.x) - 12
  const space = Math.min(host.height, pane.y + pane.height) - top - 12
  if (available < 132 || space < 78) return
  const width = Math.min(available, picker ? 300 : Math.max(160, Math.min(256, Math.round(pane.width * 0.42))))
  const height = Math.min(space, picker ? 324 : Math.round(width * 0.625))
  return { x: host.x + right - width, y: host.y + top, width, height }
}
