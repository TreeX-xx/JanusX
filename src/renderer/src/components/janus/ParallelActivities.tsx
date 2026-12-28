import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, ScrollArea } from '@janusx/ui'
import { useSuperAgentWorkspaceIds, useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import type { ParallelActivity, ParallelControl } from '../../../../shared/parallel-work'
import type { PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'
import { useWorkContext } from './SuperAgentWork'
import styles from './ParallelActivities.module.css'

export function ParallelActivities({
  topics,
  fill,
}: {
  topics: PersistedJanusConversation[]
  fill: (text: string, conversationId: string) => void
}) {
  const { t } = useTranslation('janus')
  const workspaces = useSuperAgentWorkspaces()
  const work = useWorkContext()
  const scopes = useSuperAgentWorkspaceIds(workspaces.filter((w) => topics.some((c) => c.topic?.workspaceId === w.id)))
  const [rows, setRows] = useState<ParallelActivity[]>([])
  const [sending, setSending] = useState<string[]>([])
  const [error, setError] = useState('')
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
  const act = async ({ workspaceId, id, revision }: ParallelActivity, action: ParallelControl['action']) => {
    setSending((ids) => [...ids, id])
    setError('')
    try {
      await window.electron.superAgent!.controlParallel({ workspaceId, id, revision, action })
    } catch (e) {
      setError(String(e))
    } finally {
      setSending((ids) => ids.filter((key) => key !== id))
    }
  }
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
        const proposal = r.kind === 'plan' && row.status === 'proposed'
        const title =
          r.kind === 'plan'
            ? r.title
            : r.kind === 'scan'
              ? t('activities.scan') + ' ' + r.filter
              : t('activities.join', { count: r.workIds.length })
        const canStop =
          ['queued', 'waiting', 'proposed'].includes(row.status) || (row.status === 'running' && r.kind === 'scan')
        const settled = ['done', 'failed', 'unknown', 'cancelled'].includes(row.status)
        const busy = sending.includes(row.id)
        return (
          <details key={row.id} className={styles.entry} data-parallel-activity={row.status}>
            <summary>
              <span>
                {workspaces.find((w) => w.id === row.workspaceId)?.label} · {title}
              </span>
              <strong role="status">
                {t(row.status === 'done' && r.kind === 'plan' ? 'activities.applied' : 'activities.' + row.status)}
              </strong>
            </summary>
            {r.kind === 'plan' && (
              <>
                <p>{r.goal}</p>
                <p>{r.reason}</p>
                {r.change && (
                  <p>
                    {t('activities.change', { version: r.change.expectedRevision })} · {row.targetTitle} ·{' '}
                    {r.change.workflowId}
                  </p>
                )}
                <ol>
                  {r.nodes.map((n) => (
                    <li key={n.key}>
                      <b>
                        {n.key} · {n.title}
                      </b>{' '}
                      · {n.workerBackend ?? t('activities.defaultEngine')}
                      <div>{n.goal}</div>
                      <small>
                        {n.dependencies.length > 0 && t('activities.after', { keys: n.dependencies.join(', ') })}
                        {n.writePaths ? n.writePaths.join(', ') || t('activities.read') : t('activities.unknownScope')}
                      </small>
                    </li>
                  ))}
                </ol>
                {r.change?.links.map(({ target, requires }) => (
                  <div key={target + '-' + requires}>
                    {requires} → {target}
                  </div>
                ))}
              </>
            )}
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
              {proposal && r.kind === 'plan' && (
                <>
                  <Button size="small" variant="primary" disabled={busy} onClick={() => void act(row, 'approve')}>
                    {t(r.change ? 'activities.amend' : 'activities.approve')}
                  </Button>
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => fill(t('activities.revise', { title: r.title }), row.conversationId)}
                  >
                    {t('activities.adjust')}
                  </Button>
                  {!r.change && (
                    <Button
                      size="small"
                      disabled={busy}
                      onClick={() => fill(t('activities.singleDraft', { goal: r.goal }), row.conversationId)}
                    >
                      {t('activities.single')}
                    </Button>
                  )}
                </>
              )}
              {canStop && (
                <Button size="small" variant="ghost" disabled={busy} onClick={() => void act(row, 'cancel')}>
                  {t(row.status === 'proposed' ? 'activities.decline' : 'activities.cancel')}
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
