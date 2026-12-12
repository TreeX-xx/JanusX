// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { MessageChannelMain, type BrowserWindow, type WebContents, type WebFrameMain } from 'electron'
import { z } from 'zod'
import type { CanvasQuery, CanvasSnapshot } from '../../shared/design/panel'
import { DESIGN_CHANNELS } from '../../shared/ipc/design'
import { designRoute, htmlDocumentSource, isHtmlDesign, isProjectPage, localPageUrl, managedPage, readManagedPage } from '../../shared/design/targets'
import { isStandalone } from '../../shared/design/standalone'
import { resolveIndependent } from './files'
import { operate } from './operations'
import { designFrame } from './document-frame'
import { DesignCommandError, type CanvasCommand } from './commands'
import { canvasArtifact } from './artifacts'

function queryPanel(contents: WebContents, query: CanvasQuery): Promise<CanvasSnapshot> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannelMain()
    const unavailable = new DesignCommandError('Open this terminal’s project preview in the updated Design plugin.')
    const timer = setTimeout(() => { port1.close(); reject(unavailable) }, 2500)
    port1.once('message', ({ data }) => {
      clearTimeout(timer)
      port1.close()
      if (data && typeof data.source === 'string') resolve(data)
      else reject(unavailable)
    })
    port1.start()
    contents.postMessage(DESIGN_CHANNELS.canvas, query, [port2])
  })
}

const documentState = z.object({
  width: z.number().int().positive(), height: z.number().int().positive(),
  error: z.string().max(2048), loaded: z.boolean(),
})

// Read only preview diagnostics. User-facing application alerts are not compiler errors.
async function inspectFrame(frame: WebFrameMain) {
  return documentState.parse(await frame.executeJavaScript(`(() => {
    const overlay = document.querySelector('vite-error-overlay')?.shadowRoot
    const failure = overlay?.querySelector('.message') ?? document.querySelector('[data-design-render-error]')
    return { width: innerWidth, height: innerHeight, loaded: document.readyState === 'complete',
      error: (failure?.textContent || (overlay ? 'Vite compilation failed' : '')).trim().slice(0, 2048) }
  })()`))
}

const styleKeys = ['color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
  'textAlign', 'display', 'position', 'padding', 'margin', 'gap', 'border', 'borderRadius', 'opacity', 'boxShadow'] as const
const selectedLayout = z.object({
  x: z.number(), y: z.number(), width: z.number(), height: z.number(),
  styles: z.record(z.enum(styleKeys), z.string().max(512)),
}).nullable()

async function selectedElement(frame: WebFrameMain, selection: CanvasSnapshot['selection']) {
  if (!selection) return null
  // The selector comes from the user's inspector selection, never from a terminal argument.
  const layout = selectedLayout.parse(await frame.executeJavaScript(`(() => {
    const node = document.querySelector(${JSON.stringify(selection.selector)})
    if (!node || node.localName !== ${JSON.stringify(selection.tag)}) return null
    const { x, y, width, height } = node.getBoundingClientRect()
    const style = getComputedStyle(node)
    return { x, y, width, height, styles: Object.fromEntries(${JSON.stringify(styleKeys)}.map(key => [key, style[key].slice(0, 512)])) }
  })()`))
  return layout ? { ...selection, ...layout } : null
}

function liveTarget(source: string, frame: WebFrameMain) {
  if (isHtmlDesign(source)) return htmlDocumentSource(new URL(frame.url))
  if (!isProjectPage(source)) return source
  const url = localPageUrl(frame.url), page = readManagedPage(source)
  return page ? managedPage(page, designRoute(url)) : url.href
}

function clipFor(window: BrowserWindow, snapshot: CanvasSnapshot) {
  const region = snapshot.region
  const blocked = new DesignCommandError('Make the full design canvas visible and unobstructed, then retry.')
  if (!region || !window.isVisible() || window.isMinimized()) throw blocked
  const zoom = window.webContents.getZoomFactor()
  const x = Math.ceil(region.x * zoom), y = Math.ceil(region.y * zoom)
  const width = Math.floor((region.x + region.width) * zoom) - x
  const height = Math.floor((region.y + region.height) * zoom) - y
  const bounds = window.getContentBounds()
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width < 4 || height < 4 ||
    width * height > 8_000_000 || x + width > bounds.width || y + height > bounds.height) throw blocked
  return { x, y, width, height }
}

export async function runCanvasCommand(window: BrowserWindow, root: string, query: CanvasQuery, command: CanvasCommand, active: () => boolean) {
  const contents = window.webContents
  const capture = command.action === 'screenshot' || command.action === 'export' || command.action === 'compare'
  const request = { ...query, capture, selection: ['selection','measure','styles','ancestors','locate'].includes(command.action),
    viewport: command.action === 'viewport' ? command.viewport : command.action === 'apply' ? command.settings.viewport ?? (command.source ? null : undefined) : undefined,
    expectedSource: command.action === 'apply' ? command.source : undefined, reload: command.action === 'reload' }
  let snapshot = await queryPanel(contents, request)
  if (isStandalone(snapshot.source)) {
    await resolveIndependent(root, snapshot.source)
    request.standalone = snapshot.source
    if (!active()) throw new DesignCommandError('Design session closed.')
    snapshot = await queryPanel(contents, request)
    if (snapshot.source !== request.standalone) throw new DesignCommandError('The preview changed.')
  }
  const { source, page, mode, lease } = snapshot
  const frame = lease ? designFrame(contents, lease) : null
  const initialUrl = frame?.url
  const changed = new DesignCommandError('The preview changed. Check status and retry.')
  const check = () => {
    if (!active() || contents.isDestroyed() || (frame && (designFrame(contents, lease!) !== frame || frame.url !== initialUrl))) throw changed
  }
  check()
  const info = { source: source || null, target: frame ? liveTarget(source, frame) : source || null, page, mode, active: snapshot.active }
  if (command.action === 'reload' && (!snapshot.active || !lease)) throw new DesignCommandError('An active preview is required to reload.')
  if (command.action === 'current' || command.action === 'reload') return info
  const doc = frame && await inspectFrame(frame)
  check()
  const error = snapshot.error || doc?.error || null
  const state = page !== 'preview' ? 'idle' : !snapshot.active ? 'hidden' : error ? 'error'
    : snapshot.ready && doc?.loaded ? 'ready' : 'loading'
  const viewport = doc ? { width: doc.width, height: doc.height, fixed: !!snapshot.viewport } : null
  if (command.action === 'status') return { ...info, state, error, viewport }
  if (command.action === 'viewport') {
    if (!viewport || !!command.viewport !== viewport.fixed || (command.viewport &&
      (command.viewport.width !== viewport.width || command.viewport.height !== viewport.height))) throw changed
    return { ...info, state, viewport }
  }
  if (!frame || !doc || state !== 'ready') throw new DesignCommandError('An active, ready preview is required. Check status first.')
  if (command.action === 'selection') {
    const selection = await selectedElement(frame, snapshot.selection)
    check()
    return { ...info, selection }
  }
  if (command.action !== 'compare' && command.action !== 'export' && command.action !== 'screenshot') {
    const input = ['click','press','fill','scroll','hover'].includes(command.action)
    if (input && mode !== 'interaction') throw new DesignCommandError('Switch to interaction mode first.')
    const result = await operate(frame, command, root, snapshot.selection)
    if (!input) check()
    else if (!active()) throw changed
    return { ...result, ...info }
  }
  if (doc.width * doc.height > 8_000_000) throw new DesignCommandError('Use a viewport of at most 8 megapixels.')
  const clip = clipFor(window, snapshot)
  const image = await contents.capturePage(clip)
  check()
  const after = await queryPanel(contents, request)
  check()
  if (image.isEmpty() || !after.ready || after.error || after.lease !== lease || after.source !== source ||
    after.mode !== mode || JSON.stringify(clipFor(window, after)) !== JSON.stringify(clip)) throw changed
  const normalized = image.resize({ width: doc.width, height: doc.height, quality: 'best' })
  return { ...info, ...await canvasArtifact(root, command, normalized, active) }
}
