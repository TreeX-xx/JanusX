import { reviewUnavailable } from './deliveryStatus'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Code2, LoaderCircle, Play, RotateCcw } from 'lucide-react'
import { Button } from '@janusx/ui'
import { parseWorkerReport, type WorkerReportDocument } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { currentReport, incompleteVerification, type BoardItem } from './workerBoard'
import type { WorkView } from './useSuperAgentWorkFeed'
import { conversationFileChanges } from '../../../../shared/conversation-file-changes'
import { DiffCounts } from '../shared/DiffCounts'
import { currentWorkerTurn } from './WorkerInspection'
import { WorkerReportCard } from './WorkerReportCard'
import styles from './SuperAgentBoard.module.css'

function hasPendingDelivery(detail: WorkView['detail']) {
  return detail.deliveries.some(row => row.status === 'pending') && !detail.deliveries.some(row => row.status === 'unknown')
}

// Old clients persisted the native resume failure before a new session could be created.
function archivedFailure({ detail, worker, schedule }: WorkView) {
  if (worker?.phase !== 'failed' && schedule?.status !== 'failed') return false
  if (schedule?.executionId && schedule.executionId !== detail.work.latestExecutionId) return false
  const diagnostic = (schedule?.diagnostic || worker?.diagnostic)?.replace(/^Error: /, '')
  return detail.executions.some(({ providerSessionId: id, backend }) => id && (backend ?? 'codex') === 'codex'
    && diagnostic === `session ${id} is archived. Run \`codex unarchive ${id}\` to unarchive it first.`)
}

export function useWorkerEvidence(item: BoardItem, details: boolean) {
  const { view, state } = item
  const worker = view?.worker, work = view?.detail.work, schedule = view?.schedule
  const report = view && currentReport(view)
  const eligible = state === 'blocked' && view && !view.workflow && !view.operation && work?.closedAt === null &&
    (!worker || worker.stopConfirmed || (worker.phase === 'idle' && !worker.restored)) &&
    (!worker || !work.latestExecutionId || worker.executionId === work.latestExecutionId) &&
    !['queued', 'paused', 'starting', 'awaiting-approval', 'closed', 'stopped', 'cancelled', 'stopping'].includes(schedule?.status ?? '')
  const interrupted = eligible && (worker?.phase === 'interrupted' || schedule?.status === 'interrupted')
  const settled = eligible && !interrupted && (!worker || ['ready', 'idle'].includes(worker.phase)) &&
    !['failed', 'blocked'].includes(schedule?.status ?? '') && !view.detail.deliveries.some(row => row.status === 'pending' || row.status === 'unknown')
  // Inspect the same report without marking it read or changing recovery eligibility.
  const inspect = details && ['done', 'checking', 'blocked'].includes(state)
  const resource = (settled || interrupted || inspect) && report?.kind !== 'question' && report?.resourceId
  const [saved, setSaved] = useState<{ workspaceId: string; resource: string; doc: WorkerReportDocument }>()
  const workspaceId = work?.workspaceId
  useEffect(() => {
    if (!resource || !workspaceId || !window.electron.superAgent?.readResource) return
    let ignore = false
    void window.electron.superAgent!.readResource(workspaceId, resource).then(({ text }) => {
      const doc = parseWorkerReport(text)
      if (!ignore && doc && doc.kind === report?.kind) setSaved({ workspaceId, resource, doc })
    }).catch(() => { /* The report reader owns retry and error details. */ })
    return () => { ignore = true }
  }, [resource, workspaceId, report?.kind])
  const doc = saved && saved.resource === resource && saved.workspaceId === workspaceId && saved.doc.kind === report?.kind ? saved.doc : undefined
  if (eligible && hasPendingDelivery(view.detail) && archivedFailure(view)) return { kind: 'archived', doc } as const
  if (interrupted) return { kind: 'interrupted', doc } as const
  if (settled && report && (incompleteVerification(doc) ||
    (work.review?.reportId === report.id && work.review.state === 'unverified' && !reviewUnavailable(work.review)))) return { kind: 'verification', doc } as const
  return { kind: undefined, doc } as const
}

type Recovery = NonNullable<ReturnType<typeof useWorkerEvidence>['kind']>

export function RecoveryChanges({ item, doc, viewChanges }: {
  item: BoardItem; doc?: WorkerReportDocument; viewChanges(): Promise<void>
}) {
  const { t } = useTranslation('janus')
  const [error, setError] = useState('')
  const current = currentWorkerTurn(item)
  const changes = current && conversationFileChanges(current.worker.conversation.items).get(current.turnId)
  const file = changes?.files[0]
  const reference = doc?.report.artifacts.find(row => /\.[a-z0-9]{1,12}$/i.test(row.reference) && !row.reference.includes('://'))?.reference
  const path = file?.path ?? reference
  const label = path?.split(/[\\/]/).at(-1) || t('superagent.viewChanges')
  return <>
    <Button variant="plain" type="button" className={styles.recoveryChanges} title={path || label}
      onClick={() => { setError(''); void viewChanges().catch(err => setError(String(err))) }}>
      <Code2 size={14} /><span>{label}</span>
      {file?.countsKnown && !changes?.incomplete && <DiffCounts additions={file.additions} deletions={file.deletions} />}
    </Button>
    {error && <span className={styles.recoveryError} role="alert" title={error}>{error}</span>}
  </>
}

export function RecoveryReport({ doc, view, id }: { doc: WorkerReportDocument; view: WorkView; id: string }) {
  const { t } = useTranslation('janus')
  const { work } = view.detail, report = currentReport(view)!
  return <section className={styles.recoveryReport} id={id}>
    <strong>{t('superagent.report')}</strong>
    <p>{doc.report.completed[0] || doc.summary}</p>
    {doc.report.limitations.slice(0, 2).map((message, index) => <p key={index} title={message}>{message}</p>)}
    <WorkerReportCard title={work.title} workId={work.id} workspaceId={work.workspaceId}
      summary={report.summary} resourceId={report.resourceId} buttonOnly="icon" />
  </section>
}

export function RecoveryAction({ kind, view, conversationId, refresh }: {
  kind: Recovery; view: WorkView; conversationId: string; refresh(): Promise<void>
}) {
  const { t } = useTranslation('janus')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false), eventId = useRef<string | null>(null)
  const verify = kind === 'verification'
  const label = t(kind === 'archived' ? 'board.resumeArchived' : verify ? 'board.retryVerification' : 'board.resumeExecution')
  const Icon = busy ? LoaderCircle : verify ? RotateCcw : Play
  const run = async () => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    const api = window.electron.superAgent!, { work } = view.detail
    try {
      const latest = await api.workDetail(work.workspaceId, work.id)
      if (latest.work.revision !== work.revision || latest.work.closedAt !== null ||
          latest.work.latestExecutionId !== work.latestExecutionId || latest.work.latestReportId !== work.latestReportId) {
        throw new Error(t('board.workChanged'))
      }
      if (kind === 'archived') {
        if (!hasPendingDelivery(latest)) throw new Error(t('board.workChanged'))
        // Only a live scheduler can re-admit pending input. After restart the click
        // must create an explicit continuation, just like an interrupted execution.
        if (view.worker && !view.worker.restored) {
          await api.startWorker(work.workspaceId, work.id)
          return
        }
      }
      eventId.current ??= crypto.randomUUID()
      await api.continueWorker({ workspaceId: work.workspaceId, workId: work.id, conversationId: view.worker?.conversationId ?? conversationId,
        eventId: eventId.current, text: t(verify ? 'board.verifyInstruction' : kind === 'archived' ? 'board.archivedInstruction' : 'board.resumeInstruction') })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      try { await refresh() } finally { lock.current = false; setBusy(false) }
    }
  }
  return <>
    {error && <span className={styles.recoveryError} role="alert" title={error}>{error}</span>}
    <Button variant="plain" type="button" className={styles.recover} onClick={() => void run()} disabled={busy}
      aria-busy={busy} aria-label={label} title={label}><Icon size={14} />{label}</Button>
  </>
}

// Show only the public responses of the matching native session, never raw tool payloads.
export function SavedWorkerTurn({ view }: { view: WorkView }) {
  const { t } = useTranslation('janus')
  const { work, executions } = view.detail
  const execution = executions.find(row => row.id === work.latestExecutionId)
  const [messages, setMessages] = useState<string[]>()
  const thread = execution?.providerSessionId, turn = execution?.nativeTurnId, id = execution?.id
  useEffect(() => {
    if (!id || !thread || !turn || !window.electron.superAgent?.workerLog) {
      setMessages([])
      return
    }
    let ignore = false
    void window.electron.superAgent!.workerLog(work.workspaceId, id).then(log => {
      const texts: string[] = []
      for (const line of log.text.split('\n')) {
        if (!line.includes('item/completed')) continue
        try {
          const { method, params } = JSON.parse(line)
          if (method === 'item/completed' && params?.threadId === thread && params.turnId === turn &&
              params.item?.type === 'agentMessage' && typeof params.item.text === 'string') texts.push(params.item.text)
        } catch { /* The first retained log line can be truncated. */ }
      }
      if (!ignore) setMessages(texts)
    }).catch(() => { if (!ignore) setMessages([]) })
    return () => { ignore = true }
  }, [work.workspaceId, id, thread, turn])
  return <>
    <div className={styles.assignment}><small>{t('board.assignment')}</small>{work.goal}</div>
    {messages?.length ? messages.map((message, index) => <p className={styles.savedMessage} key={index}>{message}</p>)
      : <p>{id && thread && turn && !messages ? t('superagent.loadingContent') : t('board.noSavedOutput')}</p>}
  </>
}
