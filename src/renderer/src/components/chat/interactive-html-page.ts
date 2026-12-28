// weave:workbench-files-windows
import { createStore } from 'zustand/vanilla'
import { runtimePathKey } from '../../../../shared/runtime/path-identity'

export type HtmlInput = { source: string; path?: never; workspacePath?: never }
  | { source?: never; path: string; workspacePath?: string }

// Atomic DOM moves keep the same browsing context, including JS state and input values.
function place(frame: HTMLIFrameElement, slot: HTMLElement) {
  if (frame.parentElement === slot) return
  const target = slot as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }
  if (target.moveBefore && frame.isConnected && slot.isConnected) target.moveBefore(frame, null)
  else slot.appendChild(frame)
}

// Only the host can select an anchor. Keep the URL under the original lease,
// and let the browser perform same-document navigation to preserve JS state.
const navigationBridge = `<script>
  const child = document.querySelector('iframe')
  const entry = new URL(child.src)
  addEventListener('message', event => {
    if (event.source === parent && typeof event.data?.previewHash === 'string') {
      entry.hash = event.data.previewHash || '#'
      child.src = entry.href
    } else if (event.source === child.contentWindow && Number.isInteger(event.data?.previewError)) {
      parent.postMessage({ previewError: event.data.previewError }, '*')
    }
  })
  addEventListener('securitypolicyviolation', event => {
    if (event.effectiveDirective === 'frame-src') parent.postMessage({ previewError: 403 }, '*')
  })
</script>`

// The outer document owns navigation policy even if the inner page replaces itself.
// The scriptable child has an opaque origin, no preload, popups, downloads or top navigation.
function isolatedFrame(title: string, input: { source: string } | { url: string }) {
  const frame = document.createElement('iframe')
  frame.title = title
  frame.sandbox.add('allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  const child = document.createElement('iframe')
  child.title = title
  child.sandbox.add('allow-scripts')
  child.referrerPolicy = 'no-referrer'
  let frames = 'about:'
  if ('url' in input) {
    const url = new URL(input.url)
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !/^\/[\w-]+\//.test(url.pathname)) throw new Error('Invalid preview origin')
    child.src = url.href
    frames = url.origin + '/' + url.pathname.split('/')[1] + '/'
  } else {
    child.srcdoc = input.source
  }
  const policy = "default-src 'none'; frame-src " + frames + "; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"
  frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy +
    '"><style>html,body,iframe{display:block;width:100%;height:100%;border:0;margin:0;overflow:hidden}</style>' + child.outerHTML +
    ('url' in input ? navigationBridge : '')
  return frame
}

interface PageState {
  home: HTMLElement | null
  docked: boolean
  status: 'idle' | 'loading' | 'ready' | 'failed'
  errorCode?: number
}

// Only live references are shared. The original path, never this key, goes to the host
// for workspace authorization. Snippets have no file identity and run independently.
const files = new Map<string, HtmlPage>()
export function htmlPage(input: HtmlInput, title: string) {
  if (input.path === undefined) return new HtmlPage(input, title)
  const key = JSON.stringify([runtimePathKey(input.workspacePath ?? ''), runtimePathKey(input.path).replace(/\/(?:\.\/)+/g, '/')])
  let page = files.get(key)
  if (!page) {
    page = new HtmlPage(input, title, key)
    files.set(key, page)
  }
  return page
}

export class HtmlPage {
  readonly state = createStore<PageState>(() => ({ home: null, docked: false, status: 'idle' }))
  private readonly slots = new Set<HTMLElement>()
  private detail: HTMLElement | null = null
  private frame?: HTMLIFrameElement
  private lease?: string
  private hash = ''
  private disposed = false
  private selected = false

  constructor(readonly input: HtmlInput, readonly title: string, private readonly key?: string) {}

  attach(slot: HTMLElement) {
    this.slots.add(slot)
    if (!this.state.getState().home) this.setHome(slot)
    return () => {
      this.slots.delete(slot)
      if (this.state.getState().home === slot) this.setHome(this.slots.values().next().value ?? null)
      this.releaseIfUnused()
    }
  }

  setHome(home: HTMLElement | null) {
    this.state.setState({ home })
    this.move()
  }

  // A selected tool can be temporarily hidden, collapsed or moved between panes.
  select(selected: boolean) {
    this.selected = selected
    if (selected) void this.load()
    else this.releaseIfUnused()
  }

  dock(slot: HTMLElement) {
    this.detail = slot
    this.state.setState({ docked: true })
    this.move()
    return () => {
      if (this.detail !== slot) return
      this.detail = null
      this.state.setState({ docked: false })
      this.move()
    }
  }

  private move() {
    if (!this.frame) return
    const target = this.detail ?? this.state.getState().home
    // React can replace a streaming message in the same commit. Keep its frame
    // connected until the replacement attaches, or release it at the microtask.
    this.frame.hidden = !target
    place(this.frame, target ?? document.body)
  }

  // Explicit links target the entry document even when the user previously
  // navigated to another page. Docking alone must leave that page untouched.
  navigate(hash: string) {
    this.hash = hash
    if (this.state.getState().status === 'ready') {
      this.frame?.contentWindow?.postMessage({ previewHash: hash }, '*')
    } else void this.load()
  }

  private onMessage = (event: MessageEvent) => {
    if (!this.frame?.contentWindow || event.source !== this.frame.contentWindow) return
    const code = event.data?.previewError
    if (!Number.isInteger(code) || code < 400 || code > 599) return
    this.closeLease()
    this.state.setState({ status: 'failed', errorCode: code })
  }

  async load(hash = this.hash) {
    const { status } = this.state.getState()
    if (this.disposed || status === 'loading' || status === 'ready') return
    this.hash = hash
    this.state.setState({ status: 'loading', errorCode: undefined })
    try {
      const { source, path, workspacePath } = this.input
      if (source !== undefined) this.frame = isolatedFrame(this.title, { source })
      else {
        if (!workspacePath) throw new Error('Missing preview workspace')
        const result = await window.electron.file.openHtmlPreview({ workspacePath, documentPath: path, conversation: true })
        this.lease = result.id
        if (this.disposed) { this.closeLease(); return }
        const url = new URL(result.url)
        url.hash = this.hash
        this.frame = isolatedFrame(this.title, { url: url.href })
        window.addEventListener('message', this.onMessage)
      }
      const frame = this.frame
      const initialHash = this.hash
      frame.onload = () => {
        if (this.frame !== frame) return
        this.state.setState({ status: 'ready' })
        if (initialHash !== this.hash) this.navigate(this.hash)
      }
      this.move()
    } catch {
      this.closeLease()
      this.state.setState({ status: 'failed' })
    }
  }

  reload() {
    if (!this.frame) return
    this.closeLease()
    this.state.setState({ status: 'idle' })
    void this.load()
  }

  private closeLease() {
    window.removeEventListener('message', this.onMessage)
    this.frame?.remove()
    this.frame = undefined
    if (this.lease) void window.electron.file.closeHtmlPreview(this.lease).catch(() => {})
    this.lease = undefined
  }

  private releaseIfUnused() {
    if (this.slots.size || this.selected) return
    queueMicrotask(() => {
      if (this.slots.size || this.selected || this.disposed) return
      this.disposed = true
      if (this.key) files.delete(this.key)
      this.closeLease()
    })
  }
}
