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
import type { WorkGroup, WorkPage, WorkQuery } from '../../../../shared/work-continuity'
import { GroupCard } from './WorkGroups'
import { matchesWorkGroup } from '../../../../shared/work-continuity'
import { HistoryFilters, WorkTimeline } from './WorkTimeline'

type HistoryProject = { works: SuperAgentSnapshot['works']; error?: string }

export function SuperAgentHistory({ conversationId, workspaces, onBack, groups = [], groupError }: {
  conversationId: string; workspaces: readonly { id: string; label: string }[]; onBack: () => void; groups?: WorkGroup[]; groupError?: string
}) {
  const { t, i18n } = useTranslation('janus')
  const api = window.electron.superAgent
  const searchable = typeof api?.searchHistory === 'function'
  const feed = useWorkContext()
  const focus = usePendingWorkFocus()
  const inbox = useSuperAgentUIStore(state => state.inbox.some(item => item.readAt === undefined) || state.inboxErrors.length > 0)
  const current = !!(feed && (inbox || feed.views.length || feed.workflows.length || feed.error))
  const workspaceIds = useSuperAgentWorkspaceIds(workspaces)
  const [projects, setProjects] = useState(new Map<string, HistoryProject>())
  const [expanded, setExpanded] = useState('')
  const [query, setQuery] = useState<WorkQuery>({})
  const [page, setPage] = useState<WorkPage>()
  const [searchError, setSearchError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const searching = !!(query.workspaceId || query.query || query.since || query.backend || query.status)
  const [groupLimit, setGroupLimit] = useState(5)
  useEffect(() => {
    if (!api?.searchHistory) return
    let timer: ReturnType<typeof setTimeout>
    const notify = ({ workspaceId }: { workspaceId: string }) => {
      if (!workspaceIds.includes(workspaceId)) return
      clearTimeout(timer)
      timer = setTimeout(() => setRefresh(n => n + 1), 200)
    }
    const stop = api.onChanged?.(notify)
    const off = api.onScheduleChanged?.(notify)
    return () => { clearTimeout(timer); stop?.(); off?.() }
  }, [api, workspaceIds])
  useEffect(() => {
    if (!api?.searchHistory) return
    let disposed = false
    const timer = setTimeout(() => {
      void api.searchHistory(query).then(result => {
        if (disposed) return
        if (query.offset && query.offset >= result.total) {
          setQuery({ ...query, offset: Math.max(0, Math.ceil(result.total / 20) - 1) * 20 })
          return
        }
        setPage(result)
        setSearchError('')
      }).catch(error => { if (!disposed) { setSearchError(String(error)); setPage(undefined) } })
    }, query.query ? 180 : 0)
    return () => { disposed = true; clearTimeout(timer) }
  }, [api, query, workspaceIds, refresh])
  useEffect(() => {
    let current = true
    if (!api || (searchable && !focus)) return
    const ids = searchable ? workspaceIds.filter(id => id === focus?.workspaceId) : workspaceIds
    // A group can refer to an older work outside the current filters and page.
    if (searchable && focus) setQuery({})
    const load = async (id: string) => {
      let project: HistoryProject
      try { project = { works: (await api.snapshot(id)).works } }
      catch (reason) { project = { works: [], error: String(reason) } }
      if (current) setProjects(previous => new Map(previous).set(id, project))
    }
    const read = async () => {
      for (let i = 0; current && i < ids.length; i += 4) await Promise.all(ids.slice(i, i + 4).map(load))
    }
    setProjects(previous => new Map([...previous].filter(([id]) => ids.includes(id))))
    void read()
    return () => { current = false }
  }, [api, workspaceIds, focus, searchable])

  const fallback = workspaces.flatMap(row => (projects.get(row.id)?.works ?? []).map(work => ({ work, workspace: row })))
    .sort((a, b) => b.work.updatedAt - a.work.updatedAt)
  const records = searchable ? (page?.works ?? []).flatMap(hit => {
    const workspace = workspaces.find(row => row.id === hit.workspaceId)
    return workspace ? [{ work: { ...hit, id: hit.workId }, workspace }] : []
  }) : fallback
  const requested = focus && !focus.target ? scopedWorkKey(focus.workspaceId, focus.workId) : undefined
  const pinned = !searching && fallback.find(r => scopedWorkKey(r.workspace.id, r.work.id) === (requested ?? expanded))
  const visible = pinned && !records.some(r => r.work.id === pinned.work.id && r.workspace.id === pinned.workspace.id)
    ? [pinned, ...records] : records
  const related = groups.filter(g => matchesWorkGroup(g, query))
  const errors = workspaces.flatMap(row => {
    const error = projects.get(row.id)?.error
    return error ? [workspaces.length > 1 ? row.label + ' · ' + error : error] : []
  })
  const complete = !searchable ? workspaces.every(row => projects.has(row.id))
    : focus ? !searching && projects.has(focus.workspaceId) : !!page
  const loadError = api ? [groupError, searchError, ...errors].filter(Boolean).join('\n') : t('superagent.historyUnavailable')
  const titles = new Set<string>(), repeatedTitles = new Set<string>()
  for (const { work } of records) {
    if (titles.has(work.title)) repeatedTitles.add(work.title)
    titles.add(work.title)
  }
  // Retired work has no native Worker. Reveal its saved input and report in place.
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
    {api && (current || visible.length || searching || groups.length || page?.unavailable.length) ? <div className={styles.list}>
      <header className={styles.header}><h2>{t('superagent.history')}</h2>{back}</header>
      {loadError && <p role="alert">{loadError}</p>}
      {searchable && <HistoryFilters query={query} total={page?.total ?? 0} change={value => {
        setQuery(value); setExpanded(''); setPage(undefined); setGroupLimit(5)
      }} />}
      {!!page?.unavailable.length && <p role="alert">{t('continuity.missing')}</p>}
      {related.length > 0 && <>
        <h3 className={styles.archive}>{t('continuity.groups')}</h3>
        {related.slice(0, groupLimit).map(group => <GroupCard key={group.id} group={group} parent={groups.find(g => g.id === group.parentId)?.title} />)}
        {related.length > groupLimit && <Button size="small" onClick={() => setGroupLimit(n => n + 5)}>{t('superagent.more')}</Button>}
      </>}
      {current && !searching && <>
        <SuperAgentWorkHeader />
        <SuperAgentWork conversationId={conversationId} />
      </>}
      {!!visible.length && (current || related.length > 0) && <h3 className={styles.archive}>{t('superagent.archive')}</h3>}
      {searching && page && !page.total && !related.length && <p role="status">{t('continuity.noResults')}</p>}
      {visible.map(({ work, workspace }) => {
        const key = scopedWorkKey(workspace.id, work.id)
        return <div className={styles.work} key={key} data-workspace-id={workspace.id}>
          <button className={styles.workButton} data-saved-work={key} type="button" aria-expanded={expanded === key} title={workspace.label}
            onClick={() => setExpanded(expanded === key ? '' : key)}>
            <span className={styles.description}>{work.title}{workspaces.length > 1 && (searchable || repeatedTitles.has(work.title)) && ' · ' + workspace.label}
              {'workId' in work && <>
                <small className={styles.phase}>{[
                  work.closed ? t('superagent.phase.closed') : work.state && t('superagent.phase.' + work.state),
                  work.backend && (work.backend === 'claude' ? 'Claude' : 'Codex'),
                  repeatedTitles.has(work.title) && work.id.slice(0, 8),
                ].filter(Boolean).join(' · ')}</small>
                <small className={styles.snippet}>{work.summary || work.goal}</small>
              </>}
            </span>
            <time>{new Date(work.updatedAt).toLocaleDateString(i18n.language)}</time>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          {expanded === key && <WorkDetails revision={work.revision} api={api} workspaceId={workspace.id} workId={work.id}
            groups={groups} conversationId={conversationId} onBack={onBack} />}
        </div>
      })}
      {page && (!!query.offset || page.nextOffset !== null) && <div className={styles.pages}>
        <Button disabled={!query.offset} onClick={() => setQuery({ ...query, offset: Math.max(0, (query.offset ?? 0) - 20) })}>{t('continuity.prev')}</Button>
        <Button disabled={page.nextOffset === null} onClick={() => setQuery({ ...query, offset: page.nextOffset ?? 0 })}>{t('continuity.next')}</Button>
      </div>}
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

function WorkDetails({ api, workspaceId, workId, revision, groups, conversationId, onBack }: {
  api: SuperAgentAPI; workspaceId: string; workId: string; revision: number; groups: WorkGroup[]; conversationId: string; onBack: () => void
}) {
  const { t, i18n } = useTranslation('janus')
  const presentation = useSuperAgentPresentation()
  const [detail, setDetail] = useState<SuperAgentWorkDetail>()
  const [resourceId, setResourceId] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api.workDetail(workspaceId, workId)
      .then(value => { if (current) { setDetail(value); setError('') } })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [api, workspaceId, workId, revision])

  return <div className={styles.detail}>
    {error ? <p role="alert">{error}</p> : !detail ? <p role="status">{t('common:status.loading')}</p> : <>
      {detail.work.goal && <p>{detail.work.goal}</p>}
      {typeof api.inspectHistory === 'function' && <WorkTimeline detail={detail} conversationId={conversationId} groups={groups} showPlan={onBack} />}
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
