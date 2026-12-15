import { useState } from 'react'
import { Button as SettingsButton } from '@janusx/ui'
// Note: .agents/notes/blueprint/blueprint-official-plugin.md - the package supplies the settings UI through the isolated carrier.
import { PluginViewShell } from '@/extensions/plugin-runtime'
import type { PluginSettingsPage } from '@/extensions/plugin-settings'
import { useI18n } from '@/i18n/useI18n'

export function PluginSettingsView({ page, active, onManage, onDiscard }: { page: PluginSettingsPage; active: boolean; onManage?: () => void; onDiscard?: () => void }) {
  const { t } = useI18n('plugins')
  return <section hidden={!active} className="h-full min-h-0 w-full" data-plugin-settings-page={page.id}>
    {page.enabled ? <PluginViewShell key={`${page.id}:${page.digest}`} pluginId={page.pluginId} localViewId={page.viewId}
      viewId={page.id} location="settings" workspaceId={null} workspacePath={null} active={active} onInactiveInvalidation={onDiscard} />
      : <div><p role="status">{t('plugins:settingsEnableRequired')}</p>
        <SettingsButton type="button" onClick={onManage}>{t('plugins:managePlugin')}</SettingsButton></div>}
  </section>
}

const pageKey = (page: PluginSettingsPage) => `${page.id}:${page.digest}`

// Note: .agents/notes/workbench/appearance/settings-layout.md — keep at most two visited, opted-in settings pages.
export function RetainedPluginSettings({ pages, current }: { pages: PluginSettingsPage[]; current?: PluginSettingsPage }) {
  const [recent, setRecent] = useState<string[]>([])
  const retained = recent.flatMap(key => {
    const page = pages.find(item => item.enabled && item.retain && pageKey(item) === key)
    return page && page.id !== current?.id ? [page] : []
  })
  const open = current ? [current, ...retained].slice(0, 2) : retained
  const next = open.filter(page => page.retain).map(pageKey)
  if (next.length !== recent.length || next.some((key, i) => recent[i] !== key)) setRecent(next)
  return open.map(page => <PluginSettingsView key={pageKey(page)} page={page} active={page.id === current?.id}
    onDiscard={() => setRecent(keys => keys.filter(key => key !== pageKey(page)))} />)
}
