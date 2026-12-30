import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { pendingReportQuestion } from '@janus-agent/janus-agent/superagent/contracts/superagent'
import type { WorkerAdvice } from '../../../../shared/worker-advice'
import type { SuperAgentAPI } from '../../../../shared/ipc/superagent'
import type { SuperAgentWorkDetail } from '../../../../shared/superagent'
import type { SuperAgentEnvironment, SuperAgentGitOperation } from '../../../../shared/superagent-environment'
import type { SuperAgentScheduleEntry, SuperAgentScheduleSnapshot } from '../../../../shared/superagent-scheduling'
import type { SuperAgentWorkerSnapshot } from '../../../../shared/superagent-worker'
import type { SuperAgentWorkflow, SuperAgentWorkflowNode } from '../../../../shared/superagent-workflow'
import { useSuperAgentWorkspaceIds, useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import { useSuperAgentUIStore } from '../../stores/superagent-ui'
import { implementationHistory, indexWorkDetails } from './workDetailSnapshot'
import { workerHeadline } from './workerPresentation'
import { useSuperAgentAvailability } from './useSuperAgentAvailability'

export interface WorkView {
  detail: SuperAgentWorkDetail
  analysis?: { work: SuperAgentWorkDetail['work']; report: SuperAgentWorkDetail['reports'][number] }
  report?: string
  environment?: SuperAgentEnvironment
  operation?: SuperAgentGitOperation
  schedule?: SuperAgentScheduleEntry
  node?: SuperAgentWorkflowNode
  workflow?: SuperAgentWorkflow
  worker?: SuperAgentWorkerSnapshot
  advice?: WorkerAdvice[]
  workspaceLabel?: string
}

export type WorkflowView = SuperAgentWorkflow & { sourceEventId?: string }

interface ProjectWork {
  results: WorkView[]
  views: WorkView[]
  advice?: WorkerAdvice[]
  workers: SuperAgentWorkerSnapshot[]
  workflows: WorkflowView[]
  schedule?: SuperAgentScheduleSnapshot
  total: number
  error: string
  order: number
}

const emptyProject: ProjectWork = { results: [], views: [], workers: [], workflows: [], total: 0, error: '', order: 0 }

async function readProjectWork(api: SuperAgentAPI, workspaceId: string, limit: number, current: () => boolean) {
  const [snapshot, live, environments, scheduled, plans] = await Promise.all([
    api.snapshot(workspaceId), api.workers(workspaceId), api.environments(workspaceId), api.schedule(workspaceId),
    api.workflows?.(workspaceId),
  ])
  if (!current()) return
  // Workflow inputs are store IDs. The original event identifies the chat
  // message, even after an amendment changes the authorization input.
  const inputs = new Map(plans?.workflows.length ? snapshot.inputs?.map(input => [input.id, input]) : [])
  const flows = (plans?.workflows ?? []).map(flow => {
    const source = inputs.get(flow.sourceInputId)
    return source && source.workspaceId === workspaceId && flow.workspaceId === workspaceId &&
      source.conversationId === flow.conversationId ? { ...flow, sourceEventId: source.eventId } : flow
  })
  const workflowWorkIds = new Set(flows.flatMap(flow => flow.nodes.flatMap(node => node.workId ? [node.workId] : [])))
  const { folded, history } = implementationHistory(snapshot, new Set([
    ...workflowWorkIds, ...live.filter(row => !row.stopConfirmed).map(row => row.workId),
    ...scheduled.entries.filter(row => !['ready', 'idle', 'stopped', 'closed', 'failed'].includes(row.status)).map(row => row.workId),
    ...environments.operations.filter(row => row.status === 'pending').map(row => row.workId),
  ]))
  const focus = useSuperAgentUIStore.getState().workFocus
  const resident = snapshot.works.filter(work => {
    if (folded.has(work.id)) return false
    if (work.closedAt === null && work.id === focus?.workId && workspaceId === focus.workspaceId) return true
    if (workflowWorkIds.has(work.id)) return true
    if (pendingReportQuestion(work, snapshot.reports)) return true
    const worker = live.find(row => row.workId === work.id && row.retiredAt === undefined)
    const arranged = scheduled.entries.find(row => row.workId === work.id)
    if (work.closedAt === null && environments.operations.some(row => row.workId === work.id && row.status === 'pending')) return true
    return worker ? work.closedAt === null || !worker.stopConfirmed
      : work.closedAt === null && arranged && ['queued', 'paused', 'cancelled', 'awaiting-approval', 'starting', 'interrupted', 'failed', 'blocked'].includes(arranged.status)
  })
  // Pagination must never hide an unanswered request or an explicitly located work.
  const selected = resident.sort((a, b) => Number(a.closedAt !== null) - Number(b.closedAt !== null) || b.createdAt - a.createdAt)
    .filter((work, index) => index < limit || (work.id === focus?.workId && workspaceId === focus.workspaceId) || !!pendingReportQuestion(work, snapshot.reports)
      || workflowWorkIds.has(work.id)
      || environments.operations.some(row => row.workId === work.id && row.status === 'pending')
      || scheduled.entries.some(row => row.workId === work.id && ['queued', 'paused', 'starting', 'interrupted', 'failed', 'blocked'].includes(row.status))
      || live.some(row => row.workId === work.id && !row.stopConfirmed)
      || live.some(row => row.workId === work.id && !row.restored && !row.stopConfirmed &&
        (row.conversation.approvals.length || row.conversation.questions?.some(question => question.status === 'pending')
          || row.commitRequest?.status === 'pending' || row.conversation.startup || row.conversation.needsTerminal)))
  // Rehydrate settled work from this same snapshot. Results do not keep a
  // process resident, consume a management page or turn on periodic polling.
  const project = indexWorkDetails(snapshot, workspaceId)
  const selectedIds = new Set(selected.map(row => row.id))
  const ready = new Map(scheduled.entries.filter(row => row.status === 'ready').map(row => [row.workId, row]))
  const completed = snapshot.works.filter(work => work.closedAt === null && work.latestReportId && ready.has(work.id) &&
    !workflowWorkIds.has(work.id) && !folded.has(work.id) && !selectedIds.has(work.id))
  const results: WorkView[] = []
  for (const work of completed) {
    const schedule = ready.get(work.id)
    const detail = project ? project(work) : await api.workDetail(workspaceId, work.id)
    if (!current()) return
    const report = detail.reports.find(row => row.id === work.latestReportId)
    if (report?.kind !== 'ready' || report.executionId !== work.latestExecutionId ||
        (work.assignment && (work.assignment.revision !== report.assignmentRevision ||
          !report.availableInputIds?.includes(work.assignment.inputId)))) continue
    results.push({ detail, schedule, analysis: history.get(work.id),
      environment: environments.environments?.find(row => row.workId === work.id && row.removedAt === null && row.releasedAt === undefined) })
  }
  const cards = await Promise.all(selected.map(async work => {
    const detail = project ? project(work) : await api.workDetail(workspaceId, work.id)
    const report = detail.reports.find(row => row.id === work.latestReportId)
    const workflow = flows.find(flow => flow.nodes.some(node => node.workId === work.id))
    return { detail, report: report?.summary, analysis: history.get(work.id),
      workflow, node: workflow?.nodes.find(node => node.workId === work.id),
      environment: environments.environments?.find(row => row.workId === work.id && row.removedAt === null && row.releasedAt === undefined),
      operation: environments.operations.find(row => row.workId === work.id && row.status === 'pending'),
      schedule: scheduled.entries.find(row => row.workId === work.id) }
  }))
  return { results, views: cards, workers: live, schedule: scheduled, workflows: flows, total: resident.length, error: plans?.diagnostic || scheduled.diagnostic || '' }
}

export function useSuperAgentWorkFeed(enabled: boolean) {
  const workspaces = useSuperAgentWorkspaces()
  const workspaceIds = useSuperAgentWorkspaceIds(workspaces)
  const available = useSuperAgentAvailability(null, enabled && workspaceIds.length > 0)
  const api = enabled && available ? window.electron?.superAgent : undefined
  const workFocus = useSuperAgentUIStore(state => state.workFocus)
  const [projects, setProjects] = useState(new Map<string, ProjectWork>())
  const [limit, setLimit] = useState(10)
  const refreshProject = useRef<(id: string, focusWorkId?: string) => Promise<void>>()
  const sequence = useRef(0)
  const refresh = useCallback(async (id: string) => { await refreshProject.current?.(id) }, [])

  useLayoutEffect(() => {
    if (!api || !workspaceIds.length) {
      setProjects(new Map())
      return
    }
    let active = true
    type Source = { read: number; advice: number; streaming?: Set<string>; dirty: boolean; visible: Set<string>; poll: boolean }
    const sources = new Map<string, Source>(workspaceIds.map(id => [id, { read: 0, advice: 0, dirty: false, visible: new Set<string>(), poll: true }]))
    const pending = new Map<string, number>()
    const lastRead = new Map<string, number>()
    setProjects(previous => new Map([...previous].filter(([id]) => sources.has(id))))
    const update = (id: string, change: (previous: ProjectWork) => ProjectWork) => setProjects(previous => {
      if (!active) return previous
      return new Map(previous).set(id, change(previous.get(id) ?? emptyProject))
    })
    // Optional suggestions must never delay the question, controls or live output.
    const readAdvice = async (id: string) => {
      const source = sources.get(id)
      if (!api.advice || !active || !source) return
      const request = ++source.advice
      const advice = await api.advice(id).catch(() => [])
      if (active && source.advice === request) update(id, previous => ({ ...previous, advice }))
    }
    const read = async (id: string, focusWorkId?: string) => {
      const source = sources.get(id)
      if (!active || !source || (focusWorkId && source.visible.has(focusWorkId))) return
      const revision = ++source.read, order = ++sequence.current
      const streaming = new Set<string>()
      source.streaming = streaming
      source.dirty = false
      const timer = pending.get(id)
      if (timer !== undefined) window.clearTimeout(timer)
      pending.delete(id)
      const current = () => active && source.read === revision
      try {
        const result = await readProjectWork(api, id, limit, current)
        if (!result || !current()) return
        source.visible = new Set(result.views.map(row => row.detail.work.id))
        source.poll = !!(result.total || result.workflows.length || result.error)
        // A turn can stream while this project snapshot is in flight. Preserve
        // only those Workers, so a sibling's fresh result is still published.
        update(id, previous => ({ ...result, advice: previous.advice, order, workers: streaming.size ? [
          ...result.workers.filter(row => !streaming.has(row.workId)),
          ...previous.workers.filter(row => streaming.has(row.workId)),
        ] : result.workers }))
      } catch (reason) {
        if (!current()) return
        source.poll = true
        update(id, previous => ({ ...previous, error: String(reason) }))
      } finally {
        if (current()) {
          source.streaming = undefined
          if (source.dirty) onChange({ workspaceId: id })
        }
      }
    }
    refreshProject.current = read
    // Bound initial fan-out. Subsequent changes only reread the project that emitted them.
    const readBatch = async (ids: string[]) => {
      for (let i = 0; active && i < ids.length; i += 4) await Promise.all(ids.slice(i, i + 4).map(id => {
        void readAdvice(id)
        return read(id)
      }))
    }
    // Keep original inputs, reports and manual actions immediate. Only combine
    // schedule, workflow and environment notifications for the same workspace.
    const onRecord = ({ workspaceId }: { workspaceId: string }) => {
      if (!active || !sources.has(workspaceId)) return
      lastRead.set(workspaceId, performance.now())
      void read(workspaceId)
    }
    const onChange = ({ workspaceId }: { workspaceId: string }) => {
      const source = sources.get(workspaceId)
      if (!active || !source) return
      // Keep one trailing metadata read per project. If IPC is slower than
      // the event stream, superseding every in-flight read starves the board.
      if (source.streaming) { source.dirty = true; return }
      if (pending.has(workspaceId)) return
      const delay = 32 - (performance.now() - (lastRead.get(workspaceId) ?? -Infinity))
      if (delay <= 0) onRecord({ workspaceId })
      else pending.set(workspaceId, window.setTimeout(() => onRecord({ workspaceId }), Math.ceil(delay)))
    }
    const records = api.onChanged(onRecord), environments = api.onEnvironmentsChanged(onChange)
    const scheduling = api.onScheduleChanged(onChange), workflows = api.onWorkflowsChanged?.(onChange)
    const advice = api.onAdviceChanged?.(({ workspaceId }) => { void readAdvice(workspaceId) })
    const runtime = api.onWorkerChanged(worker => {
      const source = sources.get(worker.workspaceId)
      if (!active || !source) return
      source.streaming?.add(worker.workId)
      update(worker.workspaceId, previous => ({ ...previous, workers: worker.retiredAt !== undefined
        ? previous.workers.filter(row => row.workId !== worker.workId || row.executionId !== worker.executionId)
        : [...previous.workers.filter(row => row.workId !== worker.workId), worker] }))
      if (worker.retiredAt !== undefined) void read(worker.workspaceId)
      else if (!source.visible.has(worker.workId)) onChange(worker)
    })
    void readBatch(workspaceIds)
    const timer = window.setInterval(() => {
      void readBatch(workspaceIds.filter(id => sources.get(id)?.poll))
    }, 30_000)
    return () => {
      active = false
      refreshProject.current = undefined
      window.clearInterval(timer)
      for (const timer of pending.values()) window.clearTimeout(timer)
      pending.clear()
      records(); environments(); scheduling(); workflows?.(); advice?.(); runtime()
    }
  }, [api, workspaceIds, limit])
  useEffect(() => {
    if (workFocus && !workFocus.handled) void refreshProject.current?.(workFocus.workspaceId, workFocus.workId)
  }, [workFocus])

  const feed = useMemo(() => {
    const views: WorkView[] = [], results: WorkView[] = [], workflows: WorkflowView[] = [], errors: string[] = []
    const schedules = new Map<string, SuperAgentScheduleSnapshot>()
    const titleOwners = new Map<string, string>(), ambiguousTitles = new Set<string>()
    const trackTitle = (title: string, workspaceId: string) => {
      const previous = titleOwners.get(title)
      if (previous && previous !== workspaceId) ambiguousTitles.add(title)
      titleOwners.set(title, workspaceId)
    }
    let latest: ProjectWork | undefined, total = 0, settled = 0
    for (const workspace of workspaces) {
      const data = projects.get(workspace.id)
      if (!data) continue
      const workspaceLabel = workspaces.length > 1 ? workspace.label : undefined
      for (const result of data.results) results.push({ ...result, workspaceLabel })
      for (const view of data.views) {
        const worker = data.workers.find(row => row.workId === view.detail.work.id)
        const advice = data.advice?.filter(row => row.workId === view.detail.work.id)
        views.push({ ...view, workspaceLabel, worker, advice })
        trackTitle(workerHeadline(view.detail.work.title, worker), workspace.id)
      }
      for (const flow of data.workflows) {
        workflows.push(flow)
        trackTitle(flow.title, workspace.id)
      }
      total += data.total
      if (data.schedule || data.error) settled++
      if (data.error) errors.push(workspaceLabel ? workspaceLabel + ' · ' + data.error : data.error)
      if (data.schedule) {
        schedules.set(workspace.id, data.schedule)
        if (!latest || data.order > latest.order) latest = data
      }
    }
    // Capacity is global in every scheduler response. Keep a single recent reading.
    return { results, views, workflows, ambiguousTitles, schedules, schedule: latest?.schedule, total, settled, error: errors.join('\n') }
  }, [workspaces, projects])
  const loading = enabled && workspaceIds.length > 0 && (available === undefined || (!!api && !feed.views.length && !feed.workflows.length && !feed.error && feed.settled < workspaceIds.length))
  return { api, workspaces, loading, ...feed, setLimit, refresh }
}
