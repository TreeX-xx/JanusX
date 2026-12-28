import { useCanvasNotes, partLabel } from './studio/CanvasNotes'
import { CanvasActions } from './studio/CanvasActions'
import type { Canvas } from './studio/useCanvas'
import type { Media } from './studio/media'
import type { Picture } from './studio/ImageLibrary'
import { captureCover, designApi, usePanel } from './client'
import type { DesignEntry } from '../../../src/shared/ipc/design'
import { CommentList, DesignComments } from './DesignComments'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Scan, ScanSearch, MousePointer2, PanelTop, MessageSquare } from 'lucide-react'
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

export function DesignPreview({ url, owner, source, lease, saved, designing, visible, disconnected, retry, attach, attachLabel, canvas,media,placing,placed,quotePage }: {
  canvas:Canvas;media:Media;placing?:Picture;placed:()=>void;quotePage?:()=>void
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
  const notes = useCanvasNotes(owner,source,lease,media,canvas.data?.image)
  const hasTerminal = usePanel(state=>!!state.context?.terminal)
  const noteCount = useDesignSessions(state=>state.sessions[owner]?.comments?.length)
  const viewport = useDesignSessions(state => state.sessions[owner]?.viewport)
  const [scale, setScale] = useState(1)
  const inspector = useRef<MessagePort | null>(null)
  const [documentId, setDocumentId] = useState(0)
  const [readyDocument, setReadyDocument] = useState(0)
  const [selection, setSelection] = useState<DesignElement | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [openRequest, setOpenRequest] = useState(0)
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
    if (!visible || !element) return
    const observer = new ResizeObserver(([entry]) => setSize({
      width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height),
    }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [visible, reload, viewport])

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
    <div className="ds-mat" data-mode={designing?'design':'interaction'}>
      <div className="ds-ruler">
        <span>{viewport?.width??size.width} × {viewport?.height??size.height}</span><span>·</span><span>{viewport?Math.round(scale*100):100}%</span>
        {viewport&&<button className="il-quiet" type="button" onClick={()=>setDesignSession(owner,{viewport:undefined})}>{t('common:design.fitPanel')}</button>}
      </div>
      {documentFailed && <div data-preview-error="" role="alert" className={styles.status}>{t('common:design.pageUnavailable')}
        <button onClick={retry}>{t('common:design.retry')}</button></div>}
      <div className={styles.surface+" ds-area"} ref={surface}>
        <iframe key={reload} name={'janusx-design-' + lease} ref={frame} data-design-owner={owner} data-design-lease={lease} title={t('common:design.preview')}
          data-ready={ready}
          data-inspecting={active && status === 'ready'}
          style={viewport ? { width: viewport.width, height: viewport.height, transform: 'translate(-50%, -50%) scale(' + scale + ')' } : undefined}
          src={initialUrl} sandbox="allow-scripts allow-same-origin allow-forms"
          onLoad={() => { restoreExport.current = true; setStatus('loading'); setSelection(null); setDocumentId(id => id + 1) }} />
        {active && status === 'ready' && frame.current && inspector.current && <DesignComments
          owner={owner} source={source} lease={lease} managed={canvas.data?notes.comment:undefined} openRequest={openRequest} selection={selection} port={inspector.current} frame={frame.current} />}
      </div>
      <div className="ds-edit-band">
        {active&&status==='ready'&&inspector.current&&media.canUse&&<CanvasActions media={media} canvas={canvas} source={source}
          port={inspector.current} frame={frame} selection={selection} placing={placing} placed={placed}
          comment={()=>canvas.data&&selection?notes.comment(selection):setOpenRequest(n=>n+1)} attach={()=>{if(selection)attach(selection);else quotePage?.()}}/>}
        {!designing&&<span className="ds-hint"><MousePointer2/>{currentLanguage==='zh-CN'?'可直接操作页面，切换到「设计」选取元素':'Interact with the page or switch to Design to select elements'}</span>}
      </div>
    </div>
    {designing?<footer className="ds-footer">
      <button className="il-icon" type="button" aria-pressed={precise} disabled={disconnected || status !== 'ready'}
        aria-label={t('common:design.precisePick')} title={t('common:design.preciseHint')} onClick={() => setPrecise(value => !value)}>
        {precise?<ScanSearch/>:<Scan/>}
      </button>
      <span className="ds-current" role="status" title={selection?.selector}>
        {status === 'error' ? t('common:design.inspectError') : selection
          ? <span className="ds-target"><code>{selection.selector==='#jx-photo'?'img':selection.tag}</code><span className="il-cut">{canvas.data?partLabel(selection,currentLanguage==='zh-CN'):selection.label||selection.selector}</span></span>
          : <span className="il-cut">{precise?t('common:design.preciseHint'):t('common:design.inspectHint')}</span>}
      </span>
      {active && status === 'ready' && inspector.current && (canvas.data?notes.buttons:<CommentList owner={owner} source={source} port={inspector.current} />)}
      {active&&!canvas.data&&status==='ready'&&!noteCount&&
        <button className="il-quiet ds-comment-total" aria-label={currentLanguage==='zh-CN'?'添加批注':'Add comment'} disabled={!selection} onClick={()=>setOpenRequest(n=>n+1)}><MessageSquare/>0</button>}
      {status==='error'
        ? <button className="il-button" onClick={()=>setAttempt(n=>n+1)}>{t('common:design.retry')}</button>
        :attachLabel&&<button className="il-solid ds-quote" disabled={!selection||status!=='ready'}
          onClick={()=>{if(selection){if(canvas.data&&hasTerminal)notes.draft(selection);else attach(selection)}}}>{attachLabel}<ArrowUpRight/></button>}
      {canvas.data&&notes.clipboard}
      {canvas.data&&active&&notes.dialog(frame.current?.closest<HTMLElement>('.ds-editor')??null,saved?.name||source,hasTerminal)}
    </footer>:<footer className="ds-footer"><PanelTop/><span className="ds-page-path il-cut" title={source}>{source}</span>
      {quotePage&&!canvas.data&&<button className="il-quiet" title={attachLabel} aria-label={attachLabel} onClick={quotePage}><ArrowUpRight/></button>}
      <button className="il-button" aria-label={currentLanguage==='zh-CN'?'切换到设计模式':'Switch to design mode'} onClick={()=>setDesignSession(owner,{mode:'design'})}><Scan/>{t('common:design.continue')}</button>
    </footer>}
  </>
}
