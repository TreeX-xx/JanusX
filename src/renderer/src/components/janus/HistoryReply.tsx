// weave:agent-superagent-worker-results
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Select } from '@janusx/ui'
import { useWorkerDocument } from '@/lib/worker-evidence'
import type { SuperAgentExecution, SuperAgentReport, SuperAgentWorkDetail } from '../../../../shared/superagent'
import type { WorkCheckpoint, WorkGroup, WorkHit } from '../../../../shared/work-continuity'
import { conversationFileChanges } from '../../../../shared/conversation-file-changes'
import { DiffCounts } from '../shared/DiffCounts'
import { Version } from './WorkGroups'
import { WorkTimeline } from './WorkTimeline'
import { WorkerResult } from './WorkerResult'
import { WorkerPatches, WorkerWarnings } from './WorkerInspection'
import { WorkerPreviewActions } from './WorkerPreviewActions'
import { boardStateKey, type BoardItem } from './workerBoard'
import type { WorkView } from './useSuperAgentWorkFeed'
import styles from './SuperAgentHistory.module.css'

function Original({ workspaceId, resourceId }: { workspaceId: string; resourceId: string }) {
  const { t } = useTranslation('janus')
  const [body, setBody] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    window.electron.superAgent!.readResource(workspaceId, resourceId)
      .then(value => { if (current) setBody(value.text) })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [workspaceId, resourceId])
  if (error) return <p role="alert">{error}</p>
  if (body === undefined) return <p role="status">{t('common:status.loading')}</p>
  return <pre className={styles.text}>{body}</pre>
}

function Instructions({ detail, report, run }: {
  detail: SuperAgentWorkDetail; report?: SuperAgentReport; run?: SuperAgentExecution
}) {
  const { t } = useTranslation('janus')
  const [open, setOpen] = useState(false)
  const { work } = detail
  const ids = new Set((detail.deliveries ?? []).filter(d => run && d.executionId === run.id &&
    d.workId === work.id && d.status !== 'cancelled' && d.status !== 'pending').map(d => d.inputId))
  if ((run && detail.executions[0]?.id === run.id) || !detail.executions.length) ids.add(work.sourceInputId)
  const resources = (detail.inputs ?? []).filter(input => input.resourceId && ids.has(input.id) && !input.answerTo &&
    !work.questionResponses?.some(answer => answer.inputId === input.id) &&
    (!report?.availableInputIds || report.availableInputIds.includes(input.id))).map(input => input.resourceId)
  if (!resources.length && !work.goal) return null
  return <details className={styles.section} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t(resources.length ? 'records.instruction' : 'records.goal')}</summary>
    {open && (resources.length ? resources.map(id => <Original key={id} workspaceId={work.workspaceId} resourceId={id} />)
      : <p>{work.goal}</p>)}
  </details>
}

function Delivery({ report, run, view, checkpoint, latest, conversationId }: {
  report: SuperAgentReport; run?: SuperAgentExecution; view?: WorkView; checkpoint?: WorkCheckpoint
  latest: boolean; conversationId: string
}) {
  const { t } = useTranslation('janus')
  const { workspaceId, workId, resourceId } = report
  const doc = useWorkerDocument(workspaceId, resourceId, report.kind)
  // A checkpoint compares the checkout to its base. Only an exact native turn
  // can attribute a patch or line count to this reply.
  const worker = view?.worker
  const changes = worker && !worker.restored && run?.nativeTurnId && worker.executionId === run.id &&
    run.providerSessionId && worker.conversation.threadId === run.providerSessionId && worker.report?.id === report.id
    ? conversationFileChanges(worker.conversation.items).get(run.nativeTurnId) : undefined
  const counts = changes && !changes.incomplete && changes.files.every(f => f.countsKnown)
  return <WorkerResult report={report} markRead={latest} workspacePath={run?.cwd ?? view?.detail.work.environmentSelection?.path}
    afterReply={<>
      {doc && <WorkerWarnings doc={doc} />}
      {resourceId && <WorkerPreviewActions thumbnail reportOnly workspaceId={workspaceId} workId={workId}
        resourceId={resourceId} conversationId={conversationId} />}
      {changes ? <details className={styles.section} data-history-files="">
        <summary>{t('records.files', { count: changes.files.length })}
          {counts && <DiffCounts additions={changes.files.reduce((sum,f) => sum + f.additions, 0)}
            deletions={changes.files.reduce((sum,f) => sum + f.deletions, 0)} />}</summary>
        <WorkerPatches changes={changes} />
      </details> : checkpoint?.changedFiles && <details className={styles.section} data-history-files="">
        <summary>{t('records.checkpoint', { count: checkpoint.changedFiles.length })}</summary>
        <p>{t('records.baseHint')}</p>
        <pre className={styles.text}>{checkpoint.changedFiles.join('\n')}</pre>
      </details>}
    </>} />
}

export function HistoryReply({ row, view, item, groups, conversationId, onBack, tools, full }: {
  row: WorkHit; view?: WorkView; item?: BoardItem; groups: WorkGroup[]; conversationId: string; onBack(): void
  tools: (detail: SuperAgentWorkDetail) => ReactNode; full: boolean
}) {
  const { t, i18n } = useTranslation('janus')
  const [saved, setSaved] = useState<SuperAgentWorkDetail>()
  const [error, setError] = useState('')
  const [selected, select] = useState(row.matchedReportId)
  const { workspaceId, workId, revision } = row
  const fresh = view && view.detail.work.revision >= revision
  useEffect(() => {
    if (fresh) return
    let current = true
    window.electron.superAgent!.workDetail(workspaceId, workId)
      .then(value => { if (current) { setSaved(value); setError('') } })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [fresh, workspaceId, workId, revision])
  const detail = fresh ? view.detail : saved
  if (error && !fresh) return <p role="alert">{error}</p>
  if (!detail) return <p role="status">{t('common:status.loading')}</p>
  const { work, reports, executions } = detail
  const current = reports.find(r => r.id === work.latestReportId && r.executionId === work.latestExecutionId)
  const report = reports.find(r => r.id === selected) ?? current
  const latest = report === current
  const run = executions.find(e => e.id === (report?.executionId ?? work.latestExecutionId))
  const options = reports.map((r, i) => ({ value: r.id,
    label: t(r === current ? 'records.latestRound' : 'records.round', { count: i + 1 }) })).reverse()
  if (!current) options.unshift({ value: '', label: t('records.current') })
  const engine = run ? run.backend ?? 'codex' : work.workerBackend ?? row.backend
  const time = new Date(report?.receivedAt ?? run?.recordedAt ?? work.updatedAt)
  const state = latest && (item ? t(boardStateKey(item)) : row.closed ? t('superagent.phase.closed')
    : row.state && row.state !== 'ready' ? t('superagent.phase.' + row.state) : undefined)
  const label = state || (report && t(report.kind === 'ready' ? 'board.state.done' :
    report.kind === 'question' ? 'board.groupAnswer' : 'board.groupFailed'))
  return <div className={styles.detail} data-history-detail={workId}>
    {full && <h3>{work.title}</h3>}
    <div className={styles.meta}>
      {label && <strong data-kind={state && item?.state !== 'done' ? undefined : report?.kind}>{label}</strong>}
      <span>{[row.project, engine && (engine === 'claude' ? 'Claude' : 'Codex'),
        time.toLocaleString(i18n.language, { ...(time.toDateString() === new Date().toDateString() ? {} : { month: 'short', day: 'numeric' }),
          hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}</span>
      {options.length > 1 && <Select appearance="chip" ariaLabel={t('records.rounds')} value={report?.id ?? ''} options={options}
        onChange={value => select(value || undefined)} />}
    </div>
    <WorkTimeline detail={detail} groups={groups} conversationId={conversationId} showPlan={onBack} latest={latest} full={full}
      tools={latest ? tools(detail) : <Button size="small" onClick={() => select(undefined)}>{t('records.latest')}</Button>}
      renderReply={review => {
        const point = report && review?.checkpoints.find(c => c.reportId === report.id && c.executionId === report.executionId)
        return <div key={report?.id ?? 'active'}>
          {report ? <Delivery report={report} run={run} view={view} latest={latest} checkpoint={point} conversationId={conversationId} />
            : <p>{view?.schedule?.diagnostic || work.goal || t('board.noSavedOutput')}</p>}
          <Instructions detail={detail} report={report} run={run} />
          {full && !latest && point?.version && <details className={styles.section}>
            <summary>{t('records.compare')}</summary>
            <div>{t('continuity.previous')} <Version value={point.version} /></div>
            {review?.current && <div>{t('continuity.current')} <Version value={review.current} /></div>}
          </details>}
          {full && !!executions.length && <details className={styles.section}>
            <summary>{t('continuity.executions', { count: executions.length })}</summary>
            {executions.slice().reverse().map(e => <div key={e.id} className={styles.execution}>
              <b>{e.backend === 'claude' ? 'Claude' : 'Codex'}</b> · {new Date(e.recordedAt).toLocaleString(i18n.language)}
              <div>{e.cwd}</div>
              {e.id !== run?.id && !reports.some(r => r.executionId === e.id) && <Instructions detail={detail} run={e} />}
              {review?.checkpoints.filter(c => c.executionId === e.id && c.version).map(c => <Version key={c.reportId} value={c.version!} />)}
            </div>)}
          </details>}
        </div>
      }} />
  </div>
}
