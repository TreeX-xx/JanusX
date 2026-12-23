import { Button } from '@janusx/ui'
import { Expand, Minus, Plus, Workflow } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import styles from './InlinePreview.module.css'

// The transcript follows its own scroll container. Only the modal captures wheel and drag.
export function DiagramView({ src, onOpen, onError, children }: {
  src: string
  onOpen?: (trigger: HTMLButtonElement) => void
  onError?: () => void
  children: ReactNode
}) {
  const { t } = useTranslation('terminal')
  const viewport = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const anchor = useRef<{ x: number; y: number; u: number; v: number } | null>(null)
  const [fit, setFit] = useState(100)
  const [width, setWidth] = useState(0)
  const [zoom, setZoom] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [tall, setTall] = useState(false)
  const inline = !!onOpen
  const scale = zoom ?? fit

  useLayoutEffect(() => {
    const box = viewport.current!, img = image.current!
    const measure = () => {
      if (!img.naturalWidth || !img.naturalHeight || !box.clientWidth) return
      const ratio = Math.min(box.clientWidth / img.naturalWidth, inline ? 1 : box.clientHeight / img.naturalHeight)
      setWidth(img.naturalWidth)
      setFit(Math.min(inline ? 100 : 200, ratio * 100))
      setTall(inline && img.clientHeight > 520)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(img)
    img.addEventListener('load', measure)
    measure()
    return () => { observer.disconnect(); img.removeEventListener('load', measure) }
  }, [inline, src])

  useLayoutEffect(() => {
    const box = viewport.current!, img = image.current!
    const move = (delta: number, x: number, y: number) => {
      const rect = img.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const next = Math.min(400, Math.max(Math.min(fit, 25), Math.round(scale * (delta < 0 ? 1.15 : 1 / 1.15) * 10) / 10))
      if (next === scale) return
      anchor.current = { x, y, u: (x - rect.left) / rect.width, v: (y - rect.top) / rect.height }
      setZoom(next)
    }
    if (inline) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (event.deltaY) move(event.deltaY, event.clientX, event.clientY)
    }
    const point = anchor.current
    if (point) {
      const rect = img.getBoundingClientRect()
      box.scrollBy(rect.left + rect.width * point.u - point.x, rect.top + rect.height * point.v - point.y)
      anchor.current = null
    }
    box.addEventListener('wheel', wheel, { passive: false })
    return () => box.removeEventListener('wheel', wheel)
  }, [inline, scale, fit])

  const min = Math.min(25, fit)
  const reset = t(inline ? 'inline.reset' : 'conversation.images.fitWindow')
  const img = <img ref={image} alt="Mermaid" src={src} draggable={false} onError={onError}
    style={{ width: width ? width * scale / 100 : 'auto', maxWidth: zoom == null ? '100%' : 'none' }} />
  return <>
    <div className={styles.diagramBar}>
      <span><Workflow size={14} aria-hidden />Mermaid</span>
      <div className={styles.zoom}>
        <Button variant="plain" aria-label={t('inline.smaller')} disabled={scale <= min}
          onClick={() => setZoom(Math.max(min, scale - 25))}><Minus size={14} /></Button>
        <Button variant="plain" aria-label={reset} title={reset} onClick={() => setZoom(null)}>
          {zoom == null ? t('inline.fit') : Math.round(scale) + '%'}
        </Button>
        <Button variant="plain" aria-label={t('inline.larger')} disabled={scale >= 400}
          onClick={() => setZoom(Math.min(400, scale + 25))}><Plus size={14} /></Button>
      </div>
      {onOpen ? <Button variant="plain" aria-label={t('inline.openDiagram')} title={t('inline.openDiagram')}
        onClick={e => onOpen(e.currentTarget)}><Expand size={15} /></Button>
        : <Button variant="plain" onClick={() => setZoom(100)}>{t('conversation.images.actualSize')}</Button>}
      {children}
    </div>
    <div ref={viewport} className={inline ? styles.diagram : styles.pan} data-folded={tall && !expanded}
      onPointerDown={e => {
        if (inline || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX + e.currentTarget.scrollLeft, y: e.clientY + e.currentTarget.scrollTop }
      }}
      onPointerMove={e => {
        if (drag.current) e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY)
      }}
      onLostPointerCapture={() => { drag.current = null }}>
      {onOpen ? <Button variant="plain" className={styles.openImage} aria-label={t('inline.openImage')}
        onClick={event => onOpen(event.currentTarget)}>{img}</Button> : img}
    </div>
    {tall && <Button variant="plain" className={styles.fold} aria-expanded={expanded}
      onClick={() => {
        if (expanded) viewport.current?.previousElementSibling?.scrollIntoView({ block: 'nearest' })
        setExpanded(!expanded)
      }}>{t(expanded ? 'inline.collapseDiagram' : 'inline.expandDiagram')}</Button>}
  </>
}
