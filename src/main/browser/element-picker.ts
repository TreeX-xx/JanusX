// Note: .agents/notes/workbench/browser/requirements/element-picker-ai-edit.md
import type { NativeImage, Rectangle, WebContents } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import type { PickedElement, PickerSource } from '../../shared/element-picker'
import { toViewBounds } from '../windows/view-bounds'
import { pickPreviewElement } from './pick-preview-element'
import { describeElement } from './describe-element'

const highlightConfig = {
  showInfo: false,
  contentColor: { r: 64, g: 142, b: 250, a: 0.26 },
  borderColor: { r: 44, g: 113, b: 224, a: 1 },
}
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i
export const validPickerId = (id: unknown): id is string => typeof id === 'string' && uuid.test(id)

function intersection(a: Rectangle, b: Rectangle): Rectangle {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}

function contextClip(box: Rectangle, viewport: Rectangle): Rectangle {
  const margin = 14
  const width = Math.min(box.width + 2 * margin, 880),
    height = Math.min(box.height + 2 * margin, 600)
  const visible = intersection(box, viewport)
  return intersection({ x: visible.x - margin, y: visible.y - margin, width, height }, viewport)
}

type FrameGeometry = { frame: Rectangle; visible: Rectangle; scaleX: number; scaleY: number }
type Capture = { element: PickedElement; image?: NativeImage }

/** The shell supplies only the ID of its own iframe. All page reads use fixed CDP commands. */
export async function pickPageElement(
  contents: WebContents,
  source: PickerSource,
  signal: AbortSignal,
): Promise<Capture | null> {
  const db = contents.debugger
  if (db.isAttached()) throw new Error('The page inspector is busy')
  signal.throwIfAborted()
  db.attach('1.3')
  let closed = false
  const send = (method: string, params: Record<string, unknown> = {}, session?: string) => {
    if (closed) throw new Error('Selection ended')
    signal.throwIfAborted()
    return db.sendCommand(method, params, session)
  }
  const sessions = new Map<string, string>()
  let session: string | undefined
  let frameId: string, previewSelector: string | undefined, previewContext: number | undefined
  const cleanupToken = randomUUID()
  let pick!: (id: number | null) => void
  const selected = new Promise<number | null>((resolve) => {
    pick = resolve
  })
  const message = (_event: Electron.Event, method: string, params: Record<string, any>, from?: string) => {
    if (method === 'Target.attachedToTarget') sessions.set(params.targetInfo.targetId, params.sessionId)
    if ((from || undefined) !== session) return
    if (method === 'Overlay.inspectNodeRequested') pick(params.backendNodeId)
    if (method === 'Overlay.inspectModeCanceled' || (method === 'Page.frameNavigated' && params.frame.id === frameId))
      stop()
  }
  let stop!: () => void
  const stopped = new Promise<null>((resolve) => {
    stop = () => resolve(null)
  })
  let detached = false
  const onDetach = () => {
    detached = true
    stop()
  }
  db.on('message', message)
  db.once('detach', onDetach)
  contents.once('destroyed', stop)
  signal.addEventListener('abort', stop, { once: true })
  async function inspect(): Promise<Capture | null> {
    await send('DOM.enable')
    if (source.kind === 'preview') {
      if (!validPickerId(source.frameName)) throw new Error('Invalid preview frame')
      previewSelector = 'iframe[data-preview-frame][name="janusx-preview-' + source.frameName + '"]'
      await send('Target.setAutoAttach', {
        autoAttach: true,
        waitForDebuggerOnStart: false,
        flatten: true,
        filter: [{ type: 'iframe' }, { exclude: true }],
      })
      const { root } = await send('DOM.getDocument')
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: previewSelector })
      if (!nodeId) throw new Error('Preview closed')
      const { node } = await send('DOM.describeNode', { nodeId })
      frameId = node.frameId
      if (!frameId) throw new Error('Preview is loading')
      session = sessions.get(frameId)
    } else {
      const { frameTree } = await send('Page.getFrameTree')
      frameId = frameTree.frame.id
    }
    const command = (method: string, params?: Record<string, unknown>) => send(method, params, session)
    await command('Page.enable')
    await command('DOM.enable')
    const { executionContextId } = await command('Page.createIsolatedWorld', {
      frameId,
      worldName: 'JanusX element selection',
    })
    let objectId: string
    let backendNodeId: number | null = null
    if (source.kind === 'preview') {
      // Keep pointer interception within this iframe, including when it shares a renderer with the shell.
      const { result: address } = await command('Runtime.evaluate', {
        contextId: executionContextId,
        expression: 'location.href',
        returnByValue: true,
      })
      if (String(address.value).split('#')[0] !== (source.previewUrl ?? 'about:srcdoc').split('#')[0]) {
        throw new Error('The preview navigated away from its source document')
      }
      previewContext = executionContextId
      const { result, exceptionDetails } = await command('Runtime.evaluate', {
        contextId: executionContextId,
        expression: '(' + pickPreviewElement.toString() + ')(' + JSON.stringify(cleanupToken) + ')',
        awaitPromise: true,
      })
      if (exceptionDetails) throw new Error('Preview selection failed')
      if (!result.objectId) return null
      objectId = result.objectId
    } else {
      await command('Overlay.enable')
      await command('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig })
      contents.focus()
      backendNodeId = await Promise.race([selected, stopped])
      if (!backendNodeId) return null
      await command('Overlay.setInspectMode', { mode: 'none', highlightConfig })
      const { object } = await command('DOM.resolveNode', { backendNodeId, executionContextId })
      objectId = object.objectId
    }
    const { result, exceptionDetails } = await command('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: describeElement.toString(),
      returnByValue: true,
    })
    if (exceptionDetails || !result.value) throw new Error('Element outside the selected document')
    const element = result.value as PickedElement
    const { cssVisualViewport: viewport } = await send('Page.getLayoutMetrics')
    let bounds: Rectangle = { x: 0, y: 0, width: viewport.clientWidth, height: viewport.clientHeight }
    let box = element.box
    if (previewSelector) {
      // Both sandbox variants can run with page scripts disabled. Geometry comes from the trusted shell.
      const geometry: FrameGeometry | null = await contents.executeJavaScriptInIsolatedWorld(1001, [
        {
          code: `(() => { const f = document.querySelector(${JSON.stringify(previewSelector)}); if (!f) return null;
          const r = f.getBoundingClientRect(), v = f.closest('[data-html-viewport]').getBoundingClientRect();
          return {frame:r.toJSON(),visible:v.toJSON(),scaleX:r.width/f.offsetWidth,scaleY:r.height/f.offsetHeight} })()`,
        },
      ])
      if (!geometry) return null
      bounds = intersection(intersection(bounds, geometry.frame), geometry.visible)
      box = {
        x: geometry.frame.x + box.x * geometry.scaleX,
        y: geometry.frame.y + box.y * geometry.scaleY,
        width: box.width * geometry.scaleX,
        height: box.height * geometry.scaleY,
      }
      element.box = box
    }
    if (backendNodeId) await command('Overlay.highlightNode', { backendNodeId, highlightConfig })
    await delay(50)
    const clip = toViewBounds(contextClip(box, bounds), contents.getZoomFactor())
    const image =
      clip.width > 0 && clip.height > 0 ? await contents.capturePage(clip).catch(() => undefined) : undefined
    return { element, image }
  }
  try {
    return await Promise.race([inspect(), stopped])
  } finally {
    closed = true
    db.removeListener('message', message)
    db.removeListener('detach', onDetach)
    contents.removeListener('destroyed', stop)
    signal.removeEventListener('abort', stop)
    if (!contents.isDestroyed()) {
      let cleaned = false
      if (previewContext !== undefined && !detached && db.isAttached()) {
        cleaned = await db
          .sendCommand(
            'Runtime.evaluate',
            { contextId: previewContext, expression: 'globalThis.endJanusElementPick?.()' },
            session,
          )
          .then(
            () => true,
            () => false,
          )
      }
      if (!cleaned && previewContext !== undefined && previewSelector) {
        // Losing the inspector to DevTools must also release the sandbox's pointer shield.
        await contents
          .executeJavaScriptInIsolatedWorld(1001, [
            {
              code: `document.querySelector(${JSON.stringify(previewSelector)})?.contentWindow?.postMessage(${JSON.stringify(cleanupToken)}, '*')`,
            },
          ])
          .catch(() => {})
      }
      if (!detached && db.isAttached()) db.detach()
    }
  }
}
