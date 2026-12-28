import { create } from 'zustand'
import type { DesignAPI, DesignEntry } from '../../../src/shared/ipc/design'
import type { DesignPanelContext, DesignViewport } from '../../../src/shared/design/panel'
import type { DesignElement, DesignSession } from '../../../src/shared/design/panel'
import { designRoute, htmlDocumentSource, isHtmlDesign, isProjectPage, managedPage, readManagedPage } from '../../../src/shared/design/targets'
import { writeCover } from './design-covers'
export type { DesignElement, DesignSession, DesignPage } from '../../../src/shared/design/panel'

declare const __DESIGN_MESSAGES__: Record<string, Record<string, string>>
export const usePanel = create<{ context?: DesignPanelContext }>(() => ({}))
export const useDesignSessions = create<{ sessions: Record<string, DesignSession> }>(() => ({ sessions: {} }))
export const useThemeStore = create<{ theme: string }>(() => ({ theme: '' }))
const listeners = { changed: new Set<(id: string) => void>(), stopped: new Set<(id: string) => void>() }
let port: MessagePort
let sequence = 0
let sessionRevision = 0
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
export function call<T>(method: string, ...args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve: value => resolve(value as T), reject })
    port.postMessage({ id, method, args })
  })
}
function reportCanvas(reply: MessagePort, source: string, viewport?: DesignViewport | null, reload?: boolean) {
  const context = usePanel.getState().context
  const visible = () => {
    const current = usePanel.getState().context
    return !document.querySelector('[data-revision-view]') && current?.active && current.session.page === 'preview' && current.session.source === source
  }
  const respond = () => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-design-lease]')
    const error = document.querySelector('[data-preview-error]')?.textContent?.trim().slice(0, 2048)
    const rect = frame?.getBoundingClientRect()
    const region = rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    reply.postMessage(visible() ? {
      lease: frame?.dataset.designLease, ready: frame?.dataset.ready === 'true',
      inspecting: frame?.dataset.inspecting === 'true', region, error,
      viewport: usePanel.getState().context?.session.viewport,
    } : null)
    reply.close()
  }
  if (reload && visible()) window.dispatchEvent(new Event('janusx:reload-design'))
  if (context && visible() && viewport !== undefined && document.querySelector('iframe[data-design-lease]')) {
    setDesignSession(context.owner, { viewport: viewport ?? undefined })
    requestAnimationFrame(() => requestAnimationFrame(respond))
  } else respond()
}

export function connectPanel(channel: MessagePort) {
  port = channel
  port.onmessage = ({ data, ports }) => {
    if (data.context) {
      const context: DesignPanelContext = data.context
      const local = useDesignSessions.getState().sessions[context.owner]
      if (local && data.sessionRevision < sessionRevision) context.session = local
      for (const [token, value] of Object.entries(context.tokens)) document.documentElement.style.setProperty(token, value)
      document.documentElement.dataset.theme = context.theme
      document.documentElement.lang = context.language
      useThemeStore.setState({ theme: context.theme })
      useDesignSessions.setState({ sessions: { [context.owner]: context.session } })
      usePanel.setState({ context })
    } else if (data.event === 'canvas' && ports[0]) {
      reportCanvas(ports[0], data.source, data.viewport, data.reload)
    } else if (data.event === 'media') {
      window.dispatchEvent(new Event('janusx:media'))
    } else if (data.event === 'home') {
      window.dispatchEvent(new Event('janusx:design-home'))
    } else if (data.event === 'changed' || data.event === 'stopped') {
      for (const listener of listeners[data.event as keyof typeof listeners]) listener(data.lease)
    } else {
      const waiter = pending.get(data.id)
      pending.delete(data.id)
      if (data.error) waiter?.reject(new Error(data.error))
      else waiter?.resolve(data.value)
    }
  }
}
export const designApi: Omit<DesignAPI, 'studio' | 'onRequested' | 'onLibraryChanged' | 'onCanvasQuery' | 'thumbnail' | 'independentFile' | 'figmaContext' | 'onWorkerPreview' | 'sources'> = {
  revisions: async (_scope,_source,lease,action) => {
    if (action && 'save' in action) {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-design-lease]')
      if (frame?.dataset.designLease === lease) {
        const thumbnail = await previewThumbnail(frame)
        if (thumbnail && thumbnail.length <= 100000) action = { ...action, thumbnail }
      }
    }
    return call('revisions',lease,action)
  },
  services: () => call('services'),
  location: lease => call('location', lease),
  inspect: lease => call('inspect', lease),
  independentList: () => call('independentList'),
  independentParent: choose => call('independentParent', choose),
  independentCreate: (name, parent) => call('independentCreate', name, parent),
  independentFolder: original => call('independentFolder', original),
  pick: () => call('pick'), create: (_scope, name) => call('create', name),
  list: () => call('list'), save: (_scope, source, name) => call('save', source, name),
  pages: (_scope, source, change) => call('pages', source, change),
  relink: (_scope, source) => call('relink', source), remove: (_scope, source) => call('remove', source),
  open: (_scope, source, lease) => call('open', source, lease), close: lease => call('close', lease),
  reveal: (_scope, source) => call('reveal', source),
  onChanged: cb => { listeners.changed.add(cb); return () => { listeners.changed.delete(cb) } },
  onStopped: cb => { listeners.stopped.add(cb); return () => { listeners.stopped.delete(cb) } },
}
export function setDesignSession(key: string, patch: Partial<DesignSession>) {
  const session = useDesignSessions.getState().sessions[key]
  if (!session) return
  const next = { ...session, ...patch }
  if (next.source !== session.source) { delete next.thumbnail; delete next.selection; delete next.viewport; next.mode = 'interaction' }
  useDesignSessions.setState({ sessions: { [key]: next } })
  usePanel.setState(state => state.context ? { context: { ...state.context, session: next } } : state)
  port.postMessage({ method: 'session', patch, revision: ++sessionRevision })
}
export function recordDesignPreview(key: string, source: string) {
  const session = useDesignSessions.getState().sessions[key]
  if (session?.page === 'preview' && session.source === source && session.recent[0] !== source)
    setDesignSession(key, { recent: [source, ...session.recent.filter(path => path !== source)].slice(0, 8) })
}
function previewThumbnail(frame: HTMLIFrameElement) {
  const { x, y, width, height } = frame.getBoundingClientRect()
  return call<string | null>('thumbnail', frame.dataset.designLease, { x, y, width, height }).catch(() => null)
}
export async function previewSource(source: string, lease: string) {
  if (!isProjectPage(source) && !isHtmlDesign(source)) return source
  const href = await designApi.location(lease)
  if (!href) return null
  const location = new URL(href)
  if (isHtmlDesign(source)) return htmlDocumentSource(location)
  const run = readManagedPage(source)
  return run ? managedPage(run, designRoute(location)) : location.href
}

// The iframe may navigate to another HTML file or route without changing its lease.
// A session can resume that page, but it must not replace the original entry's cover.
export async function captureCover(frame: HTMLIFrameElement, entry?: DesignEntry) {
  const initial = usePanel.getState().context
  if (!initial?.active || initial.session.page !== 'preview' || document.querySelector('[data-revision-view]')) return
  const valid = () => {
    const current = usePanel.getState().context
    return current?.active && current.owner === initial.owner && current.session.page === 'preview'
      && current.session.source === initial.session.source && frame.isConnected
  }
  const ready = () => frame.dataset.ready === 'true' && !frame.parentElement?.querySelector('form')
  const persist = entry && ready()
  const image = await previewThumbnail(frame)
  if (!image || !valid()) return
  if (persist && ready()) {
    const target = await previewSource(initial.session.source, frame.dataset.designLease!).catch(() => null)
    if (target === entry.source && valid()) await writeCover(initial.scope, entry.source, { updated: entry.updated, image })
  }
  return image
}

export async function showDesignHome(key: string, saved?: DesignEntry) {
  const session = useDesignSessions.getState().sessions[key]
  const frame = document.querySelector<HTMLIFrameElement>('iframe[data-design-lease]')
  if (frame && session?.page === 'preview') {
    const thumbnail = await captureCover(frame, saved)
    const current = useDesignSessions.getState().sessions[key]
    if (current?.source !== session.source || current.page !== 'preview') return
    if (thumbnail) { setDesignSession(key, { page: 'home', thumbnail }); return }
  }
  setDesignSession(key, { page: 'home' })
}
export const invalidateLibrary = (project: boolean) => port.postMessage({ method: 'invalidateLibrary', project })
export const elementEditMode = (lease: string) => call<'draft' | 'send'>('editMode', lease)
export const editElement = (lease: string, target: DesignElement, request: string, mode: 'draft' | 'send') =>
  call<void>('editElement', lease, { target, request, mode })
export const attachPreview = (lease: string, title: string, element?: DesignElement, note?: string) => call('attach', lease, title, element, note)
export function useI18n() {
  const currentLanguage = usePanel(s => s.context?.language ?? 'en')
  const messages = __DESIGN_MESSAGES__[currentLanguage] ?? __DESIGN_MESSAGES__.en
  return { currentLanguage, t(key: string, values?: Record<string, unknown>) {
    return (messages[key.replace(/^common:design\./, '')] ?? key).replace(/{{(\w+)}}/g, (_, field: string) => String(values?.[field] ?? ''))
  } }
}
