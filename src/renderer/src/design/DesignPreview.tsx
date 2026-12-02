import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Scan } from 'lucide-react'
import { useThemeStore } from '@/stores/theme'
import { useI18n } from '@/i18n/useI18n'
import { setDesignSession, useDesignSessions, type DesignElement } from './session-state'
import styles from './DesignPanel.module.css'

function isDesignElement(value: unknown): value is DesignElement {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<DesignElement>
  return typeof item.tag === 'string' && /^[a-z][\w-]{0,63}$/i.test(item.tag)
    && typeof item.label === 'string' && item.label.length <= 80
    && typeof item.selector === 'string' && item.selector.length > 0 && item.selector.length <= 4096
}

export function DesignPreview({ url, owner, source, lease, title, designing, visible, disconnected, attach, attachLabel }: {
  url: string; owner: string; source: string; lease: string; title: string; designing: boolean; visible: boolean; disconnected: boolean
  attach: (target: DesignElement) => void; attachLabel: string
}) {
  const { t, currentLanguage } = useI18n()
  const theme = useThemeStore(s => s.theme)
  const [initialUrl] = useState(() => url + '?' + new URLSearchParams({ theme, lang: currentLanguage }))
  const [exports, setExports] = useState<{ names: string[]; chosen: string }>({ names: [], chosen: '' })
  const frame = useRef<HTMLIFrameElement>(null)
  const [documentId, setDocumentId] = useState(0)
  const [readyDocument, setReadyDocument] = useState(0)
  const [selection, setSelection] = useState<DesignElement | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const active = visible && designing && !disconnected
  useEffect(() => {
    if (!visible || !documentId || disconnected) return
    const target = frame.current?.contentWindow
    const origin = new URL(url).origin
    function receive(event: MessageEvent) {
      if (event.source !== target || event.origin !== origin || event.data?.type !== 'janusx:design-exports') return
      const { names, chosen } = event.data
      if (typeof chosen !== 'string' || !Array.isArray(names) || !names.every(n => typeof n === 'string')) return
      setExports({ names, chosen })
      setReadyDocument(documentId)
    }
    window.addEventListener('message', receive)
    target?.postMessage({ type: 'janusx:design-appearance', theme, lang: currentLanguage }, origin)
    return () => window.removeEventListener('message', receive)
  }, [visible, documentId, url, theme, currentLanguage, disconnected])
  useLayoutEffect(() => {
    if (frame.current) frame.current.inert = disconnected || (active && status !== 'ready')
  }, [active, status, disconnected])

  useEffect(() => {
    const element = frame.current
    if (!active || !element) return
    const observer = new ResizeObserver(([entry]) => setSize({
      width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height),
    }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [active])

  useEffect(() => {
    const target = frame.current?.contentWindow
    if (!active || !target || !documentId || readyDocument !== documentId) { setStatus('loading'); setSelection(null); return }
    const { port1, port2 } = new MessageChannel()
    let live = true
    setStatus('loading')
    setSelection(null)
    const timer = window.setTimeout(() => { if (live) setStatus('error') }, 5000)
    port1.onmessage = event => {
      if (!live) return
      window.clearTimeout(timer)
      if (event.data !== null && !isDesignElement(event.data)) { setStatus('error'); setSelection(null); return }
      const element = event.data as DesignElement | null
      const session = useDesignSessions.getState().sessions[owner]
      if (session?.source !== source) return
      setDesignSession(owner, { selection: element ?? undefined })
      setSelection(element)
      setStatus('ready')
    }
    target.postMessage({ type: 'janusx:inspect-design', previous: useDesignSessions.getState().sessions[owner]?.selection }, new URL(url).origin, [port2])
    return () => {
      live = false
      window.clearTimeout(timer)
      port1.postMessage('stop')
      port1.close()
    }
  }, [active, url, owner, source, documentId, readyDocument, attempt])

  return <>
    {exports.names.length > 1 && <label className={styles.exportChoice}>{t('common:design.exportChoice')}
      <select disabled={disconnected} value={exports.chosen} onChange={e => frame.current?.contentWindow?.postMessage(
        { type: 'janusx:design-export', name: e.target.value }, new URL(url).origin)}>
        {exports.names.map(name => <option key={name}>{name}</option>)}
      </select></label>}
    <div className={styles.stage} data-designing={designing || undefined}>
      {designing && <div className={styles.artboardCaption}>
        <span>{title}</span>{size.width > 0 && <small>{size.width} × {size.height}</small>}
      </div>}
      <iframe ref={frame} data-design-owner={owner} data-design-lease={lease} title={t('common:design.preview')}
        src={initialUrl} sandbox="allow-scripts allow-same-origin allow-forms"
        onLoad={() => { setStatus('loading'); setSelection(null); setDocumentId(id => id + 1) }} />
    </div>
    {designing && <div className={styles.inspectBar}>
      <Scan aria-hidden="true" />
      <span className={styles.inspectTarget} role="status" title={selection?.selector}>
        {status === 'error' ? t('common:design.inspectError') : selection
          ? <><code>{selection.tag}</code> {selection.label || selection.selector}</>
          : t('common:design.inspectHint')}
      </span>
      {status === 'error'
        ? <button className={styles.secondary} onClick={() => setAttempt(n => n + 1)}>{t('common:design.retry')}</button>
        : <button className={styles.secondary} disabled={!selection || status !== 'ready'}
          onClick={() => { if (selection) attach(selection) }}>{attachLabel}<ArrowUpRight /></button>}
    </div>}
  </>
}
