import { createRoot } from 'react-dom/client'
import type { ReactNode } from 'react'
import { create } from 'zustand'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { ToolPanelContext, OptionalTool } from '../../../src/shared/optional-tools'
import '@janusx/ui/styles.css'
import './panel.css'

declare const __PANEL_LOCALES__: Record<string, Record<string, object>>
export const usePanel = create<ToolPanelContext>(() => ({
  projects: [], activeProjectId: null, active: false, locale: 'en', theme: '', tokens: {},
}))
let port: MessagePort | undefined
let nextId = 0
const pending = new Map<number, { finish(value: unknown): void; fail(error: Error): void }>()
export function call<T>(method: string, ...args: unknown[]): Promise<T> {
  const channel = port
  if (!channel) return Promise.reject(new Error('Panel disconnected'))
  const id = ++nextId
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error('Panel request timed out')) }, 60000)
    pending.set(id, { finish: value => { clearTimeout(timeout); resolve(value as T) }, fail: error => { clearTimeout(timeout); reject(error) } })
    channel.postMessage({ id, method, args })
  })
}
export function connectPanelPort(channel: MessagePort, context: (value: ToolPanelContext) => void, notify: (event: string, value: unknown) => void) {
  port = channel
  channel.onmessage = ({ data }) => {
    if (data.context) return context(data.context)
    if (typeof data.event === 'string') return notify(data.event, data.value)
    const waiter = pending.get(data.id)
    if (!waiter) return
    pending.delete(data.id)
    if (data.error) waiter.fail(new Error(data.error))
    else waiter.finish(data.value)
  }
  channel.start()
}
export function startPanel(tool: OptionalTool, render: () => ReactNode, notify: (event: string, value: unknown) => void) {
  const root = createRoot(document.getElementById('root')!)
  window.addEventListener('message', function connect(event) {
    if (event.source !== window.parent || event.data !== tool || !event.ports[0]) return
    window.removeEventListener('message', connect)
    let initialized: Promise<unknown> | undefined
    connectPanelPort(event.ports[0], ctx => {
      const lang = ctx.locale.startsWith('zh') ? 'zh-CN' : 'en'
      document.documentElement.lang = lang
      document.documentElement.dataset.theme = ctx.theme
      for (const [key, value] of Object.entries(ctx.tokens)) document.documentElement.style.setProperty(key, value)
      usePanel.setState(ctx)
      if (!initialized) {
        initialized = i18n.use(initReactI18next).init({ lng: lang, fallbackLng: 'en', defaultNS: 'common', resources: __PANEL_LOCALES__, interpolation: { escapeValue: false } })
        void initialized.then(() => root.render(render()))
      } else if (lang !== i18n.language) void initialized.then(() => i18n.changeLanguage(lang))
    }, notify)
  })
}
