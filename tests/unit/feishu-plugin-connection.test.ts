import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_NOTIFICATION_SETTINGS, type RemoteNotificationSettings } from '../../src/shared/notifications'
import { createFeishuService } from '../../plugins/feishu/src/service'

const sdk = vi.hoisted(() => ({ registerApp: vi.fn(), createLarkChannel: vi.fn() }))
vi.mock('@larksuiteoapi/node-sdk', () => ({ ...sdk, LoggerLevel: { warn: 'warn' } }))
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

async function setup() {
  let stored = structuredClone(DEFAULT_AGENT_NOTIFICATION_SETTINGS.remote)
  const call = vi.fn(async (method: string, data: unknown) => {
    if (method === 'remote.settings.read') return stored
    if (method === 'remote.settings.save') return (stored = data as RemoteNotificationSettings)
    throw new Error(method)
  })
  const service = await createFeishuService(null, { call } as never)
  const run = (method: string, input: boolean | null = null) => service.call(method, { input }, new AbortController().signal)
  return { run, service, call, saved: () => stored }
}
describe('signed Feishu plugin connection', () => {
  it('keeps the webhook out of the view, preserves it on preference changes and allows explicit removal', async () => {
    const { service, saved } = await setup()
    const signal = new AbortController().signal
    const save = (settings: RemoteNotificationSettings) => service.call('settings.save', { input: JSON.parse(JSON.stringify(settings)) }, signal)
    try {
      const initial = structuredClone(saved())
      initial.providers.feishu.webhookUrl = 'https://open.feishu.cn/fixture-private-hook'
      const response = await save(initial) as unknown as { data: { settings: RemoteNotificationSettings } }
      expect(JSON.stringify(response)).not.toContain('fixture-private-hook')
      const draft = response.data.settings
      await save({ ...draft, notifyOnApproval: false })
      expect(saved().providers.feishu.webhookUrl).toBe(initial.providers.feishu.webhookUrl)
      Object.assign(draft.providers.feishu, { webhookConfigured: false })
      await save(draft)
      expect(saved().providers.feishu.webhookUrl).toBe('')
    } finally { await service.stop() }
  })
  it('saves a verified private recipient and reuses the app for control without exposing its secret', async () => {
    const { run, service, saved } = await setup()
    let listener: ((msg: unknown) => Promise<void>) | undefined
    const disconnect = vi.fn(async () => {})
    sdk.createLarkChannel.mockReturnValue({
      on: (event: string, callback: typeof listener) => { if (event === 'message') listener = callback; return vi.fn() },
      connect: vi.fn(async () => {}), disconnect, getConnectionStatus: () => ({ state: 'connected' }),
    })
    sdk.registerApp.mockImplementation(async opts => {
      opts.onQRCodeReady({ url: 'https://accounts.feishu.cn/example' })
      return { client_id: 'cli_fixture', client_secret: 'secret-fixture', user_info: { open_id: 'ou_fixture' } }
    })
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/auth/')
      ? { code: 0, tenant_access_token: 'access' } : { code: 0, data: { chat_id: 'oc_fixture' } })))
    vi.stubGlobal('fetch', fetch)
    try {
      await run('connection.start', false)
      await vi.waitFor(() => expect(saved().enabled).toBe(true))
      expect(saved().providers.feishu).toMatchObject({ receiveId: 'oc_fixture', receiveIdType: 'chat_id', inboundControlEnabled: false })
      expect(sdk.createLarkChannel).not.toHaveBeenCalled()
      expect(JSON.stringify(await run('settings.read'))).not.toContain('secret-fixture')
      await run('connection.start', true)
      await vi.waitFor(() => expect(listener).toBeTypeOf('function'))
      expect(sdk.registerApp.mock.lastCall?.[0].appId).toBe('cli_fixture')
      expect(saved().providers.feishu.allowedOpenIds).toEqual(['ou_fixture'])
      expect(fetch).toHaveBeenCalledTimes(4)
    } finally { await service.stop() }
    expect(disconnect).toHaveBeenCalledOnce()
  })
  it('pairs a private sender when authorization omits their ID, then closes the temporary connection', async () => {
    const { run, service, saved } = await setup()
    const auth = { client_id: 'cli_fixture', client_secret: 'secret-fixture' }
    sdk.registerApp.mockResolvedValue(auth)
    let receive!: (message: unknown) => void
    const disconnect = vi.fn(async () => {})
    sdk.createLarkChannel.mockReturnValue({
      on(event: string, cb: typeof receive) { if (event === 'message') receive = cb; return vi.fn() },
      connect: vi.fn(async () => {}), disconnect, getConnectionStatus: () => ({ state: 'connected' }),
    })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/auth/')
      ? { code: 0, tenant_access_token: 'access' } : { code: 0, data: { chat_id: 'oc_chat' } }))))
    try {
      await run('connection.start', false)
      const status = await vi.waitFor(async () => {
        const result = await run('connection.status') as { data: { connection: { code?: string } } }
        expect(result.data.connection.code).toMatch(/^[0-9a-f]{16}$/)
        return result.data.connection
      })
      const msg = { messageId: 'msg', chatId: 'oc_chat', senderId: 'ou_pair', content: status.code,
        rawContentType: 'text', mentionedBot: false, createTime: Date.now() }
      receive({ ...msg, chatType: 'group' })
      receive({ ...msg, chatType: 'p2p', content: 'wrong' })
      expect(saved().enabled).toBe(false)
      receive({ ...msg, chatType: 'p2p' })
      await vi.waitFor(() => expect(saved().enabled).toBe(true))
      expect(sdk.registerApp).toHaveBeenCalledTimes(2)
      expect(sdk.registerApp.mock.lastCall?.[0].appId).toBe('cli_fixture')
      expect(saved().providers.feishu).toMatchObject({ receiveId: 'oc_chat', inboundControlEnabled: false, allowedOpenIds: [] })
      expect(disconnect).toHaveBeenCalledOnce()
    } finally { await service.stop() }
  })

  it('never saves a late authorization after cancellation or a refused test delivery', async () => {
    const { run, service, call } = await setup()
    let finish!: (value: unknown) => void
    sdk.registerApp.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const auth = { client_id: 'cli_fake', client_secret: 'secret-fixture', user_info: { open_id: 'ou_fixture' } }
    const fetch = vi.fn(async () => new Response(JSON.stringify({ code: 999, msg: 'recipient unavailable secret-fixture' })))
    vi.stubGlobal('fetch', fetch)
    try {
      await run('connection.start', false)
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
      await run('connection.cancel')
      finish(auth)
      await Promise.resolve()
      expect(fetch).not.toHaveBeenCalled()
      sdk.registerApp.mockResolvedValueOnce(auth)
      await run('connection.start', false)
      await vi.waitFor(async () => expect(await run('connection.status')).toMatchObject({ data: { connection: { state: 'error' } } }))
      expect(JSON.stringify(await run('connection.status'))).not.toContain('secret-fixture')
      expect(call.mock.calls.map(([method]) => method)).not.toContain('remote.settings.save')
    } finally { await service.stop() }
  })

  it('cancels the in-flight test delivery when a user abandons a connection', async () => {
    const { run, service, saved } = await setup()
    sdk.registerApp.mockResolvedValue({ client_id: 'cli_demo', client_secret: 'secret', user_info: { open_id: 'ou_demo' } })
    let pending: AbortSignal | undefined
    const fetch = vi.fn(async (_url: string, options: RequestInit) => new Promise<Response>((_, reject) => {
      pending = options.signal!
      pending.addEventListener('abort', () => reject(pending!.reason), { once: true })
    }))
    vi.stubGlobal('fetch', fetch)
    try {
      await run('connection.start', false)
      await vi.waitFor(() => expect(pending).toBeDefined())
      await run('connection.cancel')
      expect(pending!.aborted).toBe(true)
      expect(fetch).toHaveBeenCalledOnce()
      expect(saved().enabled).toBe(false)
      expect(await run('connection.status')).toMatchObject({ data: { connection: { state: 'idle' } } })
    } finally { await service.stop() }
  })
})
