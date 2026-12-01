import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookmarkPlus, Check, FileCode2, FolderOpen, PanelsTopLeft, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useThemeStore } from '@/stores/theme'
import { useWorkspaceStore } from '@/stores/workspace'
import { setConversationReferences } from '@/stores/conversation-context'
import { launchTerminalPreset } from '@/lib/terminal-launch'
import type { Terminal } from '@/types'
import type { DesignEntry, DesignScope } from '../../../shared/ipc/design'
import { designSessionKey, setDesignSession, type DesignSession } from './session'
import styles from './DesignPanel.module.css'

export default function DesignPanel({ owner, scope, session, terminal }: {
  owner: string; scope: DesignScope; session: DesignSession; terminal?: Terminal
}) {
  const { t, currentLanguage } = useI18n()
  const api = window.electron.design!
  const theme = useThemeStore(s => s.theme)
  const [items, setItems] = useState<DesignEntry[]>([])
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState({ source: '', url: '', error: '' })
  const [retry, setRetry] = useState(0)
  const [listing, setListing] = useState(!session.source)
  const panel = useRef<HTMLElement>(null)
  const { source } = session
  const { workspaceId, worktree } = scope
  const baseName = source.split('/').pop()?.replace(/\.(jsx|tsx)$/i, '') ?? ''
  const saved = items.find(item => item.source === source)

  useEffect(() => {
    let live = true
    api.list({ workspaceId, worktree }).then(entries => { if (live) setItems(entries) })
      .catch(e => { if (live) setError(String(e.message ?? e)) })
    return () => { live = false }
  }, [api, worktree, workspaceId])
  useEffect(() => {
    if (!source || listing) return
    const lease = crypto.randomUUID()
    let live = true
    setPreview({ source, url: '', error: '' })
    api.open({ workspaceId, worktree }, source, lease).then(url => {
      if (live) setPreview({ source, url, error: '' })
    }).catch(e => { if (live) setPreview({ source, url: '', error: String(e.message ?? e) }) })
    return () => { live = false; void api.close(lease).catch(() => {}) }
  }, [api, listing, source, workspaceId, worktree, retry])

  function select(path: string) {
    setError(''); setSaving(false); setListing(false)
    setDesignSession(owner, { source: path })
  }
  async function choose() {
    try { const path = await api.pick(scope); if (path) select(path) }
    catch (e) { setError(String(e)) }
  }
  async function save() {
    try {
      const entry = await api.save(scope, source, name)
      setItems(old => [entry, ...old.filter(item => item.source !== entry.source)])
      setSaving(false); setError('')
    } catch (e) { setError(String(e)) }
  }

  async function continueDesign() {
    const path = worktree.replace(/[\\/]$/, '') + '/' + source
    if (!terminal) {
      const ws = useWorkspaceStore.getState().workspaces.find(item => item.id === workspaceId)
      const preset = ws?.lastTerminalType ?? 'codex'
      const result = await launchTerminalPreset({ workspaceId, cwd: worktree, workspacePath: worktree, preset,
        initialInput: preset === 'shell' ? undefined : t('common:design.context', { path: JSON.stringify(path) }) })
      if (!result?.ok) throw new Error(result && !result.ok ? result.error : t('common:design.launchError'))
      setDesignSession(designSessionKey(scope, result.terminalId), { open: true, source, width: session.width })
      return
    }
    const conversation = terminal.conversationEnabled && await window.electron.terminal.conversation(terminal.id)
    if (conversation && conversation.mode === 'conversation') {
      setConversationReferences(terminal.id, refs => [...refs.filter(ref => ref.path !== path),
        { id: crypto.randomUUID(), kind: 'file', name: source.split('/').pop()!, path }])
    } else {
      // An explicit handoff only stages a single-line path. Never submit or overwrite the current input.
      window.electron.terminal.input(terminal.id, '\x1b[200~' + JSON.stringify(path) + ' \x1b[201~')
    }
  }
  function resize(percent: number) { setDesignSession(owner, { width: Math.min(78, Math.max(25, percent)) }) }
  const showPreview = Boolean(source && !listing)
  const url = preview.source === source && preview.url
    ? preview.url + '?' + new URLSearchParams({ theme, lang: currentLanguage }) : ''
  return <aside ref={panel} className={styles.panel} aria-label={t('common:design.title')}
    style={{ width: terminal ? session.width + '%' : '100%' }}>
    {terminal && <div className={styles.resize} role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={t('common:design.resize')} aria-valuemin={25} aria-valuemax={78} aria-valuenow={Math.round(session.width)}
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={e => {
        const rect = panel.current?.parentElement?.getBoundingClientRect()
        if (rect?.width && e.currentTarget.hasPointerCapture(e.pointerId)) resize((rect.right - e.clientX) / rect.width * 100)
      }} onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); resize(session.width + (e.key === 'ArrowLeft' ? 2 : -2)) }
      }} />}
    <header className={styles.bar}>
      {showPreview ? <button aria-label={t('common:design.library')} title={t('common:design.library')}
        onClick={() => { setListing(true); setSaving(false); setError('') }}><ArrowLeft /></button> : <PanelsTopLeft />}
      <strong title={showPreview ? source : worktree}>{showPreview ? saved?.name ?? baseName : t('common:design.library')}</strong>
      {showPreview && <>
        <button title={t('common:design.reveal')} aria-label={t('common:design.reveal')}
          onClick={() => void api.reveal(scope, source).catch(e => setError(String(e)))}><FolderOpen /></button>
        <button aria-label={t('common:design.save')} title={t('common:design.save')} onClick={() => {
          setName(saved?.name ?? baseName); setSaving(true)
        }}>{saved ? <Check /> : <BookmarkPlus />}</button>
      </>}
      <button aria-label={t('common:design.close')} title={t('common:design.close')}
        onClick={() => setDesignSession(owner, { open: false })}><X /></button>
    </header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {showPreview ? <>
      {saving && <form className={styles.form} onSubmit={e => { e.preventDefault(); void save() }}>
        <input autoFocus aria-label={t('common:design.name')} maxLength={160} value={name} onChange={e => setName(e.target.value)} />
        <button disabled={!name.trim()}>{t('common:design.save')}</button>
      </form>}
      <div className={styles.source}><span title={source}>{source}</span>
        <button onClick={() => void continueDesign().catch(e => setError(String(e)))}>{t(terminal ? 'common:design.attach' : 'common:design.continue')}</button></div>
      {url ? <iframe key={source} title={t('common:design.preview')} src={url} sandbox="allow-scripts allow-same-origin allow-forms" />
        : preview.error && preview.source === source ? <div className={styles.empty} role="alert"><p>{preview.error}</p>
          <button onClick={() => setRetry(i => i + 1)}>{t('common:design.retry')}</button></div>
        : <p role="status" className={styles.empty}>{t('common:design.loading')}</p>}
    </> : <div className={styles.library}>
      <button className={styles.choose} onClick={() => void choose()}><FileCode2 />{t('common:design.choose')}</button>
      {!items.length && <p>{t('common:design.hint')}</p>}
      {items.length > 0 && <p className={styles.scope} title={worktree}>{worktree}</p>}
      {items.map(item => <button key={item.source} className={styles.item} onClick={() => select(item.source)}>
        <FileCode2 /><span><strong>{item.name}</strong><small>{item.source}</small></span>
        <time dateTime={item.updated} title={new Date(item.updated).toLocaleString(currentLanguage)}>
          {new Date(item.updated).toLocaleDateString(currentLanguage)}</time></button>)}
    </div>}
  </aside>
}
