import type { Rectangle } from 'electron'

/** Renderer layout uses CSS pixels. Native child views use device-independent pixels. */
export function toViewBounds(rect: Rectangle, zoom: number): Rectangle {
  const x = Math.round(rect.x * zoom)
  const y = Math.round(rect.y * zoom)
  return { x, y, width: Math.round((rect.x + rect.width) * zoom) - x, height: Math.round((rect.y + rect.height) * zoom) - y }
}
