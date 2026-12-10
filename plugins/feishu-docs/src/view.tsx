import { useEffect, useState } from 'react'
import type { JsonValue } from '@janusx/plugin-sdk'
import { call, mount, type PageProps } from '../../shared/workspace-page'
import type { Draft, Publication } from './publication'

function failure(cause: unknown, t: PageProps['t']) {
  const key = cause instanceof Error ? cause.message : ''
  if (key.startsWith('feishu-')) return t('飞书拒绝了请求。请检查文档写权限和文件夹共享权限。错误码 ', 'Feishu refused the request. Check document and folder permissions. Code ') + key.slice(7)
  const messages: Record<string, string> = {
    'invalid-account': t('请输入有效的 App ID 和 App Secret。', 'Enter a valid App ID and App Secret.'),
    'account-required': t('请在飞书文档插件设置中连接有权限的应用。续写需使用创建文档的同一应用。', 'Connect an authorized app in Feishu Docs settings. Resume with the app that created the document.'),
    'keychain': t('无法使用系统加密存储。', 'System credential storage is unavailable.'),
    'invalid-folder': t('请粘贴飞书云盘文件夹链接，例如 https://团队.feishu.cn/drive/folder/…', 'Paste a Feishu Drive folder link ending in /drive/folder/<token>.'),
    'invalid-summary': t('请输入标题和正文。最多 50 行，每行 2,000 字，总计 24,000 字。', 'Enter a title and up to 50 lines, 2,000 characters per line and 24,000 total.'),
    'stale-preview': t('摘要已在其他页面更新，请重新载入。', 'This draft changed in another view. Reload it before continuing.'),
    'check-folder': t('创建结果未确认，请先核对目标文件夹。', 'The creation result is unknown. Check the destination folder first.'),
  }
  return messages[key] ?? t('请求失败。请检查连接后重试。', 'Request failed. Check the connection and retry.')
}

function Account({ api, t }: PageProps) {
  const [saved, setSaved] = useState(''), [id, setId] = useState(''), [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(true), [message, setMessage] = useState('')
  async function update(method: string) {
    setBusy(true); setMessage('')
    try {
      const result = await call<{ appId: string }>(api, method, method === 'account.save' ? { appId: id, appSecret: secret } : {})
      setSaved(result.appId); setId(result.appId); setSecret('')
    } catch (cause) { setMessage(failure(cause, t)) } finally { setBusy(false) }
  }
  useEffect(() => { void update('account.status') }, [api])
  return <div data-jx-settings-scroll="viewport"><main data-jx-settings-layout="form"><h1>{t('飞书文档', 'Feishu Docs')}</h1>
    <p>{t('为飞书自建应用开通 docx:document 权限并发布该版本，再将目标云盘文件夹以可编辑权限共享给该应用。', 'Enable docx:document for your Feishu internal app and release that version. Give the app edit access to the destination Drive folder.')}</p>
    <div className="fields">
      <label>App ID<input value={id} onChange={e => setId(e.target.value)} required placeholder="cli_…" /></label>
      <label>App Secret<input type="password" autoComplete="new-password" value={secret} required onChange={e => setSecret(e.target.value)} /></label>
      <div className="actions"><button className="primary" disabled={busy || !id.trim() || !secret.trim()}
        onClick={() => void update('account.save')}>{t('验证并保存', 'Verify and save')}</button>
        {saved && <button type="button" disabled={busy} onClick={() => void update('account.remove')}>{t('断开应用', 'Disconnect app')}</button>}</div>
    </div><p role="status">{saved && t('已连接应用 ', 'Connected to ') + saved}</p>{message && <p role="alert">{message}</p>}
  </main></div>
}

function Summary({ api, t }: PageProps) {
  const [draft, setDraft] = useState<Draft>({ title: '', body: '', folder: '' })
  const [receipt, setReceipt] = useState<Publication | null>(null), [editing, setEditing] = useState(true)
  const [busy, setBusy] = useState(true), [message, setMessage] = useState('')
  async function load() {
    setBusy(true); setMessage('')
    try {
      const pub = await call<Publication | null>(api, 'publication.read')
      setReceipt(pub); setEditing(!pub)
      if (pub) { setDraft(pub); return }
      const data = await call<{ name: string; subjects: string[] }>(api, 'summary.read')
      setDraft({ title: data.name + t(' · 迭代摘要', ' · Iteration summary'), body: data.subjects.map(s => '• ' + s).join('\n'), folder: '' })
    } catch (cause) { setMessage(failure(cause, t)) } finally { setBusy(false) }
  }
  useEffect(() => { void load() }, [api])
  async function act(method: 'publication.prepare' | 'publication.publish' | 'publication.open') {
    setBusy(true); setMessage('')
    try {
      if (method === 'publication.open') { await call(api, method, { id: receipt!.id }); return }
      const data: JsonValue = method === 'publication.prepare'
        ? { title: draft.title, body: draft.body, folder: draft.folder, previous: receipt?.id ?? null, phase: receipt?.phase ?? null }
        : { id: receipt!.id }
      const pub = await call<Publication>(api, method, data)
      setReceipt(pub); setDraft(pub); setEditing(false)
    } catch (cause) {
      setMessage(failure(cause, t))
      if (method === 'publication.publish') {
        const latest = await call<Publication | null>(api, 'publication.read').catch(() => null)
        if (latest) { setReceipt(latest); setDraft(latest) }
      }
    } finally { setBusy(false) }
  }
  function startNext() {
    setEditing(true); setMessage('')
    if (receipt?.phase === 'published') {
      setBusy(true)
      void call<{ name: string; subjects: string[] }>(api, 'summary.read').then(data => setDraft({
        title: data.name + t(' · 迭代摘要', ' · Iteration summary'), body: data.subjects.map(s => '• ' + s).join('\n'), folder: receipt.folder,
      })).catch(cause => setMessage(failure(cause, t))).finally(() => setBusy(false))
    }
  }
  return <main><h1>{t('迭代摘要', 'Iteration summary')}</h1>
    {editing ? <div className="fields">
      <label>{t('文档标题', 'Document title')}<input required disabled={busy} maxLength={160} value={draft.title}
        onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>{t('摘要正文', 'Summary')}<textarea required disabled={busy} rows={9} maxLength={24000} value={draft.body}
        onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
      <p className="hint">{t('初稿取自当前工作树近 7 天最多 25 条提交标题，也可以直接填写。', 'The draft uses up to 25 commit titles from the last seven days in this worktree. You can also write it yourself.')}</p>
      <label>{t('目标文件夹链接', 'Destination folder link')}<input required disabled={busy} type="url" value={draft.folder}
        placeholder="https://team.feishu.cn/drive/folder/…" onChange={e => setDraft({ ...draft, folder: e.target.value })} /></label>
      <div className="actions"><button className="primary" disabled={busy || !draft.title.trim() || !draft.body.trim() || !draft.folder.trim()}
        onClick={() => void act('publication.prepare')}>{t('预览', 'Preview')}</button></div>
    </div> : receipt && <section>
      <p className="hint">{t('目标文件夹', 'Destination folder')} · {receipt.folder}</p>
      <article className="preview"><h2>{receipt.title}</h2><pre>{receipt.body}</pre></article>
      {receipt.phase === 'creating' && <p role="alert">{t('创建结果未确认。请打开文件夹检查是否已有同名文档，再决定是否重新创建。', 'Document creation is unconfirmed. Check the folder for this title before creating another document.')}</p>}
      {receipt.phase === 'writing' && <p role="status">{t('文档已创建。可重试写入这一份文档。', 'The document exists. Retry to finish writing it.')}</p>}
      {receipt.phase === 'published' && <p role="status">{t('已发布到飞书文档。', 'Published to Feishu Docs.')}</p>}
      <div className="actions">
        {(receipt.phase === 'ready' || receipt.phase === 'writing') && <button className="primary" disabled={busy}
          onClick={() => void act('publication.publish')}>{receipt.phase === 'ready' ? t('确认发布到飞书', 'Confirm and publish to Feishu') : t('重试写入', 'Retry writing')}</button>}
        {receipt.phase !== 'ready' && <button disabled={busy} onClick={() => void act('publication.open')}>{receipt.documentId ? t('打开飞书文档', 'Open document') : t('查看目标文件夹', 'Check folder')}</button>}
        {receipt.phase !== 'writing' && <button disabled={busy} onClick={startNext}>{receipt.phase === 'published' ? t('新建摘要', 'New summary') : t('返回编辑', 'Edit summary')}</button>}
      </div></section>}
    {busy && <output>{t('处理中…', 'Working…')}</output>}
    {message && <div role="alert">{message} <button disabled={busy} onClick={() => void load()}>{t('重新载入', 'Reload')}</button></div>}
  </main>
}
mount(document.body.dataset.view === 'settings' ? Account : Summary)
