// weave:workbench-splits
import type { PreviewAnchor, WindowPreviewAPI } from '../../../shared/ipc/window-preview'

// Only measure while a preview is requested. Pane moves can change position without a resize.
export function watchPreviewAnchors(api: WindowPreviewAPI) {
  let owners = new Set<string>()
  let last = ''
  let timer: number | undefined
  function measure() {
    const anchors: PreviewAnchor[] = []
    if (!document.hidden) {
      for (const el of document.querySelectorAll<HTMLElement>('[data-session-terminal], [data-preview-chat]')) {
        const owner = el.dataset.sessionTerminal ? 'terminal:' + el.dataset.sessionTerminal : 'chat:' + el.dataset.previewChat
        if (!owners.has(owner) || el.closest('[inert]') || !el.checkVisibility({ visibilityProperty: true })) continue
        const { x, y, width, height } = el.getBoundingClientRect()
        if (width > 0 && height > 0) anchors.push({ owner, x, y, width, height })
      }
    }
    const key = JSON.stringify([window.devicePixelRatio, anchors])
    if (last !== key) api.layout(anchors)
    last = key
  }
  const unsubscribe = api.onOwners(ids => {
    owners = new Set(ids)
    last = ''
    clearInterval(timer)
    if (owners.size) {
      measure()
      timer = window.setInterval(measure, 80)
    }
  })
  const visibility = () => { if (owners.size) measure() }
  document.addEventListener('visibilitychange', visibility)
  return () => {
    unsubscribe()
    clearInterval(timer)
    document.removeEventListener('visibilitychange', visibility)
  }
}
