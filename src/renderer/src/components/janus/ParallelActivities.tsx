import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, ScrollArea } from '@janusx/ui'
import { useSuperAgentWorkspaceIds, useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import type { ParallelActivity, ParallelControl } from '../../../../shared/parallel-work'
import type { PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'
import { useWorkflowDraft } from './WorkflowDrafts'
import { useWorkContext } from './SuperAgentWork'
import { Bookmark, Check, ChevronRight, ShieldCheck, Workflow } from 'lucide-react'
import { ApprovalOptions } from './SuperAgentApproval'
import prompt from './SuperAgentApproval.module.css'
import styles from './ParallelActivities.module.css'

type Plan = ParallelActivity & { request: Extract<ParallelActivity['request'], { kind: 'plan' }> }
const isPlan = (row: ParallelActivity): row is Plan => row.request.kind === 'plan'
const revisionKey = (row: ParallelActivity) => JSON.stringify([row.workspaceId, row.id, row.revision])

// One subscription per workspace. Plans can move between the pending topic and
// the composer without moving their owner or issuing another IPC request.
export function useParallelActivities(topics: PersistedJanusConversation[]) {
  const workspaces = useSuperAgentWorkspaces()
  const scopes = useSuperAgentWorkspaceIds(workspaces.filter((w) => topics.some((c) => c.topic?.workspaceId === w.id)))
  const [rows, setRows] = useState<ParallelActivity[]>([])
  const [sending, setSending] = useState<string[]>([])
  const inFlight = useRef(new Set<string>())
  const [error, setError] = useState('')
  const [failed, setFailed] = useState<{ key: string; message: string }>()
  // After a successful decision wait for the host's new revision. An IPC
  // acknowledgement can arrive before the update notification.
  useEffect(() => {
    const keys = new Set(rows.map(revisionKey))
    for (const key of inFlight.current) {
      if (!keys.has(key)) inFlight.current.delete(key)
    }
    setSending(previous => previous.some(key => !keys.has(key)) ? previous.filter(key => keys.has(key)) : previous)
    setFailed(previous => previous && keys.has(previous.key) ? previous : undefined)
  }, [rows])
  useEffect(() => {
    const api = window.electron.superAgent
    if (!api?.parallel || !api.onParallelChanged) return
    const pending = new Map<string, number>()
    let disposed = false
    const refresh = async ({ workspaceId }: { workspaceId: string }) => {
      if (!scopes.includes(workspaceId)) return
      const next = (pending.get(workspaceId) ?? 0) + 1
      pending.set(workspaceId, next)
      try {
        const list = await api.parallel(workspaceId)
        if (!disposed && pending.get(workspaceId) === next)
          setRows((old) => [...old.filter((r) => r.workspaceId !== workspaceId), ...list])
      } catch (e) {
        if (!disposed && pending.get(workspaceId) === next) {
          setRows((old) => old.filter((r) => r.workspaceId !== workspaceId))
          setError(String(e))
        }
      }
    }
    const remove = api.onParallelChanged(refresh)
    for (const workspaceId of scopes) void refresh({ workspaceId })
    return () => {
      disposed = true
      remove()
    }
  }, [scopes])
  const current = rows
    .filter(
      (r) =>
        scopes.includes(r.workspaceId) &&
        topics.some((c) => c.id === r.conversationId && c.topic?.workspaceId === r.workspaceId),
    )
    .sort((a, b) => b.createdAt - a.createdAt)
  const act = async (row: ParallelActivity, action: ParallelControl['action']) => {
    const { workspaceId, id, revision } = row
    const key = revisionKey(row)
    if (inFlight.current.has(key)) return
    inFlight.current.add(key)
    setSending(ids => [...ids, key])
    setError('')
    setFailed(previous => previous?.key === key ? undefined : previous)
    try {
      await window.electron.superAgent!.controlParallel({ workspaceId, id, revision, action })
    } catch (e) {
      if (inFlight.current.has(key)) {
        if (isPlan(row)) setFailed({ key, message: String(e) })
        else setError(String(e))
      }
      inFlight.current.delete(key)
      setSending(ids => ids.filter(entry => entry !== key))
    }
  }
  const plans = current.filter(isPlan)
  const proposals = new Map<string, string>()
  for (const row of plans) {
    if (row.status === 'proposed' && !proposals.has(row.conversationId))
      proposals.set(row.conversationId, revisionKey(row))
  }
  return { current, plans, proposals, act, sending, error, setError, failed }
}

type Activities = ReturnType<typeof useParallelActivities>
type PlanActions = {
  activities: Activities
  fill(text: string, id: string): boolean
  save(workspaceId: string, id: string, name: string): void
}

export function TopicPlans(props: PlanActions & { conversationId: string }) {
  return props.activities.plans.filter(row => row.conversationId === props.conversationId)
    .map(row => <PlanReview key={revisionKey(row)} {...props} row={row} />)
}

function PlanReview({ row, activities, fill, save, dock }: PlanActions & { row: Plan; dock?: boolean }) {
  const { t } = useTranslation('janus')
  const { request: plan, status } = row
  const proposed = status === 'proposed'
  const submitted = status === 'done'
  const [later, setLater] = useWorkflowDraft('plan/' + revisionKey(row), false)
  const [blocked, setBlocked] = useState(false)
  const busy = activities.sending.includes(revisionKey(row))
  const workspaces = useSuperAgentWorkspaces()
  const project = workspaces.find(w => w.id === row.workspaceId)?.label
  const paths = [...new Set(plan.nodes.flatMap(node => node.writePaths ?? []))]
  const unknown = plan.nodes.some(node => !node.writePaths)
  const promptTitle = t(plan.change ? 'approvalUI.change' : 'approvalUI.plan', { count: plan.nodes.length })
  const reviewed = <div className={styles.review}>
    {plan.change && <p>{t('activities.change', { version: plan.change.expectedRevision })} · {row.targetTitle} · {plan.change.workflowId}</p>}
    <ol>{plan.nodes.map((node, index) => <li key={node.key}>
      <span>{index + 1}</span>
      <div><strong>{node.title}</strong><small>{node.writePaths ? node.writePaths.length
        ? t('approvalUI.write') : t('activities.read') : t('activities.unknownScope')}</small></div>
      <p>{node.dependencies.length > 0 && t('activities.after', { keys: node.dependencies.join(', ') })}{node.goal}</p>
      {!!node.writePaths?.length && <code>{node.writePaths.join(', ')}</code>}
    </li>)}</ol>
    {plan.change?.links.map(({ target, requires }) => <p key={target + '-' + requires}>{requires} → {target}</p>)}
    <details><summary>{t('approvalUI.instructions')}<ChevronRight size={13}/></summary>
      <p>{plan.goal}</p><p>{plan.reason}</p>
      {plan.nodes.map(node => <p key={node.key}><b>{node.key} · {node.title}</b> · {node.workerBackend ?? t('activities.defaultEngine')}<br/>{node.goal}</p>)}
    </details>
    {row.output && <pre>{row.output}</pre>}
  </div>
  const stepTitle = <><Workflow size={15}/><b>{plan.title}</b><small>{project}</small></>
  return <article className={styles.plan} data-parallel-activity={status} data-plan-dock={dock && proposed && !later || undefined}>
    {activities.failed?.key === revisionKey(row) && <span role="alert">{activities.failed.message}</span>}
    {proposed && !later ? <>
      <div className={styles.planHead}>{stepTitle}
        <Button variant="plain" disabled={busy} onClick={() => setLater(true)}>{t('approvalUI.later')}</Button>
      </div>
      {reviewed}
      <div className={prompt.request}>
        <div className={prompt.title}><ShieldCheck size={17}/><strong>{promptTitle}</strong></div>
        <div className={prompt.detail}>
          {paths.length > 0 && <>{t('approvalUI.writeHint')} <code>{paths.join(', ')}</code></>}
          {unknown && <span>{t('approvalUI.unknown')}</span>}
          {!unknown && !paths.length && t('activities.read')}
        </div>
        {blocked && <span role="alert">{t('approvalUI.otherDraft')}</span>}
        <ApprovalOptions title={promptTitle} initial="approve" disabled={busy} options={[
          { id:'approve', label:t(plan.change ? 'approvalUI.apply' : 'approvalUI.adopt'), detail:t('approvalUI.run'),
            confirm:t(plan.change ? 'activities.amend' : 'approvalUI.execute') },
          { id:'adjust', label:t('activities.adjust'), detail:t('approvalUI.draft'), confirm:t('approvalUI.draft') },
          ...plan.change ? [] : [{ id:'single', label:t('approvalUI.single'), detail:t('approvalUI.draft'), confirm:t('approvalUI.draft') }],
        ]} onConfirm={choice => {
          if (choice === 'approve') return void activities.act(row, 'approve')
          const added = fill(choice === 'adjust' ? t('activities.revise', { title: plan.title }) : t('activities.singleDraft', { goal: plan.goal }), row.conversationId)
          setBlocked(!added)
          if (added) setLater(true)
        }} secondary={<Button variant="plain" disabled={busy} onClick={() => void activities.act(row, 'cancel')}>{t('activities.decline')}</Button>}/>
      </div>
    </> : proposed ? <Button variant="plain" className={styles.return} onClick={() => setLater(false)}>
      <ShieldCheck size={14} />{t('approvalUI.return')} · {plan.title}<ChevronRight size={13} /></Button>
      : <div className={styles.receipt}>
        <details><summary>{submitted ? <Check size={14}/> : <Workflow size={14}/>}
          <span>{t(submitted ? 'activities.applied' : 'activities.' + status)} · {plan.title}</span>
          <small>{t('approvalUI.steps', { count: plan.nodes.length })}</small><ChevronRight size={13}/></summary>
          {reviewed}
        </details>
        {submitted && row.workflowId && <Button variant="plain" onClick={() => save(row.workspaceId, row.workflowId!, plan.title)}>
          <Bookmark size={14}/>{t('projectWorkflow.saveRun')}</Button>}
        {['done','cancelled','failed','unknown'].includes(status) && <Button variant="plain" disabled={busy}
          onClick={() => void activities.act(row,'dismiss')}>{t('activities.dismiss')}</Button>}
      </div>}
  </article>
}

export function ParallelActivities(props: PlanActions & { inlinePlans: boolean; dock: boolean }) {
  const { t } = useTranslation('janus')
  const workspaces = useSuperAgentWorkspaces()
  const work = useWorkContext()
  const { sending, error, setError, act } = props.activities
  const current = props.activities.current.filter(row => !props.inlinePlans || !isPlan(row))
  if (!current.length && !error) return null
  return (
    <ScrollArea axis="y" className={styles.activities} aria-label={t('activities.title')}>
      {error && (
        <div role="alert">
          {error}{' '}
          <Button variant="plain" onClick={() => setError('')}>
            {t('activities.dismiss')}
          </Button>
        </div>
      )}
      {current.map((row) => {
        const r = row.request
        if (r.kind === 'plan') return <PlanReview key={revisionKey(row)} {...props} row={{...row, request:r}} />
        const title =
          r.kind === 'scan'
              ? t('activities.scan') + ' ' + r.filter
              : t('activities.join', { count: r.workIds.length })
        const canStop =
          ['queued', 'waiting'].includes(row.status) || (row.status === 'running' && r.kind === 'scan')
        const settled = ['done', 'failed', 'unknown', 'cancelled'].includes(row.status)
        const busy = sending.includes(revisionKey(row))
        return (
          <details key={revisionKey(row)} className={styles.entry} data-parallel-activity={row.status}>
            <summary>
              <span>
                {workspaces.find((w) => w.id === row.workspaceId)?.label} · {title}
              </span>
              <strong role="status">
                {t('activities.' + row.status)}
              </strong>
            </summary>
            {r.kind === 'join' && row.status === 'waiting' && (
              <>
                <ul>
                  {r.workIds.map((id) => {
                    const view = work?.views.find(
                      (v) => v.detail.work.id === id && v.detail.work.workspaceId === row.workspaceId,
                    )
                    const status = view?.schedule?.status
                    return (
                      <li key={id}>
                        {view?.detail.work.title ?? id} ·{' '}
                        {status ? t('superagent.phase.' + status) : t('activities.waiting')}
                      </li>
                    )
                  })}
                </ul>
                <small>{t('activities.cancelHint')}</small>
              </>
            )}
            {row.output && <pre>{row.output}</pre>}
            {r.kind === 'join' && row.reports?.length ? <small>{t('activities.reportHint')}</small> : null}
            <div className={styles.actions}>
              {canStop && (
                <Button size="small" variant="ghost" disabled={busy} onClick={() => void act(row, 'cancel')}>
                  {t('activities.cancel')}
                </Button>
              )}
              {settled && (
                <Button size="small" variant="ghost" disabled={busy} onClick={() => void act(row, 'dismiss')}>
                  {t('activities.dismiss')}
                </Button>
              )}
            </div>
          </details>
        )
      })}
    </ScrollArea>
  )
}
