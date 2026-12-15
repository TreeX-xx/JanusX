// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { Button, Input } from '@janusx/ui'
import { Eye } from 'lucide-react'
import { DesignSelect } from './DesignSelect'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DesignRevisions, DesignScope, RevisionAction } from '../../../src/shared/ipc/design'
import { designApi, setDesignSession, useDesignSessions, useI18n, useThemeStore } from './client'
import styles from './DesignPanel.module.css'

export function DesignHistory({ owner, scope, source, lease, close }: {
  owner: string; scope: DesignScope; source: string; lease: string; close: () => void
}) {
  const { t, currentLanguage } = useI18n()
  const theme = useThemeStore(s => s.theme)
  const [view, setView] = useState<string[]>([])
  const [other, setOther] = useState('')
  const [data, setData] = useState<DesignRevisions>()
  const [name, setName] = useState('')
  const [restore, setRestore] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'preview' | 'history'>()
  const overlay = useRef<HTMLElement>(null)
  const previewSize = useRef<DesignRevisions['viewport']>()
  async function refresh(change?: RevisionAction) {
    setBusy(true)
    setError(undefined)
    try {
      const next = await designApi.revisions(scope, source, lease, change)
      setData(next)
      if (change && 'preview' in change) {
        setView(change.preview)
        setOther(change.preview[1] ?? next.versions.find(item => item.id !== change.preview[0])?.id ?? '')
      } else setView([])
      setRestore('')
      if (change && 'board' in change && useDesignSessions.getState().sessions[owner]?.source === source) {
        setDesignSession(owner, { viewport: next.viewport })
        close()
      }
      if (change && 'save' in change) setName('')
    } catch { setError(change && 'preview' in change ? 'preview' : 'history') }
    finally { setBusy(false) }
  }
  useEffect(() => { void refresh() }, [])
  useLayoutEffect(() => {
    const panel = overlay.current
    if (!panel?.parentElement) return
    const siblings = Array.from(panel.parentElement.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el !== panel && !el.inert)
    for (const el of siblings) el.inert = true
    panel.querySelector('button')?.focus()
    return () => { for (const el of siblings) el.inert = false }
  }, [!!data?.visual])
  const versionTitle = (version: DesignRevisions['versions'][number]) =>
    version.name === 'Auto' ? t(version.turn ? 'common:design.turn' : 'common:design.autosave') : version.name
  function preview(ids: string[]) {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-design-lease]')
    const width = Math.max(240, Math.min(1920, frame?.clientWidth || 390))
    const height = Math.max(240, Math.min(1920, frame?.clientHeight || 844))
    previewSize.current ??= useDesignSessions.getState().sessions[owner]?.viewport ?? { width, height }
    const light = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-scheme').trim() === 'light' || theme === 'white' || theme === 'light'
    void refresh({ preview: ids, viewport: previewSize.current, theme: light ? 'light' : 'dark', locale: currentLanguage === 'en' ? 'en' : 'zh-CN' })
  }
  const label = (id: string) => {
    const item = data?.versions.find(version => version.id === id)
    return item ? versionTitle(item) + ' · ' + new Date(item.created).toLocaleTimeString(currentLanguage) : id.slice(0, 8)
  }
  if (data?.visual && view.length) return <section ref={overlay} data-revision-view="" role="dialog" aria-modal="true"
    onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) close() }} className={styles.revisionView} aria-label={t('common:design.readOnly')}>
    <div className={styles.saveForm}>
      <Button variant="plain" className={styles.secondary} onClick={close}>{t('common:design.backLive')}</Button>
      {data.versions.length > 1 && <><DesignSelect label={t('common:design.compareWith')} value={other} disabled={busy}
        options={data.versions.filter(item => item.id !== view[0]).map(item => ({ value: item.id, label: label(item.id) }))}
        onChange={setOther} />
        <Button variant="primary" size="small" disabled={busy || !other} onClick={() => preview([view[0], other])}>
          {t('common:design.compareVersions')}
        </Button></>}
    </div>
    <p role="status">{busy ? t('common:design.rendering') : error ? t('common:design.viewFailed') :
      data.visual.changedRatio === undefined ? t('common:design.readOnly') :
        t('common:design.pixelChanges', { percent: (data.visual.changedRatio * 100).toFixed(2) })}</p>
    <div className={styles.revisionImages}>{data.visual.images.map((image, index) =>
      <figure key={view[index]}><figcaption>{label(view[index])}</figcaption><img src={image} alt={label(view[index])} /></figure>)}</div>
  </section>
  return <section className={styles.history} aria-label={t('common:design.history')}>
    {data?.boards.length ? <div>{data.boards.map(board => <Button variant="plain" className={styles.secondary}
      key={board} disabled={busy} onClick={() => void refresh({ board })}>{board}</Button>)}</div> : null}
    <form className={styles.saveForm} onSubmit={event => { event.preventDefault(); if (!busy && name.trim()) void refresh({ save: name }) }}>
      <Input placeholder={t('common:design.versionName')} aria-label={t('common:design.versionName')}
        value={name} maxLength={100} onChange={event => setName(event.target.value)} />
      <Button type="submit" variant="primary" className={styles.primary} disabled={busy || !name.trim()}>{t('common:design.checkpoint')}</Button>
    </form>
    {busy && <p role="status">{t('common:design.loading')}</p>}
    {error && <p role="alert">{t(error === 'preview' ? 'common:design.viewFailed' : 'common:design.historyError')} <Button variant="plain" className={styles.secondary} onClick={() => void refresh()}>{t('common:design.retry')}</Button></p>}
    {data?.versions.map((version, index) => <div key={version.id} className={styles.version}>
      {version.thumbnail && <img src={version.thumbnail} alt="" width="64" height="40" />}
      <span><strong>{versionTitle(version)}</strong>
        <small>{new Date(version.created).toLocaleString(currentLanguage)}</small></span>
      <Button variant="plain" className={styles.icon} disabled={busy}
        title={t('common:design.viewVersion')} aria-label={t('common:design.viewNamed', { name: versionTitle(version) })}
        onClick={() => preview([version.id])}><Eye /></Button>
      {index === 0 ? <small>{t('common:design.latest')}</small> : data.restorable &&
        <Button variant="plain" className={styles.secondary} disabled={busy} onClick={() => restore === version.id
          ? void refresh({ restore, expected: data.versions[0].id }) : setRestore(version.id)}>
          {restore === version.id ? t('common:design.confirmRestore') : t('common:design.restore')}</Button>}
    </div>)}
  </section>
}
