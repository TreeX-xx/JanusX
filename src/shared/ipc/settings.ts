import type { AgentNotificationSettings, MacNotificationStyle } from '../notifications'
import type { AgentApprovalMode } from './agent-runtime'

export const AGENT_SETTINGS_CHANNELS = {
  get: 'settings:agent:get',
  update: 'settings:agent:update',
} as const

export interface AgentSettingsAPI {
  get(): Promise<{ approvalMode: AgentApprovalMode; agentMaxSteps: number; safeCompileAutoAllow: boolean }>
  update(settings: { approvalMode?: AgentApprovalMode; agentMaxSteps?: unknown; safeCompileAutoAllow?: unknown }): Promise<{ approvalMode: AgentApprovalMode; agentMaxSteps: number; safeCompileAutoAllow: boolean }>
}

export const NOTIFICATION_SETTINGS_CHANNELS = {
  get: 'settings:notifications:get',
  update: 'settings:notifications:update',
  macPermission: 'settings:notifications:mac-permission',
  openMacSettings: 'settings:notifications:open-mac-settings',
  testMac: 'settings:notifications:test-mac',
} as const

export type DesktopNotificationSettings = Omit<AgentNotificationSettings, 'remote'>
export type MacNotificationPermission = 'allowed' | 'denied' | 'quiet' | 'undetermined' | 'unknown'
export type MacNotificationTestResult = 'submitted' | 'shown' | 'blocked' | 'failed' | 'timeout'

export interface NotificationSettingsAPI {
  get(): Promise<DesktopNotificationSettings & { hasRemoteConnection?: boolean }>
  update(settings: Partial<DesktopNotificationSettings>): Promise<DesktopNotificationSettings>
  mac?: {
    permission(): Promise<MacNotificationPermission>
    openSettings(): Promise<void>
    test(style: MacNotificationStyle): Promise<MacNotificationTestResult>
  }
}
