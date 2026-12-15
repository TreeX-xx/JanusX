import type { AgentNotificationSettings } from '../notifications'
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
} as const

export type DesktopNotificationSettings = Omit<AgentNotificationSettings, 'remote'>

export interface NotificationSettingsAPI {
  get(): Promise<DesktopNotificationSettings & { hasRemoteConnection?: boolean }>
  update(settings: Partial<DesktopNotificationSettings>): Promise<DesktopNotificationSettings>
}
