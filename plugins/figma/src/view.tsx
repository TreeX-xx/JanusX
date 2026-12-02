import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { connectPlugin, type JsonValue, type PluginApi } from '@janusx/plugin-sdk'
import { Button, Input, SettingsRow, SettingsSection, SettingsSurface, settingsStyles as styles } from '@janusx/ui'
import '@janusx/plugin-sdk/theme.css'
import { designReference, terminalDraft, type DesignResult } from './design'
import './view.css'

type Translate = (zh: string, en: string) => string
type Props = { api: PluginApi; t: Translate }
async function call<T>(api: PluginApi, method: string, input: JsonValue = {}): Promise<T> {
  const result = await api.native.call({ method, input })
  if (result && typeof result === 'object' && !Array.isArray(result) && typeof result.error === 'string') throw new Error(result.error)
  return result as T
}

// .agents/notes/workbench/service-integrations.md
function message(cause: unknown, t: Translate) {
  const messages: Record<string, string> = {
    'invalid-link': t('请粘贴 Figma Design 的文件、原型或画框链接。', 'Paste a Figma Design file, prototype or frame link.'),
    'missing-token': t('先在 Figma 插件设置中保存只读令牌，再读取设计。', 'Save a read-only token in Figma plugin settings first.'),
    'access-denied': t('Figma 拒绝访问。请检查令牌的 file_content:read 权限及文件共享权限。', 'Check file access and the file_content:read scope of your token.'),
    'not-found': t('文件或画框不存在，或当前账号无权查看。', 'File or frame is missing or inaccessible.'),
    'rate-limit': t('已达到 Figma 请求限制，请稍后重试。', 'Figma rate limit reached. Try again later.'),
    'too-large': t('设计内容过大，请选择更小的画框。', 'Select a smaller frame.'),
    'token-error': t('无法读写加密令牌，请检查系统钥匙串。', 'Unable to access the encrypted token. Check system key storage.'),
    'invalid-token': t('请输入有效的个人访问令牌。', 'Enter a valid personal access token.'),
  }
  return messages[cause instanceof Error ? cause.message : ''] ?? t('操作失败。请检查网络和项目状态后重试。', 'Check your network and project, then try again.')
}

function Account({ api, t }: Props) {
  const [token, setToken] = useState(''), [configured, setConfigured] = useState(false)
  const [busy, setBusy] = useState(true), [error, setError] = useState('')
  useEffect(() => {
    void call<{ configured: boolean }>(api, 'token.status').then(r => setConfigured(r.configured))
      .catch(e => setError(message(e, t))).finally(() => setBusy(false))
  }, [api, t])
  async function update(remove: boolean) {
    setBusy(true); setError('')
    try {
      const r = await call<{ configured: boolean }>(api, remove ? 'token.remove' : 'token.save', remove ? {} : { token: token.trim() })
      setConfigured(r.configured); setToken('')
    } catch (e) { setError(message(e, t)) } finally { setBusy(false) }
  }
  return <SettingsSurface as="main" scrollable className="figma-settings">
    <SettingsSurface layout="form" className={styles.panel}>
      <p>{t('以下凭证仅用于 JanusX 独立预览。Codex 会话通过 Figma MCP 授权。', 'These credentials are for the JanusX preview. Codex conversations connect through Figma MCP.')}</p>
      <form onSubmit={event => {
        event.preventDefault()
        if (!busy && token.trim()) void update(false)
      }}>
        <SettingsSection heading={t('连接凭证', 'Connection credentials')}>
          <SettingsRow className="credential-field">
            <div className={styles.label}>
              <label className={styles.labelText} htmlFor="token">{t('个人访问令牌', 'Personal access token')}</label>
              <p className={styles.hint} id="token-hint">{t('在 Figma 的设置 → 安全中创建具有 file_content:read 权限的令牌。', 'Create a token with file_content:read in Figma Settings → Security.')}</p>
            </div>
            <Input className={styles.textInput} id="token" type="password" autoComplete="off" spellCheck={false}
              aria-describedby="token-hint" placeholder={configured ? t('输入新令牌以替换', 'Enter a replacement token') : t('粘贴访问令牌', 'Paste access token')}
              value={token} disabled={busy} onChange={e => setToken(e.target.value)} />
          </SettingsRow>
          <div className="credential-actions">
            {error ? <span role="alert" className={`${styles.status} ${styles.statusError}`}>{error}</span> :
              <span role="status" className={styles.status}>{busy ? t('处理中…', 'Working…') : configured ? t('令牌已保存', 'Token stored') : t('尚未设置令牌', 'No token stored')}</span>}
            <div className={styles.actions}>
              {configured && <Button variant="ghost" disabled={busy} onClick={() => void update(true)}>{t('移除令牌', 'Remove token')}</Button>}
              <Button type="submit" variant="primary" disabled={busy || !token.trim()}>{t('保存令牌', 'Save token')}</Button>
            </div>
          </div>
        </SettingsSection>
      </form>
    </SettingsSurface>
  </SettingsSurface>
}

function Design({ api, t }: Props) {
  const [input, setInput] = useState(''), [saved, setSaved] = useState(''), [revision, setRevision] = useState(0)
  const [result, setResult] = useState<DesignResult | null>(null), [busy, setBusy] = useState(true), [status, setStatus] = useState('')
  const [previewConfigured, setPreviewConfigured] = useState(false)
  const key = 'design-link'
  async function restore() {
    const stored = await api.storage.get({ key })
    const url = typeof stored.value === 'string' ? stored.value : ''
    setSaved(url); setInput(url); setRevision(stored.revision); setResult(null)
  }
  useEffect(() => {
    void restore().catch(e => setStatus(message(e, t))).finally(() => setBusy(false))
    let active = true
    const refreshPreview = () => {
      void call<{ configured: boolean }>(api, 'token.status').then(r => { if (active) setPreviewConfigured(r.configured) }).catch(() => {})
    }
    refreshPreview()
    const subscription = api.context.subscribe(event => { if (event.active) refreshPreview() })
    return () => { active = false; void subscription.then(unsubscribe => unsubscribe()).catch(() => {}) }
  }, [api])
  async function run(action: () => Promise<void>) {
    setBusy(true); setStatus('')
    try { await action() } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'STORAGE_CONFLICT') {
        await restore(); setStatus(t('关联已在其他页面更改，已重新载入。', 'Link changed in another view and was reloaded.'))
      } else setStatus(message(e, t))
    } finally { setBusy(false) }
  }
  async function read() {
    const { url } = designReference(input)
    setInput(url); setResult(null)
    setResult(await call<DesignResult>(api, 'design.read', { url }))
  }
  async function useInCodex() {
    const { url } = designReference(input)
    await api.workspace.proposeTerminal({ text: t('请使用 Figma 工具查看这个设计。', 'Use the Figma tools to inspect this design.') + '\n' + url })
  }
  const current = Boolean(saved && saved === input)
  return <SettingsSurface as="main" layout="wide"><header><h2>Figma</h2></header>
    <p>{t('在 Codex 会话中粘贴画框链接即可使用。首次连接时，Codex 会打开 Figma 授权。', 'Paste a frame link into a Codex conversation. Codex opens Figma authorization on first connection.')}</p>
    <div className="reference">
      <label htmlFor="design-link">{t('文件或画框链接', 'File or frame link')}</label>
      <div className="link"><Input id="design-link" type="url" required value={input} disabled={busy} placeholder="https://www.figma.com/design/…"
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && input.trim() && !busy) void run(useInCodex) }}
        onChange={e => { setInput(e.target.value); setResult(null); setStatus('') }} />
        <Button variant="primary" onClick={() => void run(useInCodex)} disabled={busy || !input.trim()}>{t('在 Codex 中使用', 'Use in Codex')}</Button></div></div>
    <div className="actions">
      <Button disabled={busy || !input.trim()} onClick={() => void run(async () => { await call(api, 'design.open', { url: designReference(input).url }) })}>{t('在 Figma 打开', 'Open in Figma')}</Button>
      {current ? <Button disabled={busy} onClick={() => void run(async () => {
        const next = await api.storage.delete({ key, expectedRevision: revision })
        setSaved(''); setRevision(next.revision)
      })}>{t('解除关联', 'Unlink')}</Button> : <Button disabled={busy || !input.trim()} onClick={() => void run(async () => {
        const { url } = designReference(input)
        const next = await api.storage.set({ key, value: url, expectedRevision: revision })
        setInput(url); setSaved(url); setRevision(next.revision)
      })}>{t('记住此项目的链接', 'Remember link for this project')}</Button>}
      {previewConfigured && <Button disabled={busy || !input.trim()} onClick={() => void run(read)}>{t('独立预览', 'Preview in JanusX')}</Button>}
    </div>
    <p role="status">{busy ? t('处理中…', 'Working…') : status}</p>
    {result && <section><header><div><h3>{result.file}</h3><p>{result.selected}</p></div>
      <Button disabled={busy} onClick={() => void run(async () => {
        const text = terminalDraft(result, t('请参考以下 Figma 设计资料，复用当前项目的组件。', 'Use the following Figma design reference and the existing project components.'))
        await api.workspace.proposeTerminal({ text })
      })}>{t('发送到终端草稿', 'Prepare terminal draft')}</Button></header>
      {result.preview ? <img src={result.preview} alt={result.selected} /> : <p>{t('此设计暂无可显示的预览图。', 'No preview image available.')}</p>}
      <details open={!result.preview}><summary>{t('图层与布局', 'Layers and layout')}</summary><pre>{result.outline}</pre></details>
    </section>}
  </SettingsSurface>
}

async function main() {
  const api = await connectPlugin()
  const info = await api.app.getInfo()
  const root = createRoot(document.querySelector('#root')!)
  let locale = info.locale
  const t: Translate = (zh, en) => locale.startsWith('zh') ? zh : en
  const theme = (value: typeof info.theme) => {
    document.documentElement.dataset.theme = value.id
    for (const [key, token] of Object.entries(value.tokens)) if (/^--[a-z0-9-]+$/i.test(key)) document.documentElement.style.setProperty(key, token)
  }
  const Page = document.body.dataset.view === 'settings' ? Account : Design
  const render = () => { document.documentElement.lang = locale; root.render(<Page api={api} t={t} />) }
  theme(info.theme); render()
  await api.context.subscribe(event => {
    if (event.theme) theme(event.theme)
    if (event.locale) { locale = event.locale; render() }
  })
}
void main().catch(() => { document.querySelector('#root')!.textContent = 'Figma · JanusX plugin connection unavailable' })
