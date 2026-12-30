import { create } from 'zustand'
import type { PaneDropEdge } from '@/lib/workspace-pane'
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
  superAgentSection?: 'engine' | 'workers'
  integrationWorkspaceId?: string
  pluginConfiguration?: PluginConfigurationTarget
  pluginAuthorization?: PluginAuthorizationTarget
}

export type LauncherTarget = { workspaceId: string; cwd?: string; paneId?: string }
export type LauncherRequest = { page: 'compose'; workspaceId: string | null; compact: boolean; target?: LauncherTarget; besideAgent?: boolean }
type SessionEntry = LauncherRequest | { page: 'history' } | { page: 'workspace'; terminalId: string }
interface SessionReaderDestination {
  session: AgentSessionSummary
  terminalId?: string
  lastTurnOnly: boolean
}

interface WorkbenchNavigation {
  page: WorkbenchPage
  // With a split, superAgent selects the owner of keyboard focus and the tools.
  superAgent: boolean
  superAgentSide: PaneDropEdge | null
  sessionEntry: SessionEntry | null
  settings: SettingsDestination | null
  runConfig: RunConfigDestination | null
  sessionReader: SessionReaderDestination | null
  historyOrigin: Pick<WorkbenchNavigation, 'sessionEntry' | 'settings' | 'runConfig' | 'sessionReader'> | null
  returnToSessionList: (() => void) | null
  closeHistory: () => void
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

// weave:workbench-sidebar
function historyPage(state: WorkbenchNavigation, historyAll: boolean): Partial<WorkbenchNavigation> {
  const { sessionEntry, settings, runConfig, sessionReader } = state
  return {
    page: 'history', historyAll, sessionEntry: { page: 'history' },
    settings: null, runConfig: null, sessionReader: null,
    historyOrigin: state.page === 'history' ? state.historyOrigin : { sessionEntry, settings, runConfig, sessionReader },
  }
}

// Page navigation is window-local. The workspace stores continue to own the live panes.
export const useWorkbenchNavigation = create<WorkbenchNavigation>(set => ({
  page: 'workspace',
  superAgent: false,
  superAgentSide: null,
  sessionEntry: null,
  settings: null,
  runConfig: null,
  sessionReader: null,
  historyAll: false,
  openRunConfig: runConfig => set({ runConfig, settings: null, sessionReader: null, sessionEntry: null }),
  closeRunConfig: () => set({ runConfig: null }),
  openSessionReader: sessionReader => set({ sessionReader, settings: null, runConfig: null, sessionEntry: null }),
  closeSessionReader: () => set({ sessionReader: null }),
  historyOrigin: null,
  returnToSessionList: null,
  openAllSessions: () => set(state => historyPage(state, true)),
  closeHistory: () => set(state => state.page === 'history' ? {
    page: 'workspace', sessionEntry: null, ...state.historyOrigin, historyOrigin: null, historyAll: false,
  } : state),
  navigate: (page, terminalId) => set(state => page === 'history' ? historyPage(state, false) : {
    page, superAgent: terminalId ? false : state.superAgent, runConfig: null, settings: null, sessionReader: null, historyAll: false, historyOrigin: null,
    sessionEntry: terminalId ? { page, terminalId } : null,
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
