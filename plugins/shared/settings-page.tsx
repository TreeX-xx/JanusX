// Note: .agents/notes/workbench/appearance/settings-layout.md
import type { ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { connectPluginWithInfo, type PluginApi } from '@janusx/plugin-sdk'
import '@janusx/plugin-sdk/theme.css'
import { SettingsSurface, settingsStyles as styles } from '@janusx/ui'
import '@janusx/ui/settings-page.css'
import './settings-page.css'

export type PluginSettingsProps = { api: PluginApi; zh: boolean; active: boolean }

export function mountSettingsPage(Page: ComponentType<PluginSettingsProps>, layout: 'form' | 'wide' = 'form') {
  async function mount() {
    const { api, info } = await connectPluginWithInfo()
    const root = createRoot(document.getElementById('root')!)
    function applyTheme(theme: typeof info.theme) {
      document.documentElement.dataset.theme = theme.id
      for (const [key, token] of Object.entries(theme.tokens)) document.documentElement.style.setProperty(key, token)
    }
    let locale = info.locale, active = true
    function render() {
      document.documentElement.lang = locale
      root.render(<SettingsSurface as="main" scrollable className="plugin-settings-viewport">
        <SettingsSurface layout={layout} className={styles.panel}><Page api={api} active={active} zh={locale.startsWith('zh')} /></SettingsSurface>
      </SettingsSurface>)
    }
    applyTheme(info.theme); render()
    await api.context.subscribe(event => {
      if (event.theme) applyTheme(event.theme)
      if (event.locale) locale = event.locale
      if (event.active !== undefined) active = event.active
      if (event.locale || event.active !== undefined) render()
    })
  }
  void mount().catch(() => {
    const root = document.getElementById('root')!
    root.setAttribute('role', 'alert')
    root.textContent = navigator.language.startsWith('zh') ? '无法连接 JanusX，请重新打开设置。' : 'Could not connect to JanusX. Reopen settings to retry.'
  })
}
