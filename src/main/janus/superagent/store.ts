import { SuperAgentStore as EngineStore } from '@janus-agent/janus-agent/superagent/store'
import { currentTaskDispatch } from './worker-task-settings'
import type { SuperAgentReport } from '../../../shared/superagent'
export * from '@janus-agent/janus-agent/superagent/store'

/** Bind the host preference before the engine can enqueue or launch the new work. */
export class SuperAgentStore extends EngineStore {
  // weave:agent-superagent-continuity. Keep native launch cancellation and lease acquisition
  // inside the engine. Recheck an approved group at the last pre-execution commit.
  beforeExecution?: (scope: string, entry: Parameters<EngineStore['recordExecution']>[1]) => Promise<void>
  groupInput?: (scope: string, inputId: string) => boolean
  reportPublished?: (report: SuperAgentReport) => void

  override async recordExecution(...args: Parameters<EngineStore['recordExecution']>) {
    if (this.beforeExecution) await this.beforeExecution(...args)
    return super.recordExecution(...args)
  }

  override async prepareDispatch(...args: Parameters<EngineStore['prepareDispatch']>) {
    // A reviewed group supplies its own scoped context. Never import the chat's recent
    // messages or sibling steps. The engine still retains required answers and constraints.
    if (this.groupInput?.(args[0], args[2])) args[3] = { ...args[3], backgroundInputIds: [] }
    return super.prepareDispatch(...args)
  }

  override async recordReport(...args: Parameters<EngineStore['recordReport']>) {
    if (!this.reportPublished) return super.recordReport(...args)
    const known = (await this.snapshot(args[0])).reports.some(row => row.id === args[1].reportId)
    const report = await super.recordReport(...args)
    if (!known) this.reportPublished?.(report)
    return report
  }

  override async createWork(...args: Parameters<EngineStore['createWork']>) {
    const [workspaceId, input] = args
    const dispatch = currentTaskDispatch(workspaceId, input.sourceInputId)
    if (!dispatch) return super.createWork(...args)
    // The engine namespaces route keys with the input ID and node keys with the workflow ID.
    const key = input.creationId.slice(input.creationId.lastIndexOf(':') + 1)
    const selection = dispatch.byKey.get(key)
    if (selection && selection.terminal !== input.workerBackend) throw new Error('Worker backend changed before dispatch')
    const work = await super.createWork(...args)
    if (selection) await dispatch.tasks.save(work, selection)
    return work
  }
}
