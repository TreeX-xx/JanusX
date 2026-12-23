import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, Check, ChevronRight, CircleAlert, Clock3, Layers, LoaderCircle, MessageSquare } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import type { WorkerReportDocument } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import type { ConversationItem } from '../../../../shared/conversation-display'
import { readWorkerPreview } from '../../../../shared/conversation-capabilities'
import { codexBrowserCompletion } from '../chat/ConversationBrowserCompletion'
import { MarkdownContent } from '../chat/ChatContent'
import { conversationFileChanges } from '../../../../shared/conversation-file-changes'
import { DiffCounts } from '../shared/DiffCounts'
import { toolAction } from '../chat/tool-presentation'
import type { BoardItem } from './workerBoard'
import styles from './SuperAgentBoard.module.css'

// weave:agent-superagent-entry — both views use the same execution and turn boundary.
export function currentWorkerTurn({ view, node, state }: BoardItem) {
  const worker = view?.worker
  const execution = node?.executionId ?? view?.detail.work.latestExecutionId
  if (!worker || worker.restored || (execution && execution !== worker.executionId)) return
  const turnId = worker.conversation.turnId ?? (state === 'done' || state === 'checking' || (state === 'blocked' && worker.phase === 'idle')
    ? worker.conversation.items.at(-1)?.turnId : undefined)
  return turnId ? { worker, turnId } : undefined
}

export function WorkerViews({ details, select }: { details: boolean; select(value: boolean): void }) {
  const { t } = useTranslation('janus')
  return <div className={styles.views} role="group" aria-label={t('board.views')}>
    <Button variant="plain" type="button" aria-pressed={details} onClick={() => select(true)}>
      <Layers size={13} />{t('board.details')}
    </Button>
    <Button variant="plain" type="button" aria-pressed={!details} onClick={() => select(false)}>
      <MessageSquare size={13} />{t('board.native')}
    </Button>
  </div>
}

function ReportEvidence({ doc }: { doc: WorkerReportDocument }) {
  const { t } = useTranslation('janus')
  const { checks, limitations, artifacts, completed } = doc.report
  const labels = { passed: t('superagent.checkPassed'), failed: t('superagent.checkFailed'),
    not_run: t('superagent.checkNotRun'), not_applicable: t('superagent.checkNotApplicable') }
  const work = completed.filter(line => line.trim() !== doc.summary.trim())
  const needsAttention = (status: string) => status === 'failed' || status === 'not_run'
  const groups: [string, string[]][] = [
    [t('superagent.reportLimitations'), limitations],
    [t('superagent.reportCompleted'), work],
    [t('superagent.reportArtifacts'), artifacts.map(row => {
      const preview = readWorkerPreview(row.reference)
      if (preview) return row.label === row.reference ? preview.source : row.label
      return row.label === row.reference ? row.label : row.label + ' · ' + row.reference
    })],
  ]
  return <>
    {!!checks.length && <section className={styles.evidence}>
      <h4>{t('board.workerChecks')}</h4>
      {[...checks].sort((a, b) => Number(needsAttention(b.status)) - Number(needsAttention(a.status))).map((check, i) =>
        <details key={i} open={needsAttention(check.status)} data-check={check.status}>
          <summary><span>{labels[check.status]}</span> {check.method}</summary>
          <p>{check.result}</p>
        </details>)}
    </section>}
    {groups.map(([label, rows]) => rows.length > 0 && <section className={styles.evidence} key={label}>
      <h4>{label}</h4>
      {rows.slice(0, 3).map((line, i) => <p key={i}>{line}</p>)}
      {rows.length > 3 && <details><summary>{t('board.moreItems', { count: rows.length - 3 })}</summary>
        {rows.slice(3).map((line, i) => <p key={i}>{line}</p>)}</details>}
    </section>)}
  </>
}

function eventTarget(row: ConversationItem) {
  return row.activity || row.files?.map(file => file.path).join(', ') || row.text.split('\n', 1)[0]
}

export function WorkerDetails({ item, children, doc, showNative, viewChanges }: {
  item: BoardItem; children: ReactNode; doc?: WorkerReportDocument; showNative(id?: string): void
  viewChanges?(): Promise<void>
}) {
  const { t } = useTranslation('janus')
  const { t: terminal } = useTranslation('terminal')
  const [error, setError] = useState('')
  const current = ['waiting', 'queued', 'paused', 'stopped'].includes(item.state) ? undefined : currentWorkerTurn(item)
  const entries = current?.worker.conversation.items.filter(row => row.turnId === current.turnId && row.type !== 'userMessage') ?? []
  const changes = current && conversationFileChanges(entries).get(current.turnId)
  const plan = current?.worker.conversation.plans?.filter(row => row.turnId === current.turnId).at(-1)
  const events = entries.filter(row => !['agentMessage', 'reasoning', 'plan'].includes(row.type))
  const live = current && !current.worker.stopConfirmed && current.worker.conversation.connection === 'ready'
    && ['starting', 'running', 'waiting'].includes(current.worker.phase) && ['starting', 'running', 'decision'].includes(item.state)
  const latest = current && ['starting', 'running', 'checking'].includes(item.state) && entries.filter(row =>
    row.type === 'agentMessage' && row.text.trim() && !codexBrowserCompletion(row, current.worker.conversation.engine)).at(-1)
  const running = live && events.filter(row => ['inProgress', 'running', 'requested'].includes(row.status)).at(-1)
  const step = live && !plan?.stale && plan?.outcome === 'running' && plan.steps.find(row => row.status === 'inProgress')
  const failures = events.filter(row => ['failed', 'rejected', 'error'].includes(row.status) || ['error', 'turnError'].includes(row.type))
  const failure = failures.at(-1)
  const counts = new Map<ReturnType<typeof toolAction>, number>()
  for (const row of events) {
    if (['error', 'turnError'].includes(row.type)) continue
    const kind = toolAction(row.type)
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  const workspacePath = item.view?.environment?.checkout.path ?? item.view?.detail.work.environmentSelection?.path
  return <div className={styles.inspection} data-worker-details="">
    <section>
      {latest && <div className={styles.progressCopy}>
        <h4>{t('board.progress')}</h4>
        <MarkdownContent reply variant="conversation" content={latest.text} workspacePath={workspacePath} streaming={latest.status === 'inProgress'} />
        {latest.truncated && <small>{t('superagent.streamTruncated')}</small>}
      </div>}
      {(step || running) && <div className={styles.activeStep}>
        <LoaderCircle size={14} />
        {step && <span>{step.step}</span>}
        {running && <Button type="button" variant="plain" className={styles.liveAction} onClick={() => showNative(running.id)}>
          <span>{eventTarget(running) || terminal(`conversation.toolAction.${toolAction(running.type)}`)}</span><ArrowUpRight size={13} />
        </Button>}
      </div>}
      {failure && item.state !== 'done' && <div className={styles.lastFailure} data-last-failure="">
        <div><strong><CircleAlert size={14} />{t('board.lastFailure')}</strong>
          <Button type="button" variant="plain" onClick={() => showNative(failure.id)}>{t('board.originalOutput')}<ArrowUpRight size={13} /></Button>
        </div>
        <code>{eventTarget(failure)}</code>
        {failure.type === 'commandExecution' && failure.text.includes('\n') && <p>{failure.text.trimEnd().split('\n').at(-1)}</p>}
      </div>}
      {children}
    </section>
    {(changes || plan?.steps.length || doc || events.length) ? <aside>
      {doc && <ReportEvidence key={item.view?.detail.work.latestReportId} doc={doc} />}
      {changes && <div className={styles.fileHeading}>
        <h4>{t('board.changedFiles', { count: changes.files.length })}</h4>
        {viewChanges && <Button variant="plain" type="button" onClick={() => {
          setError('')
          void viewChanges().catch(err => setError(String(err)))
        }}>{t('superagent.viewChanges')}<ArrowUpRight size={13} /></Button>}
      </div>}
      {error && <p role="alert">{error}</p>}
      {changes?.files.map(file => <details key={file.path} className={styles.patch}>
        <summary><ChevronRight size={14} /><span title={file.path}>{file.path}</span>
          {file.countsKnown && !changes.incomplete && <DiffCounts additions={file.additions} deletions={file.deletions} />}
        </summary>
        <ScrollArea as="pre">{file.patches.map((patch, n) => <code key={n}>{patch.split('\n').map((line, i) =>
          <span key={i} data-line={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : undefined}>{line}{'\n'}</span>)}</code>)}</ScrollArea>
      </details>)}
      {changes?.incomplete && <small>{terminal('conversation.truncated')}</small>}
      {!!plan?.steps.length && <details className={styles.planSummary}>
        <summary>{t('board.planProgress', { completed: plan.steps.filter(row => row.status === 'completed').length, count: plan.steps.length })}</summary>
        {plan.steps.map((row, i) => <div key={i} className={styles.activity} data-completed={row.status === 'completed' || undefined}>
          {row.status === 'completed' ? <Check size={14} /> : row === step ? <LoaderCircle size={14} /> : <Clock3 size={14} />}
          <span>{row.step}</span>
        </div>)}
      </details>}
      {!!events.length && <div className={styles.activitySummary}>
        {[...counts].map(([kind, count]) => <span key={kind}>{terminal(`conversation.toolAction.${kind}`)} × {count}</span>)}
        {failure && <Button type="button" variant="plain" onClick={() => showNative(failure.id)}>{t('board.failedEvents', { count: failures.length })}</Button>}
        <Button type="button" variant="plain" onClick={() => showNative()}>{t('board.openNative')}<ArrowUpRight size={13} /></Button>
      </div>}
    </aside> : null}
  </div>
}
