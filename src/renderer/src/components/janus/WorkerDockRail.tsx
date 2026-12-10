import { ScrollArea } from '@janusx/ui'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronDown, ClipboardList, Network } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SuperAgentWorkerSnapshot } from '../../../../shared/superagent-worker'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { scopedWorkKey, type ReportTarget } from './SuperAgentPresentation'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import { getContextPopoverPosition } from '../context-popover-position'
import { WorkerElapsed } from './WorkerMetadata'
import styles from './WorkerDockRail.module.css'
import layout from './SuperAgentWorkspace.module.css'

export interface WorkerDockEntry {
  id: string; workspaceId: string; workspaceLabel?: string; title: string; status: string; running: boolean; attention: boolean; decision: boolean; unread: boolean
  worker?: SuperAgentWorkerSnapshot; branch?: string; report?: ReportTarget
}

export interface WorkerRailFocus {
  origin: HTMLElement | null
  decision: { id: string; workspaceId: string; element: HTMLElement } | null
}

export function WorkerDockRail({ toolbarHost, focus, entries, expanded, compact, emptyMessage, onToggle, reveal, openReport }: {
  toolbarHost: HTMLDivElement | null; focus: WorkerRailFocus; entries: WorkerDockEntry[]; expanded: boolean; compact: boolean; emptyMessage: string; onToggle(): void
  reveal(entry: WorkerDockEntry): void; openReport(entry: WorkerDockEntry, trigger: HTMLElement): void
}) {
  const { t } = useTranslation('janus')
  const backToChat = expanded && compact
  const ToggleIcon = backToChat ? ArrowLeft : Network
  const label = t(backToChat ? 'superagent.backToChat' : expanded ? 'superagent.hideWorkers' : 'superagent.showWorkers')
  const descriptionId = useId()
  const [previewFrom, setPreviewFrom] = useState<'toolbar' | 'panel' | null>(null)
  const previewButton = useRef<HTMLButtonElement>(null)
  const anchor = useRef<HTMLButtonElement>(null), popup = useRef<HTMLElement>(null)
  const rememberOrigin = (element: EventTarget | null) => {
    if (element instanceof HTMLElement && element !== document.body && element !== previewButton.current && element !== anchor.current && !popup.current?.contains(element)
      && !element.closest('[data-presentation="decisions"]')) focus.origin = element
  }
  const attention = entries.filter(row => row.attention).length
  const running = entries.filter(row => row.running).length
  const summary = entries.length ? t('superagent.monitorSummary', { running, attention }) : emptyMessage
  const hide = () => setPreviewFrom(null)
  const show = (from: 'toolbar' | 'panel') => { rememberOrigin(document.activeElement); setPreviewFrom(from) }
  useLayoutEffect(() => {
    const target = focus.decision
    if (!target || entries.some(row => row.workspaceId === target.workspaceId && row.id === target.id && row.decision)) return
    focus.decision = null
    const active = document.activeElement
    const decision = active?.closest<HTMLElement>('[data-presentation="decisions"]')?.dataset
    if (active !== document.body && (decision?.workspaceId !== target.workspaceId || decision?.workId !== target.id)) return
    const element = target.element.isConnected && target.element.checkVisibility() && !target.element.closest('[inert]') ? target.element : anchor.current
    element?.focus({ preventScroll: true })
  }, [entries, focus, toolbarHost])
  useLayoutEffect(() => {
    if (!toolbarHost || (previewFrom === 'panel' && !expanded)) hide()
  }, [toolbarHost, expanded, previewFrom])
  useBrowserOcclusion(!!toolbarHost && !!previewFrom)
  useLayoutEffect(() => {
    const panel = popup.current, button = previewFrom === 'panel' ? previewButton.current : anchor.current
    if (!previewFrom || !panel || !button) return
    panel.popover = 'manual'
    panel.showPopover()
    const position = () => {
      const { left, top } = getContextPopoverPosition(
        button.getBoundingClientRect(), panel.getBoundingClientRect(), { width: innerWidth, height: innerHeight }, 'end', 'below',
      )
      panel.style.left = left + 'px'
      panel.style.top = top + 'px'
    }
    position()
    const resize = new ResizeObserver(position)
    resize.observe(panel)
    const outside = (event: Event) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !anchor.current?.contains(event.target) && !previewButton.current?.contains(event.target)) hide()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (panel.contains(document.activeElement)) {
        button.focus({ preventScroll: true })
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
  }, [previewFrom, toolbarHost])

  if (!toolbarHost) return null
  const preview = previewFrom && <ScrollArea as="section" ref={popup} role="region" aria-label={t('superagent.workerPreview')} className={styles.peek}>
    <header><strong>{t('superagent.workers')}</strong><span>{summary}</span></header>
    {[...entries].sort((a, b) => Number(b.attention) - Number(a.attention)).map(row =>
      <div className={styles.row} key={scopedWorkKey(row.workspaceId, row.id)} data-rail-work-id={row.id} data-workspace-id={row.workspaceId} data-unread={row.unread}>
        <button type="button" className={styles.task} title={row.workspaceLabel} onClick={() => {
          focus.decision = row.decision && anchor.current ? { id: row.id, workspaceId: row.workspaceId, element: focus.origin ?? anchor.current } : null
          hide(); reveal(row)
        }}>
          <strong>{row.title}{row.workspaceLabel && ' · ' + row.workspaceLabel}</strong>
          <span>{row.status}<WorkerElapsed worker={row.worker} /></span>
          {row.branch && <small>{row.branch}</small>}
        </button>
        {row.report && <button className={styles.report} type="button" aria-label={t('superagent.viewReport')}
          title={row.unread ? t('superagent.unreadReport') : t('superagent.viewReport')}
          onClick={() => { hide(); openReport(row, anchor.current!) }}>
          <ClipboardList size={14} aria-hidden="true" />{row.unread && <i aria-label={t('superagent.unreadReport')} />}
        </button>}
      </div>)}
  </ScrollArea>

  return <>
    {createPortal(<>
      <ThemedTooltip label={label} disabled={!!previewFrom}>
        <button ref={anchor} type="button" className={layout.toolbarButton} id="superagent-workers-toggle"
          aria-label={label} aria-describedby={descriptionId} aria-expanded={expanded} aria-controls="superagent-workers"
          aria-keyshortcuts="ArrowDown" onContextMenu={event => { event.preventDefault(); show('toolbar') }}
          onFocus={event => rememberOrigin(event.relatedTarget)}
          onPointerDown={event => { if (event.button === 2) event.preventDefault() }}
          onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); show('toolbar') } }}
          onClick={() => { hide(); onToggle() }}>
          <ToggleIcon size={16} strokeWidth={1.6} aria-hidden="true" />
          {attention > 0 ? <span aria-hidden="true" className={styles.badge}>{attention > 99 ? '99+' : attention}</span>
            : running > 0 && <span aria-hidden="true" className={styles.running} />}
        </button>
      </ThemedTooltip>
      <span hidden id={descriptionId}>{summary}</span>
      {previewFrom === 'toolbar' && preview}
    </>, toolbarHost)}
    {expanded && <ThemedTooltip label={t('superagent.workerPreview')} disabled={!!previewFrom}>
      <button ref={previewButton} type="button" className={layout.toolbarButton} aria-label={t('superagent.workerPreview')}
        aria-expanded={!!previewFrom} onClick={() => previewFrom ? hide() : show('panel')}><ChevronDown size={13} aria-hidden="true" /></button>
    </ThemedTooltip>}
    {previewFrom === 'panel' && preview}
  </>
}
