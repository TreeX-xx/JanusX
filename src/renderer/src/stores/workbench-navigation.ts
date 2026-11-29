import { create } from 'zustand'
import type { SettingsTab } from '@/components/AppSettingsModal'
import type { PluginAuthorizationTarget, PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'
import type { AgentSessionSummary } from '../../../shared/ipc/session'

export type WorkbenchPage = 'workspace' | 'compose' | 'history'

export interface SettingsDestination {
  tab: SettingsTab
  integrationWorkspaceId?: string
  pluginConfiguration?: PluginConfigurationTarget
  pluginAuthorization?: PluginAuthorizationTarget
}

type SessionEntry = { page: 'compose' | 'history' } | { page: 'workspace'; terminalId: string }

interface SessionReaderDestination {
  session: AgentSessionSummary
  terminalId?: string
  lastTurnOnly: boolean
}

interface WorkbenchNavigation {
  page: WorkbenchPage
  sessionEntry: SessionEntry | null
  settings: SettingsDestination | null
  sessionReader: SessionReaderDestination | null
  historyAll: boolean
  openSessionReader: (destination: SessionReaderDestination) => void
  closeSessionReader: () => void
  openAllSessions: () => void
  navigate: (page: WorkbenchPage, terminalId?: string) => void
  openSettings: (destination?: SettingsDestination) => void
  closeSettings: () => void
}

// Page navigation is window-local. The workspace stores continue to own the live panes.
export const useWorkbenchNavigation = create<WorkbenchNavigation>(set => ({
  page: 'workspace',
  sessionEntry: null,
  settings: null,
  sessionReader: null,
  historyAll: false,
  openSessionReader: sessionReader => set({ sessionReader, settings: null, sessionEntry: null }),
  closeSessionReader: () => set({ sessionReader: null }),
  openAllSessions: () => set({ page: 'history', historyAll: true, sessionReader: null, settings: null, sessionEntry: { page: 'history' } }),
  navigate: (page, terminalId) => set({
    page, settings: null, sessionReader: null, historyAll: false,
    sessionEntry: page !== 'workspace' ? { page } : terminalId ? { page, terminalId } : null,
  }),
  openSettings: (destination = { tab: 'usage' }) => set({ sessionEntry: null, settings: destination, sessionReader: null }),
  closeSettings: () => set({ settings: null }),
}))
