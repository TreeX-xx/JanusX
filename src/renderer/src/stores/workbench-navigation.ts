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

type SessionEntry = { page: 'compose' | 'history' } | { page: 'workspace'; terminalId: string }

interface WorkbenchNavigation {
  page: WorkbenchPage
  sessionEntry: SessionEntry | null
  settings: SettingsDestination | null
  navigate: (page: WorkbenchPage, terminalId?: string) => void
  openSettings: (destination?: SettingsDestination) => void
  closeSettings: () => void
}

// Page navigation is window-local. The workspace stores continue to own the live panes.
export const useWorkbenchNavigation = create<WorkbenchNavigation>(set => ({
  page: 'workspace',
  sessionEntry: null,
  settings: null,
  navigate: (page, terminalId) => set({
    page, settings: null,
    sessionEntry: page !== 'workspace' ? { page } : terminalId ? { page, terminalId } : null,
  }),
  openSettings: (destination = { tab: 'usage' }) => set({ sessionEntry: null, settings: destination }),
  closeSettings: () => set({ settings: null }),
}))
