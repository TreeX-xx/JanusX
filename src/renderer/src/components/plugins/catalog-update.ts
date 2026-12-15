import semver from 'semver'
import type { InstalledPlugin, PluginCatalogEntry } from '../../../../shared/ipc/plugins'

export function hasPluginUpdate(record?: InstalledPlugin, entry?: PluginCatalogEntry): entry is PluginCatalogEntry {
  return Boolean(record?.source.kind === 'official' && entry && semver.gt(entry.version, record.manifest.version))
}
