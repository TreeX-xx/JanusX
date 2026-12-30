import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOTIFICATION_SETTINGS_CHANNELS as channels } from '../../src/shared/ipc/settings'

const handlers = new Map<string, (...args: unknown[]) => unknown>()
const openExternal = vi.fn()
const testMacNotification = vi.fn()
const getMacNotificationPermission = vi.fn()
const updateNotificationSettings = vi.fn()
const sender = { mainFrame: {} }
const window = { isDestroyed: () => false, webContents: sender }
const event = { sender, senderFrame: sender.mainFrame }
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) },
  app: { isPackaged: true, getAppPath: () => process.cwd(), getPath: () => process.cwd(), getVersion: () => '0.0.0-test' },
  shell: { openExternal },
}))
vi.mock('../../src/main/platform/local-platform', () => ({ localPlatform: () => 'darwin' }))
vi.mock('../../src/main/notifications/macos-notifications', () => ({ getMacNotificationPermission }))
vi.mock('../../src/main/notifications/agent-notifier', () => ({ testMacNotification }))
vi.mock('../../src/main/config/service', () => ({
  configService: { getResolvedLanguage: async () => 'zh-CN', updateNotificationSettings },
}))

describe('Mac notification controls', () => {
  beforeAll(async () => {
    const { registerSettingsHandlers } = await import('../../src/main/ipc/settings-handlers')
    registerSettingsHandlers(() => [window as never])
  })
  beforeEach(() => {
    vi.clearAllMocks()
    getMacNotificationPermission.mockResolvedValue('denied')
  })

  it('reads system permission and opens only the JanusX notification pane', async () => {
    await expect(handlers.get(channels.macPermission)!(event)).resolves.toBe('denied')
    await handlers.get(channels.openMacSettings)!(event, 'file:///ignored')
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=com.janusx.app')
  })

  it.each(['denied', 'quiet'])('blocks a system test for %s but lets users preview the popup without saving', async status => {
    getMacNotificationPermission.mockResolvedValue(status)
    await expect(handlers.get(channels.testMac)!(event, 'system')).resolves.toBe('blocked')
    expect(testMacNotification).not.toHaveBeenCalled()
    testMacNotification.mockResolvedValue('shown')
    await expect(handlers.get(channels.testMac)!(event, 'popup')).resolves.toBe('shown')
    expect(getMacNotificationPermission).toHaveBeenCalledOnce()
    expect(testMacNotification).toHaveBeenCalledExactlyOnceWith(window, 'popup', 'zh-CN')
    expect(updateNotificationSettings).not.toHaveBeenCalled()
  })

  it.each(['allowed', 'undetermined', 'unknown'])('can request a native test when permission is %s', async status => {
    getMacNotificationPermission.mockResolvedValue(status)
    testMacNotification.mockResolvedValue('submitted')
    await expect(handlers.get(channels.testMac)!(event, 'system')).resolves.toBe('submitted')
    expect(testMacNotification).toHaveBeenCalledExactlyOnceWith(window, 'system', 'zh-CN')
  })

  it('rejects foreign windows, subframes and unrecognized test payloads', async () => {
    expect(() => handlers.get(channels.openMacSettings)!({ ...event, senderFrame: {} })).toThrow('not authorized')
    expect(() => handlers.get(channels.macPermission)!({ ...event, sender: { ...sender } })).toThrow('not authorized')
    await expect(handlers.get(channels.testMac)!(event, { style: 'popup', title: 'ignored' })).rejects.toThrow('Unsupported')
    expect(openExternal).not.toHaveBeenCalled()
    expect(testMacNotification).not.toHaveBeenCalled()
  })
})
