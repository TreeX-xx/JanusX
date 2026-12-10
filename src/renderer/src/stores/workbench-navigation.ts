import { create } from 'zustand'
import type { SettingsTab } from '@/components/AppSettingsModal'
import type { PluginAuthorizationTarget, PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'

import type { LaunchConfig } from '@/types/project'
import type { AgentSessionSummary } from '../../../shared/ipc/session'

export interface RunConfigDestination {
  workspaceId: string
  agentWorkspaceId?: string
  workspaceRoot: string
  projectPath: string
  projectRelativePath?: string
  candidateConfig?: LaunchConfig
}

export type WorkbenchPage = 'workspace' | 'history'

export interface SettingsDestination {
  tab: SettingsTab
  integrationWorkspaceId?: string
  pluginConfiguration?: PluginConfigurationTarget
  pluginAuthorization?: PluginAuthorizationTarget
}

export type LauncherTarget = { workspaceId: string; cwd?: string; paneId?: string }
export type LauncherRequest = { page: 'compose'; workspaceId: string | null; compact: boolean; target?: LauncherTarget }
type SessionEntry = LauncherRequest | { page: 'history' } | { page: 'workspace'; terminalId: string }
interface SessionReaderDestination {
  session: AgentSessionSummary
  terminalId?: string
  lastTurnOnly: boolean
}

interface WorkbenchNavigation {
  page: WorkbenchPage
  sessionEntry: SessionEntry | null
  settings: SettingsDestination | null
  runConfig: RunConfigDestination | null
  sessionReader: SessionReaderDestination | null
  historyAll: boolean
  openRunConfig: (target: RunConfigDestination) => void
  closeRunConfig: () => void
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
  runConfig: null,
  sessionReader: null,
  historyAll: false,
  openRunConfig: runConfig => set({ runConfig, settings: null, sessionReader: null, sessionEntry: null }),
  closeRunConfig: () => set({ runConfig: null }),
  openSessionReader: sessionReader => set({ sessionReader, settings: null, runConfig: null, sessionEntry: null }),
  closeSessionReader: () => set({ sessionReader: null }),
  openAllSessions: () => set({ page: 'history', historyAll: true, sessionReader: null, settings: null, runConfig: null, sessionEntry: { page: 'history' } }),
  navigate: (page, terminalId) => set({
    page, runConfig: null, settings: null, sessionReader: null, historyAll: false,
    sessionEntry: page !== 'workspace' ? { page } : terminalId ? { page, terminalId } : null,
  }),
  openSettings: (destination = { tab: 'usage' }) => set({ sessionEntry: null, settings: destination, runConfig: null, sessionReader: null }),
  closeSettings: () => set({ settings: null }),
}))

export function useSessionLauncherRequest(workspaceId: string | null) {
  return useWorkbenchNavigation(state => {
    const request = state.sessionEntry
    return request?.page === 'compose' && request.workspaceId === workspaceId ? request : null
  })
}
