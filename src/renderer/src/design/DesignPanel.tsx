import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, BookmarkPlus, Check, ChevronRight, FileCode2, FolderOpen, PanelsTopLeft } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useWorkspaceStore } from '@/stores/workspace'
import { setConversationReferences } from '@/stores/conversation-context'
import { launchTerminalPreset } from '@/lib/terminal-launch'
import type { Terminal } from '@/types'
import type { DesignEntry, DesignScope } from '../../../shared/ipc/design'
import { designSessionKey, recordDesignPreview, setDesignSession, useDesignSessions, showDesignHome, type DesignElement, type DesignPage, type DesignSession } from './session'
import { IndependentLibrary } from './IndependentLibrary'
import { isStandalone, standaloneEntry } from '../../../shared/design/standalone'
import { DesignHome } from './DesignHome'
import { designLabel, designRoute, htmlDocumentSource, isHtmlDesign, isProjectPage, managedPage, readManagedPage } from '../../../shared/design/targets'
import { DesignProjectPage } from './DesignProjectPage'
import { DesignStart } from './DesignStart'
import { useDesignService } from './useDesignService'
import { DesignPreview } from './DesignPreview'
import styles from './DesignPanel.module.css'

function pasteDesignContext(id: string, json: string, shell: boolean) {
  // Keep paths and selectors valid JSON while making shell expansions and pasted control characters literal.
  const text = shell ? json.replace(/\\(["\\])|[$\x60%!\x7f-\x9f\u2028\u2029]/g, (match, escaped?: string) =>
    '\\u' + (escaped ?? match).charCodeAt(0).toString(16).padStart(4, '0')) : json
  window.electron.terminal.input(id, '\x1b[200~' + text + ' \x1b[201~')
}

export default function DesignPanel({ owner, scope, session, terminal, active }: {
  owner: string; scope: DesignScope; session: DesignSession; terminal?: Terminal; active: boolean
}) {
  const { t } = useI18n()
  const api = window.electron.design!
  const [independentItems, setIndependentItems] = useState<DesignEntry[]>([])
  const [items, setItems] = useState<DesignEntry[]>([])
  const [loadingLibrary, setLoadingLibrary] = useState(true)
  const [name, setName] = useState('')
  const [saveSource, setSaveSource] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { page, source } = session
  const [visited, setVisited] = useState('')
  const showPreview = page === 'preview'
  useEffect(() => { if (active && showPreview) setVisited(source) }, [active, showPreview, source])
  const mountedSource = (active && showPreview) || (visited && visited === source) ? source : ''
  const { preview, restart } = useDesignService(scope, mountedSource)
  useEffect(() => {
    if (active && showPreview && preview.url && preview.source === source) recordDesignPreview(owner, source)
  }, [active, showPreview, preview.url, preview.source, source, owner])
  const [libraryRevision, refreshLibrary] = useState(0)
  useEffect(() => { setSaveSource(null); setError('') }, [source, page])
  const { workspaceId, worktree } = scope
  const routePreview = isProjectPage(source)
  const independent = isStandalone(source)
  const registered = independentItems.find(item => item.source === source)
  const label = registered?.folder ?? designLabel(source)
  const baseName = routePreview ? label : source.split('/').pop()?.replace(/\.(jsx|tsx|vue|html?)$/i, '') ?? ''
  const saved = registered ?? items.find(item => item.source === source)
  const title = saved?.name ?? baseName

  useEffect(() => {
    if (!active) return
    let live = true
    Promise.all([worktree ? api.list({ workspaceId, worktree }) : Promise.resolve([]), api.independentList()]).then(([entries, global]) => {
      if (live) { setItems(entries); setIndependentItems(global) }
    }).catch(e => { if (live) setError(String(e.message ?? e)) })
      .finally(() => { if (live) setLoadingLibrary(false) })
    return () => { live = false }
  }, [api, worktree, workspaceId, active, libraryRevision, page])

  function errorMessage(err: unknown) {
    const message = String(err)
    if (message.includes('DESIGN_INVALID_FOLDER')) return t('common:design.invalidFolder')
    if (message.includes('DESIGN_WRONG_FOLDER')) return t('common:design.wrongFolder')
    if (message.includes('DESIGN_DUPLICATE_FOLDER')) return t('common:design.duplicateFolder')
    if (message.includes('DESIGN_VUE_DEPENDENCIES')) return t('common:design.vueDependencies')
    if (message.includes('DESIGN_SERVICE_UNAVAILABLE')) return t('common:design.serviceUnavailable')
    if (message.includes('DESIGN_PAGE_UNAVAILABLE')) return t('common:design.pageUnavailable')
    if (message.includes('DESIGN_LOCAL_URL')) return t('common:design.invalidAddress')
    if (message.includes('DESIGN_DEPENDENCIES')) return t('common:design.dependencies')
    if (message.includes('DESIGN_ALREADY_SAVED')) return t('common:design.alreadyLinked')
    if (message.includes('EEXIST')) return t('common:design.exists')
    return message
  }
  async function updateLibraryEntry(original: string, action: 'remove' | 'relink') {
    setBusy(true); setError('')
    try {
      let replacement: DesignEntry | null = null
      if (action === 'remove') await api.remove(scope, original)
      else {
        replacement = await api.relink(scope, original)
        if (!replacement) return
      }
      refreshLibrary(n => n + 1)
      setItems(old => [...(replacement ? [replacement] : []), ...old.filter(item => item.source !== original && item.source !== replacement?.source)])
      if (!missing || preview.source !== original) return
      const current = useDesignSessions.getState().sessions[owner]
      if (!current) return
      if (replacement?.source !== original) setDesignSession(owner, { recent: current.recent.filter(path => path !== original) })
      if (current.source !== original) return
      if (replacement) {
        select(replacement.source)
        if (replacement.source === original) restart()
      }
      else setDesignSession(owner, { source: '', page: 'home' })
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }
  function navigate(next: DesignPage) {
    setError(''); setSaveSource(null)
    if (next === 'home') void showDesignHome(owner)
    else setDesignSession(owner, { page: next })
  }
  function select(path: string) {
    setError(''); setSaveSource(null)
    setDesignSession(owner, { source: path, page: 'preview' })
  }
  async function remember(path: string, label: string) {
    const entry = await api.save(scope, path, label)
    refreshLibrary(n => n + 1)
    setItems(old => [entry, ...old.filter(item => item.source !== entry.source)])
  }
  async function openFolder(original?: string) {
    setBusy(true); setError('')
    try {
      const entry = await api.independentFolder(original)
      if (entry) {
        setIndependentItems(old => [entry, ...old.filter(item => item.source !== entry.source)])
        select(entry.source)
        if (original === entry.source) restart()
      }
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }
  async function forgetFolder(path: string) {
    setBusy(true); setError('')
    try {
      await api.remove(scope, path)
      setIndependentItems(old => old.filter(item => item.source !== path))
      if (source === path) setDesignSession(owner, { source: '', page: 'home' })
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }
  async function start(label: string, parent?: string) {
    setError(''); setBusy(true)
    try {
      if (parent) {
        const entry = await api.independentCreate(label, parent)
        setIndependentItems(old => [entry, ...old.filter(item => item.source !== entry.source)])
        select(entry.source)
        return
      }
      const creating = page === 'create'
      const path = creating ? await api.create(scope, label) : await api.pick(scope)
      if (!path) return
      select(path)
      if (creating) await remember(path, label).catch(() => setError(t('common:design.saveError')))
    } catch (e) {
      setError(errorMessage(e))
    } finally { setBusy(false) }
  }
  async function currentRoute() {
    const href = await api.location(preview.lease)
    if (!href) throw new Error(t('common:design.pageUnavailable'))
    return new URL(href)
  }
  async function save() {
    if (!saveSource || source !== saveSource) return
    setBusy(true)
    try {
      let target = saveSource
      if (routePreview) {
        const location = await currentRoute()
        const run = readManagedPage(source)
        target = run ? managedPage(run, designRoute(location)) : location.href
      }
      if (isHtmlDesign(source)) target = htmlDocumentSource(await currentRoute())
      await remember(target, name)
      if (source !== target && useDesignSessions.getState().sessions[owner]?.source === source) select(target)
      setSaveSource(current => current === saveSource ? null : current)
      setError('')
    }
    catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  async function continueDesign(element?: DesignElement) {
    const file = independent ? standaloneEntry : isHtmlDesign(source) ? htmlDocumentSource(await currentRoute()) : source
    const path = independent ? await api.independentFile(source) : routePreview ? (await currentRoute()).href : worktree.replace(/[\\/]$/, '') + '/' + file
    const quote = element && JSON.stringify({ tag: element.tag, label: element.label, selector: element.selector })
    const context = JSON.stringify(path) + (quote ? ' ' + quote : '')
    if (!terminal) {
      const ws = useWorkspaceStore.getState().workspaces.find(item => item.id === workspaceId)
      const preset = ws?.lastTerminalType ?? 'codex'
      const result = await launchTerminalPreset({ workspaceId, cwd: worktree, workspacePath: worktree, preset,
        initialInput: preset === 'shell' ? undefined : t('common:design.context', { path: context }) })
      if (!result?.ok) throw new Error(result && !result.ok ? result.error : t('common:design.launchError'))
      if (preset === 'shell' && (element || routePreview)) pasteDesignContext(result.terminalId, context, true)
      setDesignSession(designSessionKey(scope, result.terminalId), { source, page: 'preview' })
      return
    }
    const conversation = terminal.conversationEnabled && await window.electron.terminal.conversation(terminal.id)
    if (conversation && conversation.mode === 'conversation') {
      const kind = element ? 'element' : routePreview ? 'page' : 'file'
      const name = element ? element.label || element.tag : routePreview ? title : file.split('/').pop()!
      setConversationReferences(terminal.id, refs =>
        refs.some(ref => !ref.inline && ref.path === path && ref.kind === kind && ref.quote === quote)
          ? refs : [...refs, { id: crypto.randomUUID(), kind, name, path, quote }])
    } else {
      pasteDesignContext(terminal.id, context, terminal.preset === 'shell')
    }
  }
  const mode = session.mode ?? 'interaction'
  const url = preview.source === source ? preview.url : ''
  const missing = preview.error.includes('DESIGN_SOURCE_MISSING')
  return <aside hidden={!active} className={styles.panel + ' neutral-text-selection'} aria-label={t('common:design.title')}>
    <header className={styles.bar}>
      {page === 'home' ? <><span className={styles.brand}><PanelsTopLeft /></span><strong>{t('common:design.title')}</strong></> : <>
        <button className={styles.back} disabled={busy} onClick={() => navigate('home')}>
          <ArrowLeft />{t('common:design.home')}
        </button>
        {showPreview && <><ChevronRight className={styles.crumb} /><strong title={label}>{title}</strong></>}
      </>}
      {showPreview && <>
        <div className={styles.modes} role="group" aria-label={t('common:design.mode')}>
          {(['design', 'interaction'] as const).map(value => <button key={value} type="button"
            aria-pressed={mode === value} onClick={() => setDesignSession(owner, { mode: value })}>
            {t(value === 'design' ? 'common:design.designMode' : 'common:design.interactionMode')}
          </button>)}
        </div>
        {!routePreview && <button className={styles.icon} title={t('common:design.reveal')} aria-label={t('common:design.reveal')}
          onClick={() => void api.reveal(scope, source).catch(e => setError(String(e)))}><FolderOpen /></button>}
        {!independent && <button className={styles.icon} aria-label={t('common:design.save')} title={t('common:design.save')} onClick={() => {
          setName(title); setSaveSource(current => current === source ? null : source)
        }}>{saved ? <Check /> : <BookmarkPlus />}</button>}
      </>}
    </header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {page === 'home' && <div className={styles.scroll}><DesignHome worktree={worktree} items={items} independentItems={independentItems} source={source}
      recent={session.recent} title={title} thumbnail={session.thumbnail} loading={loadingLibrary} openPage={navigate} select={select}
      busy={busy} remove={path => void updateLibraryEntry(path, 'remove')} />
      <IndependentLibrary items={independentItems} busy={busy} select={select} register={() => void openFolder()} remove={path => void forgetFolder(path)} /></div>}
    {page === 'projectPage' && <div className={styles.scroll}><DesignProjectPage scope={scope} select={select} cancel={() => navigate('home')} /></div>}
    {(page === 'create' || page === 'import') && <div className={styles.scroll}><DesignStart key={page} page={page}
      worktree={worktree} busy={busy} onSubmit={(label, parent) => void start(label, parent)} onError={err => setError(errorMessage(err))} onCancel={() => navigate('home')} /></div>}
    {mountedSource && <div className={styles.canvas} hidden={!showPreview}>
      {saveSource === source && <form className={styles.saveForm} onSubmit={e => { e.preventDefault(); void save() }}>
        <input autoFocus aria-label={t('common:design.name')} maxLength={160} value={name} onChange={e => setName(e.target.value)} />
        <button type="button" className={styles.secondary} onClick={() => setSaveSource(null)}>{t('common:design.cancel')}</button>
        <button className={styles.primary} disabled={busy || !name.trim()}>{t('common:design.save')}</button>
      </form>}
      <div className={styles.source}><FileCode2 /><span title={label}>{label}</span>
        {mode === 'interaction' && (!independent || terminal) && <button className={styles.secondary} onClick={() => void continueDesign().catch(e => setError(String(e)))}>
          {t(terminal ? 'common:design.attach' : 'common:design.continue')}<ArrowUpRight /></button>}</div>
      {url && preview.disconnected && <div className={styles.status} role="alert">{t('common:design.disconnected')}
        <button className={styles.secondary} onClick={restart}>{t('common:design.retry')}</button></div>}
      {url ? <DesignPreview key={preview.lease} url={url} owner={owner} source={source} lease={preview.lease} title={title}
        disconnected={preview.disconnected} retry={restart} visible={active && showPreview} designing={mode === 'design'} attachLabel={independent && !terminal ? undefined : t(terminal ? 'common:design.attach' : 'common:design.continue')}
        attach={element => void continueDesign(element).catch(e => setError(String(e)))} />
        : preview.error && preview.source === source ? <div className={styles.status} role="alert"><p>{missing ? t('common:design.missing') : errorMessage(preview.error)}</p>
          {missing && saved && <><button className={styles.secondary} disabled={busy} onClick={() => void (independent ? openFolder(source) : updateLibraryEntry(source, 'relink'))}>{t('common:design.relink')}</button>
            <button className={styles.secondary} disabled={busy} onClick={() => void (independent ? forgetFolder(source) : updateLibraryEntry(source, 'remove'))}>{t('common:design.remove')}</button></>}
          <button className={styles.secondary} onClick={restart}>{t('common:design.retry')}</button></div>
        : <p role="status" className={styles.status}>{t('common:design.loading')}</p>}
    </div>}
  </aside>
}
