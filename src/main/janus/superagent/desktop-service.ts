import { WorkerAdviceService } from './worker-advice'
import { ParallelActivities } from './parallel-activities'
import { WorkHistory } from './work-history'
import { WorkGroups } from './work-groups'
import { SuperAgentStore } from './store'
import { PluginOrchestration, type SuperAgentActivation } from './plugin-orchestration'
import { SuperAgentService } from './service'
import type { WorkerSettingsEngines, WorkerSettingsStore } from './worker-settings'
import type { WorkerModelCatalog } from './worker-model-catalog'
import type { WorkerSettingsIdentity } from '../../../shared/superagent-worker-settings'
import type { WorkerBackend } from '../../../shared/superagent'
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
  readonly groups = new WorkGroups(this)
  private readonly lookup: ConstructorParameters<typeof SuperAgentService>[1]
  constructor(...args: ConstructorParameters<typeof SuperAgentService>) {
    super(...args)
    this.lookup = args[1]
    if (this.store instanceof SuperAgentStore) {
      this.store.beforeExecution = (scope, entry) => this.groups.beforeLaunch(scope, entry.workId, entry.cwd, entry.backend)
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
    finally { await this.workerPreviews?.close() }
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
  override async continueWorker(...args: Parameters<SuperAgentService['continueWorker']>) {
    await this.checkWorker(args[0].workspaceId, args[0].workId)
    return super.continueWorker(...args)
  }
  override async workCard(workspaceId: string, workId: string, query: unknown = {}, maxTokens = Infinity) {
    // Route acknowledgements also contain a card. Let the engine page original
    // text before it signs the card, preserving the revision and continuations.
    return super.workCard(workspaceId, workId, query, Math.min(maxTokens, COORDINATOR_PAGE_TOKENS))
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
    return resolved
  }
  override async routeDecision(...args: Parameters<SuperAgentService['routeDecision']>) {
    const [workspaceId, value, signal] = args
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
    const result = await super.routeDecision(...args)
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
