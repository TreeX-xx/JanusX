import { randomBytes } from 'node:crypto'
import type { JsonValue } from '@janusx/plugin-sdk'
import type { NativePeer, NativePluginImplementation } from '@janusx/plugin-sdk/native'
import {
  normalizeRemoteNotificationSettings, validateFeishuControlConfig,
  type RemoteNotificationEvent, type RemoteNotificationSettings, type CompanionResult,
} from '@janusx/plugin-sdk/remote-notifications'
import { FeishuRemoteNotificationProvider, switchSessionButton, configureFeishuCardActionTokenIssuer, configureFeishuWorkspaceActionTokenIssuer } from './provider'
import { FeishuInboundRuntime } from './inbound/runtime'
import { normalizeFeishuMessage } from './inbound/normalize'
import { redactErrorText } from './redact'

type Connection = { state: 'idle' | 'waiting' | 'pairing' | 'connected' | 'error'; url?: string; code?: string; message?: string }
const json = (value: unknown): JsonValue => JSON.parse(JSON.stringify(value ?? null))

export async function createFeishuService(_context: JsonValue, host: NativePeer): Promise<NativePluginImplementation> {
  async function call<T>(name: string, input?: unknown, signal?: AbortSignal): Promise<T> {
    return await host.call(name, json(input), signal) as T
  }
  const sender = new FeishuRemoteNotificationProvider()
  const runtime = new FeishuInboundRuntime({ execute: request => call<CompanionResult>('remote.execute', request) })
  const sign = (context: unknown, target: unknown, expiresAt: number) => call<string>('remote.sign', { context, target, expiresAt })
  configureFeishuCardActionTokenIssuer((context, terminalId, action, time) => sign(context, { terminalId, action }, time))
  configureFeishuWorkspaceActionTokenIssuer((context, workspaceId, engine, time) => sign(context, { workspaceId, engine }, time))

  let settings = await call<RemoteNotificationSettings>('remote.settings.read')
  void runtime.reconfigure(settings)
  let connection: Connection = { state: 'idle' }
  let attempt: AbortController | undefined
  let saving = false
  function cancel() {
    attempt?.abort()
    attempt = undefined
    connection = { state: 'idle' }
  }
  function view() {
    const { appSecret, webhookUrl, ...provider } = settings.providers.feishu
    return { settings: { ...settings, providers: { feishu: { ...provider, appSecret: '', webhookUrl: '',
      appSecretConfigured: !!appSecret, webhookConfigured: !!webhookUrl } } },
      control: runtime.getControlStatus(), connection }
  }
  async function save(next: RemoteNotificationSettings, signal?: AbortSignal) {
    if (saving) throw new Error('设置正在保存，请稍后重试。')
    saving = true
    try {
      signal?.throwIfAborted()
      settings = await call<RemoteNotificationSettings>('remote.settings.save', next, signal)
      await runtime.reconfigure(settings)
    } finally { saving = false }
  }
  async function connect(control: boolean, signal: AbortSignal) {
    const { registerApp } = await import('@larksuiteoapi/node-sdk')
    const { appId, mode } = settings.providers.feishu
    function authorize(existing: string | undefined, receive: boolean, cards: boolean) {
      return registerApp({ source: 'janusx', signal, ...(existing ? { appId: existing } : {}),
        appPreset: { name: 'JanusX' },
        addons: { preset: false, scopes: { tenant: ['im:message:send_as_bot', ...(receive ? ['im:message.p2p_msg:readonly'] : []),
          ...(cards ? ['im:message.group_at_msg:readonly'] : [])] },
          ...(receive ? { events: { items: { tenant: ['im.message.receive_v1'] } } } : {}),
          ...(cards ? { callbacks: { items: ['card.action.trigger'] } } : {}) },
        onQRCodeReady: ({ url }) => { if (!signal.aborted) connection = { state: 'waiting', url } },
      })
    }
    let auth = await authorize(mode === 'app' ? appId : undefined, control, control)
    signal.throwIfAborted()
    if (auth.user_info?.tenant_brand === 'lark') throw new Error('此插件使用飞书中国版，请用飞书账号扫码。')
    let openId = auth.user_info?.open_id
    let chatId: string | undefined
    if (!openId) {
      if (!control) auth = await authorize(auth.client_id, true, false)
      signal.throwIfAborted()
      openId = auth.user_info?.open_id
      if (!openId) {
        const code = randomBytes(8).toString('hex')
        const pairing = AbortSignal.any([signal, AbortSignal.timeout(180_000)])
        const { createFeishuSdkChannel } = await import('./inbound/sdk-channel')
        const channel = createFeishuSdkChannel({ appId: auth.client_id, appSecret: auth.client_secret })
        try {
          const identity = await new Promise<{ openId: string; chatId: string }>((resolve, reject) => {
            pairing.throwIfAborted()
            let matched = false
            const abort = () => reject(new Error('配对已取消或超时。'))
            pairing.addEventListener('abort', abort, { once: true })
            channel.onMessage(raw => {
              const msg = normalizeFeishuMessage(raw)
              if (msg?.chatType === 'p2p' && msg.text.trim() === code) {
                matched = true
                pairing.removeEventListener('abort', abort)
                resolve({ openId: msg.context.operatorOpenId, chatId: msg.context.chatId })
              }
            })
            void channel.connect().then(() => {
              if (!matched && !pairing.aborted) connection = { state: 'pairing', code }
            }, reject)
          })
          openId = identity.openId
          chatId = identity.chatId
        } finally { await channel.disconnect() }
      }
    }
    const next = normalizeRemoteNotificationSettings(settings)
    const provider = next.providers.feishu
    const existingOperators = provider.appId === auth.client_id ? provider.allowedOpenIds : []
    const allowedOpenIds = control ? [...new Set([...existingOperators, openId])] : []
    Object.assign(provider, { mode: 'app', enabled: true, appId: auth.client_id, appSecret: auth.client_secret,
      inboundControlEnabled: control, allowedOpenIds, receiveIdType: 'open_id', receiveId: openId })
    signal.throwIfAborted()
    const sentTo = await sender.sendAppMessage(provider, { header: { title: { tag: 'plain_text', content: 'JanusX 已连接' } },
      elements: [{ tag: 'div', text: { tag: 'plain_text', content: control ? '选择会话后可直接回复，输入会发给这台电脑上的 Agent。' : '任务通知将发到这里。' } },
        ...(control ? [{ tag: 'action', actions: [switchSessionButton()] }] : [])] },
      { timeoutMs: 10_000, signal }).catch(error => { throw new Error(redactErrorText(error, [provider.appSecret], 240)) })
    chatId ??= sentTo
    if (control && !chatId) throw new Error('飞书未返回会话，请重试连接。')
    if (chatId) { provider.receiveIdType = 'chat_id'; provider.receiveId = chatId }
    next.enabled = true
    await save(next, signal)
    if (!signal.aborted) connection = { state: 'connected' }
  }
  return {
    async call(method, value, signal) {
      if (method === 'host.notify') {
        const { event, timeoutMs } = value as unknown as { event: RemoteNotificationEvent; timeoutMs: number }
        const provider = settings.providers.feishu
        if (settings.enabled && provider.enabled) {
          try { await sender.send(event, provider, { timeoutMs, signal }) }
          catch (error) { throw new Error(redactErrorText(error, [provider.appSecret, provider.webhookUrl], 240)) }
        }
        return null
      }
      const { input } = value as { input?: JsonValue }
      try {
        if (method === 'connection.start') {
          if (saving) throw new Error('设置正在保存。')
          cancel()
          attempt = new AbortController()
          const { signal } = attempt
          connection = { state: 'waiting' }
          void connect(input === true, signal).catch(error => {
            if (!signal.aborted) connection = { state: 'error', message: redactErrorText(error, [settings.providers.feishu.appSecret], 240) }
          })
        } else if (method === 'connection.cancel') {
          if (saving) throw new Error('设置正在保存。')
          cancel()
        } else if (method === 'settings.test' || method === 'settings.save') {
          const next = normalizeRemoteNotificationSettings(input as unknown as RemoteNotificationSettings)
          const p = next.providers.feishu
          const form = input as unknown as { providers?: { feishu?: { webhookConfigured?: boolean } } }
          if (!p.webhookUrl && form?.providers?.feishu?.webhookConfigured) p.webhookUrl = settings.providers.feishu.webhookUrl
          if (!p.appSecret && p.appId === settings.providers.feishu.appId) p.appSecret = settings.providers.feishu.appSecret
          const invalid = validateFeishuControlConfig(p)
          if (invalid) throw new Error(invalid)
          if (method === 'settings.test') {
            try { await sender.test(p, { timeoutMs: Math.min(next.timeoutSeconds, 12) * 1000, signal }) }
            catch (error) { throw new Error(redactErrorText(error, [p.appSecret, p.webhookUrl, p.appId], 240)) }
          } else {
            cancel()
            await save(next)
          }
        } else if (method !== 'settings.read' && method !== 'connection.status') {
          throw new Error('Unknown method')
        }
        return json({ ok: true, data: view() })
      } catch (error) {
        return { ok: false, error: redactErrorText(error, [settings.providers.feishu.appSecret, settings.providers.feishu.webhookUrl], 240) }
      }
    },
    async stop() {
      cancel()
      configureFeishuCardActionTokenIssuer()
      configureFeishuWorkspaceActionTokenIssuer()
      await runtime.stop()
    },
  }
}
