// Compatibility operations invoked only by the main window's existing typed IPC bridge.
import type { KnowledgeAPI } from '../../../src/shared/ipc/knowledge'
import { knowledgeContractService } from '../../../src/main/knowledge/contract-service'
import { knowledgeAuditService } from '../../../src/main/knowledge/audit-service'
import { knowledgeExtractService } from '../../../src/main/knowledge/extract-service'
import { knowledgeObservationService } from '../../../src/main/knowledge/observation-service'
import { revokeObservation, listObservationRevocations } from '../../../src/main/knowledge/observation-revocation'
import { knowledgeTruthService } from '../../../src/main/knowledge/truth-service'
import { knowledgeProcessingQueue } from '../../../src/main/knowledge/processing-queue'

export const legacyOperations = {
  listCandidates: () => knowledgeExtractService.listFactCandidates(),
  candidateAction: value => knowledgeProcessingQueue.processCandidateAction(value),
  contracts: () => knowledgeContractService.getContracts(),
  bootstrap: workspace => knowledgeContractService.bootstrapWorkspace(workspace),
  observe: value => knowledgeObservationService.capture(value),
  listObservations: query => knowledgeObservationService.list(query),
  pruneObservations: query => knowledgeObservationService.prune(query),
  revokeObservation, observationRevocations: listObservationRevocations,
  resolveObservationContent: observation => {
    if (observation.blobRef && !/^blobs\/[a-f0-9]{64}\.txt\.gz$/.test(observation.blobRef)) throw new Error('Invalid memory source')
    return knowledgeObservationService.resolveContent(observation)
  },
  autoPruneObservations: now => knowledgeObservationService.autoPrune(now),
  retentionStats: () => knowledgeObservationService.stats(),
  listAudit: query => knowledgeAuditService.list(query ?? {}),
  auditPage: query => knowledgeAuditService.page(query),
  auditStats: query => knowledgeAuditService.stats(query ?? {}),
  listTruth: () => knowledgeTruthService.list({ includeStaleWiki: true }),
  processNow: input => knowledgeProcessingQueue.processNow(input?.workspaceId),
  processingStats: () => knowledgeProcessingQueue.processingStats(),
} satisfies Partial<{ [K in keyof KnowledgeAPI]: (...args: Parameters<KnowledgeAPI[K]>) => unknown }>
