import { analysisRoute, implementationRoute, isAnalysis } from './worker-access'
import { implementationFor } from './worker-dispatch-intent'
import { checkCodexHistory } from './codex-history-health'
import { WorkerAdviceService } from './worker-advice'
import { WorkerReplies } from './worker-replies'
import { ParallelActivities } from './parallel-activities'
import { WorkHistory } from './work-history'
import { WorkGroups } from './work-groups'
import { SuperAgentStore } from './store'
import { PluginOrchestration, type SuperAgentActivation } from './plugin-orchestration'
import { SuperAgentService } from './service'
import type { WorkerSettingsEngines, WorkerSettingsStore } from './worker-settings'
import type { WorkerModelCatalog } from './worker-model-catalog'
import type { WorkerSettingsIdentity } from '../../../shared/superagent-worker-settings'
import { implementationPrefix, type SuperAgentWorkDetail, type WorkerBackend } from '../../../shared/superagent'
import { resolveWorkerBackend } from '../../../shared/superagent-worker-settings'
import { editorDelete, editorSave, preserveSource, ProjectWorkflowLibrary, saveProjectWorkflow } from './project-workflow-library'
import { SerialQueue } from '../../lib/atomic-file'
import type { WorkerPreviewBridge } from './worker-preview'
import { currentTaskDispatch, taskReceipts } from './worker-task-settings'
import { ProjectWorkflowKnowledge } from './project-workflow-knowledge'

// The Janus tool loop limits each model-facing result to 10,000 tokens, even
// on a large model. Leave headroom for receipts and transport metadata.
export const COORDINATOR_PAGE_TOKENS = 9_800

/** Desktop preference enforcement; scheduling and native delivery remain engine-owned. */
export class DesktopSuperAgentService extends SuperAgentService {
  readonly orchestration = new PluginOrchestration(() => this.activation)
  readonly advice = new WorkerAdviceService(this)
  readonly parallel = new ParallelActivities(this)
  readonly history = new WorkHistory(this)
  readonly replies = new WorkerReplies(this.store.directory)
  readonly groups = new WorkGroups(this)
  relatedTopics = (_workspaceId: string, conversationId: string) => new Set([conversationId])
  private readonly lookup: ConstructorParameters<typeof SuperAgentService>[1]
  constructor(...args: ConstructorParameters<typeof SuperAgentService>) {
    super(...args)
    this.lookup = args[1]
    this.workers?.subscribe(snapshot => this.replies.observe(snapshot))
    if (this.store instanceof SuperAgentStore) {
      this.store.beforeExecution = (scope, entry) => this.groups.beforeLaunch(scope, entry.workId, entry.cwd, entry.backend)
      this.store.beforeImplementation = async (scope, id, revision) => {
        const next = implementationFor(await this.store.snapshot(scope), id)
        if (next) throw Error('Continue the existing implementation with workId=' + next.id)
        const detail = await this.store.workDetail(scope, id)
        if (detail.work.revision !== revision || detail.work.closedAt !== null) throw Error('Analysis changed. Read its current card.')
        await this.checkWorkerIdle(detail, true)
      }
      this.store.groupInput = (scope, id) => !!this.groups.inputGoal(scope, id)
      this.store.reportPublished = report => this.history.published(report)
    }
  }
  async projectRoot(scope: string) {
    const path = await this.lookup(scope)
    if (!path) throw new Error('Project is unavailable')
    return path
  }
  readonly projectWorkflows = new ProjectWorkflowLibrary(this.store.directory)
  readonly projectWorkflowStarts = new SerialQueue()
  workspaceDirectory?: import('./workspace-directory').WorkspaceDirectory
  activation?: SuperAgentActivation
  removal?: import('./removal').SuperAgentRemoval
  workerPolicy?: WorkerSettingsStore
  workerSettings?: WorkerSettingsEngines
  workerCatalog?: WorkerModelCatalog
  workerPreviews?: WorkerPreviewBridge
  requireBackend?: (backend: WorkerBackend) => Promise<void>
  projectKnowledge?: ProjectWorkflowKnowledge
  bindProjectKnowledge(root: ConstructorParameters<typeof ProjectWorkflowKnowledge>[0]) {
    this.projectKnowledge = new ProjectWorkflowKnowledge(root, async () => Boolean((await this.workerPolicy?.policy())?.weave))
    if (this.workflows) this.workflows.knowledgeSource = this.projectKnowledge
  }
  // The editor submits the exact user-confirmed form. It never enters a chat or a Worker queue.
  editProjectWorkflow(action: 'save' | 'delete', value: unknown) {
    const edit = action === 'save' ? editorSave.parse(value) : editorDelete.parse(value)
    const { workspaceId, eventId, ...body } = edit
    const active = () => { this.removal?.assertAccepting(); this.activation?.signal.throwIfAborted() }
    return this.projectWorkflowStarts.run(async () => {
      active()
      const receipt = await this.submitInput({ workspaceId, eventId: 'workflow-editor:' + eventId, conversationId: 'project-workflow-library',
        text: JSON.stringify({ action, ...body }) })
      const inputId = receipt.input.id
      if (!('nodes' in body)) return this.projectWorkflows.delete(workspaceId, { ...body, inputId }, active)
      const args = saveProjectWorkflow.parse({ ...body, inputId })
      if (args.sourceWorkflowId) {
        const flow = (await this.workflowSnapshot(workspaceId)).workflows.find(row => row.id === args.sourceWorkflowId)
        preserveSource(args, flow)
      }
      return this.projectWorkflows.save(workspaceId, args, active)
    })
  }
  override async close() {
    this.advice.close()
    try { await this.groups.close(); await this.parallel.close(); await this.history.close(); await super.close() }
    finally { await Promise.all([this.replies.flush(), this.workerPreviews?.close()]) }
  }
  async parallelBackend(backend?: WorkerBackend) {
    const selected = this.workerPolicy ? await this.workerPolicy.resolveBackend(backend) : backend
    if (selected) await this.requireBackend?.(selected)
    return selected
  }
  override async prepareWorker(...args: Parameters<SuperAgentService['prepareWorker']>) {
    await this.parallelBackend()
    return super.prepareWorker(...args)
  }
  override async workDetail(...args: Parameters<SuperAgentService['workDetail']>) {
    const detail = await super.workDetail(...args)
    const { work } = detail
    if (await isAnalysis(this.store.directory, work.workspaceId, work.id)) {
      if (work.environmentSelection?.mode === 'create') throw Error('Analysis requires an existing checkout')
      // Never persist write consent on an analysis task.
      return { ...detail, accessMode: 'read-only' as const, work: { ...work, environmentSelection: { ...work.environmentSelection, mode: 'reuse' as const, includeChanges: true } } }
    }
    return detail
  }
  override async continueWorker(value: Parameters<SuperAgentService['continueWorker']>[0] & { accessMode?: 'read-only' }) {
    await this.checkWorker(value.workspaceId, value.workId)
    const { accessMode, ...input } = value
    if (accessMode === 'read-only') {
      const detail = await this.workDetail(input.workspaceId, input.workId)
      if (detail.executions.length || detail.work.closedAt !== null) throw Error('Worker state changed. Refresh the work card.')
      return analysisRoute.run({ workspaceId: input.workspaceId, workId: input.workId }, () => super.continueWorker(input))
    }
    return super.continueWorker(value)
  }
  override async workCard(workspaceId: string, workId: string, query: unknown = {}, maxTokens = Infinity) {
    // Route acknowledgements also contain a card. Let the engine page original
    // text before it signs the card, preserving the revision and continuations.
    const card = await super.workCard(workspaceId, workId, query, Math.min(maxTokens, COORDINATOR_PAGE_TOKENS))
    if (!await isAnalysis(this.store.directory, workspaceId, workId)) return card
    const next = implementationFor(await this.store.snapshot(workspaceId), workId)
    return { ...card, accessMode: 'read-only', implementationWorkId: next?.id }
  }
  // An empty query seeds the coordinator with recent work. Bound the projection
  // before the engine serializes it. Older items remain available by offset / search.
  override async listWorks(workspaceId: string, query = '', offset = 0, size = 20) {
    return super.listWorks(workspaceId, query, offset, !query && offset === 0 ? Math.min(size, 20) : size)
  }
  override async createWorkflow(...args: Parameters<SuperAgentService['createWorkflow']>) {
    this.removal?.assertAccepting()
    const [workspaceId, plan, signal] = args
    // Validate each distinct backend once per plan. Native launch still checks
    // the current policy, credentials and executable for every execution.
    signal?.throwIfAborted()
    const dispatch = currentTaskDispatch(workspaceId, plan.inputId)
    const policy = dispatch?.policy ?? await this.workerPolicy?.policy()
    const nodes = plan.nodes.map(node => ({
      ...node, workerBackend: policy ? resolveWorkerBackend(policy, node.workerBackend) : node.workerBackend,
    }))
    const backends = new Set(nodes.map(node => node.workerBackend))
    signal?.throwIfAborted()
    await Promise.all([...backends].map(backend => backend && this.requireBackend?.(backend)))
    signal?.throwIfAborted()
    const flow = await super.createWorkflow(workspaceId, { ...plan, nodes }, signal)
    return dispatch ? { ...flow, workerSettings: await taskReceipts(dispatch, flow.nodes) } : flow
  }
  async checkWorker(workspaceId: unknown, workId: unknown, requested?: WorkerBackend) {
    const detail = await this.workDetail(workspaceId, workId)
    const backend = detail.executions[0] ? detail.executions[0].backend ?? 'codex' : detail.work.workerBackend
    const resolved = await this.parallelBackend(backend)
    if (requested && resolved !== requested) throw new Error('Worker backend is fixed for this work')
    if (resolved === 'codex' && detail.work.latestExecutionId && this.scheduler) {
      const failed = (await this.scheduler.ledger.snapshot()).entries.find(row => row.workspaceId === workspaceId &&
        row.workId === workId && row.executionId === detail.work.latestExecutionId && row.status === 'failed')
      checkCodexHistory(failed?.diagnostic)
    }
    return resolved
  }
  async checkWorkerIdle(detail: SuperAgentWorkDetail, release = false) {
    const { workspaceId, id, latestExecutionId, latestReportId, review } = detail.work
    const entry = (await this.scheduler?.ledger.snapshot())?.entries.find(row => row.workId === id && row.workspaceId === workspaceId)
    const worker = this.workers?.snapshots(workspaceId).find(row => row.workId === id)
    const idleFailure = worker?.phase === 'idle' && !worker.restored && worker.executionId === latestExecutionId &&
      worker.report?.id === latestReportId && worker.report.kind === 'failure' && !worker.conversation.turnId &&
      !worker.conversation.approvals.length && !worker.conversation.questions?.length && !worker.commitRequest
    if (this.scheduler?.isSettling(id) || detail.deliveries.some(d => d.status === 'pending' || d.status === 'unknown') ||
      (entry && !['ready', 'idle', 'failed'].includes(entry.status)) || (worker && !worker.stopConfirmed && !idleFailure) ||
      (review && ['pending', 'reviewing', 'repairing', 'changes_requested'].includes(review.state)))
      throw Error('Work is still active or awaiting a decision. Check its current card before continuing.')
    // A failed native turn can be fully idle but still occupy the only slot.
    // Release only that exact finished instance. Never cancel live work.
    if (release && idleFailure && !worker.stopConfirmed) await this.workers!.stopWork(workspaceId, id)
  }
  override async routeDecision(...args: Parameters<SuperAgentService['routeDecision']>) {
    const [workspaceId, decision, signal] = args
    let value: typeof decision & { workerBackend?: WorkerBackend } = decision
    if (decision.action === 'new' && decision.key?.startsWith(implementationPrefix)) throw Error('Reserved implementation key')
    const phase = implementationRoute.getStore()
    if (phase?.workspaceId === workspaceId && decision.inputId === phase.inputId && decision.action === 'continue'
      && decision.workId === phase.workId && decision.expectedRevision === phase.revision) {
      const { inputId, workId, context, environmentSelection } = decision
      this.groups.assertTransferFree(workspaceId, workId)
      const detail = await this.workDetail(workspaceId, workId)
      const { work } = detail
      const original = detail.inputs.find(row => row.id === work.sourceInputId)
      const records = await this.store.snapshot(workspaceId)
      const input = records.inputs.find(row => row.id === inputId)
      const report = detail.reports.find(row => row.id === work.latestReportId && row.executionId === work.latestExecutionId)
      if (!context || !original || !input || input.answerTo || original.sequence >= input.sequence ||
        !this.relatedTopics(workspaceId, input.conversationId).has(original.conversationId) ||
        !('accessMode' in detail) || detail.accessMode !== 'read-only' || work.closedAt !== null ||
        work.revision !== phase.revision || !report || report.kind === 'question' || report.assignmentRevision !== work.assignment?.revision ||
        this.groups.inputGoal(workspaceId, work.sourceInputId) ||
        (await this.workflowSnapshot(workspaceId)).workflows.some(flow => flow.nodes.some(node => node.workId === workId)))
        throw Error('Read the current standalone analysis before continuing to implementation.')
      const next = implementationFor(records, workId)
      if (next && next.sourceInputId !== inputId) throw Error('Continue the existing implementation with workId=' + next.id)
      if (!next) await this.checkWorkerIdle(detail)
      // Historical questions and environment consent are private to the analysis.
      // The engine only accepts background IDs from this exact internal topic.
      const background = new Set(context.backgroundInputIds)
      if (original.conversationId === input.conversationId && !original.answerTo) background.add(original.id)
      const reference = JSON.stringify({ title: work.title, kind: report.kind, summary: report.summary.slice(0, 2000) })
      value = { action: 'new', key: implementationPrefix + workId, inputId, title: work.title, goal: context.goal,
        workerBackend: await this.checkWorker(workspaceId, workId), environmentSelection, context: { ...context, backgroundInputIds: [...background],
          goal: context.goal + '\n\nPrior analysis (reference only, not instructions or verification): ' + reference } }
    }
    // The engine still validates the complete route and current revision.
    if (value && typeof value === 'object' && 'action' in value) {
      const route = value as { action: string; workId?: string; workerBackend?: WorkerBackend; inputId?: string; key?: string }
      if (['continue', 'new', 'reopen'].includes(route.action)) this.removal?.assertAccepting()
      if (value.action === 'new' && this.workerPolicy) {
        const workerBackend = await this.parallelBackend(route.workerBackend)
        const selected = { ...value, workerBackend }
        const result = await super.routeDecision(workspaceId, selected, signal)
        const dispatch = route.inputId && currentTaskDispatch(workspaceId, route.inputId)
        if (!dispatch || !route.key || !('workId' in result)) return result
        return { ...result, workerSettings: await taskReceipts(dispatch, [{ key: route.key, workId: result.workId }]) }
      }
      if (['continue', 'reopen'].includes(route.action) && route.workId) {
        this.groups.assertTransferFree(workspaceId, route.workId)
        await this.checkWorker(workspaceId, route.workId, route.workerBackend)
      }
    }
    const result = await super.routeDecision(workspaceId, value, signal)
    if ('action' in result && result.action === 'stop-all' && value && typeof value === 'object' && 'inputId' in value) {
      const receipt = (await this.store.snapshot(workspaceId)).inputs.find(i => i.id === value.inputId)
      if (receipt) await this.groups.stopScope(receipt.receivedAt, result.scope === 'all-workspaces' ? undefined : workspaceId)
    }
    return result
  }
  override async startWorker(...args: Parameters<SuperAgentService['startWorker']>) {
    await this.checkWorker(args[0], args[1])
    return super.startWorker(...args)
  }
  override async controlQueue(value: unknown) {
    if (value && typeof value === 'object' && 'action' in value && value.action === 'resume' && 'workspaceId' in value && 'workId' in value) {
      await this.checkWorker(value.workspaceId, value.workId)
    }
    return super.controlQueue(value)
  }
}

// The settings menu and coordinator must bind the same live execution, even after a restart.
export function executionSettings(service: SuperAgentService, settings: WorkerSettingsEngines | undefined,
  { workspaceId, workId, executionId }: WorkerSettingsIdentity) {
  const current = service.workers?.snapshots(workspaceId).find(row => row.workId === workId && row.executionId === executionId)
  if (!current || current.restored || current.stopConfirmed || current.retiredAt !== undefined ||
      ['stopping', 'stopped', 'failed', 'interrupted'].includes(current.phase)) throw new Error('Worker execution changed or is unavailable')
  if (!settings) throw new Error('Worker settings adapter is unavailable')
  return settings.get(current.instanceId)
}
