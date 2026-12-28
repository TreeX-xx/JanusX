import { Button, Textarea } from '@janusx/ui'
import { MessageSquare, Pin, Trash2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { editElement, elementEditMode, setDesignSession, useDesignSessions, useI18n, usePanel, type DesignElement } from './client'
import { designLabel } from '../../../src/shared/design/targets'
import styles from './DesignPanel.module.css'

interface Anchor { x: number; y: number; bottom: number }
interface Layout { selected: Anchor | null; pins: (Anchor | null)[] }
function isAnchor(value: Anchor | null) {
  return value === null || (value && [value.x, value.y, value.bottom].every(n => Number.isFinite(n) && n >= 0 && n <= 1))
}
function same(a: DesignElement, b: DesignElement) {
  return a.tag === b.tag && a.selector === b.selector && a.label === b.label
}

export function CommentList({ owner, source, port }: { owner: string; source: string; port: MessagePort }) {
  const { t } = useI18n()
  const all = useDesignSessions(s => s.sessions[owner]?.comments)
  const [open, setOpen] = useState(false)
  const [missing, setMissing] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const receive = ({ data }: MessageEvent) => {
      if (data?.type === 'unavailable') setMissing(true)
      else if (!data?.type) setOpen(false)
    }
    port.addEventListener('message', receive)
    return () => port.removeEventListener('message', receive)
  }, [port, open])
  if (!all?.length) return null
  const notes = all.filter(note => note.source === source)
  return <div className={styles.commentMenu} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); button.current?.focus() }
  }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <Button variant="plain" ref={button} aria-expanded={open} aria-label={t('common:design.comments')}
      title={t('common:design.comments')} onClick={() => { setMissing(false); setOpen(!open) }}>
      <MessageSquare />{all.length}
    </Button>
    {open && <section aria-label={t('common:design.comments')}>
      <strong>{t('common:design.comments')}</strong>
      {all.map((note, index) => <div key={index}>
        <Button variant="plain" disabled={note.source !== source} title={note.target.selector}
          onClick={() => port.postMessage({ type: 'reveal', index: notes.indexOf(note) })}>
          <small>{note.source === source ? notes.indexOf(note) + 1 : designLabel(note.source)} · {note.target.label || note.target.tag}</small>
          {note.text}
        </Button>
        <Button variant="plain" aria-label={t('common:design.removeComment')} title={t('common:design.removeComment')}
          onClick={() => { setDesignSession(owner, { comments: all.filter(item => item !== note) }); setMissing(false); setOpen(false) }}>
          <Trash2 />
        </Button>
      </div>)}
      {missing && <small role="alert">{t('common:design.unavailableComment')}</small>}
    </section>}
  </div>
}

// Coordinates are fractions of the preview's viewport. Only DOM targets cross
// into the preview. Comments and pending prompts stay in the panel.
export function DesignComments({ owner, source, lease, selection, port, frame, managed, openRequest }: {
  managed?:(element:DesignElement)=>void; openRequest:number
  owner: string; source: string; lease: string; selection: DesignElement | null
  port: MessagePort; frame: HTMLIFrameElement
}) {
  const { t } = useI18n()
  const editable = usePanel(s => !!s.context?.canEditElement)
  const all = useDesignSessions(s => s.sessions[owner]?.comments)
  const notes = useMemo(() => all?.filter(note => note.source === source) ?? [], [all, source])
  const [layout, setLayout] = useState<Layout>({ selected: null, pins: [] })
  const [expanded, setExpanded] = useState(editable&&!managed)
  const [bounds, setBounds] = useState({ left: 0, top: 0, width: 0, height: 0 })
  const saved = selection && notes.find(note => same(note.target, selection))
  useEffect(() => {
    const receive = ({ data }: MessageEvent) => {
      if (data?.type === 'anchors' && isAnchor(data.selected) && Array.isArray(data.pins)
        && data.pins.length === notes.length && data.pins.every(isAnchor)) {
        setLayout({ selected: data.selected, pins: data.pins })
      }
    }
    port.addEventListener('message', receive)
    port.postMessage({ type: 'watch', targets: notes.map(note => note.target) })
    return () => port.removeEventListener('message', receive)
  }, [port, notes])
  useLayoutEffect(() => {
    const surface = frame.parentElement!
    const measure = () => {
      const rect = frame.getBoundingClientRect()
      const parent = surface.getBoundingClientRect()
      setBounds({ left: rect.left - parent.left, top: rect.top - parent.top, width: rect.width, height: rect.height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(surface)
    observer.observe(frame)
    const style = new MutationObserver(measure)
    style.observe(frame, { attributes: true, attributeFilter: ['style'] })
    measure()
    return () => { observer.disconnect(); style.disconnect() }
  }, [frame])
  useEffect(() => {
    if (selection) setExpanded(!managed && (!!saved || editable))
  }, [selection, editable, managed])
  const previousRequest = useRef(openRequest)
  useEffect(()=>{
    if (previousRequest.current!==openRequest) setExpanded(true)
    previousRequest.current=openRequest
  },[openRequest])

  function save(text: string) {
    if (!selection) return
    const comments = (all ?? []).filter(note => note !== saved)
    if (text) comments.splice(saved ? all!.indexOf(saved) : comments.length, 0, { source, target: selection, text })
    setDesignSession(owner, { comments })
    setExpanded(false)
  }
  const x = (point: Anchor) => bounds.left + point.x * bounds.width
  const y = (point: Anchor) => bounds.top + point.y * bounds.height
  const pinPosition = (point: Anchor) => ({
    left: `clamp(14px, ${x(point)}px, 100% - 14px)`, top: `clamp(14px, ${y(point)}px, 100% - 14px)`,
  })
  const point = layout.selected
  return <>
    {notes.map((note, index) => {
      const pin = layout.pins[index]
      if (!pin || (note === saved && expanded && !managed)) return null
      return <Button variant="plain" key={index} className={styles.commentPin}
        style={pinPosition(pin)} aria-label={t('common:design.openComment', { number: index + 1 })}
        title={note.text} onClick={() => {
          if (managed) managed(note.target)
          else if (note === saved) setExpanded(true)
          else port.postMessage({ type: 'reveal', index })
        }}>{index + 1}</Button>
    })}
    {selection && point && !managed && !saved && !expanded && <Button variant="plain" className={styles.commentPin}
      aria-label={t('common:design.comment')} title={t('common:design.comment')}
      style={pinPosition(point)} onClick={() => setExpanded(true)}><MessageSquare /></Button>}
    {!managed && selection && point && expanded && <CommentEditor key={JSON.stringify(selection)} target={selection} lease={lease}
      editable={editable} text={saved?.text ?? ''} full={!saved && (all?.length ?? 0) >= 20}
      left={x(point)} top={y(point)} bottom={bounds.top + point.bottom * bounds.height}
      close={() => setExpanded(false)} save={save} />}
  </>
}

function CommentEditor({ lease, target, text, full, editable, left, top, bottom, save, close }: {
  lease: string; target: DesignElement; text: string; full: boolean; editable: boolean
  left: number; top: number; bottom: number; save: (text: string) => void; close: () => void
}) {
  const { t } = useI18n()
  const box = useRef<HTMLFormElement>(null)
  const [mode, setMode] = useState<'draft' | 'send'>()
  const [request, setRequest] = useState(text)
  const [status, setStatus] = useState<'idle' | 'busy' | 'success' | 'error'>('idle')
  const busy = status === 'busy'
  useLayoutEffect(() => {
    const el = box.current!
    const surface = el.parentElement!
    const place = () => {
      const maxY = surface.clientHeight - el.offsetHeight - 6
      const y = bottom + 10 <= maxY ? bottom + 10 : top - el.offsetHeight - 10
      el.style.top = Math.max(6, Math.min(y >= 6 ? y : maxY, maxY)) + 'px'
      el.style.left = Math.max(6, Math.min(left - el.offsetWidth + 16, surface.clientWidth - el.offsetWidth - 6)) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    observer.observe(surface)
    return () => observer.disconnect()
  }, [left, top, bottom])
  useEffect(() => {
    if (!editable) return
    let live = true
    elementEditMode(lease).then(value => { if (live) setMode(value) }).catch(() => { if (live) setStatus('error') })
    return () => { live = false }
  }, [lease, editable])
  async function submit() {
    if (!mode || !request.trim() || busy) return
    setStatus('busy')
    try {
      await editElement(lease, target, request, mode)
      setRequest(text)
      setStatus('success')
    } catch { setStatus('error') }
  }
  return <form ref={box} className={styles.comment} aria-label={t('common:design.comment')}
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.stopPropagation(); close() }
    }}
    onSubmit={event => { event.preventDefault(); if (request.trim() && !full && !busy) save(request.trim()) }}>
    <header><MessageSquare /><strong title={target.selector}>{target.label || target.tag}</strong>
      {text && <Button variant="plain" disabled={busy} aria-label={t('common:design.removeComment')} title={t('common:design.removeComment')}
        onClick={() => save('')}><Trash2 /></Button>}
      <Button variant="plain" aria-label={t('common:design.closeComment')} onClick={close}><X /></Button>
    </header>
    <Textarea aria-label={t(editable ? 'common:design.editElement' : 'common:design.comment')}
      placeholder={t('common:design.commentHint')} value={request} rows={2} maxLength={2000} disabled={busy}
      onChange={event => { setRequest(event.target.value); setStatus('idle') }} />
    <footer>
      <Button type="submit" variant="plain" disabled={!request.trim() || busy || full}>
        <Pin />{t(text ? 'common:design.updateComment' : 'common:design.pinComment')}
      </Button>
      {editable && <Button variant="plain" className={styles.sendComment} onClick={() => void submit()} disabled={!mode || !request.trim() || busy}>
        {t(mode === 'draft' ? 'common:design.pasteEdit' : 'common:design.sendEdit')}
      </Button>}
    </footer>
    {full && <small>{t('common:design.commentLimit')}</small>}
    {status === 'success' && <small role="status">{t(mode === 'draft' ? 'common:design.editPasted' : 'common:design.editQueued')}</small>}
    {status === 'error' && <small role="alert">{t('common:design.editFailed')}</small>}
  </form>
}
