import { Button } from '@janusx/ui'
import { attachPreview, captureCover, designApi, previewSource } from './client'
import { writeCover } from './design-covers'
import { useEffect, useState } from 'react'
import { ChevronDown, ArrowLeft, ArrowUpRight, BookmarkPlus, Check, FileCode2, FolderOpen, History, MousePointer2, Scan } from 'lucide-react'
import { useI18n } from './client'
import type { DesignEntry, DesignScope } from '../../../src/shared/ipc/design'
import { recordDesignPreview, setDesignSession, useDesignSessions, showDesignHome, type DesignElement, type DesignPage, type DesignSession } from './client'
import { isStandalone } from '../../../src/shared/design/standalone'
import { DesignPages } from './DesignPages'
import { DesignHistory } from './DesignHistory'
import { DesignHome } from './DesignHome'
import { designLabel, isProjectPage } from '../../../src/shared/design/targets'
import { DesignProjectPage } from './DesignProjectPage'
import { DesignStart } from './DesignStart'
import { invalidateDesignLibrary, readDesignLibraries, useLibraryRevision } from './library-cache'
import { useDesignService } from './useDesignService'
import { DesignPreview } from './DesignPreview'
import styles from './DesignPanel.module.css'

export default function DesignPanel({ owner, scope, session, terminal, active, mountedSource, allowHistory }: {
  allowHistory?: boolean; owner: string; scope: DesignScope; session: DesignSession; terminal?: boolean; active: boolean; mountedSource: string
}) {
  const { t } = useI18n()
  const api = designApi
  const [independentItems, setIndependentItems] = useState<DesignEntry[]>([])
  const [items, setItems] = useState<DesignEntry[]>([])
  const [loadingLibrary, setLoadingLibrary] = useState(true)
  const [name, setName] = useState('')
  const [saveSource, setSaveSource] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [pagesOpen, setPagesOpen] = useState(false)
  const [historyLease,setHistoryLease] = useState('')
  const [busy, setBusy] = useState(false)
  const { page, source } = session
  const showPreview = page === 'preview'
  const { preview, restart } = useDesignService(scope, mountedSource)
  useEffect(() => {
    if (active && showPreview && preview.url && preview.source === source) recordDesignPreview(owner, source)
  }, [active, showPreview, preview.url, preview.source, source, owner])
  const libraryRevision = useLibraryRevision()
  useEffect(() => { setPagesOpen(false); setSaveSource(null); setError('') }, [source, page])
  const { workspaceId, worktree } = scope
  const routePreview = isProjectPage(source)
  const independent = isStandalone(source)
  const registered = independentItems.find(item => item.source === source)
  const label = registered?.folder ?? designLabel(source)
  const baseName = routePreview ? label : source.split('/').pop()?.replace(/\.(jsx|tsx|vue|html?)$/i, '') ?? ''
  const saved = registered ?? items.find(item => item.source === source)
  const entries = independent ? independentItems : items
  const parent = entries.find(item => item.pages?.some(page => page.source === source))
  const group = parent ?? saved
  const pageLink = parent?.pages?.find(page => page.source === source)
  const title = pageLink ? parent!.name + ' / ' + pageLink.name : saved?.name ?? baseName

  useEffect(() => {
    const home = () => void showDesignHome(owner, saved)
    window.addEventListener('janusx:design-home', home)
    return () => window.removeEventListener('janusx:design-home', home)
  }, [owner, saved])

  useEffect(() => {
    if (!active) return
    let live = true
    readDesignLibraries({ workspaceId, worktree }).then(([entries, global]) => {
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
      if (replacement?.source !== original) await writeCover(scope, original, null)
      invalidateDesignLibrary(scope)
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
    if (next === 'home') void showDesignHome(owner, saved)
    else setDesignSession(owner, { page: next })
  }
  function select(path: string) {
    setError(''); setSaveSource(null); setPagesOpen(false)
    setDesignSession(owner, { source: path, page: 'preview' })
  }
  async function remember(path: string, label: string, frame?: HTMLIFrameElement | null) {
    const entry = await api.save(scope, path, label)
    if (frame?.isConnected) await captureCover(frame, entry)
    invalidateDesignLibrary(scope)
    setItems(old => [entry, ...old.filter(item => item.source !== entry.source)])
  }
  async function openFolder(original?: string) {
    setBusy(true); setError('')
    try {
      const entry = await api.independentFolder(original)
      if (entry) {
        invalidateDesignLibrary()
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
      await writeCover(scope, path, null)
      invalidateDesignLibrary()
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
        invalidateDesignLibrary()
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
  async function save() {
    if (!saveSource || source !== saveSource) return
    setBusy(true)
    try {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-design-lease]')
      const target = await previewSource(saveSource, preview.lease)
      if (!target) throw new Error(t('common:design.pageUnavailable'))
      await remember(target, name, frame)
      if (source !== target && useDesignSessions.getState().sessions[owner]?.source === source) select(target)
      setSaveSource(current => current === saveSource ? null : current)
      setError('')
    }
    catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  async function continueDesign(element?: DesignElement) {
    await attachPreview(preview.lease, title, element)
  }
  const mode = session.mode ?? 'interaction'
  const url = preview.source === source ? preview.url : ''
  const missing = preview.error.includes('DESIGN_SOURCE_MISSING')
  const attachLabel = t(terminal ? 'common:design.attach' : 'common:design.continue')
  return <aside hidden={!active} className={styles.panel + ' neutral-text-selection'} aria-label={t('common:design.title')}>
    {page !== 'home' && <header className={styles.bar}>
      <button className={showPreview ? styles.icon : styles.back} title={t('common:design.home')} aria-label={t('common:design.home')}
        disabled={busy} onClick={() => navigate('home')}><ArrowLeft />{!showPreview && t('common:design.home')}</button>
      {showPreview && <>
        <div className={styles.identity}>
          {group && allowHistory ? <Button variant="plain" className={styles.pageToggle} aria-expanded={pagesOpen}
            title={t('common:design.pages')} aria-label={t('common:design.pages')}
            onClick={() => { setPagesOpen(value => !value); setHistoryLease(''); setSaveSource(null) }}>
            <strong title={label}>{title}</strong><ChevronDown />
          </Button> : <strong title={label}>{title}</strong>}
          <span className={styles.source}><FileCode2 /><span title={label}>{label}</span></span>
        </div>
        <div className={styles.previewTools}>
          <div className={styles.modes} role="group" aria-label={t('common:design.mode')}>
            {(['design', 'interaction'] as const).map(value => <button key={value} type="button"
              aria-label={t(value === 'design' ? 'common:design.designMode' : 'common:design.interactionMode')}
              title={t(value === 'design' ? 'common:design.designMode' : 'common:design.interactionMode')}
              aria-pressed={mode === value} onClick={() => setDesignSession(owner, { mode: value })}>
              {value === 'design' ? <Scan aria-hidden="true" /> : <MousePointer2 aria-hidden="true" />}
              <span>{t(value === 'design' ? 'common:design.designMode' : 'common:design.interactionMode')}</span>
            </button>)}
          </div>
          {!routePreview && url && allowHistory && <Button variant="plain" className={styles.icon} aria-label={t('common:design.history')}
            title={t('common:design.history')} aria-expanded={historyLease === preview.lease}
            onClick={() => { setPagesOpen(false); setSaveSource(null); setHistoryLease(current => current === preview.lease ? '' : preview.lease) }}><History /></Button>}
          {!routePreview && <button className={styles.icon} title={t('common:design.reveal')} aria-label={t('common:design.reveal')}
            onClick={() => void api.reveal(scope, source).catch(e => setError(String(e)))}><FolderOpen /></button>}
          {!independent && !pageLink && <button className={styles.icon} aria-label={t('common:design.save')} title={t('common:design.save')} onClick={() => {
            setPagesOpen(false); setHistoryLease(''); setName(title); setSaveSource(current => current === source ? null : source)
          }}>{saved ? <Check /> : <BookmarkPlus />}</button>}
          {mode === 'interaction' && (!independent || terminal) && <button className={styles.attach} title={attachLabel} aria-label={attachLabel}
            onClick={() => void continueDesign().catch(e => setError(String(e)))}><span>{attachLabel}</span><ArrowUpRight /></button>}
        </div>
      </>}
    </header>}
    {showPreview && pagesOpen && group && allowHistory && <DesignPages key={source} group={group} scope={scope}
      owner={owner} entries={entries} source={source} select={select} update={entry => {
        const setter = independent ? setIndependentItems : setItems
        setter(old => old.map(item => item.source === entry.source ? entry : item))
      }} />}
    {showPreview && historyLease && historyLease === preview.lease && url && <DesignHistory key={historyLease} owner={owner}
      scope={scope} source={source} lease={historyLease} close={() => setHistoryLease('')} />}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {page === 'home' && <div className={styles.scroll}><DesignHome worktree={worktree} items={items} independentItems={independentItems} source={source}
      recent={session.recent} title={title} thumbnail={session.thumbnail} loading={loadingLibrary} openPage={navigate} select={select}
      busy={busy} remove={path => void updateLibraryEntry(path, 'remove')}
      registerFolder={() => void openFolder()} forgetFolder={path => void forgetFolder(path)} /></div>}
    {page === 'projectPage' && <div className={styles.scroll}><DesignProjectPage scope={scope} select={select} cancel={() => navigate('home')} /></div>}
    {(page === 'create' || page === 'import') && <div className={styles.scroll}><DesignStart key={page} page={page}
      worktree={worktree} busy={busy} onSubmit={(label, parent) => void start(label, parent)} onError={err => setError(errorMessage(err))} onCancel={() => navigate('home')} /></div>}
    {mountedSource && <div className={styles.canvas} hidden={!showPreview}>
      {saveSource === source && <form className={styles.saveForm} onSubmit={e => { e.preventDefault(); void save() }}>
        <input autoFocus aria-label={t('common:design.name')} maxLength={160} value={name} onChange={e => setName(e.target.value)} />
        <button type="button" className={styles.secondary} onClick={() => setSaveSource(null)}>{t('common:design.cancel')}</button>
        <button className={styles.primary} disabled={busy || !name.trim()}>{t('common:design.save')}</button>
      </form>}
      {url && preview.disconnected && <div data-preview-error="" className={styles.status} role="alert">{t('common:design.disconnected')}
        <button className={styles.secondary} onClick={restart}>{t('common:design.retry')}</button></div>}
      {url ? <DesignPreview key={preview.lease} url={url} owner={owner} source={source} lease={preview.lease} saved={saved}
        disconnected={preview.disconnected} retry={restart} visible={active && showPreview} designing={mode === 'design'} attachLabel={independent && !terminal ? undefined : attachLabel}
        attach={element => void continueDesign(element).catch(e => setError(String(e)))} />
        : preview.error && preview.source === source ? <div className={styles.status} role="alert"><p data-preview-error="">{missing ? t('common:design.missing') : errorMessage(preview.error)}</p>
          {missing && (saved || pageLink) && <><button className={styles.secondary} disabled={busy} onClick={() => void (independent ? openFolder(source) : updateLibraryEntry(source, 'relink'))}>{t('common:design.relink')}</button>
            {saved && <button className={styles.secondary} disabled={busy} onClick={() => void (independent ? forgetFolder(source) : updateLibraryEntry(source, 'remove'))}>{t('common:design.remove')}</button>}</>}
          <button className={styles.secondary} onClick={restart}>{t('common:design.retry')}</button></div>
        : <p role="status" className={styles.status}>{t('common:design.loading')}</p>}
    </div>}
  </aside>
}
