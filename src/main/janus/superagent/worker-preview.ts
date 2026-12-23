import { randomBytes, randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { readWorkerPreview, workerPreviewReference } from '../../../shared/conversation-capabilities'
import { isProjectPage, localPageUrl } from '../../../shared/design/targets'
import type { WorkerPreviewEvent } from '../../../shared/ipc/design'
import { designAvailable } from '../../design/plugin'
import { designClientPath } from '../../design/client-path'
import { designSource } from '../../design/preview'
import { AgentHookBridge } from '../../notifications/agent-hook-bridge'
import type { SuperAgentEnvironments, SuperAgentEnvironmentLease } from './environments'
import type { SuperAgentStore } from './store'
import type { ManagedWorkerEngine } from './workers'

// weave:workbench-conversation-actions
/** A capability scoped to one native execution and its leased checkout. */
export class WorkerPreviewBridge {
  private readonly grants = new Map<string, { token: string; lease: SuperAgentEnvironmentLease }>()
  private readonly bridge = new AgentHookBridge({
    onPayload: () => {},
    onDesign: async (id, token, command) => command.action === 'open' && this.publish(id, token, command.source),
  })
  private opening?: Promise<void>
  constructor(private readonly store: SuperAgentStore, private readonly environments: SuperAgentEnvironments,
    private readonly send: (event: WorkerPreviewEvent) => void) {}

  private async publish(id: string, token: string, value: string | null): Promise<boolean> {
    const grant = this.grants.get(id)
    if (!value || !grant || grant.token !== token || !designAvailable(grant.lease.workspaceId)) return false
    // An ordinary Design open can publish a card, never an automatic panel.
    const preview = readWorkerPreview(value)
    if (!preview && (value.startsWith('janusx-preview:') || value.length > 8192)) return false
    const { lease } = grant
    await this.environments.validateLease(lease.id)
    const root = await realpath(lease.checkout.path)
    const target = preview?.source ?? value
    const source = isProjectPage(target) ? localPageUrl(target).href : await designSource(root, target)
    const detail = await this.store.workDetail(lease.workspaceId, lease.workId)
    if (this.grants.get(id) !== grant || detail.work.closedAt !== null || !detail.executions.some(item => item.instanceId === id && item.id === detail.work.latestExecutionId)) return false
    const executionId = detail.work.latestExecutionId
    const inputId = detail.work.assignment?.inputId ?? detail.work.sourceInputId
    const input = detail.inputs.find(row => row.id === inputId)
    if (!executionId || !input) return false
    if (preview) {
      const original = await this.store.readResource(lease.workspaceId, input.resourceId)
      if (!original.text.includes(workerPreviewReference(preview.requestId))) return false
    }
    await this.environments.validateLease(lease.id)
    if (this.grants.get(id) !== grant) return false
    this.send({ workspaceId: lease.workspaceId, workId: lease.workId, worktree: lease.checkout.path, title: detail.work.title,
      branch: lease.checkout.branch, source, executionId, conversationId: input.conversationId,
      requestId: preview?.requestId ?? randomUUID(), ...(!preview && { passive: true }) })
    return true
  }

  attach(id: string, engine: ManagedWorkerEngine): ManagedWorkerEngine {
    return { ...engine, startManaged: async options => {
      if (!options.worker || !designAvailable(options.worker.lease.workspaceId)) return engine.startManaged(options)
      this.opening ??= this.bridge.start().catch(() => { this.opening = undefined })
      await this.opening
      if (!this.opening) return engine.startManaged(options)
      const token = randomBytes(24).toString('hex')
      this.grants.set(id, { token, lease: options.worker.lease })
      try {
        await engine.startManaged({ ...options, env: { ...options.env, JANUSX_HOOK_PORT: this.bridge.getEnv().JANUSX_HOOK_PORT,
          JANUSX_HOOK_TERMINAL_ID: id, JANUSX_HOOK_DESIGN_TOKEN: token, JANUSX_DESIGN_CLIENT: designClientPath() } })
      } catch (error) { this.grants.delete(id); throw error }
    }, dispose: async () => { this.grants.delete(id); await engine.dispose() } }
  }

  async close() {
    this.grants.clear()
    await this.opening
    await this.bridge.stop()
  }
}
