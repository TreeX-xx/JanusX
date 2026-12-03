import { ipcRenderer, type Rectangle } from 'electron'
import { DESIGN_CHANNELS } from '../shared/ipc/design'

function visibleRegion(frame: HTMLIFrameElement, local?: Rectangle): Rectangle | null {
  const outer = frame.getBoundingClientRect()
  const rect = local ? { x: outer.x + local.x, y: outer.y + local.y, width: local.width, height: local.height } : outer
  if (local && (local.x < 0 || local.y < 0 || local.x + local.width > outer.width + 1 || local.y + local.height > outer.height + 1)) return null
  // Exclude the resize handles along the split and the outer window edge.
  const inset = 8
  const x = rect.x + inset
  const y = rect.y + inset
  const width = rect.width - inset * 2
  const cropHeight = Math.min(rect.height - inset * 2, width * 5 / 8)
  if (width < 4 || cropHeight < 4 || x < 0 || y < 0 || x + width > innerWidth + 1 || y + cropHeight > innerHeight + 1) return null
  for (const dx of [1, width / 2, width - 1]) {
    for (const dy of [1, cropHeight / 2, cropHeight - 1]) {
      if (document.elementFromPoint(x + dx, y + dy) !== frame) return null
    }
  }
  return { x, y, width, height: cropHeight }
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
