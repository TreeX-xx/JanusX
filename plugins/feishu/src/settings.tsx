import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SettingsLoading, SettingsSurface } from '@janusx/ui'
import QRCode from 'qrcode'
import { connectPluginWithInfo, type JsonValue, type PluginApi } from '@janusx/plugin-sdk'
import type { FeishuControlStatus, FeishuRemoteProviderConfig, RemoteNotificationSettings } from '@janusx/plugin-sdk/remote-notifications'
import './settings.css'

type SettingsDraft = RemoteNotificationSettings & { providers: { feishu: { webhookConfigured?: boolean } } }
interface View {
  settings: SettingsDraft
  control: FeishuControlStatus
  connection: { state: string; url?: string; code?: string; message?: string }
}
type Translate = (zh: string, en: string) => string
function Settings({ api, t, active }: { api: PluginApi; t: Translate; active: boolean }) {
  const [view, setView] = useState<View>()
  const [draft, setDraft] = useState<SettingsDraft>()
  const [control, setControl] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [qr, setQr] = useState('')
  async function read(method: string, input: unknown = null) {
    const result = await api.native.call({ method, input: input as JsonValue }) as unknown as { ok: boolean; data: View; error?: string }
    if (!result.ok) throw new Error(result.error)
    return result.data
  }
  async function act(method: string, input?: unknown) {
    setBusy(true)
    setMessage('')
    try {
      const next = await read(method, input)
      setView(next)
      if (method !== 'settings.test') setDraft(next.settings)
      if (method === 'settings.read' || method === 'settings.save') setControl(next.settings.providers.feishu.inboundControlEnabled)
      if (method === 'settings.test') setMessage(t('测试消息已发送。', 'Test message sent.'))
      if (method === 'settings.save') setMessage(t('设置已保存。', 'Settings saved.'))
    } catch (error) { setMessage(String(error)) }
    finally { setBusy(false) }
  }
  useEffect(() => { void act('settings.read') }, [])
  const polling = ['waiting', 'pairing'].includes(view?.connection.state ?? '')
  useEffect(() => {
    if (!active || !polling) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const next = await read('connection.status')
        if (!live) return
        setView(next)
        if (next.connection.state === 'connected') setDraft(next.settings)
        if (['waiting', 'pairing'].includes(next.connection.state)) timer = setTimeout(poll, 900)
      } catch (error) {
        if (live) { setMessage(String(error)); timer = setTimeout(poll, 2000) }
      }
    }
    timer = setTimeout(poll, 500)
    return () => { live = false; clearTimeout(timer) }
  }, [active, polling])
  const url = view?.connection.url
  useEffect(() => {
    let live = true
    setQr('')
    if (url) void QRCode.toDataURL(url, { width: 220, margin: 3 }).then(image => { if (live) setQr(image) }, error => { if (live) setMessage(String(error)) })
    return () => { live = false }
  }, [url])
  if (!view || !draft) return message ? <p role="status">{message}
    <button disabled={busy} onClick={() => void act('settings.read')}>{t('重试', 'Retry')}</button></p>
    : <SettingsLoading label={t('加载中…', 'Loading…')} />
  const p = draft.providers.feishu
  function provider(patch: Partial<FeishuRemoteProviderConfig> & { webhookConfigured?: boolean }) {
    setDraft(current => current && ({ ...current, providers: { feishu: { ...current.providers.feishu, ...patch } } }))
  }
  function remote(patch: Partial<RemoteNotificationSettings>) { setDraft(current => current && ({ ...current, ...patch })) }
  const connected = view.settings.enabled && view.settings.providers.feishu.enabled
  const choices = [
    ['notifyOnCompleted', t('完成', 'Completed')], ['notifyOnFailed', t('失败', 'Failed')],
    ['notifyOnAttention', t('等待输入', 'Needs input')], ['notifyOnApproval', t('等待批准', 'Needs approval')],
  ] as const
  return <section data-jx-settings-layout="form">
    <h1>{t('飞书通知与远程操作', 'Feishu notifications and control')}</h1>
    <p>{connected ? t('已配置飞书通知。', 'Feishu notifications are configured.') : t('连接飞书，在手机上接收这台电脑的任务通知。', 'Connect Feishu to receive task updates from this computer.')}</p>
    <fieldset disabled={busy || polling}>
      <label><input type="checkbox" checked={control} onChange={e => setControl(e.target.checked)} />{t('同时允许我在飞书里输入、审批和停止任务', 'Also let me send input, approve requests and stop tasks in Feishu')}</label>
      <button onClick={() => void act('connection.start', control)}>{connected ? t('重新授权', 'Reconnect') : t('连接飞书', 'Connect Feishu')}</button>
    </fieldset>
    {polling && <div aria-live="polite">{qr && <img width="220" height="220" src={qr} alt={t('用飞书扫码授权', 'Scan with Feishu to authorize')} />}
      <p>{view.connection.code ? t('在机器人私聊中发送此配对码：', 'Send this code in a private message to the bot: ') + view.connection.code : t('请用飞书扫描二维码并确认。', 'Scan the QR code with Feishu and confirm.')}</p>
      <button onClick={() => void act('connection.cancel')}>{t('取消', 'Cancel')}</button></div>}
    {view.connection.state === 'connected' && <p role="status">{t('测试私信已发送，连接已保存。', 'Test message sent. Connection saved.')}</p>}
    {view.connection.message && <p role="alert">{view.connection.message}</p>}
    {view.control.enabled && <p>{t('远程控制', 'Remote control')} · {view.control.state} {view.control.error}</p>}
    <details><summary>{t('通知与手动配置', 'Notification preferences and manual setup')}</summary>
      <fieldset disabled={busy || polling}>
        <label><input type="checkbox" checked={draft.enabled && p.enabled} onChange={e => {
          const enabled = e.target.checked
          setDraft({ ...draft, enabled, providers: { feishu: { ...p, enabled, inboundControlEnabled: enabled && p.inboundControlEnabled } } })
        }} />{t('启用飞书通知', 'Enable Feishu notifications')}</label>
        {choices.map(([key, label]) => <label key={key}><input type="checkbox" checked={draft[key]} onChange={e => remote({ [key]: e.target.checked })} />{label}</label>)}
        <label>{t('发送方式', 'Delivery method')}<select value={p.mode} onChange={e => provider(e.target.value === 'app' ? { mode: 'app' } : { mode: 'webhook', inboundControlEnabled: false })}><option value="webhook">{t('群机器人 Webhook', 'Group webhook')}</option><option value="app">{t('应用机器人', 'App bot')}</option></select></label>
        {p.mode === 'webhook' ? <label>Webhook URL<input type="password" autoComplete="new-password"
          placeholder={p.webhookConfigured ? t('留空沿用已保存的 Webhook', 'Leave blank to keep the saved webhook') : 'https://…'}
          value={p.webhookUrl} onChange={e => provider({ webhookUrl: e.target.value })} />
          {p.webhookConfigured && <button onClick={() => provider({ webhookConfigured: false, webhookUrl: '' })}>{t('移除地址', 'Remove URL')}</button>}</label> : <>
          <label>App ID<input value={p.appId} onChange={e => provider({ appId: e.target.value })} /></label>
          <label>App Secret<input type="password" autoComplete="new-password" placeholder={t('留空沿用已保存密钥', 'Leave blank to keep the saved secret')} value={p.appSecret} onChange={e => provider({ appSecret: e.target.value })} /></label>
          <label>{t('接收目标', 'Recipient')}<select value={p.receiveIdType} onChange={e => provider({ receiveIdType: e.target.value === 'chat_id' ? 'chat_id' : 'open_id' })}><option>chat_id</option><option>open_id</option></select>
          <input aria-label="Receive ID" value={p.receiveId} onChange={e => provider({ receiveId: e.target.value })} /></label>
          <label><input type="checkbox" checked={p.inboundControlEnabled} onChange={e => provider({ inboundControlEnabled: e.target.checked })} />{t('启用远程输入和控制', 'Enable remote input and control')}</label>
          <label>{t('允许操作的 open_id（每行一个）', 'Authorized open_ids (one per line)')}<textarea value={p.allowedOpenIds.join('\n')} onChange={e => provider({ allowedOpenIds: e.target.value.split('\n') })} /></label>
          <label>{t('群输入前缀', 'Group prompt prefix')}<input value={p.groupPromptPrefix} onChange={e => provider({ groupPromptPrefix: e.target.value })} /></label>
          {([['bindingTtlMinutes', t('会话绑定（分钟）','Session binding (minutes)')], ['actionTokenTtlMinutes',t('卡片有效期（分钟）','Card lifetime (minutes)')], ['auditRetentionDays',t('审计保留（天）','Audit retention (days)')], ['maxPromptLength',t('最大输入长度','Maximum input length')]] as const).map(([key, label]) =>
            <label key={key}>{label}<input type="number" value={p[key]} onChange={e => provider({ [key]: Number(e.target.value) })} /></label>)}
        </>}
        {([['minDurationSeconds',t('完成通知时长门槛（秒）','Completion threshold (seconds)')],['dedupeWindowSeconds',t('去重窗口（秒）','Deduplication window (seconds)')],['timeoutSeconds',t('发送超时（秒）','Delivery timeout (seconds)')]] as const).map(([key, label]) =>
          <label key={key}>{label}<input type="number" value={draft[key]} onChange={e => remote({ [key]: Number(e.target.value) })} /></label>)}
        <div><button onClick={() => void act('settings.test', draft)}>{t('测试发送', 'Send test')}</button> <button onClick={() => void act('settings.save', draft)}>{t('保存设置', 'Save settings')}</button></div>
      </fieldset>
    </details>
    <p role="status">{message}</p>
  </section>
}
async function main() {
  const { api, info } = await connectPluginWithInfo()
  const root = createRoot(document.getElementById('root')!)
  let locale = info.locale, active = true
  const theme = (value: typeof info.theme) => {
    document.documentElement.dataset.theme = value.id
    for (const [key, token] of Object.entries(value.tokens)) if (/^--[a-z0-9-]+$/i.test(key)) document.documentElement.style.setProperty(key, token)
  }
  const render = () => {
    document.documentElement.lang = locale
    root.render(<SettingsSurface scrollable className="feishu-settings"><Settings api={api} active={active} t={(zh, en) => locale.startsWith('zh') ? zh : en} /></SettingsSurface>)
  }
  theme(info.theme); render()
  await api.context.subscribe(event => {
    if (event.theme) theme(event.theme)
    if (event.locale) locale = event.locale
    if (event.active !== undefined) active = event.active
    if (event.locale || event.active !== undefined) render()
  })
}
void main().catch(error => { document.getElementById('root')!.textContent = String(error) })
