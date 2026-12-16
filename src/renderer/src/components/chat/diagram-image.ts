// Run the bundled renderer in an opaque frame. Diagram text crosses a private
// port as data and the only result used by the host is an inert SVG image.
async function draw(source: string, dark: boolean) {
  const { default: script } = await import('mermaid/dist/mermaid.min.js?raw')
  const nonce = crypto.randomUUID()
  const frame = document.createElement('iframe')
  frame.sandbox.add('allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;width:960px;height:480px;pointer-events:none'
  const channel = new MessageChannel()
  let timer: number | undefined
  try {
    return await new Promise<string>((resolve, reject) => {
      timer = window.setTimeout(reject, 15000)
      channel.port1.onmessage = ({ data }) => {
        if (typeof data !== 'string' || !data.startsWith('<svg') || data.length > 4_000_000) return reject()
        resolve('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data))
      }
      frame.onload = () => frame.contentWindow?.postMessage({ source, dark }, '*', [channel.port2])
      frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
        <script nonce="${nonce}">${script.replace(/<\/script/gi, '<\\/script')}</script>
        <body><script nonce="${nonce}">
        addEventListener('message', async ({data, ports}) => {
          try {
            mermaid.initialize({startOnLoad:false, securityLevel:'strict', suppressErrorRendering:true,
              theme:data.dark?'dark':'neutral', htmlLabels:false, fontFamily:'system-ui, sans-serif',
              maxTextSize:50000, maxEdges:500})
            const {svg} = await mermaid.render('diagram', data.source)
            ports[0].postMessage(svg)
          } catch { ports[0].postMessage(null) }
        }, {once:true})
        </script>`
      document.body.append(frame)
    })
  } finally {
    clearTimeout(timer)
    channel.port1.close()
    frame.remove()
  }
}

// History rows can unmount and remount while scrolling. Bound both the number
// of retained diagrams and the number of simultaneous Mermaid runtimes.
const images = new Map<string, Promise<string>>()
let queue = Promise.resolve()
export function diagramImage(source: string, dark: boolean) {
  const key = Number(dark) + source
  const existing = images.get(key)
  if (existing) return existing
  const image = queue.then(() => draw(source, dark))
  queue = image.then(() => {}, () => { images.delete(key) })
  images.set(key, image)
  if (images.size > 12) images.delete(images.keys().next().value!)
  return image
}
