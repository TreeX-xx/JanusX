import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOTIFICATION_SETTINGS_CHANNELS } from '../../src/shared/ipc/settings'
import type { AgentNotificationSettings } from '../../src/shared/notifications'
import { DEFAULT_AGENT_NOTIFICATION_SETTINGS } from '../../src/shared/notifications'

const handlers = new Map<string, (...args: unknown[]) => unknown>()
const getNotificationSettings = vi.fn()
const getRemoteNotificationSettings = vi.fn()
const updateNotificationSettings = vi.fn()
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) },
  BrowserWindow: { getAllWindows: () => [] as unknown[] },
  app: { isPackaged: false, getAppPath: () => process.cwd(), getPath: () => process.cwd(), getVersion: () => '0.0.0-test' },
}))
vi.mock('../../src/main/config/service', () => ({
  configService: { getNotificationSettings, getRemoteNotificationSettings, updateNotificationSettings },
}))
function settings(): AgentNotificationSettings {
  return {
    ...DEFAULT_AGENT_NOTIFICATION_SETTINGS,
    remote: {
      ...DEFAULT_AGENT_NOTIFICATION_SETTINGS.remote,
      enabled: true,
      providers: { feishu: {
        ...DEFAULT_AGENT_NOTIFICATION_SETTINGS.remote.providers.feishu,
        enabled: true, mode: 'app', inboundControlEnabled: true, allowedOpenIds: ['ou-1'],
        appId: 'app-id', appSecret: 'stored-secret', receiveId: 'oc-1',
      } },
    },
  }
}

describe('Feishu settings IPC', () => {
  beforeAll(async () => {
    const { registerSettingsHandlers } = await import('../../src/main/ipc/settings-handlers')
    registerSettingsHandlers()
  })

  beforeEach(() => {
    const value = settings()
    getNotificationSettings.mockReset().mockResolvedValue(value)
    getRemoteNotificationSettings.mockReset().mockResolvedValue(value.remote)
    updateNotificationSettings.mockReset().mockResolvedValue(value)
  })

  it('keeps remote credentials and operations out of desktop settings', async () => {
    const desktop = await handlers.get(NOTIFICATION_SETTINGS_CHANNELS.get)!({})
    expect(desktop).toMatchObject({ hasRemoteConnection: true })
    expect(desktop).not.toHaveProperty('remote')
    const result = await handlers.get(NOTIFICATION_SETTINGS_CHANNELS.update)!({}, {
      notifyOnSuccess: false, remote: settings().remote,
    })
    expect(updateNotificationSettings).toHaveBeenCalledWith({ notifyOnSuccess: false })
    expect(result).not.toHaveProperty('remote')
    expect(handlers.has('settings:notifications:test-feishu')).toBe(false)
  })
})
