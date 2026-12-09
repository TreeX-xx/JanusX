// Note: .agents/notes/workbench/settings-layout.md
import type { ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { connectPlugin, type PluginApi } from '@janusx/plugin-sdk'
import '@janusx/plugin-sdk/theme.css'
import { SettingsSurface, settingsStyles as styles } from '@janusx/ui'
import '@janusx/ui/settings-page.css'
import './settings-page.css'

export type PluginSettingsProps = { api: PluginApi; zh: boolean }

export function mountSettingsPage(Page: ComponentType<PluginSettingsProps>, layout: 'form' | 'wide' = 'form') {
  async function mount() {
    const api = await connectPlugin()
    const info = await api.app.getInfo()
    const root = createRoot(document.getElementById('root')!)
    function applyTheme(theme: typeof info.theme) {
      document.documentElement.dataset.theme = theme.id
      for (const [key, token] of Object.entries(theme.tokens)) document.documentElement.style.setProperty(key, token)
    }
    function render(locale: string) {
      document.documentElement.lang = locale
      root.render(<SettingsSurface as="main" scrollable className="plugin-settings-viewport">
        <SettingsSurface layout={layout} className={styles.panel}><Page api={api} zh={locale.startsWith('zh')} /></SettingsSurface>
      </SettingsSurface>)
    }
    applyTheme(info.theme); render(info.locale)
    await api.context.subscribe(event => {
      if (event.theme) applyTheme(event.theme)
      if (event.locale) render(event.locale)
    })
  }
  void mount().catch(() => {
    const root = document.getElementById('root')!
    root.setAttribute('role', 'alert')
    root.textContent = navigator.language.startsWith('zh') ? '无法连接 JanusX，请重新打开设置。' : 'Could not connect to JanusX. Reopen settings to retry.'
  })
}
