import { SuperAgentStore as EngineStore } from '@janus-agent/janus-agent/superagent/store'
import { analysisRoute, implementationRoute, isAnalysis, restrictAnalysis } from './worker-access'
import { requestsEvidenceReview } from './delivery-review'
import { capabilityPromptParts } from '../../../shared/conversation-capabilities'
import { currentTaskDispatch } from './worker-task-settings'
import { analysisPredecessor, type SuperAgentReport } from '../../../shared/superagent'
export * from '@janus-agent/janus-agent/superagent/store'

/** Bind the host preference before the engine can enqueue or launch the new work. */
export class SuperAgentStore extends EngineStore {
  // weave:agent-superagent-continuity. Keep native launch cancellation and lease acquisition
  // inside the engine. Recheck an approved group at the last pre-execution commit.
  beforeExecution?: (scope: string, entry: Parameters<EngineStore['recordExecution']>[1]) => Promise<void>
  beforeImplementation?: (scope: string, workId: string, revision: number) => Promise<void>
  groupInput?: (scope: string, inputId: string) => boolean
  reportPublished?: (report: SuperAgentReport) => void

  override async recordExecution(...args: Parameters<EngineStore['recordExecution']>) {
    if (this.beforeExecution) await this.beforeExecution(...args)
    return super.recordExecution(...args)
  }

  override async prepareDispatch(...args: Parameters<EngineStore['prepareDispatch']>) {
    const [workspaceId, workId, inputId, context, , requirements] = args
    const group = this.groupInput?.(workspaceId, inputId)
    // Workflow and group steps own their verification. Their generated inputs may quote
    // upstream reports, which must never opt a step into another model call.
    let outcome: typeof context.outcome
    if (!group && requirements === undefined) {
      const source = (await this.snapshot(workspaceId)).inputs.find(row => row.id === inputId)
      if (!source) throw Error('Dispatch input is unavailable')
      const original = capabilityPromptParts((await this.readResource(workspaceId, source.resourceId)).text).text
      if (requestsEvidenceReview(original)) {
        outcome = context.outcome ?? { target: context.goal, acceptance: [original], assumptions: [], maxRepairRounds: 0 as const }
      }
    }
    // Keep a group's scoped context separate from recent conversation and sibling inputs.
    args[3] = { ...context, outcome, ...(group ? { backgroundInputIds: [] } : {}) }
    const route = analysisRoute.getStore()
    if (route?.workspaceId === workspaceId && (!route.inputId || route.inputId === inputId) && (!route.workId || route.workId === workId)
      && !await isAnalysis(this.directory, workspaceId, workId)) {
      const detail = await this.workDetail(workspaceId, workId)
      if (detail.executions.length || detail.work.environmentSelection?.mode === 'create')
        throw Error('Use separate work for read-only analysis. An existing execution cannot change access mode.')
      await restrictAnalysis(this.directory, workspaceId, workId)
    }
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
    // Recheck inside the engine's serialized decision, after concurrent
    // continuations, stops and handoffs have committed.
    const prior = analysisPredecessor(input)
    if (prior) {
      const phase = implementationRoute.getStore()
      if (!this.beforeImplementation || phase?.workspaceId !== workspaceId || phase.workId !== prior ||
        phase.inputId !== input.sourceInputId) throw Error('Unverified implementation predecessor')
      await this.beforeImplementation(workspaceId, prior, phase.revision)
    }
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
