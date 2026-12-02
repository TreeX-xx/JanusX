import { knowledgeProcessingQueue } from '../../../src/main/knowledge/processing-queue'
import { knowledgeObservationService } from '../../../src/main/knowledge/observation-service'
import { installMemoryDomainControls } from '../../../src/main/knowledge/memory-domain-controls'
import { memoryDomainPolicy } from '../../../src/main/knowledge/memory-domain-policy'
import { observationScope } from '../../../src/main/knowledge/memory-evidence'
import { runDeterministicStage } from '../../../src/main/knowledge/deterministic-extractor'
import { runCandidateAction } from '../../../src/main/knowledge/candidate-actions'
import { runLlmStage } from '../../../src/main/knowledge/llm-stage'
import { knowledgeRefinementTasks } from '../../../src/main/knowledge/refinement-tasks'

export function startProfileQueue(): Promise<void> {
  installMemoryDomainControls()
  knowledgeProcessingQueue.configureCandidateActionHandler(runCandidateAction)
  knowledgeProcessingQueue.configureDeterministicHandler((batch) =>
    runDeterministicStage(batch, { allowHabitSource: async observation => {
      const policy = await memoryDomainPolicy()
      return observationScope(observation) === 'user' ? policy.personal : policy.inferEngineeringHabits
    } }).then(() => undefined),
  )
  knowledgeProcessingQueue.configureLlmHandler(runLlmStage)
  knowledgeProcessingQueue.configureRefinementHandler(
    workspaceId => knowledgeRefinementTasks.runDue(workspaceId ?? 'user'),
    () => knowledgeRefinementTasks.stats(),
  )
  knowledgeProcessingQueue.startRefinementLoop()
  // Phase 5 (§6): retention maintenance joins the queue — daily low-peak
  // autoPrune + archive + compact with confirm:true. Best-effort: failures
  // audit processing_failed and retry on the next due-check.
  knowledgeProcessingQueue.configureMaintenanceHandler(async () => {
    await knowledgeObservationService.autoPrune()
    await knowledgeObservationService.archiveOldShards({ confirm: true })
    await knowledgeObservationService.compactEvidence({ confirm: true })
    const { userEpisodeService } = await import('../../../src/main/knowledge/user-episode-service')
    await userEpisodeService.harvest(Date.now(), true)
  })
  const restoring = knowledgeProcessingQueue.startupRestore()
    .then(async ({ pendingTotal }) => {
      if (pendingTotal > 0) await knowledgeProcessingQueue.processNow()
      await knowledgeProcessingQueue.processRefinementsNow()
    })
    .catch((error: unknown) => {
      console.error(`[knowledge] queue startup restore failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  const maintaining = knowledgeProcessingQueue.maybeRunMaintenanceIfDue()
    .catch((error: unknown) => {
      console.error(`[knowledge] maintenance startup run failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  knowledgeProcessingQueue.startMaintenanceLoop()
  return Promise.all([restoring, maintaining]).then(() => undefined)
}
