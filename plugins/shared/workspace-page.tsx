import type { ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { connectPlugin, type JsonValue, type PluginApi } from '@janusx/plugin-sdk'
import './workspace-page.css'

export type PageProps = { api: PluginApi; t: (zh: string, en: string) => string; active: boolean }

export async function call<T>(api: PluginApi, method: string, input: JsonValue = {}, signal?: AbortSignal): Promise<T> {
  const result = await api.native.call({ method, input }, { signal })
  if (result && typeof result === 'object' && !Array.isArray(result) && typeof result.error === 'string') throw new Error(result.error)
  return result as T
}

export function mount(Page: ComponentType<PageProps>) {
  const element = document.querySelector<HTMLElement>('#root')!
  async function start() {
    const api = await connectPlugin()
    const info = await api.app.getInfo()
    const root = createRoot(element)
    const context = await api.workspace.getContext()
    let key = context.project?.rootId ?? 'settings'
    let active = context.active
    const theme = (value: typeof info.theme) => {
      document.documentElement.dataset.theme = value.id
      for (const [name, token] of Object.entries(value.tokens)) document.documentElement.style.setProperty(name, token)
    }
    function render() {
      const zh = info.locale.startsWith('zh')
      document.documentElement.lang = info.locale
      root.render(<Page key={key} api={api} active={active} t={(cn, en) => zh ? cn : en} />)
    }
    theme(info.theme)
    render()
    await api.context.subscribe(event => {
      if (event.invalidated || event.transitioning) { root.render(null); return }
      if (event.workspace) key = event.workspace.project?.rootId ?? 'settings'
      if (event.active !== undefined) active = event.active
      if (event.locale) info.locale = event.locale
      if (event.theme) theme(event.theme)
      render()
    })
  }
  void start().catch(() => { element.textContent = '无法连接 JanusX · Could not connect to the JanusX workspace.' })
}
