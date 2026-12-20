import type { NativePluginService } from '../../plugins/native-service'
import { SuperAgentService } from './service'
import type { WorkerSettingsStore } from './worker-settings'
import type { WorkerBackend } from '../../../shared/superagent'
import { resolveWorkerBackend } from '../../../shared/superagent-worker-settings'
import { ProjectWorkflowLibrary } from './project-workflow-library'
import { SerialQueue } from '../../lib/atomic-file'
import type { WorkerPreviewBridge } from './worker-preview'

// The Janus tool loop limits each model-facing result to 10,000 tokens, even
// on a large model. Leave headroom for receipts and transport metadata.
export const COORDINATOR_PAGE_TOKENS = 9_800

/** Desktop preference enforcement; scheduling and native delivery remain engine-owned. */
export class DesktopSuperAgentService extends SuperAgentService {
  readonly projectWorkflows = new ProjectWorkflowLibrary(this.store.directory)
  readonly projectWorkflowStarts = new SerialQueue()
  workspaceDirectory?: import('./workspace-directory').WorkspaceDirectory
  activation?: Pick<NativePluginService, 'signal' | 'call' | 'active'>
  removal?: import('./removal').SuperAgentRemoval
  workerPolicy?: WorkerSettingsStore
  workerPreviews?: WorkerPreviewBridge
  requireBackend?: (backend: WorkerBackend) => Promise<void>
  override async close() {
    try { await super.close() }
    finally { await this.workerPreviews?.close() }
  }
  private async select(backend?: WorkerBackend) {
    const selected = this.workerPolicy ? await this.workerPolicy.resolveBackend(backend) : backend
    if (selected) await this.requireBackend?.(selected)
    return selected
  }
  override async prepareWorker(...args: Parameters<SuperAgentService['prepareWorker']>) {
    await this.select()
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
    const policy = await this.workerPolicy?.policy()
    const nodes = plan.nodes.map(node => ({
      ...node, workerBackend: policy ? resolveWorkerBackend(policy, node.workerBackend) : node.workerBackend,
    }))
    const backends = new Set(nodes.map(node => node.workerBackend))
    signal?.throwIfAborted()
    await Promise.all([...backends].map(backend => backend && this.requireBackend?.(backend)))
    signal?.throwIfAborted()
    return super.createWorkflow(workspaceId, { ...plan, nodes }, signal)
  }
  async checkWorker(workspaceId: unknown, workId: unknown, requested?: WorkerBackend) {
    const detail = await this.workDetail(workspaceId, workId)
    const backend = detail.executions[0] ? detail.executions[0].backend ?? 'codex' : detail.work.workerBackend
    const resolved = await this.select(backend)
    if (requested && resolved !== requested) throw new Error('Worker backend is fixed for this work')
    return resolved
  }
  override async routeDecision(...args: Parameters<SuperAgentService['routeDecision']>) {
    const [workspaceId, value, signal] = args
    // The engine still validates the complete route and current revision.
    if (value && typeof value === 'object' && 'action' in value) {
      const route = value as { action: string; workId?: string; workerBackend?: WorkerBackend }
      if (['continue', 'new', 'reopen'].includes(route.action)) this.removal?.assertAccepting()
      if (value.action === 'new' && this.workerPolicy) {
        const workerBackend = await this.select(route.workerBackend)
        const selected = { ...value, workerBackend }
        return super.routeDecision(workspaceId, selected, signal)
      }
      if (['continue', 'reopen'].includes(route.action) && route.workId) await this.checkWorker(workspaceId, route.workId, route.workerBackend)
    }
    return super.routeDecision(...args)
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
