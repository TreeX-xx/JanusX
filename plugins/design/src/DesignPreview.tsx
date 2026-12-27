import { Button } from '@janusx/ui'
import { captureCover, designApi } from './client'
import type { DesignEntry } from '../../../src/shared/ipc/design'
import { CommentList, DesignComments } from './DesignComments'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Scan, ScanSearch } from 'lucide-react'
import { useThemeStore } from './client'
import { useI18n } from './client'
import { setDesignSession, useDesignSessions, type DesignElement } from './client'
import { isStandalone } from '../../../src/shared/design/standalone'
import { isHtmlDesign, isProjectPage } from '../../../src/shared/design/targets'
import styles from './DesignPanel.module.css'

function isDesignElement(value: unknown): value is DesignElement {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<DesignElement>
  return typeof item.tag === 'string' && /^[a-z][\w-]{0,63}$/i.test(item.tag)
    && typeof item.label === 'string' && item.label.length <= 80
    && typeof item.selector === 'string' && item.selector.length > 0 && item.selector.length <= 4096
}

export function DesignPreview({ url, owner, source, lease, saved, designing, visible, disconnected, retry, attach, attachLabel }: {
  url: string; owner: string; source: string; lease: string; designing: boolean; visible: boolean; disconnected: boolean
  saved?: DesignEntry
  retry: () => void; attach: (target: DesignElement) => void; attachLabel?: string
}) {
  const { t, currentLanguage } = useI18n()
  const theme = useThemeStore(s => s.theme)
  const externalDocument = isProjectPage(source) || isHtmlDesign(source) || isStandalone(source)
  // Adding an export can cause Vite to reload immediately after a choice.
  // Keep that choice in the panel for this lease only.
  const chosenExport = useRef('')
  const restoreExport = useRef(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const refresh = () => { chosenExport.current = ''; setDocumentId(0); setReadyDocument(0); setReload(n => n + 1) }
    window.addEventListener('janusx:reload-design', refresh)
    return () => window.removeEventListener('janusx:reload-design', refresh)
  }, [])
  const [documentFailed, setDocumentFailed] = useState(false)
  const [initialUrl, setInitialUrl] = useState(() => externalDocument ? url : url + '?' + new URLSearchParams({ theme, lang: currentLanguage }))
  const [exports, setExports] = useState<{ names: string[]; chosen: string }>({ names: [], chosen: '' })
  const frame = useRef<HTMLIFrameElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const viewport = useDesignSessions(state => state.sessions[owner]?.viewport)
  const [scale, setScale] = useState(1)
  const inspector = useRef<MessagePort | null>(null)
  const [documentId, setDocumentId] = useState(0)
  const [readyDocument, setReadyDocument] = useState(0)
  const [selection, setSelection] = useState<DesignElement | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [precise, setPrecise] = useState(false)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const active = visible && designing && !disconnected
  const ready = !!documentId && readyDocument === documentId && !disconnected && !documentFailed
  // New canvases and older records have no pixels until their first visible render.
  useEffect(() => {
    if (!visible || !ready || !saved) return
    const timer = window.setTimeout(() => {
      if (frame.current) void captureCover(frame.current, saved)
    }, 400)
    return () => window.clearTimeout(timer)
  }, [visible, ready, saved, documentId])
  useLayoutEffect(() => {
    const container = surface.current
    if (!container || !viewport) return
    const fit = () => setScale(Math.min(1, container.clientWidth / viewport.width, container.clientHeight / viewport.height))
    const observer = new ResizeObserver(fit)
    observer.observe(container)
    fit()
    return () => observer.disconnect()
  }, [viewport?.width, viewport?.height])
  useEffect(() => {
    if (!isHtmlDesign(source) && !isStandalone(source)) return
    let live = true
    const off = designApi.onChanged(id => {
      if (id !== lease) return
      designApi.location(lease).then(href => {
        if (!live) return
        if (href) setInitialUrl(href)
        setReload(n => n + 1)
      }).catch(() => { if (live) setReload(n => n + 1) })
    })
    return () => { live = false; off() }
  }, [source, lease])
  useEffect(() => {
    if (!visible || !documentId || disconnected) return
    if (externalDocument && !isStandalone(source)) {
      let live = true
      designApi.location(lease).then(href => {
        if (live) { setDocumentFailed(!href); if (href) setReadyDocument(documentId) }
      }).catch(() => { if (live) setDocumentFailed(true) })
      return () => { live = false }
    }
    const target = frame.current?.contentWindow
    const origin = new URL(url).origin
    function receive(event: MessageEvent) {
      if (event.source !== target || event.origin !== origin) return
      if (event.data?.type === 'janusx:design-ready') { setReadyDocument(documentId); return }
      if (event.data?.type !== 'janusx:design-exports') return
      const { names, chosen } = event.data
      if (typeof chosen !== 'string' || !Array.isArray(names) || !names.every(n => typeof n === 'string')) return
      if (restoreExport.current && chosenExport.current && names.includes(chosenExport.current) && chosen !== chosenExport.current) {
        restoreExport.current = false
        target?.postMessage({ type:'janusx:design-export', name:chosenExport.current },origin)
        return
      }
      restoreExport.current = false
      chosenExport.current = chosen
      setExports({ names, chosen })
    }
    let current = true
    if (isStandalone(source)) {
      designApi.location(lease).then(href => { if (current) setDocumentFailed(!href) }).catch(() => { if (current) setDocumentFailed(true) })
    }
    window.addEventListener('message', receive)
    target?.postMessage({ type: 'janusx:design-appearance', theme, lang: currentLanguage }, origin)
    return () => { current = false; window.removeEventListener('message', receive) }
  }, [visible, documentId, url, theme, currentLanguage, disconnected, externalDocument, lease, source])
  useLayoutEffect(() => {
    if (frame.current) frame.current.inert = disconnected || (active && status !== 'ready')
  }, [active, status, disconnected, reload])

  useEffect(() => {
    const element = frame.current
    if (!active || !element) return
    const observer = new ResizeObserver(([entry]) => setSize({
      width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height),
    }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [active, reload])

  useEffect(() => {
    const target = frame.current?.contentWindow
    if (!active || !target || !documentId || readyDocument !== documentId) { setStatus('loading'); setSelection(null); return }
    const { port1, port2 } = new MessageChannel()
    inspector.current = port1
    let live = true
    setStatus('loading')
    setSelection(null)
    const timer = window.setTimeout(() => { if (live) setStatus('error') }, 5000)
    port1.onmessage = event => {
      if (!live || event.data?.type === 'anchors' || event.data?.type === 'unavailable') return
      window.clearTimeout(timer)
      if (event.data !== null && !isDesignElement(event.data)) { setStatus('error'); setSelection(null); return }
      const element = event.data as DesignElement | null
      const session = useDesignSessions.getState().sessions[owner]
      if (session?.source !== source) return
      setDesignSession(owner, { selection: element ?? undefined })
      setSelection(element)
      setStatus('ready')
    }
    const connect = () => {
      if (live) target.postMessage({ type: 'janusx:inspect-design', previous: useDesignSessions.getState().sessions[owner]?.selection }, new URL(url).origin, [port2])
    }
    if (externalDocument) designApi.inspect(lease).then(connect).catch(() => { if (live) setStatus('error') })
    else connect()
    return () => {
      live = false
      inspector.current = null
      window.clearTimeout(timer)
      port1.postMessage('stop')
      port1.close()
      port2.close()
    }
  }, [active, url, owner, source, documentId, readyDocument, attempt, externalDocument, lease])

  useEffect(() => {
    if (status === 'ready') inspector.current?.postMessage(precise ? 'precise' : 'control')
  }, [precise, status])

  return <>
    {exports.names.length > 1 && <label className={styles.exportChoice}>{t('common:design.exportChoice')}
      <select disabled={disconnected} value={exports.chosen} onChange={e => {
        chosenExport.current = e.target.value
        frame.current?.contentWindow?.postMessage({ type:'janusx:design-export', name:e.target.value },new URL(url).origin)
      }}>
        {exports.names.map(name => <option key={name}>{name}</option>)}
      </select></label>}
    <div className={styles.stage} data-designing={designing || !!viewport || undefined}>
      {viewport && <div className={styles.artboardCaption}>
        <small>{viewport.width} × {viewport.height} · {Math.round(scale * 100)}%</small>
        <Button variant="plain" className={styles.precisePick} type="button" onClick={() => setDesignSession(owner, { viewport: undefined })}>
          {t('common:design.fitPanel')}
        </Button>
      </div>}
      {documentFailed && <div data-preview-error="" role="alert" className={styles.status}>{t('common:design.pageUnavailable')}
        <button onClick={retry}>{t('common:design.retry')}</button></div>}
      <div className={styles.surface} ref={surface}>
        <iframe key={reload} name={'janusx-design-' + lease} ref={frame} data-design-owner={owner} data-design-lease={lease} title={t('common:design.preview')}
          data-ready={ready}
          data-inspecting={active && status === 'ready'}
          style={viewport ? { width: viewport.width, height: viewport.height, transform: 'translate(-50%, -50%) scale(' + scale + ')' } : undefined}
          src={initialUrl} sandbox="allow-scripts allow-same-origin allow-forms"
          onLoad={() => { restoreExport.current = true; setStatus('loading'); setSelection(null); setDocumentId(id => id + 1) }} />
        {active && status === 'ready' && frame.current && inspector.current && <DesignComments
          owner={owner} source={source} lease={lease} selection={selection} port={inspector.current} frame={frame.current} />}
      </div>
    </div>
    {designing && <div className={styles.inspectBar}>
      <button className={styles.precisePick} type="button" aria-pressed={precise} disabled={disconnected || status !== 'ready'}
        aria-label={t('common:design.precisePick')} title={t('common:design.preciseHint')} onClick={() => setPrecise(value => !value)}>
        {precise ? <ScanSearch aria-hidden="true" /> : <Scan aria-hidden="true" />}<span>{t('common:design.precisePick')}</span>
      </button>
      <span className={styles.inspectTarget} role="status" title={selection?.selector}>
        {status === 'error' ? t('common:design.inspectError') : selection
          ? <><code>{selection.tag}</code> {selection.label || selection.selector}</>
          : precise ? t('common:design.preciseHint') : t('common:design.inspectHint')}
      </span>
      {!viewport && size.width > 0 && <small className={styles.dimensions}>{size.width} × {size.height}</small>}
      {active && status === 'ready' && inspector.current && <CommentList owner={owner} source={source} port={inspector.current} />}
      {status === 'error'
        ? <button className={styles.secondary} onClick={() => setAttempt(n => n + 1)}>{t('common:design.retry')}</button>
        : attachLabel && <button className={styles.secondary} disabled={!selection || status !== 'ready'}
          onClick={() => { if (selection) attach(selection) }}>{attachLabel}<ArrowUpRight /></button>}
    </div>}
  </>
}
