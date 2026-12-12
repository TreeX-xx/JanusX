import { hasOpenSuperAgent, useSuperAgentEnabled, useSuperAgentWorkspaceIds, useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import { useEffect } from 'react'
import { useSuperAgentAvailability } from './useSuperAgentAvailability'
import i18n from '@/i18n'
import { connectWorkerInbox } from './workerInboxSync'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { getLeafPanes } from '@/lib/workspace-pane'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { openSuperAgent } from '@/lib/superagent-navigation'
import type { SuperAgentWorkerSnapshot } from '../../../../shared/superagent-worker'

/** Application-owned subscriptions survive pane collapse, tab closure and workspace navigation. */
export function useSuperAgentNotices() {
  const optedIn = useSuperAgentUIStore(state => state.started)
  const enabled = useSuperAgentEnabled()
  const available = useSuperAgentAvailability(undefined, optedIn && enabled)
  const workspaceIds = useSuperAgentWorkspaceIds(useSuperAgentWorkspaces())
  useEffect(() => {
    const api = window.electron?.superAgent
    if (available && api?.inbox) return connectWorkerInbox(api, workspaceIds)
  }, [available, workspaceIds])
  useEffect(() => {
    if (enabled) {
      if (useSuperAgentUIStore.getState().restoreTab && !hasOpenSuperAgent()) openSuperAgent()
      return
    }
    const tools = useGlobalToolsStore.getState()
    for (const pane of getLeafPanes(tools.paneTree)) {
      for (const tab of pane.tabs) if (tab.type === 'superagent') tools.closePaneTab(pane.id, tab.id, 'unavailable')
    }
  }, [enabled])
  useEffect(() => {
    const api = window.electron?.superAgent
    if (!api || !available) return
    let disposed = false
    const environmentVersions = new Map<string, number>()
    const add = useSuperAgentUIStore.getState().addNotice
    const publishWorker = async (worker: SuperAgentWorkerSnapshot, baseline = false) => {
      if (!workspaceIds.includes(worker.workspaceId) || worker.retiredAt !== undefined || worker.restored || worker.stopConfirmed || worker.phase === 'failed') return
      const request = worker.conversation.questions?.find(row => row.status === 'pending')
      const approval = worker.conversation.approvals[0]
      const commit = worker.commitRequest?.status === 'pending' ? worker.commitRequest : undefined
      if (!request && !approval && !commit && !worker.conversation.needsTerminal) return
      const detail = await api.workDetail(worker.workspaceId, worker.workId)
      if (disposed || detail.work.latestExecutionId !== worker.executionId || detail.work.closedAt !== null) return
      const identity = request ? `question:${request.id}:${request.version}` : approval ? `approval:${approval.id}` : commit ? `commit:${commit.id}` : 'unsupported'
      add({ id: `superagent-native:${worker.executionId}:${identity}`, workspaceId: worker.workspaceId, workId: worker.workId,
        conversationId: worker.conversationId, title: detail.work.title, kind: 'question',
        summary: worker.diagnostic ?? i18n.t('janus:superagent.decisionNeeded'), createdAt: Date.now(), silent: baseline })
    }
    const refreshEnvironments = async (workspaceId: string, baseline = false) => {
      const version = (environmentVersions.get(workspaceId) ?? 0) + 1
      environmentVersions.set(workspaceId, version)
      const snapshot = await api.environments(workspaceId)
      for (const operation of snapshot.operations) {
        if (!['pending', 'failed', 'unknown', 'stale'].includes(operation.status)) continue
        const detail = await api.workDetail(workspaceId, operation.workId)
        if (disposed || environmentVersions.get(workspaceId) !== version) return
        const input = detail.inputs.find(row => row.id === detail.work.sourceInputId)
        if (detail.work.closedAt !== null || !input) continue
        add({ id: `superagent-git:${operation.id}:${operation.status}`, workspaceId, workId: operation.workId,
          conversationId: input.conversationId, title: detail.work.title, kind: operation.status === 'pending' ? 'question' : 'failure',
          summary: operation.message ?? i18n.t(`janus:superagent.gitOperation.${operation.plan.kind}`),
          createdAt: operation.finishedAt ?? operation.createdAt, silent: baseline })
      }
    }
    const logFailure = (error: unknown) => { if (!disposed) console.error('[superagent] notification read failed', error) }
    for (const id of workspaceIds) {
      void refreshEnvironments(id, true).catch(logFailure)
      void api.workers(id).then(workers => Promise.all(workers.map(worker => publishWorker(worker, true)))).catch(logFailure)
    }
    const workers = api.onWorkerChanged(worker => { void publishWorker(worker).catch(logFailure) })
    const environments = api.onEnvironmentsChanged(change => {
      if (workspaceIds.includes(change.workspaceId)) void refreshEnvironments(change.workspaceId).catch(logFailure)
    })
    return () => { disposed = true; workers(); environments() }
  }, [available, workspaceIds])
}
