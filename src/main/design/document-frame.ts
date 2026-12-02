import type { WebContents } from 'electron'
import inspector from './inspector.mjs?raw'
import { matchesPreviewDocument, previewUrl } from './services'

export function designFrame(contents: WebContents, lease: string) {
  const url = previewUrl(lease)
  if (!url) return null
  const origin = new URL(url).origin
  const frame = contents.mainFrame.frames.find(frame => frame.name === 'janusx-design-' + lease)
  if (!frame || frame.isDestroyed() || frame.origin !== origin || !matchesPreviewDocument(lease, frame.url)) return null
  return frame
}

// Install the DOM picker only in the leased child document. It exposes no desktop APIs.
const install = `(() => {
  if (window.__janusxDesignPicker) return
  window.__janusxDesignPicker = true
  ${inspector.replace('export function inspectDesign', 'function inspectDesign')}
  let active
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.type !== 'janusx:inspect-design' || !event.ports[0]) return
    active?.abort()
    active = new AbortController()
    const controller = active, port = event.ports[0]
    controller.signal.addEventListener('abort', () => port.close(), { once: true })
    window.addEventListener('pagehide', () => controller.abort(), { once: true, signal: controller.signal })
    port.onmessage = e => { if (e.data === 'stop') controller.abort() }
    inspectDesign(port, event.data.previous, controller.signal)
  })
})()`

export async function inspectDocument(contents: WebContents, lease: string) {
  const frame = designFrame(contents, lease)
  if (!frame) throw new Error('DESIGN_PAGE_UNAVAILABLE')
  await frame.executeJavaScript(install)
  if (frame !== designFrame(contents, lease)) throw new Error('DESIGN_PAGE_UNAVAILABLE')
}
