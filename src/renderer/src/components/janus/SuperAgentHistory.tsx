import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, FileText, History, MessageSquareText } from 'lucide-react'
import { ScrollArea, Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { SuperAgentWorkDetail, SuperAgentSnapshot } from '../../../../shared/superagent'
import type { SuperAgentAPI } from '../../../../shared/ipc/superagent'
import { useSuperAgentWorkspaceIds } from '@/lib/superagent-plugin'
import { scopedWorkKey } from './SuperAgentPresentation'
import styles from './SuperAgentHistory.module.css'

type HistoryProject = { works: SuperAgentSnapshot['works']; error?: string }

export function SuperAgentHistory({ workspaces, onBack }: { workspaces: readonly { id: string; label: string }[]; onBack: () => void }) {
  const { t, i18n } = useTranslation('janus')
  const api = window.electron.superAgent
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
  const back = <Button type="button" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />{t('superagent.backToChat')}</Button>
  return <ScrollArea as="section" className={styles.history} aria-label={t('superagent.history')}>
    {api && records.length ? <div className={styles.list}>
      <header className={styles.header}><h2>{t('superagent.history')}</h2>{back}</header>
      {loadError && <p role="alert">{loadError}</p>}
      {records.map(({ work, workspace }) => {
        const key = scopedWorkKey(workspace.id, work.id)
        return <div className={styles.work} key={key} data-workspace-id={workspace.id}>
          <button className={styles.workButton} type="button" aria-expanded={expanded === key} title={workspace.label}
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
        <button className={styles.resource} type="button" aria-expanded={resourceId === row.id}
          onClick={() => setResourceId(resourceId === row.id ? '' : row.id)}>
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
