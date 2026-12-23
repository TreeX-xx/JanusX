import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, FileText, History, MessageSquareText } from 'lucide-react'
import { ScrollArea, Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { SuperAgentWorkDetail, SuperAgentSnapshot } from '../../../../shared/superagent'
import type { SuperAgentAPI } from '../../../../shared/ipc/superagent'
import { useSuperAgentWorkspaceIds } from '@/lib/superagent-plugin'
import { finishWorkFocus, usePendingWorkFocus, useSuperAgentUIStore } from '@/stores/superagent-ui'
import { SuperAgentWork, SuperAgentWorkHeader, useWorkContext } from './SuperAgentWork'
import { scopedWorkKey, useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './SuperAgentHistory.module.css'

type HistoryProject = { works: SuperAgentSnapshot['works']; error?: string }

export function SuperAgentHistory({ conversationId, workspaces, onBack }: { conversationId: string; workspaces: readonly { id: string; label: string }[]; onBack: () => void }) {
  const { t, i18n } = useTranslation('janus')
  const api = window.electron.superAgent
  const feed = useWorkContext()
  const focus = usePendingWorkFocus()
  const inbox = useSuperAgentUIStore(state => state.inbox.some(item => item.readAt === undefined) || state.inboxErrors.length > 0)
  const current = !!(feed && (inbox || feed.views.length || feed.workflows.length || feed.error))
  const workspaceIds = useSuperAgentWorkspaceIds(workspaces)
  const [projects, setProjects] = useState(new Map<string, HistoryProject>())
  const [expanded, setExpanded] = useState('')
  useEffect(() => {
    let current = true
    if (!api) return
    const load = async (id: string) => {
      let project: HistoryProject
      try { project = { works: (await api.snapshot(id)).works } }
      catch (reason) { project = { works: [], error: String(reason) } }
      if (current) setProjects(previous => new Map(previous).set(id, project))
    }
    const read = async () => {
      for (let i = 0; current && i < workspaceIds.length; i += 4) await Promise.all(workspaceIds.slice(i, i + 4).map(load))
    }
    setProjects(previous => new Map([...previous].filter(([id]) => workspaceIds.includes(id))))
    void read()
    return () => { current = false }
  }, [api, workspaceIds])

  const records = workspaces.flatMap(row => (projects.get(row.id)?.works ?? []).map(work => ({ work, workspace: row })))
    .sort((a, b) => b.work.updatedAt - a.work.updatedAt)
  const errors = workspaces.flatMap(row => {
    const error = projects.get(row.id)?.error
    return error ? [workspaces.length > 1 ? row.label + ' · ' + error : error] : []
  })
  const complete = workspaces.every(row => projects.has(row.id))
  const loadError = api ? errors.join('\n') : t('superagent.historyUnavailable')
  const titles = new Set<string>(), repeatedTitles = new Set<string>()
  for (const { work } of records) {
    if (titles.has(work.title)) repeatedTitles.add(work.title)
    titles.add(work.title)
  }
  // Retired work has no native Worker. Reveal its saved input and report in place.
  const requested = focus && !focus.target ? scopedWorkKey(focus.workspaceId, focus.workId) : undefined
  useEffect(() => {
    if (!requested || !focus || !complete || feed?.loading) return
    if (feed?.views.some(view => scopedWorkKey(view.detail.work.workspaceId, view.detail.work.id) === requested)) return
    setExpanded(requested)
    const frame = requestAnimationFrame(() => {
      const button = document.querySelector<HTMLButtonElement>(`[data-saved-work="${CSS.escape(requested)}"]`)
      button?.focus({ preventScroll: true })
      button?.scrollIntoView({ block: 'nearest' })
      finishWorkFocus(focus)
    })
    return () => cancelAnimationFrame(frame)
  }, [requested, focus, complete, feed?.loading, feed?.views])
  const back = <Button type="button" data-history-back="" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />{t('superagent.backToChat')}</Button>
  return <ScrollArea as="section" className={styles.history} aria-label={t('superagent.history')}>
    {api && (current || records.length) ? <div className={styles.list}>
      <header className={styles.header}><h2>{t('superagent.history')}</h2>{back}</header>
      {loadError && <p role="alert">{loadError}</p>}
      {current && <>
        <SuperAgentWorkHeader />
        <SuperAgentWork conversationId={conversationId} />
        {records.length > 0 && <h3 className={styles.archive}>{t('superagent.archive')}</h3>}
      </>}
      {records.map(({ work, workspace }) => {
        const key = scopedWorkKey(workspace.id, work.id)
        return <div className={styles.work} key={key} data-workspace-id={workspace.id}>
          <button className={styles.workButton} data-saved-work={key} type="button" aria-expanded={expanded === key} title={workspace.label}
            onClick={() => setExpanded(expanded === key ? '' : key)}>
            <span>{work.title}{workspaces.length > 1 && repeatedTitles.has(work.title) && ' · ' + workspace.label}</span>
            <time>{new Date(work.updatedAt).toLocaleDateString(i18n.language)}</time>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          {expanded === key && <WorkDetails api={api} workspaceId={workspace.id} workId={work.id} />}
        </div>
      })}
    </div> : <div className={styles.state}>
      <span className={styles.mark} aria-hidden="true"><History size={26} strokeWidth={1.5} /></span>
      {loadError ? <p role="alert">{loadError}</p> : complete ? <>
        <h2>{t('superagent.emptyHistory')}</h2>
        <p>{t('superagent.historyHint')}</p>
      </> : <p role="status">{t('common:status.loading')}</p>}
      {back}
    </div>}
  </ScrollArea>
}

function WorkDetails({ api, workspaceId, workId }: { api: SuperAgentAPI; workspaceId: string; workId: string }) {
  const { t, i18n } = useTranslation('janus')
  const presentation = useSuperAgentPresentation()
  const [detail, setDetail] = useState<SuperAgentWorkDetail>()
  const [resourceId, setResourceId] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api.workDetail(workspaceId, workId)
      .then(value => { if (current) setDetail(value) })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [api, workspaceId, workId])

  return <div className={styles.detail}>
    {error ? <p role="alert">{error}</p> : !detail ? <p role="status">{t('common:status.loading')}</p> : <>
      {detail.work.goal && <p>{detail.work.goal}</p>}
      {detail.resources.map(row => <div key={row.id}>
        <button className={styles.resource} type="button" aria-haspopup={row.kind === 'report' && presentation ? 'dialog' : undefined}
          aria-expanded={row.kind === 'report' && presentation ? undefined : resourceId === row.id}
          onClick={event => {
            if (row.kind === 'report' && presentation) {
              presentation.openReport(workId, { title: detail.work.title, summary: '', workspaceId, resourceId: row.id }, event.currentTarget)
            } else setResourceId(resourceId === row.id ? '' : row.id)
          }}>
          {row.kind === 'input' ? <MessageSquareText size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
          <span>{t(row.kind === 'input' ? 'superagent.historyInput' : 'superagent.historyReport')}</span>
          <time>{new Date(row.createdAt).toLocaleString(i18n.language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
        {resourceId === row.id && <ResourceText api={api} workspaceId={workspaceId} resourceId={row.id} />}
      </div>)}
    </>}
  </div>
}

function ResourceText({ api, workspaceId, resourceId }: { api: SuperAgentAPI; workspaceId: string; resourceId: string }) {
  const { t } = useTranslation('janus')
  const [body, setBody] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api.readResource(workspaceId, resourceId)
      .then(value => { if (current) setBody(value.text) })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [api, workspaceId, resourceId])
  if (error) return <p role="alert">{error}</p>
  if (body === undefined) return <p role="status">{t('common:status.loading')}</p>
  return <pre className={styles.text}>{body}</pre>
}
