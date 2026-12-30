// weave:agent-superagent-continuity
import { useEffect, useState } from 'react'
import type { SuperAgentSnapshot } from '../../../../shared/superagent'
import { inHistoryList, type WorkHit, type WorkPage, type WorkQuery } from '../../../../shared/work-continuity'
import { useSuperAgentWorkspaceIds } from '@/lib/superagent-plugin'
import type { WorkView } from './useSuperAgentWorkFeed'
import { scopedWorkKey } from './SuperAgentPresentation'

export type Project = { id: string; label: string }
export const recordKey = (row: WorkHit) => scopedWorkKey(row.workspaceId, row.workId)

export function historyRow({ work, reports, executions }: Pick<WorkView['detail'], 'work' | 'reports' | 'executions'>, project: string): WorkHit {
  const report = reports?.find(r => r.id === work.latestReportId && r.executionId === work.latestExecutionId)
  const run = executions?.find(e => e.id === work.latestExecutionId)
  return {
    workId: work.id, workspaceId: work.workspaceId, project, title: work.title, goal: work.goal,
    closed: work.closedAt != null, backend: run ? run.backend ?? 'codex' : work.workerBackend,
    revision: work.revision, updatedAt: work.updatedAt, rounds: reports?.length, result: report?.kind,
  }
}

type HistoryProject = { snapshot?: SuperAgentSnapshot; error?: string }

// Browsing is read-only. Load a single snapshot for a direct link outside
// the current page. Older hosts without indexed search still support recall.
export function useHistoryRecords(workspaces: readonly Project[], query: WorkQuery, change: (query: WorkQuery) => void,
  requested?: string) {
  const api = window.electron.superAgent
  const searchable = typeof api?.searchHistory === 'function'
  const workspaceIds = useSuperAgentWorkspaceIds(workspaces)
  const [projects, setProjects] = useState(new Map<string, HistoryProject>())
  const [page, setPage] = useState<WorkPage>()
  const [searchError, setSearchError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    if (!api) return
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
          change({ ...query, offset: Math.max(0, Math.ceil(result.total / 20) - 1) * 20 })
          return
        }
        setPage(result)
        setSearchError('')
      }).catch(error => { if (!disposed) { setSearchError(String(error)); setPage(undefined) } })
    }, query.query ? 180 : 0)
    return () => { disposed = true; clearTimeout(timer) }
  }, [api, query, workspaceIds, refresh, change])
  useEffect(() => {
    let current = true
    if (!api || (searchable && !requested)) return
    const ids = searchable ? workspaceIds.filter(id => id === requested) : workspaceIds
    const load = async (id: string) => {
      let project: HistoryProject
      try { project = { snapshot: await api.snapshot(id) } }
      catch (reason) { project = { error: String(reason) } }
      if (current) setProjects(previous => new Map(previous).set(id, project))
    }
    const read = async () => {
      for (let i = 0; current && i < ids.length; i += 4) await Promise.all(ids.slice(i, i + 4).map(load))
    }
    setProjects(previous => new Map([...previous].filter(([id]) => ids.includes(id))))
    void read()
    return () => { current = false }
  }, [api, workspaceIds, requested, searchable, refresh])

  const fallback = workspaces.flatMap(({ id, label }) => {
    const data = projects.get(id)?.snapshot
    return data?.works.map(work => historyRow({ work: { ...work, workspaceId: id },
      reports: data.reports?.filter(r => r.workId === work.id), executions: data.executions?.filter(e => e.workId === work.id) }, label)) ?? []
  }).sort((a,b) => b.updatedAt - a.updatedAt)
  const records = searchable ? (page?.works ?? []).flatMap(hit => {
    const workspace = workspaces.find(row => row.id === hit.workspaceId)
    return workspace && inHistoryList(hit, query.list) ? [{ ...hit, project: workspace.label }] : []
  }) : fallback.filter(hit => inHistoryList(hit, query.list))
  const errors = workspaces.flatMap(row => {
    const error = projects.get(row.id)?.error
    return error ? [row.label + ' · ' + error] : []
  })
  return { records, fallback, searchable, page, clear: () => setPage(undefined),
    complete: searchable ? !!page : workspaces.every(row => projects.has(row.id)),
    error: [searchError, ...errors].filter(Boolean).join('\n') }
}
