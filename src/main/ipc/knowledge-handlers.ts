// Note: .agents/notes/knowledge/personal-profile-plugin-migration.md
import { ipcMain } from 'electron'
import { KNOWLEDGE_CHANNELS } from '../../shared/ipc/knowledge'
import { activeProfilePlugin, callProfile } from '../personal-profile/port'

/** Existing desktop clients use the same enabled plugin as its isolated views. */
export function registerKnowledgeHandlers(): void {
  const settings = new Set(['getSettings', 'updateSettings', 'getPersonalSettings', 'updatePersonalSettings'])
  for (const [name, channel] of Object.entries(KNOWLEDGE_CHANNELS)) {
    if (settings.has(name)) continue
    ipcMain.handle(channel, (_event, input: unknown) => {
      const plugin = activeProfilePlugin()
      if (!plugin) throw new Error('Personal profile plugin is unavailable')
      return callProfile(plugin, 'host.legacy.' + name, input)
    })
  }
}
