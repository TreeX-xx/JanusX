import { ipcRenderer, type Rectangle } from 'electron'
import { DESIGN_CHANNELS, type DesignAPI } from '../shared/ipc/design'
import type { CanvasQuery } from '../shared/design/panel'

function visibleRegion(frame: HTMLIFrameElement, local?: Rectangle, full = false): Rectangle | null {
  const outer = frame.getBoundingClientRect()
  const rect = local ? { x: outer.x + local.x, y: outer.y + local.y, width: local.width, height: local.height } : outer
  if (local && (local.x < 0 || local.y < 0 || local.x + local.width > outer.width + 1 || local.y + local.height > outer.height + 1)) return null
  // Thumbnails can omit the edges. Exports keep the transparent window resize strip.
  const inset = full ? 0 : 8
  const x = rect.x + inset
  const y = rect.y + inset
  const width = rect.width - inset * 2
  const cropHeight = full ? rect.height : Math.min(rect.height - inset * 2, width * 5 / 8)
  if (width < 4 || cropHeight < 4 || x < 0 || y < 0 || x + width > innerWidth + 1 || y + cropHeight > innerHeight + 1) return null
  const unobstructed = (left: number, top: number) =>
    document.elementsFromPoint(left, top).find(el => {
      if (el.hasAttribute('data-main-window-resize')) return false
      // The tools divider extends its transparent drag target past the painted edge.
      if (el.matches('[data-global-tools-layout] > [role="separator"]') && el.getBoundingClientRect().right <= x) return false
      return true
    }) === frame
  for (const dx of [1, width / 2, width - 1]) {
    for (const dy of [1, cropHeight / 2, cropHeight - 1]) {
      if (!unobstructed(x + dx, y + dy)) return null
    }
  }
  if (full) {
    // A small popup can sit between the corner/center samples. Test the intersection
    // with each overlapping host element, including popovers outside the tool pane.
    for (const el of document.body.querySelectorAll('*')) {
      if (el.contains(frame)) continue
      const bounds = el.getBoundingClientRect()
      const left = Math.max(x, bounds.left), right = Math.min(x + width, bounds.right)
      const top = Math.max(y, bounds.top), bottom = Math.min(y + cropHeight, bounds.bottom)
      if (left < right && top < bottom && !unobstructed((left + right) / 2, (top + bottom) / 2)) return null
    }
  }
  return { x, y, width, height: cropHeight }
}

// A private, one-shot reply port keeps pixels and window coordinates out of the plugin.
export const onCanvasQuery: DesignAPI['onCanvasQuery'] = callback => {
  const listener = async (event: Electron.IpcRendererEvent, query: CanvasQuery) => {
    const port = event.ports[0]
    if (!port) return
    try {
      const snapshot = await callback(query)
      if (snapshot?.region) {
        const owner = JSON.stringify([query.workspaceId, query.worktree, query.terminalId])
        const frame = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[data-design-panel]'))
          .find(item => item.dataset.designPanel === owner && item.getAttribute('aria-hidden') !== 'true')
        const region = query.capture && frame ? visibleRegion(frame, snapshot.region, true) ?? undefined : undefined
        port.postMessage({ ...snapshot, region })
        return
      }
      port.postMessage(snapshot)
    } catch { port.postMessage(null) }
    finally { port.close() }
  }
  ipcRenderer.on(DESIGN_CHANNELS.canvas, listener)
  return () => { ipcRenderer.removeListener(DESIGN_CHANNELS.canvas, listener) }
}

// Resolve the preview in the trusted host document. Only the resulting thumbnail crosses the preload bridge.
export async function captureDesignThumbnail(owner: string, lease?: string, local?: Rectangle): Promise<string | null> {
  if (!lease || !local) return null
  const frame = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[data-design-panel]'))
    .find(item => item.dataset.designPanel === owner)
  if (!frame) return null
  const region = visibleRegion(frame, local)
  if (!region) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const image = await Promise.race([
      ipcRenderer.invoke(DESIGN_CHANNELS.thumbnail, lease, region),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 350) }),
    ])
    const after = image && frame.isConnected && visibleRegion(frame, local)
    return after && after.x === region.x && after.y === region.y && after.width === region.width && after.height === region.height ? image : null
  } finally {
    clearTimeout(timer)
  }
}
