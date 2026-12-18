import type { ThemeDefinition } from '../../../../shared/theme/definition'

// The opaque SVG frame cannot inherit custom properties from the workbench.
function diagramPalette({ base, tokens }: ThemeDefinition) {
  return {
    dark: base === 'dark', ink: tokens['shell-text'], line: tokens['shell-muted'],
    paper: tokens['shell-canvas'], node: tokens['shell-chrome'], border: tokens['shell-dim'],
  }
}

// Run the bundled renderer in an opaque frame. Diagram text crosses a private
// port as data and the only result used by the host is an inert SVG image.
async function draw(source: string, palette: ReturnType<typeof diagramPalette>) {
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
      frame.onload = () => frame.contentWindow?.postMessage({ source, ...palette }, '*', [channel.port2])
      frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
        <script nonce="${nonce}">${script.replace(/<\/script/gi, '<\\/script')}</script>
        <body><script nonce="${nonce}">
        addEventListener('message', async ({data, ports}) => {
          try {
            const config = {startOnLoad:false, securityLevel:'strict', suppressErrorRendering:true,
              theme:data.dark?'dark':'neutral', htmlLabels:false, fontFamily:'system-ui, sans-serif',
              maxTextSize:50000, maxEdges:500}
            mermaid.initialize(config)
            // Measure labels with the same typography used in the finished diagram.
            if (mermaid.detectType(data.source).startsWith('flowchart')) {
              const {ink, line, paper, node, border} = data
              mermaid.initialize({...config,
                flowchart:{padding:10, nodeSpacing:32, rankSpacing:30, wrappingWidth:280, diagramPadding:8},
                themeCSS:'.edgeLabel rect { opacity:1; stroke:'+paper+'; stroke-width:4px; }',
                themeVariables:{fontSize:'14px', nodeTextColor:ink, textColor:ink,
                  mainBkg:node, nodeBorder:border,
                  lineColor:line, defaultLinkColor:line, arrowheadColor:line, dropShadow:'none',
                  useGradient:false, edgeLabelBackground:paper}
              })
            }
            const {svg, diagramType} = await mermaid.render('diagram', data.source)
            const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
            if (root.localName !== 'svg') return ports[0].postMessage(svg)
            // A percentage width alone gives <img> no intrinsic pixel size.
            const box = root.viewBox.baseVal
            if (box.width > 0 && box.height > 0) {
              root.setAttribute('width', String(box.width))
              root.setAttribute('height', String(box.height))
              root.style.removeProperty('max-width')
            }
            if (diagramType.startsWith('flowchart')) {
              for (const rect of root.querySelectorAll('.node > rect.basic.label-container')) {
                if (Number(rect.getAttribute('rx')) === 0 && Number(rect.getAttribute('ry')) === 0) {
                  rect.setAttribute('rx','8')
                  rect.setAttribute('ry','8')
                }
              }
            }
            ports[0].postMessage(new XMLSerializer().serializeToString(root))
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
export function diagramImage(source: string, theme: ThemeDefinition) {
  const palette = diagramPalette(theme)
  const key = JSON.stringify(palette) + source
  const existing = images.get(key)
  if (existing) return existing
  const image = queue.then(() => draw(source, palette))
  queue = image.then(() => {}, () => { images.delete(key) })
  images.set(key, image)
  if (images.size > 12) images.delete(images.keys().next().value!)
  return image
}
