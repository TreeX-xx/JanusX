// weave:agent-superagent-worker-results
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { isUserFacingReportSummary } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import type { SuperAgentReport } from '../../../../shared/superagent'
import { useWorkerDocument } from '@/lib/worker-evidence'
import { WorkerWarnings } from './WorkerInspection'
import type { WorkerReply } from '../../../../shared/worker-reply'
import { MarkdownContent } from '../chat/ChatContent'
import { useSuperAgentUIStore } from '../../stores/superagent-ui'
import styles from './SuperAgentBoard.module.css'

export function markReplyRead(report: SuperAgentReport) {
  useSuperAgentUIStore.getState().markWorkerReportRead(report.workspaceId, report.workId, report.resourceId)
}

// History and retired cards use exactly the same public projection. An older
// host may only have a human-readable summary, never present that as a quote.
export function WorkerResult({ report, workspacePath, markRead, afterReply, replyFirst = true }: {
  report: SuperAgentReport; workspacePath?: string; markRead?: boolean; afterReply?: ReactNode; replyFirst?: boolean
}) {
  const { t } = useTranslation('janus')
  const { workspaceId, workId, id, resourceId } = report
  const key = JSON.stringify([workspaceId, workId, id, resourceId])
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState<{ key: string; reply?: WorkerReply; failed?: boolean }>()
  useEffect(() => {
    let active = true
    const request = window.electron.superAgent?.workerReply?.(workspaceId, workId, id)
    void Promise.resolve(request).then(reply => {
      if (active) setResult({ key, reply })
    }).catch(() => { if (active) setResult({ key, failed: true }) })
    return () => { active = false }
  }, [key, workspaceId, workId, id, attempt])
  useEffect(() => {
    if (markRead && result?.key === key && !result.failed) useSuperAgentUIStore.getState().markWorkerReportRead(workspaceId, workId, resourceId)
  }, [markRead, result, key, workspaceId, workId, resourceId])
  if (result?.key !== key) return <><small>{t('superagent.loadingContent')}</small>{afterReply}</>
  const { reply } = result
  if (!reply) return <div className={styles.turn} data-worker-fallback="">
    <small>{t('board.fallback')}</small>
    {result.failed && <Button variant="plain" onClick={() => { setResult(undefined); retry(value => value + 1) }}>{t('superagent.retryContent')}</Button>}
    <MarkdownContent reply variant="conversation" workspacePath={workspacePath}
      content={report.summary && isUserFacingReportSummary(report.summary) ? report.summary : t('board.noSavedOutput')} />
    {afterReply}
  </div>
  return <div className={styles.turn} data-worker-result={id}>
    {!replyFirst && <ExecutionSummary reply={reply} workspacePath={workspacePath} />}
    <MarkdownContent reply variant="conversation" content={reply.text} workspacePath={workspacePath} />
    {reply.truncated && <small>{t('superagent.streamTruncated')}</small>}
    {afterReply}
    {replyFirst && <ExecutionSummary reply={reply} workspacePath={workspacePath} />}
  </div>
}

function ExecutionSummary({ reply, workspacePath }: { reply: WorkerReply; workspacePath?: string }) {
  const { t } = useTranslation('janus')
  const { t: terminal } = useTranslation('terminal')
  const operations = reply.operations ?? []
  if (!operations.length && !reply.progress.length) return null
  // Keep failures and interruptions separate from successful calls.
  const counts = new Map<string, { row: typeof operations[number]; count: number }>()
  for (const row of operations) {
    const key = row.action + '/' + row.status
    const group = counts.get(key)
    if (group) group.count++
    else counts.set(key, { row, count: 1 })
  }
  return <details className={styles.requestOutput} data-history-process="">
    <summary>{operations.some(row => row.status === 'failed') && <span role="status">{terminal('conversation.work.failed')} · </span>}{t('board.process')}{!!operations.length && ' · ' + t('records.operations', { count: operations.length })}</summary>
    {[...counts].map(([key, { row, count }]) => <div key={key} className={styles.activity} data-status={row.status}>
      {terminal(`conversation.toolAction.${row.action}`)} · {terminal(`conversation.work.${row.status}`)} × {count}
    </div>)}
    {reply.progress.map((text, i) => <MarkdownContent key={i} reply variant="conversation" content={text} workspacePath={workspacePath} />)}
  </details>
}

export function SavedResult({ report, workspacePath, markRead, replyFirst }: {
  report: SuperAgentReport; workspacePath?: string; markRead?: boolean; replyFirst?: boolean
}) {
  const doc = useWorkerDocument(report.workspaceId, report.resourceId, report.kind)
  return <>
    <WorkerResult report={report} workspacePath={workspacePath} markRead={markRead} replyFirst={replyFirst} />
    {doc && <WorkerWarnings doc={doc} />}
  </>
}

export function EarlierReply({ report, workspacePath, markRead }: { report: SuperAgentReport; workspacePath?: string; markRead?: boolean }) {
  const { t } = useTranslation('janus')
  const [open, setOpen] = useState(false)
  return <details data-earlier-reply="" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t('board.readReply')}</summary>
    {open && <SavedResult report={report} workspacePath={workspacePath} markRead={markRead} />}
  </details>
}
