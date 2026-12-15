import {
  normalizeRemoteNotificationSettings,
  type RemoteNotificationSettings,
} from '../../shared/notifications'
import { configService } from '../config/service'
import { RemoteDeliveryStore } from './delivery-store'
import type { NativePluginService } from '../plugins/native-service'
import type {
  RemoteNotificationDispatchOptions,
  RemoteNotificationEvent,
  RemoteNotificationProvider,
  RemoteProviderId,
  RemoteSendResult,
} from './types'

export class RemoteNotificationDispatcher {
  constructor(
    private readonly store = new RemoteDeliveryStore(),
    private readonly providers: Partial<Record<RemoteProviderId, RemoteNotificationProvider>> = {},
    private readonly resolveProvider = (_projectId?: string) => this.providers.feishu,
  ) {}

  async dispatch(
    event: RemoteNotificationEvent,
    options: RemoteNotificationDispatchOptions = {},
  ): Promise<RemoteSendResult[]> {
    const provider = this.resolveProvider(event.workspaceId)
    if (!provider) return []
    const settings = normalizeRemoteNotificationSettings(
      options.settings ?? (await configService.getRemoteNotificationSettings()),
    )
    if (!settings.enabled) return []
    if (!shouldNotify(event, settings)) return []

    const results: RemoteSendResult[] = []
    const providerConfig = settings.providers.feishu
    if (providerConfig.enabled) {
      const ttlMs = settings.dedupeWindowSeconds * 1000
      const timeoutMs = settings.timeoutSeconds * 1000

      if (!this.store.reserve(event.id, provider.id, ttlMs)) {
        results.push({
          providerId: provider.id,
          ok: true,
          skipped: true,
          reason: 'deduped',
        })
      } else {
        try {
          await provider.send(event, providerConfig, { timeoutMs })
          this.store.markSent(event.id, provider.id, ttlMs)
          results.push({ providerId: provider.id, ok: true })
        } catch (error) {
          this.store.clearReservation(event.id, provider.id)
          results.push({
            providerId: provider.id,
            ok: false,
            reason: error instanceof Error ? error.message : String(error),
          })
        }
      }
    }

    return results
  }

  clearDedupe(): void {
    this.store.clear()
  }
}

function shouldNotify(
  event: RemoteNotificationEvent,
  settings: RemoteNotificationSettings,
): boolean {
  if (event.type === 'completed' && !settings.notifyOnCompleted) return false
  if (event.type === 'failed' && !settings.notifyOnFailed) return false
  if (event.type === 'attention' && !settings.notifyOnAttention) return false
  if (event.type === 'approval' && !settings.notifyOnApproval) return false

  if (event.type === 'completed' && settings.minDurationSeconds > 0) {
    const elapsedSeconds = getElapsedSeconds(event.startedAt, event.endedAt)
    if (elapsedSeconds !== null && elapsedSeconds < settings.minDurationSeconds) return false
  }

  return true
}

function getElapsedSeconds(startedAt?: string, endedAt?: string): number | null {
  if (!startedAt) return null
  const start = Date.parse(startedAt)
  if (!Number.isFinite(start)) return null

  const end = endedAt ? Date.parse(endedAt) : NaN
  const resolvedEnd = Number.isFinite(end) ? end : Date.now()
  return Math.max(0, Math.floor((resolvedEnd - start) / 1000))
}

let activePlugin: (projectId?: string) => NativePluginService | undefined = () => undefined
export function connectRemoteNotifications(resolve: typeof activePlugin) { activePlugin = resolve }

export const remoteNotificationDispatcher = new RemoteNotificationDispatcher(undefined, {}, projectId => {
  const service = activePlugin(projectId)
  if (!service) return undefined
  return {
    id: 'feishu',
    async send(event, _config, options) {
      const input = JSON.parse(JSON.stringify({ event, timeoutMs: options.timeoutMs }))
      await service.call('host.notify', input, service.signal, 2 * options.timeoutMs + 5000)
    },
  }
})
