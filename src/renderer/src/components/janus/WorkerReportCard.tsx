import { ScrollArea } from '@janusx/ui'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight, ClipboardList, Code2, FileText, Maximize2, Minimize2, X } from 'lucide-react'
import { scopedWorkKey, useSuperAgentHighlight, useSuperAgentPresentation, workerReportKey, type ReportTarget } from './SuperAgentPresentation'
import { useSuperAgentUIStore } from '../../stores/superagent-ui'
import { isUserFacingReportSummary, parseWorkerReport, type WorkerReportDocument } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { WorkerReportContent } from './WorkerReportContent'
import { MarkdownContent } from '../chat/ChatContent'
import { useAnimatedOpen } from '../shared/CardFrame'
import styles from './WorkerReportCard.module.css'

interface Props extends ReportTarget { workId?: string; buttonOnly?: boolean | 'icon' | 'action' }

/** Full reports stay in immutable resources / persisted messages; only their compact summary enters the feed. */
export function WorkerReportCard({ title, summary, content, workspaceId, resourceId, workId, buttonOnly }: Props) {
  const { t } = useTranslation('janus'), presentation = useSuperAgentPresentation()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const bodyId = useId()
  const cardReport = useMemo(() => parseWorkerReport(content ?? ''), [content])
  const target = useMemo(() => ({ title, summary, content, workspaceId, resourceId }), [title, summary, content, workspaceId, resourceId])
  const report = useMemo(() => open ? { workId, target } : null, [open, workId, target])
  const highlight = useSuperAgentHighlight(!buttonOnly && workspaceId && workId ? { workIds: [scopedWorkKey(workspaceId, workId)] } : null)
  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  if (buttonOnly) return <>
    <button ref={trigger} type="button" className={buttonOnly === 'icon' ? styles.iconButton : undefined}
      data-report-action={buttonOnly === 'action' || undefined} title={t('superagent.viewReport')} aria-label={t('superagent.viewReport')} aria-haspopup="dialog"
      aria-expanded={open || (!!presentation?.report && presentation.report.trigger === trigger.current)}
      onClick={event => {
        if (workId && presentation) presentation.openReport(workId, target, event.currentTarget)
        else setOpen(true)
      }}>
      {buttonOnly !== true && <ClipboardList size={14} aria-hidden="true" />}
      {buttonOnly !== 'icon' && <span>{t('superagent.viewReport')}</span>}
    </button>
    {open && <WorkerReportReader {...target} workId={workId} standalone onClose={close} />}
  </>
  return <>
    <article className={styles.card} data-worker-report="" {...highlight}>
      <div className={styles.reportCopy}>
        <div className={styles.reportHeading}>
          <h2>{title}</h2>
          {cardReport ? <ReportCardChecks document={cardReport} /> : <small>{t('superagent.report')}</small>}
        </div>
        <p>{cardReport ? isUserFacingReportSummary(cardReport.summary) ? cardReport.summary : t('superagent.reportLegacyCard')
          : content || !isUserFacingReportSummary(summary) ? t('superagent.reportLegacyCard') : summary}</p>
      </div>
      <footer><button ref={trigger} type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(value => !value)}><ChevronRight size={12} aria-hidden="true" />{t(open ? 'superagent.collapseReport' : 'superagent.viewReport')}</button>
        {workspaceId && workId && presentation && <button type="button" onClick={() => presentation.focusWork(workspaceId, workId)}>{t('superagent.expandWorker')}</button>}
      </footer>
    </article>
    <WorkerReportDisclosure id={bodyId} report={report} onClose={close} />
  </>
}

/** Retain the current document through exit and reversals; closed reports do not fetch. */
function WorkerReportDisclosure({ id, report, onClose }: { id?: string; report: { target: ReportTarget; workId?: string } | null; onClose(): void }) {
  const motion = useAnimatedOpen(!!report, 220)
  const [displayed, setDisplayed] = useState(report)
  if (report && report !== displayed) setDisplayed(report)
  const visible = !!report && motion.visible
  return <div id={id} className={styles.reveal} data-report-reveal="" data-open={visible} aria-hidden={!report} {...(!report ? { inert: '' } : {})}>
    <div className={styles.revealClip}>{motion.rendered && displayed && <WorkerReportReader
      key={workerReportKey(displayed.workId ?? '', displayed.target)} {...displayed.target} workId={displayed.workId} visible={visible} onClose={onClose} />}</div>
  </div>
}

/** Messages expand inline. Actions elsewhere go straight to the same reader without navigating. */
export function WorkerReportReader({ title, content, workspaceId, resourceId, workId, visible = true, standalone = false, onClose }: ReportTarget & { workId?: string; visible?: boolean; standalone?: boolean; onClose(): void }) {
  const { t } = useTranslation('janus')
  const [enlarged, setEnlarged] = useState(standalone)
  const [body, setBody] = useState(content ?? ''), [error, setError] = useState('')
  const [loading, setLoading] = useState(content === undefined && !!workspaceId && !!resourceId), [original, setOriginal] = useState(false)
  const [retry, setRetry] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null), reader = useRef<HTMLElement>(null), heading = useId()
  const viewport = useRef<HTMLDivElement>(null), positions = useRef({ result: 0, source: 0 })
  const structured = useMemo(() => parseWorkerReport(body), [body])
  useEffect(() => {
    if (!visible) return
    let cancelled = false
    const markRead = () => { if (workspaceId && workId && resourceId) useSuperAgentUIStore.getState().markWorkerReportRead(workspaceId, workId, resourceId) }
    setBody(content ?? ''); setError(''); setLoading(false)
    if (content === undefined && workspaceId && resourceId) {
      setLoading(true)
      void window.electron.superAgent!.readResource(workspaceId, resourceId)
        .then(result => { if (!cancelled) { setBody(result.text); markRead() } })
        .catch(value => { if (!cancelled) setError(String(value)) })
        .finally(() => { if (!cancelled) setLoading(false) })
    } else if (content !== undefined) markRead()
    return () => { cancelled = true }
  }, [content, workspaceId, resourceId, workId, retry, visible])
  useLayoutEffect(() => {
    if (!visible) { dialog.current?.close(); return }
    if (enlarged) dialog.current?.showModal()
    else if (reader.current) {
      // Reveal the heading inside its transcript, without scrolling the whole tool pane.
      for (let parent = reader.current.parentElement; parent; parent = parent.parentElement) {
        if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)) {
          parent.scrollTop += reader.current.getBoundingClientRect().top - parent.getBoundingClientRect().top - 12
          break
        }
      }
      reader.current.focus({ preventScroll: true })
    }
  }, [enlarged, visible])
  const mode = original ? 'source' : 'result'
  useLayoutEffect(() => {
    if (viewport.current && visible && !loading) viewport.current.scrollTop = positions.current[mode]
  }, [mode, enlarged, loading, visible])
  const toggleLabel = t(original ? 'superagent.reportBack' : 'superagent.reportOriginal')
  const resizeLabel = t(enlarged ? 'superagent.shrinkReport' : 'superagent.enlargeReport')
  const status = structured && t(structured.kind === 'ready' ? 'superagent.reportReady' : structured.kind === 'question' ? 'superagent.reportQuestion' : 'superagent.reportFailure')
  const contents = <>
    <header>
      <div>
        <small>{t('superagent.report')}{status && <span data-kind={structured?.kind}> · {status}</span>}</small>
        <h2 id={heading} title={title}>{title}</h2>
      </div>
      <div className={styles.readerActions}>
        {!loading && !error && <button type="button" className={styles.toggle} aria-label={toggleLabel} title={toggleLabel}
          aria-pressed={original} onClick={() => setOriginal(value => !value)}>
          {original ? <FileText size={14} /> : <Code2 size={14} />}<span>{toggleLabel}</span>
        </button>}
        {!standalone && <button type="button" aria-label={resizeLabel} title={resizeLabel} onClick={() => setEnlarged(value => !value)}>
          {enlarged ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>}
        <button type="button" aria-label={t('superagent.closeReport')} title={t('superagent.closeReport')} onClick={onClose}><X size={16} /></button>
      </div>
    </header>
    <ScrollArea ref={viewport} className={styles.body} data-worker-report-body="" tabIndex={0}
      onScroll={event => { positions.current[mode] = event.currentTarget.scrollTop }}>
      {loading ? <p role="status">{t('superagent.loadingContent')}</p> : error ? <>
        <p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>{t('superagent.retryContent')}</button>
      </> : <>
        <div hidden={original}>{structured ? <WorkerReportContent document={structured} />
          : <><MarkdownContent content={body} variant="conversation" /><p className={styles.caption}>{t('superagent.reportLegacy')}</p></>}</div>
        {original && <pre className={styles.original}>{body}</pre>}
      </>}
    </ScrollArea>
  </>
  const dismiss = () => standalone ? onClose() : setEnlarged(false)
  return enlarged ? createPortal(<dialog ref={dialog} className={styles.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); dismiss() }}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss()
      }}>{contents}</dialog>, document.body)
    : <section ref={reader} className={styles.drawer} role="region" aria-label={t('superagent.reportDetails')} tabIndex={-1} data-worker-report-drawer="" data-worker-report-inline=""
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>{contents}</section>
}

/** Keep the reader mounted across live card updates, including removal of an unread notification. */
export function WorkerReportDialog() {
  const presentation = useSuperAgentPresentation()
  const report = presentation?.report
  return report && presentation ? <WorkerReportReader key={workerReportKey(report.workId, report.target)}
    {...report.target} workId={report.workId} standalone onClose={presentation.closeReport} /> : null
}

function ReportCardChecks({ document }: { document: WorkerReportDocument }) {
  const { t } = useTranslation('janus')
  const failed = document.report.checks.filter(check => check.status === 'failed').length
  const notRun = document.report.checks.filter(check => check.status === 'not_run').length
  const passed = document.report.checks.filter(check => check.status === 'passed').length
  return <div className={styles.cardChecks}>
    <span>{t(document.kind === 'question' ? 'superagent.reportQuestion' : document.kind === 'failure' ? 'superagent.reportFailure' : 'superagent.reportReady')}</span>
    {failed > 0 && <span data-status="failed">{t('superagent.reportFailedCount', { count: failed })}</span>}
    {passed > 0 && <span>{t('superagent.reportPassedCount', { count: passed })}</span>}
    {notRun > 0 && <span>{t('superagent.reportNotRunCount', { count: notRun })}</span>}
  </div>
}

/** Backward-compatible rendering for already persisted report messages; no model text classification. */
export function WorkerReportMessage({ content, reportId, workspaceId }: { content: string; reportId?: string; workspaceId?: string }) {
  const presentation = useSuperAgentPresentation()
  const boundary = content.indexOf('\n\n')
  const heading = boundary < 0 ? content.split('\n')[0] : content.slice(0, boundary)
  const title = heading.includes(' · ') ? heading.slice(heading.indexOf(' · ') + 3) : heading
  const body = boundary < 0 ? content : content.slice(boundary + 2)
  const source = reportId ? presentation?.reportSource(reportId, workspaceId) : undefined
  return <WorkerReportCard title={title} summary={parseWorkerReport(body)?.summary ?? body.split(/\n\s*\n/)[0].slice(0, 240)} content={body} {...source} />
}
