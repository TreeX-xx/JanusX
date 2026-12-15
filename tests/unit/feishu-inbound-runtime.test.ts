import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteNotificationSettings } from '../../src/shared/notifications'
import { FEISHU_CONTROL_DEFAULTS } from '../../src/shared/notifications'
import type { FeishuInboundChannel } from '../../plugins/feishu/src/inbound/types'

const sdk = vi.hoisted(() => ({ loaded: vi.fn(), create: vi.fn() }))
vi.mock('../../plugins/feishu/src/inbound/sdk-channel', () => {
  sdk.loaded()
  return { createFeishuSdkChannel: sdk.create }
})

import { FeishuInboundRuntime } from '../../plugins/feishu/src/inbound/runtime'

type ChannelOverrides = Partial<FeishuInboundChannel> & { connectReject?: Error }

function makeChannel(overrides: ChannelOverrides = {}): FeishuInboundChannel {
  const { connectReject, ...rest } = overrides
  return {
    onMessage: () => vi.fn(),
    onCardAction: () => vi.fn(),
    onError: () => vi.fn(),
    onReconnecting: () => vi.fn(),
    onReconnected: () => vi.fn(),
    connect: connectReject ? vi.fn().mockRejectedValue(connectReject) : vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    receipts: { send: vi.fn().mockResolvedValue(undefined) },
    ...rest,
  }
}

function settings(appId = 'app-1', enabled = true): RemoteNotificationSettings {
  return {
    enabled,
    notifyOnCompleted: true, notifyOnFailed: true, notifyOnAttention: true, notifyOnApproval: true,
    minDurationSeconds: 0, dedupeWindowSeconds: 60, timeoutSeconds: 10,
    providers: { feishu: {
      enabled: true, mode: 'app', inboundControlEnabled: true, allowedOpenIds: ['ou-1'],
      ...FEISHU_CONTROL_DEFAULTS,
      webhookUrl: '', appId, appSecret: 'secret', receiveIdType: 'chat_id', receiveId: 'oc-1',
    } },
  }
}

describe('FeishuInboundRuntime', () => {
  let channels: FeishuInboundChannel[]
  let factory: ReturnType<typeof vi.fn>

  beforeEach(() => {
    channels = []
    factory = vi.fn(() => {
      const channel = makeChannel()
      channels.push(channel)
      return channel
    })
  })

  it('loads the SDK only when inbound control is enabled, then disconnects when disabled', async () => {
    const channel = makeChannel()
    sdk.create.mockReturnValue(channel)
    const runtime = new FeishuInboundRuntime({ execute: vi.fn() })
    await runtime.reconfigure(settings('app-1', false))
    expect(sdk.loaded).not.toHaveBeenCalled()
    expect(sdk.create).not.toHaveBeenCalled()
    expect(runtime.getControlStatus().state).toBe('disabled')

    await runtime.reconfigure(settings())
    expect(sdk.loaded).toHaveBeenCalledOnce()
    expect(channel.connect).toHaveBeenCalledOnce()
    await runtime.reconfigure(settings('app-1', false))
    expect(channel.disconnect).toHaveBeenCalledOnce()
  })

  it('serializes disabling behind a pending channel load', async () => {
    const channel = makeChannel()
    let finishLoad!: (channel: FeishuInboundChannel) => void
    let started!: () => void
    const loading = new Promise<void>((resolve) => { started = resolve })
    const runtime = new FeishuInboundRuntime({ execute: vi.fn() }, () => {
      started()
      return new Promise((resolve) => { finishLoad = resolve })
    })
    const enabling = runtime.reconfigure(settings())
    await loading
    const disabling = runtime.reconfigure(settings('app-1', false))
    finishLoad(channel)
    await Promise.all([enabling, disabling])
    expect(channel.disconnect).toHaveBeenCalledOnce()
    expect(runtime.getStatus().state).toBe('disabled')
  })

  it('retries after an asynchronous channel load failure', async () => {
    const channel = makeChannel()
    const load = vi.fn().mockRejectedValueOnce(new Error('SDK unavailable')).mockResolvedValueOnce(channel)
    const runtime = new FeishuInboundRuntime({ execute: vi.fn() }, load)
    await runtime.reconfigure(settings())
    expect(runtime.getStatus()).toEqual({ state: 'failed', error: 'SDK unavailable' })
    await runtime.reconfigure(settings())
    expect(channel.connect).toHaveBeenCalledOnce()
    await runtime.stop()
  })

  it('starts once, reconfigures changed credentials, and stops idempotently', async () => {
    const runtime = new FeishuInboundRuntime({ execute: vi.fn() }, factory)
    await runtime.reconfigure(settings())
    await runtime.reconfigure(settings())
    expect(factory).toHaveBeenCalledOnce()
    expect(channels[0].connect).toHaveBeenCalledOnce()
    expect(runtime.getStatus()).toEqual({ state: 'connected' })

    await runtime.reconfigure(settings('app-2'))
    expect(factory).toHaveBeenCalledTimes(2)
    expect(channels[0].disconnect).toHaveBeenCalledOnce()
    expect(channels[1].connect).toHaveBeenCalledOnce()

    await Promise.all([runtime.stop(), runtime.stop()])
    expect(channels[1].disconnect).toHaveBeenCalledOnce()
    expect(runtime.getStatus()).toEqual({ state: 'disabled' })
  })

  it('does not start for webhook or disabled control', async () => {
    const runtime = new FeishuInboundRuntime({ execute: vi.fn() }, factory)
    const disabled = settings()
    disabled.providers.feishu.mode = 'webhook'
    await runtime.reconfigure(disabled)
    expect(factory).not.toHaveBeenCalled()
    expect(runtime.getStatus()).toEqual({ state: 'disabled' })
    expect(runtime.getControlStatus()).toMatchObject({ enabled: false, configured: true })
  })

  it('reports startup failure without rejecting application reconfiguration', async () => {
    factory.mockImplementationOnce(() => makeChannel({ connectReject: new Error('network unavailable') }))
    const runtime = new FeishuInboundRuntime({ execute: vi.fn() }, factory)
    await expect(runtime.reconfigure(settings())).resolves.toBeUndefined()
    expect(runtime.getStatus()).toEqual({ state: 'failed', error: 'network unavailable' })
  })

  it('contains factory and partial listener-construction failures', async () => {
    const factoryFailure = new FeishuInboundRuntime({ execute: vi.fn() }, vi.fn(() => { throw new Error('factory failed') }))
    await expect(factoryFailure.reconfigure(settings())).resolves.toBeUndefined()
    expect(factoryFailure.getStatus()).toEqual({ state: 'failed', error: 'factory failed' })

    const disposeMessage = vi.fn()
    const disconnect = vi.fn().mockResolvedValue(undefined)
    const partialChannel = makeChannel({
      onMessage: () => disposeMessage,
      onCardAction: () => { throw new Error('listener failed') },
      connect: vi.fn(),
      disconnect,
    })
    const listenerFailure = new FeishuInboundRuntime({ execute: vi.fn() }, () => partialChannel)
    await expect(listenerFailure.reconfigure(settings())).resolves.toBeUndefined()
    expect(disposeMessage).toHaveBeenCalledOnce()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(listenerFailure.getStatus()).toEqual({ state: 'failed', error: 'listener failed' })
  })

  it('exposes bounded credential-free control status', async () => {
    const rawSecret = `  ${'runtime-credential-fragment-'.repeat(16)}\nsecret-tail  `
    const normalizedSecret = rawSecret.trim().replace(/\s+/g, ' ')
    const rawAppId = '  app\nidentifier  '
    const normalizedAppId = rawAppId.trim().replace(/\s+/g, ' ')
    let asyncError: (error: unknown) => void = () => undefined
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    factory
      .mockImplementationOnce(() => ({
      onMessage: () => vi.fn(), onCardAction: () => vi.fn(), onError: () => vi.fn(),
      onReconnecting: () => vi.fn(), onReconnected: () => vi.fn(),
      connect: vi.fn().mockRejectedValue(new Error(`${normalizedAppId} ${normalizedSecret} failed`)),
      disconnect: vi.fn().mockResolvedValue(undefined),
      receipts: { send: vi.fn().mockResolvedValue(undefined) },
    }))
      .mockImplementationOnce(() => ({
        onMessage: () => vi.fn(), onCardAction: () => vi.fn(),
        onError: (handler) => { asyncError = handler; return vi.fn() },
        onReconnecting: () => vi.fn(), onReconnected: () => vi.fn(),
        connect: vi.fn().mockResolvedValue(undefined), disconnect: vi.fn().mockResolvedValue(undefined),
        receipts: { send: vi.fn().mockResolvedValue(undefined) },
      }))
    const runtime = new FeishuInboundRuntime({ execute: vi.fn() }, factory)
    const configured = settings(rawAppId)
    configured.providers.feishu.appSecret = rawSecret
    await runtime.reconfigure(configured)
    expect(runtime.getControlStatus()).toMatchObject({
      state: 'error', enabled: true, configured: true,
      error: '[redacted] [redacted] failed', updatedAt: expect.any(Number),
    })
    expect(JSON.stringify(log.mock.calls)).not.toContain('runtime-credential-fragment')
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-tail')
    expect(JSON.stringify(log.mock.calls)).not.toContain('identifier')

    await runtime.reconfigure(configured)
    asyncError(new Error(`async ${normalizedSecret} ${normalizedAppId}`))
    const serialized = JSON.stringify(runtime.getControlStatus())
    expect(serialized).not.toContain('runtime-credential-fragment')
    expect(serialized).not.toContain('secret-tail')
    expect(serialized).not.toContain('identifier')
    expect(runtime.getControlStatus().error).toBe('async [redacted] [redacted]')
    log.mockRestore()
  })
})
