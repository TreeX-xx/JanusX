import { create } from 'zustand'
import type { SettingsTab } from '@/components/AppSettingsModal'
import type { PluginAuthorizationTarget, PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'

export type WorkbenchPage = 'workspace' | 'compose' | 'history'

export interface SettingsDestination {
  tab: SettingsTab
  integrationWorkspaceId?: string
  pluginConfiguration?: PluginConfigurationTarget
  pluginAuthorization?: PluginAuthorizationTarget
}

interface WorkbenchNavigation {
  page: WorkbenchPage
  settings: SettingsDestination | null
  navigate: (page: WorkbenchPage) => void
  openSettings: (destination?: SettingsDestination) => void
  closeSettings: () => void
}

// Page navigation is window-local. The workspace stores continue to own the live panes.
export const useWorkbenchNavigation = create<WorkbenchNavigation>(set => ({
  page: 'workspace',
  settings: null,
  navigate: page => set({ page, settings: null }),
  openSettings: (destination = { tab: 'usage' }) => set({ settings: destination }),
  closeSettings: () => set({ settings: null }),
}))
