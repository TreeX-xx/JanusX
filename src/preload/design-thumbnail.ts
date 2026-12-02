import { ipcRenderer, type Rectangle } from 'electron'
import { DESIGN_CHANNELS } from '../shared/ipc/design'

function visibleRegion(frame: HTMLIFrameElement): Rectangle | null {
  const rect = frame.getBoundingClientRect()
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
export async function captureDesignThumbnail(owner: string): Promise<string | null> {
  const frame = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[data-design-lease]'))
    .find(item => item.dataset.designOwner === owner)
  if (!frame) return null
  const region = visibleRegion(frame)
  if (!region) return null
  const lease = frame.dataset.designLease
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const image = await Promise.race([
      ipcRenderer.invoke(DESIGN_CHANNELS.thumbnail, lease, region),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 350) }),
    ])
    const after = image && frame.isConnected && frame.dataset.designLease === lease && visibleRegion(frame)
    return after && after.x === region.x && after.y === region.y && after.width === region.width && after.height === region.height ? image : null
  } finally {
    clearTimeout(timer)
  }
}
