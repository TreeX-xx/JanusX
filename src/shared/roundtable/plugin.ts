import type { PluginHostSnapshot } from '../ipc/plugins'

export const ROUNDTABLE_PLUGIN_ID = 'official.roundtable'

export function roundtablePluginEnabled(snapshot: PluginHostSnapshot): boolean {
  return snapshot.plugins.some(plugin => plugin.manifest.id === ROUNDTABLE_PLUGIN_ID
    && Boolean(plugin.manifest.contributes.roundtable) && plugin.enabled
    && (plugin.source.kind === 'official' || snapshot.developmentMode)
    && ['ready', 'active', 'loading'].includes(plugin.state))
}
