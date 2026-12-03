import { z } from 'zod'

export interface RemoteNotificationSettings {
  enabled: boolean
  notifyOnCompleted: boolean
  notifyOnFailed: boolean
  notifyOnAttention: boolean
  notifyOnApproval: boolean
  minDurationSeconds: number
  dedupeWindowSeconds: number
  timeoutSeconds: number
  providers: RemoteNotificationProviders
}

export interface RemoteNotificationProviders {
  feishu: FeishuRemoteProviderConfig
}

export type RemoteProviderId = 'feishu'

export interface RemoteSendResult {
  providerId: RemoteProviderId
  ok: boolean
  skipped?: boolean
  reason?: string
}

export interface FeishuRemoteProviderConfig {
  enabled: boolean
  mode: 'webhook' | 'app'
  inboundControlEnabled: boolean
  allowedOpenIds: string[]
  bindingTtlMinutes: number
  actionTokenTtlMinutes: number
  auditRetentionDays: number
  maxPromptLength: number
  groupPromptPrefix: string
  webhookUrl: string
  appId: string
  appSecret: string
  receiveIdType: 'chat_id' | 'open_id'
  receiveId: string
}

export const FEISHU_CONTROL_DEFAULTS = {
  bindingTtlMinutes: 8 * 60,
  actionTokenTtlMinutes: 10,
  auditRetentionDays: 30,
  maxPromptLength: 4_000,
  groupPromptPrefix: '/p',
} as const

export const FEISHU_CONTROL_LIMITS = {
  bindingTtlMinutes: { min: 5, max: 7 * 24 * 60 },
  actionTokenTtlMinutes: { min: 1, max: 60 },
  auditRetentionDays: { min: 1, max: 365 },
  maxPromptLength: { min: 1, max: 4_000 },
} as const

export interface FeishuControlStatus {
  state: 'disabled' | 'connecting' | 'connected' | 'error'
  enabled: boolean
  configured: boolean
  error?: string
  updatedAt: number
}

export const DEFAULT_REMOTE_NOTIFICATION_SETTINGS: RemoteNotificationSettings = {
  enabled: false,
  notifyOnCompleted: true,
  notifyOnFailed: true,
  notifyOnAttention: true,
  notifyOnApproval: true,
  minDurationSeconds: 30,
  dedupeWindowSeconds: 300,
  timeoutSeconds: 10,
  providers: {
    feishu: {
      enabled: false,
      mode: 'webhook',
      inboundControlEnabled: false,
      allowedOpenIds: [],
      ...FEISHU_CONTROL_DEFAULTS,
      webhookUrl: '',
      appId: '',
      appSecret: '',
      receiveIdType: 'chat_id',
      receiveId: '',
    },
  },
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function normalizeRemoteNotificationSettings(
  input?: Partial<RemoteNotificationSettings> | null,
): RemoteNotificationSettings {
  const source = input ?? {}
  const providers = (source.providers ?? {}) as Partial<RemoteNotificationProviders>
  const feishu = (providers.feishu ?? {}) as Partial<FeishuRemoteProviderConfig>
  const defaultRemote = DEFAULT_REMOTE_NOTIFICATION_SETTINGS
  const defaultFeishu = defaultRemote.providers.feishu

  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : defaultRemote.enabled,
    notifyOnCompleted:
      typeof source.notifyOnCompleted === 'boolean'
        ? source.notifyOnCompleted
        : defaultRemote.notifyOnCompleted,
    notifyOnFailed:
      typeof source.notifyOnFailed === 'boolean'
        ? source.notifyOnFailed
        : defaultRemote.notifyOnFailed,
    notifyOnAttention:
      typeof source.notifyOnAttention === 'boolean'
        ? source.notifyOnAttention
        : defaultRemote.notifyOnAttention,
    notifyOnApproval:
      typeof source.notifyOnApproval === 'boolean'
        ? source.notifyOnApproval
        : defaultRemote.notifyOnApproval,
    minDurationSeconds: clampNumber(
      source.minDurationSeconds,
      0,
      24 * 60 * 60,
      defaultRemote.minDurationSeconds,
    ),
    dedupeWindowSeconds: clampNumber(
      source.dedupeWindowSeconds,
      0,
      24 * 60 * 60,
      defaultRemote.dedupeWindowSeconds,
    ),
    timeoutSeconds: clampNumber(source.timeoutSeconds, 1, 120, defaultRemote.timeoutSeconds),
    providers: {
      feishu: {
        enabled:
          typeof feishu.enabled === 'boolean' ? feishu.enabled : defaultFeishu.enabled,
        mode: feishu.mode === 'app' ? 'app' : defaultFeishu.mode,
        inboundControlEnabled:
          typeof feishu.inboundControlEnabled === 'boolean'
            ? feishu.inboundControlEnabled
            : defaultFeishu.inboundControlEnabled,
        allowedOpenIds: Array.isArray(feishu.allowedOpenIds)
          ? normalizeFeishuOpenIds(feishu.allowedOpenIds)
          : defaultFeishu.allowedOpenIds,
        bindingTtlMinutes: clampNumber(
          feishu.bindingTtlMinutes,
          FEISHU_CONTROL_LIMITS.bindingTtlMinutes.min,
          FEISHU_CONTROL_LIMITS.bindingTtlMinutes.max,
          defaultFeishu.bindingTtlMinutes,
        ),
        actionTokenTtlMinutes: clampNumber(
          feishu.actionTokenTtlMinutes,
          FEISHU_CONTROL_LIMITS.actionTokenTtlMinutes.min,
          FEISHU_CONTROL_LIMITS.actionTokenTtlMinutes.max,
          defaultFeishu.actionTokenTtlMinutes,
        ),
        auditRetentionDays: clampNumber(
          feishu.auditRetentionDays,
          FEISHU_CONTROL_LIMITS.auditRetentionDays.min,
          FEISHU_CONTROL_LIMITS.auditRetentionDays.max,
          defaultFeishu.auditRetentionDays,
        ),
        maxPromptLength: clampNumber(
          feishu.maxPromptLength,
          FEISHU_CONTROL_LIMITS.maxPromptLength.min,
          FEISHU_CONTROL_LIMITS.maxPromptLength.max,
          defaultFeishu.maxPromptLength,
        ),
        groupPromptPrefix: isValidFeishuGroupPrefix(feishu.groupPromptPrefix)
          ? feishu.groupPromptPrefix.trim()
          : defaultFeishu.groupPromptPrefix,
        webhookUrl: stringValue(feishu.webhookUrl),
        appId: stringValue(feishu.appId),
        appSecret: stringValue(feishu.appSecret),
        receiveIdType: feishu.receiveIdType === 'open_id' ? 'open_id' : defaultFeishu.receiveIdType,
        receiveId: stringValue(feishu.receiveId),
      },
    },
  }
}

export function normalizeFeishuOpenIds(values: unknown[]): string[] {
  return [...new Set(values.filter((value): value is string => (
    typeof value === 'string' && /^ou_[A-Za-z0-9_-]{1,128}$/.test(value.trim())
  )).map((value) => value.trim()))]
}

export function isValidFeishuGroupPrefix(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const prefix = value.trim()
  return /^\/[a-z][a-z0-9_-]{0,14}$/.test(prefix)
    && !['/status', '/bind', '/unbind', '/stop'].includes(prefix)
}

export function validateFeishuControlConfig(
  config: FeishuRemoteProviderConfig,
  appSecretConfigured = Boolean(config.appSecret.trim()),
): string | null {
  if (!config.inboundControlEnabled) return null
  if (config.mode !== 'app') return 'Feishu inbound control requires App mode'
  if (!config.enabled) return 'Enable the Feishu provider before enabling inbound control'
  if (!config.appId.trim()) return 'Feishu App ID is required for inbound control'
  if (!appSecretConfigured) return 'Feishu App Secret is required for inbound control'
  if (!config.receiveId.trim()) return 'Feishu Receive ID is required for inbound control'
  if (config.allowedOpenIds.length === 0) return 'Add at least one valid Feishu open_id (ou_...)'
  if (!isValidFeishuGroupPrefix(config.groupPromptPrefix)) {
    return 'Group prompt prefix must be a non-reserved /name value'
  }
  return null
}

export type RemoteNotificationType = 'completed' | 'failed' | 'attention' | 'approval'
export type RemoteNotificationSeverity = 'info' | 'success' | 'warning' | 'error'


export interface RemoteNotificationEvent {
  id: string
  engine: 'claude' | 'codex' | 'opencode' | 'janus' | 'pi' | 'dsh' | 'agy'
  type: RemoteNotificationType
  terminalId?: string
  workspaceId?: string
  workspacePath?: string
  title: string
  body: string
  createdAt: string
  severity: RemoteNotificationSeverity
  startedAt?: string
  endedAt?: string
}

export interface RemoteNotificationProvider {
  id: RemoteProviderId
  send(
    event: RemoteNotificationEvent,
    config: FeishuRemoteProviderConfig,
    options: RemoteProviderSendOptions,
  ): Promise<void>
}

export interface RemoteProviderSendOptions {
  timeoutMs: number
  signal?: AbortSignal
}


/** The signed channel may request operations only on a Feishu conversation. */
const identity = z.string().min(1).max(256)
export const remoteActorSchema = z.object({
  provider: z.literal('feishu'), operatorOpenId: identity, chatId: identity, threadId: identity.optional(),
}).strict()
export const remoteEngineSchema = z.enum(['claude', 'codex', 'opencode'])
export const remoteRequestSchema = z.object({
  context: remoteActorSchema.extend({ eventId: identity, timestamp: z.number().finite() }).strict(),
  command: z.discriminatedUnion('type', [
    z.object({ type: z.literal('follow-up'), text: z.string().max(16000) }).strict(),
    z.object({ type: z.literal('create-terminal'), workspaceId: identity, engine: remoteEngineSchema }).strict(),
    z.object({ type: z.literal('bind'), terminalId: identity }).strict(),
    ...(['terminals', 'status', 'stop', 'unbind', 'approve', 'reject'] as const).map(type => z.object({ type: z.literal(type) }).strict()),
  ]),
  actionToken: z.string().min(1).max(4096).optional(),
}).strict()
export const remoteSignatureSchema = z.object({
  context: remoteActorSchema, expiresAt: z.number().int(),
  target: z.union([
    z.object({ terminalId: identity, action: z.enum(['bind', 'stop', 'approve', 'reject']) }).strict(),
    z.object({ workspaceId: identity, engine: remoteEngineSchema }).strict(),
  ]),
}).strict()
export type CompanionRequest = z.infer<typeof remoteRequestSchema>
export type CompanionRequestContext = CompanionRequest['context']
export type CompanionCommand = CompanionRequest['command']
export interface CompanionTerminalMetadata { terminalId: string; engine: string; workspaceId: string; cwd: string }
export interface CompanionResult {
  ok: boolean; code: string; message: string; targetTerminalId?: string; replayed?: boolean
  data?: Record<string, unknown>
}
export interface RemoteSessionGateway { execute(request: CompanionRequest): Promise<CompanionResult> }
