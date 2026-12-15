import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_NOTIFICATION_SETTINGS } from '../../src/shared/notifications'
import { createRemoteSessionHost } from '../../src/main/companion/plugin-channel'
const getRemoteNotificationSettings = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ app: { getPath: vi.fn() } }))
vi.mock('../../src/main/config/service', () => ({ configService: { getRemoteNotificationSettings } }))
vi.mock('../../src/main/ipc/terminal-handlers', () => ({}))
describe('remote session host grant', () => {
  it('rejects a retired plugin generation even if its configuration read was already pending', async () => {
    let active = true
    let finish!: (value: unknown) => void
    getRemoteNotificationSettings.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const port = createRemoteSessionHost(() => active, () => true)
    const flight = port('remote.execute', null, new AbortController().signal)
    active = false
    finish(DEFAULT_AGENT_NOTIFICATION_SETTINGS.remote)
    await expect(flight).rejects.toThrow(/inactive/)
  })
  it('rejects input and signing when the user only granted notifications', async () => {
    getRemoteNotificationSettings.mockResolvedValue(DEFAULT_AGENT_NOTIFICATION_SETTINGS.remote)
    const port = createRemoteSessionHost(() => true, () => true)
    for (const method of ['remote.execute', 'remote.sign']) {
      await expect(port(method, null, new AbortController().signal)).rejects.toThrow(/disabled/)
    }
  })
})
