import { createHash } from 'node:crypto'
import type { FeishuControlStatus, FeishuRemoteProviderConfig, RemoteNotificationSettings, RemoteSessionGateway } from '@janusx/plugin-sdk/remote-notifications'
import { redactErrorText } from '../redact'
import { FeishuInboundClient } from './client'
import type { FeishuSdkChannelConfig } from './sdk-channel'
import type { FeishuConnectionStatus, FeishuInboundChannel } from './types'

type ChannelFactory = (config: FeishuSdkChannelConfig) => FeishuInboundChannel | Promise<FeishuInboundChannel>

// Keep the SDK out of desktop-only startup. The serialized reconfigure queue
// also owns asynchronous loading, so disabling/shutdown still closes the client.
const createChannelOnDemand: ChannelFactory = async (config) => {
  const { createFeishuSdkChannel } = await import('./sdk-channel')
  return createFeishuSdkChannel(config)
}

export class FeishuInboundRuntime {
  private client: FeishuInboundClient | null = null
  private currentConfig: FeishuRemoteProviderConfig | null = null
  private configKey = ''
  private queue = Promise.resolve()
  private status: FeishuConnectionStatus = { state: 'disabled' }
  private statusUpdatedAt = Date.now()
  private controlEnabled = false

  constructor(private readonly gateway: RemoteSessionGateway, private readonly channelFactory: ChannelFactory = createChannelOnDemand) {}

  reconfigure(settings: RemoteNotificationSettings): Promise<void> {
    const operation = this.queue.then(async () => {
      const resolved = settings
      const config = resolved.providers.feishu
      this.currentConfig = config
      const enabled = resolved.enabled && config.enabled && config.mode === 'app'
        && config.inboundControlEnabled && Boolean(config.appId.trim() && config.appSecret.trim())
      this.controlEnabled = enabled
      const key = enabled ? fingerprint(config) : ''
      if (!enabled) {
        await this.stopClient()
        this.setStatus('disabled')
        return
      }
      if (this.client && key === this.configKey) return
      await this.stopClient()
      this.configKey = key
      let channel: FeishuInboundChannel | null = null
      let client: FeishuInboundClient | null = null
      try {
        channel = await this.channelFactory({ appId: config.appId.trim(), appSecret: config.appSecret.trim() })
        client = new FeishuInboundClient(
          channel,
          this.gateway,
          (status) => this.updateStatus(redactStatus(status, config)),
          config.groupPromptPrefix,
        )
        this.client = client
        await client.start()
      } catch (error) {
        const message = redactError(error, config)
        console.error('[FeishuInbound] connection failed:', message)
        if (client && this.client === client) this.client = null
        this.configKey = ''
        if (client) await client.stop().catch(() => undefined)
        else if (channel) await channel.disconnect().catch(() => undefined)
        this.updateStatus({ state: 'failed', error: message })
      }
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }

  stop(): Promise<void> {
    const operation = this.queue.then(async () => {
      await this.stopClient()
      this.currentConfig = null
      this.controlEnabled = false
      this.setStatus('disabled')
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }

  getStatus(): FeishuConnectionStatus {
    return { ...this.status }
  }

  getControlStatus(): FeishuControlStatus {
    const config = this.currentConfig
    const configured = Boolean(
      config?.appId.trim()
      && config.appSecret.trim()
      && config.receiveId.trim()
      && config.allowedOpenIds.length,
    )
    const error = this.status.error ? redactError(this.status.error, config) : undefined
    return {
      state: publicState(this.status.state),
      enabled: this.controlEnabled,
      configured,
      ...(error ? { error } : {}),
      updatedAt: this.statusUpdatedAt,
    }
  }

  private async stopClient(): Promise<void> {
    const client = this.client
    this.client = null
    this.configKey = ''
    if (client) await client.stop()
  }

  private setStatus(state: FeishuConnectionStatus['state']): void {
    this.updateStatus({ state })
  }

  private updateStatus(status: FeishuConnectionStatus): void {
    this.status = status
    this.statusUpdatedAt = Date.now()
  }
}

function publicState(state: FeishuConnectionStatus['state']): FeishuControlStatus['state'] {
  if (state === 'connected') return 'connected'
  if (state === 'connecting' || state === 'reconnecting') return 'connecting'
  if (state === 'failed') return 'error'
  return 'disabled'
}

function fingerprint(config: FeishuRemoteProviderConfig): string {
  return createHash('sha256').update(JSON.stringify({
    appId: config.appId.trim(),
    appSecret: config.appSecret,
    allowedOpenIds: [...config.allowedOpenIds].sort(),
    bindingTtlMinutes: config.bindingTtlMinutes,
    actionTokenTtlMinutes: config.actionTokenTtlMinutes,
    auditRetentionDays: config.auditRetentionDays,
    maxPromptLength: config.maxPromptLength,
    groupPromptPrefix: config.groupPromptPrefix,
  })).digest('hex')
}

function redactError(error: unknown, config: FeishuRemoteProviderConfig | null): string {
  return redactErrorText(error, [config?.appSecret, config?.appId], 200)
}

function redactStatus(
  status: FeishuConnectionStatus,
  config: FeishuRemoteProviderConfig,
): FeishuConnectionStatus {
  return status.error ? { ...status, error: redactError(status.error, config) } : status
}
