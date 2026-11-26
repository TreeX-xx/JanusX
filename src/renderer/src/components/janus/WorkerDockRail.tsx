import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ClipboardList, Network } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SuperAgentWorkerSnapshot } from '../../../../shared/superagent-worker'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import type { ReportTarget } from './SuperAgentPresentation'
import { WorkerElapsed } from './WorkerMetadata'
import rail from '../right-tools/RightDock.module.css'
import styles from './WorkerDockRail.module.css'

export interface WorkerDockEntry {
  id: string; title: string; status: string; running: boolean; attention: boolean; decision: boolean; unread: boolean
  worker?: SuperAgentWorkerSnapshot; branch?: string; report?: ReportTarget
}

export function WorkerDockRail({ entries, expanded, visualActive, label, emptyMessage, onToggle, reveal, openReport }: {
  entries: WorkerDockEntry[]; expanded: boolean; visualActive: boolean; label: string; emptyMessage: string; onToggle(): void
  reveal(entry: WorkerDockEntry): void; openReport(entry: WorkerDockEntry, trigger: HTMLElement): void
}) {
  const { t } = useTranslation('janus')
  const descriptionId = useId()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null), popup = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const returningFocus = useRef(false)
  const origin = useRef<HTMLElement | null>(null)
  const decisionReturn = useRef<{ id: string; element: HTMLElement } | null>(null)
  const rememberOrigin = (element: EventTarget | null) => {
    if (element instanceof HTMLElement && element !== anchor.current && !popup.current?.contains(element)
      && !element.closest('[data-presentation="decisions"]')) origin.current = element
  }
  const attention = entries.filter(row => row.attention).length
  const running = entries.filter(row => row.running).length
  const summary = entries.length ? t('superagent.monitorSummary', { running, attention }) : emptyMessage
  const hide = () => { clearTimeout(timer.current); setOpen(false) }
  const show = () => { clearTimeout(timer.current); setOpen(true) }
  const leave = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (!anchor.current?.matches(':hover, :focus') && !popup.current?.matches(':hover, :focus-within')) setOpen(false)
    }, 150)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    const target = decisionReturn.current
    if (!target || entries.some(row => row.id === target.id && row.decision)) return
    decisionReturn.current = null
    const active = document.activeElement
    if (active !== document.body && active?.closest<HTMLElement>('[data-presentation="decisions"]')?.dataset.workId !== target.id) return
    const element = target.element.isConnected && target.element.checkVisibility() && !target.element.closest('[inert]') ? target.element : anchor.current
    returningFocus.current = true
    element?.focus({ preventScroll: true })
    returningFocus.current = false
  }, [entries])
  useBrowserOcclusion(open)
  useLayoutEffect(() => {
    const panel = popup.current, button = anchor.current
    if (!open || !panel || !button) return
    // The top layer escapes the rail's scroll clip while preserving Tab order.
    panel.popover = 'manual'
    panel.showPopover()
    const position = () => {
      const rect = button.getBoundingClientRect()
      panel.style.left = Math.max(8, rect.left - panel.offsetWidth - 8) + 'px'
      panel.style.top = Math.max(8, Math.min(rect.top, innerHeight - panel.offsetHeight - 8)) + 'px'
    }
    position()
    const resize = new ResizeObserver(position)
    resize.observe(panel)
    const outside = (event: Event) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !button.contains(event.target)) hide()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (panel.contains(document.activeElement)) {
        returningFocus.current = true
        button.focus({ preventScroll: true })
        returningFocus.current = false
      }
      if (document.activeElement === button) { event.preventDefault(); event.stopPropagation() }
      hide()
    }
    document.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', outside, true)
    window.addEventListener('resize', position)
    window.addEventListener('blur', hide)
    return () => {
      resize.disconnect()
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', outside, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('blur', hide)
    }
  }, [open])

  return <>
    <button ref={anchor} type="button" className={rail.railButton} id="right-tool-rail-workers" data-rail-tool="workers" data-visual-active={visualActive}
      aria-label={label} aria-describedby={descriptionId} aria-expanded={expanded} aria-controls="right-tool-panel-workers" aria-pressed={expanded}
      onPointerEnter={event => { if (event.pointerType !== 'touch') { clearTimeout(timer.current); timer.current = setTimeout(show, 160) } }}
      onPointerLeave={leave} onFocus={event => { if (!returningFocus.current) { rememberOrigin(event.relatedTarget); show() } }} onBlur={leave}
      onKeyDown={event => { if (event.key === 'ArrowLeft') hide() }}
      onClick={() => { hide(); onToggle() }}>
      <Network size={16} strokeWidth={1.6} aria-hidden="true" />
      {attention > 0 ? <span aria-hidden="true" className={rail.railBadge}>{attention > 99 ? '99+' : attention}</span>
        : running > 0 && <span aria-hidden="true" className={styles.running} />}
    </button>
    <span hidden id={descriptionId}>{summary}</span>
    {open && <section ref={popup} role="region" aria-label={t('superagent.workerPreview')} className={styles.peek}
      onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={leave} onFocus={event => { rememberOrigin(event.relatedTarget); clearTimeout(timer.current) }} onBlur={leave}>
      <header><strong>{t('superagent.workers')}</strong><span>{summary}</span></header>
      {[...entries].sort((a, b) => Number(b.attention) - Number(a.attention)).map(row =>
        <div className={styles.row} key={row.id} data-rail-work-id={row.id} data-unread={row.unread}>
          <button type="button" className={styles.task} onClick={() => {
            decisionReturn.current = row.decision && anchor.current ? { id: row.id, element: origin.current ?? anchor.current } : null
            hide(); reveal(row)
          }}>
            <strong>{row.title}</strong>
            <span>{row.status}<WorkerElapsed worker={row.worker} /></span>
            {row.branch && <small>{row.branch}</small>}
          </button>
          {row.report && <button className={styles.report} type="button" aria-label={t('superagent.viewReport')}
            title={row.unread ? t('superagent.unreadReport') : t('superagent.viewReport')}
            onClick={() => { hide(); openReport(row, anchor.current!) }}>
            <ClipboardList size={14} aria-hidden="true" />{row.unread && <i aria-label={t('superagent.unreadReport')} />}
          </button>}
        </div>)}
    </section>}
  </>
}
