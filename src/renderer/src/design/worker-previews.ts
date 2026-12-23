import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { parseWorkerReport } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { readWorkerPreview, superAgentDesignViewRequest, workerPreviewReference } from '../../../shared/conversation-capabilities'
import { DESIGN_VIEW } from '../../../shared/design/plugin'
import type { SuperAgentWorkerSnapshot } from '../../../shared/superagent-worker'
import { getLeafPanes } from '@/lib/workspace-pane'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { openSuperAgentDesign } from './open-preview'
import { useSuperAgentDesignTarget, type SuperAgentDesignTarget } from './session-state'

export interface WorkerPreview { target: SuperAgentDesignTarget & { workId: string }; source: string; label: string; requestId: string; executionId?: string }
export const useLiveWorkerPreviews = create<{ entries: WorkerPreview[] }>(() => ({ entries: [] }))

function rememberWorkerPreviews(items: WorkerPreview[]) {
  const [item] = items
  if (!item) return
  useLiveWorkerPreviews.setState(({ entries }) => ({
    entries: [...items, ...entries.filter(old => old.target.workspaceId !== item.target.workspaceId ||
      old.target.workId !== item.target.workId || old.target.conversationId !== item.target.conversationId ||
      old.executionId !== item.executionId)].slice(0, 40),
  }))
}

export function reportPreviewArtifacts(text: string) {
  const document = parseWorkerReport(text)
  if (!document) return []
  return document.report.artifacts.flatMap(item => {
    const preview = readWorkerPreview(item.reference)
    return preview ? [{ ...preview, label: item.label === item.reference ? preview.source : item.label }] : []
  })
}

export async function workerReportPreviews(workspaceId: string, workId: string, resourceId: string, conversationId: string, verifyInput = false): Promise<WorkerPreview[]> {
  const api = window.electron.superAgent
  if (!api) return []
  const resource = await api.readResource(workspaceId, resourceId)
  const artifacts = reportPreviewArtifacts(resource.text)
  if (!artifacts.length) return []
  const detail = await api.workDetail(workspaceId, workId)
  const report = detail.reports.find(row => row.resourceId === resourceId && row.workId === workId)
  const execution = detail.executions.find(row => row.id === report?.executionId && row.workId === workId)
  if (!report || !execution) return []
  if (verifyInput) {
    const { work } = detail
    if (work.latestReportId !== report.id || work.latestExecutionId !== execution.id || work.closedAt !== null ||
        work.assignment && report.assignmentRevision !== work.assignment.revision) return []
    const input = detail.inputs.find(row => row.id === (work.assignment?.inputId ?? work.sourceInputId))
    if (!input || !report.availableInputIds?.includes(input.id)) return []
    const original = await api.readResource(workspaceId, input.resourceId)
    for (let index = artifacts.length - 1; index >= 0; index -= 1) {
      if (!original.text.includes(workerPreviewReference(artifacts[index].requestId))) artifacts.splice(index, 1)
    }
    if (!artifacts.length) return []
  }
  const environment = await api.environments(workspaceId).catch(() => undefined)
  const branch = environment?.environments.find(row => row.workId === workId && row.checkout.path === execution.cwd)?.checkout.branch
  const target = { workspaceId, worktree: execution.cwd, conversationId, workId, title: detail.work.title, branch }
  const unique = new Map<string, WorkerPreview>()
  for (const artifact of artifacts) {
    if (!unique.has(artifact.source)) unique.set(artifact.source, { target, executionId: execution.id, ...artifact })
  }
  return [...unique.values()]
}

export function workerDesignInstruction(requestId: string): string {
  return 'Use the JanusX Design preview for this request. Pass the following preview requirement and reference prefix to the Worker doing the work. '
    + 'For changes, first complete the requested edit and prepare a viewable result. For viewing only, locate the existing target without starting unrelated changes. '
    + 'When the target is ready, run node with the script path in JANUSX_DESIGN_CLIENT and the preview reference as its only argument. '
    + 'Use the same reference and a readable label in the final janus_worker.report_work artifacts. The reference begins with '
    + workerPreviewReference(requestId)
    + ' followed immediately by the exact worktree-relative JSX, TSX, Vue or HTML file or the running localhost page URL. Report inability to preview explicitly.'
}

function hasDesign(tree: ReturnType<typeof useGlobalToolsStore.getState>['paneTree']) {
  return getLeafPanes(tree).some(pane => pane.tabs.some(tab => tab.type === 'extension' && tab.viewId === DESIGN_VIEW))
}

export function useWorkerPreviews(conversationId: string, workspaceId: string | null, visible: boolean, topicIds: string[]) {
  const tickets = useRef(new Map<string, { workId?: string; workspaceId: string; conversationId: string; automatic: boolean }>())
  const seen = useRef(new Set<string>())
  const latest = useRef({ workspaceId, conversationId, visible, topicIds })
  latest.current = { workspaceId, conversationId, visible, topicIds }
  const [previews, setPreviews] = useState<WorkerPreview[]>([])
  useEffect(() => {
    for (const ticket of tickets.current.values()) if (ticket.workspaceId !== workspaceId || ticket.conversationId !== conversationId) ticket.automatic = false
    seen.current.clear()
    setPreviews([])
  }, [workspaceId, conversationId])
  useEffect(() => {
    if (!visible) for (const ticket of tickets.current.values()) ticket.automatic = false
  }, [visible])
  useEffect(() => useSuperAgentDesignTarget.subscribe((next, previous) => {
    if (next.target !== previous.target) for (const ticket of tickets.current.values()) ticket.automatic = false
  }), [])
  useEffect(() => useGlobalToolsStore.subscribe((next, previous) => {
    if (next.collapsed && !previous.collapsed || previous.focused && !next.focused ||
      next.focusedTabId !== previous.focusedTabId && next.focusedTabId !== 'superagent' ||
      next.paneTree !== previous.paneTree && hasDesign(previous.paneTree) && !hasDesign(next.paneTree)) {
      for (const ticket of tickets.current.values()) ticket.automatic = false
    }
  }), [])
  useEffect(() => {
    const api = window.electron.superAgent
    if (!api || !workspaceId) return
    let active = true
    const accept = (items: WorkerPreview[]) => {
      if (!active || latest.current.conversationId !== conversationId || latest.current.workspaceId !== workspaceId) return
      const admitted = items.filter(item => {
        const pending = tickets.current.get(item.requestId)
        return pending && pending.workspaceId === workspaceId && pending.conversationId === conversationId
          && (!pending.workId || pending.workId === item.target.workId)
      })
      if (!admitted.length) return
      const first = admitted[0]
      rememberWorkerPreviews(admitted)
      setPreviews(previous => [...admitted, ...previous.filter(item => item.target.workId !== first.target.workId)].slice(0, 20))
      const ticket = tickets.current.get(first.requestId)
      if (ticket?.automatic) {
        ticket.automatic = false
        const tools = useGlobalToolsStore.getState()
        if (latest.current.visible && !tools.collapsed && (!tools.focusedTabId || tools.focused && tools.focusedTabId === 'superagent')) {
          openSuperAgentDesign(first.target, first.source)
        }
      }
    }
    const observe = (worker: SuperAgentWorkerSnapshot) => {
      const report = worker.report
      if (worker.workspaceId !== workspaceId || !report || seen.current.has(report.resourceId)) return
      if (![...tickets.current.values()].some(ticket => ticket.workspaceId === workspaceId &&
        ticket.conversationId === conversationId && (!ticket.workId || ticket.workId === worker.workId))) return
      seen.current.add(report.resourceId)
      if (seen.current.size > 256) seen.current.delete(seen.current.values().next().value!)
      void workerReportPreviews(workspaceId, worker.workId, report.resourceId, conversationId, true).then(items => {
        if (active) accept(items)
      }).catch(() => { seen.current.delete(report.resourceId) })
    }
    const removePreviewListener = window.electron.design?.onWorkerPreview?.(event => {
      const ticket = tickets.current.get(event.requestId)
      if (event.workspaceId !== workspaceId || (event.conversationId !== conversationId && !latest.current.topicIds.includes(event.conversationId))) return
      if (!event.passive && (!ticket || ticket.workspaceId !== event.workspaceId || ticket.conversationId !== conversationId || ticket.workId && ticket.workId !== event.workId)) return
      const { source, requestId, executionId, passive, ...work } = event
      const item = { target: { ...work, conversationId }, executionId, source, requestId, label: superAgentDesignViewRequest(work.title)?.name || work.title }
      if (passive) rememberWorkerPreviews([item])
      else accept([item])
    })
    const unsubscribe = api.onWorkerChanged(observe)
    return () => { active = false; unsubscribe(); removePreviewListener?.() }
  }, [workspaceId, conversationId])
  return {
    previews,
    begin(workId: string | undefined, automatic: boolean) {
      if (!workspaceId) throw new Error('A project is required for Worker previews')
      for (const ticket of tickets.current.values()) ticket.automatic = false
      const requestId = crypto.randomUUID()
      tickets.current.set(requestId, { workspaceId, conversationId, workId, automatic })
      if (tickets.current.size > 32) tickets.current.delete(tickets.current.keys().next().value!)
      return requestId
    },
    cancel(requestId: string) { tickets.current.delete(requestId) },
  }
}
