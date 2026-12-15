import { createRoot } from 'react-dom/client'
import { connectPluginWithInfo } from '@janusx/plugin-sdk'
import { setApi } from './bridge'
import { setLocale } from './i18n'
import { App } from './App'
import './style.css'

async function main() {
  const { api, info } = await connectPluginWithInfo()
  setApi(api)
  const theme = (value: typeof info.theme) => {
    document.documentElement.dataset.theme = value.id
    for (const [key, token] of Object.entries(value.tokens)) if (/^--[a-z0-9-]+$/i.test(key)) document.documentElement.style.setProperty(key, token)
  }
  theme(info.theme); setLocale(info.locale)
  const settingsPage = location.pathname.endsWith('/settings.html')
  const root = createRoot(document.getElementById('root')!)
  const render = (active: boolean) => root.render(<App settingsPage={settingsPage} active={active} />)
  render(true)
  await api.context.subscribe(event => {
    if (event.theme) theme(event.theme)
    if (event.locale) setLocale(event.locale)
    if (settingsPage && event.active !== undefined) render(event.active)
  })
}
void main().catch(error => { document.getElementById('root')!.textContent = error.message })
