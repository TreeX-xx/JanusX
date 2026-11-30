// Note: only delivered memories gain bounded strength — see .agents/notes/knowledge/requirements/unified-memory-laya-primary.md
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { MemoryFact } from '../../shared/knowledge'
import { memoryStrength, reheatHabitStrength, MEMORY_ACCESS_COOLDOWN_MS, MEMORY_ACCESS_REQUEST_LIMIT, type UserMemoryDelivery, type ProjectMemoryDelivery } from '../../shared/memory-strength'
import { knowledgeRootPath } from './constants'
import { withFactCandidatesLock } from './review-service'
import { readLegacyJsonl } from './legacy-memory-source'
import { readPersonalForgettingBarrier } from './personal-forgetting-barrier'
import { readObservationRevocationBarrier } from './observation-revocation-barrier'
import { factScope } from './memory-evidence'
import { replacementHash } from './fact-conflicts'
import { reviewedFactHash } from './profile-projection'
import { writeFileAtomic } from '../lib/atomic-file'

/** Revalidates delivered snapshots under the same lock as approval and forgetting. */
export async function recordUserMemoryAccess(receipt: UserMemoryDelivery, requestId: string, nowMs = Date.now(), signal?: AbortSignal): Promise<number> {
  return recordMemoryAccess(receipt, requestId, nowMs, signal)
}

export async function recordProjectMemoryAccess(receipt: ProjectMemoryDelivery, requestId: string, nowMs = Date.now(), signal?: AbortSignal): Promise<number> {
  return recordMemoryAccess(receipt, requestId, nowMs, signal, true)
}

async function recordMemoryAccess(receipt: UserMemoryDelivery | ProjectMemoryDelivery, requestId: string, nowMs: number, signal?: AbortSignal, project = false): Promise<number> {
  if (!requestId || !Number.isFinite(nowMs) || !Number.isFinite(receipt.capturedAt) || receipt.capturedAt > nowMs || signal?.aborted) return 0
  return withFactCandidatesLock(async () => {
    if (signal?.aborted) return 0
    const facts = await readLegacyJsonl<MemoryFact>('facts/facts.jsonl')
    const barrier = project ? undefined : await readPersonalForgettingBarrier()
    const revocations = await readObservationRevocationBarrier()
    const key = (id: string, workspaceId?: string) => project ? JSON.stringify([workspaceId, id]) : id
    const refs = new Map(receipt.facts.map(ref => [key(ref.id, 'workspaceId' in ref ? String(ref.workspaceId) : undefined), ref.hash]))
    const counts = new Map<string, number>()
    for (const fact of facts) {
      const id = key(fact.id, fact.provenance.workspaceId)
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    const requestHash = createHash('sha256').update(requestId).digest('hex')
    let changed = 0
    const next = facts.map(fact => {
      const id = key(fact.id, fact.provenance.workspaceId)
      if (!refs.has(id) || counts.get(id) !== 1 || (project ? factScope(fact) === 'user' : factScope(fact) !== 'user')
        || fact.status !== 'active' || fact.ttl && !(Date.parse(fact.ttl) > nowMs) || barrier?.blocksFact(fact) || revocations.blocksFact(fact)
        || !project && (fact.confirmation?.kind !== 'human-review' || fact.confirmation.contentHash !== reviewedFactHash(fact))
        || refs.get(id) !== replacementHash(fact)) return fact
      const state = fact.recallState
      if (state && (!Number.isFinite(state.strength) || state.strength < 0 || state.strength > 1
        || !Number.isFinite(Date.parse(state.anchorAt)) || !Number.isFinite(Date.parse(state.lastAccessAt))
        || !Array.isArray(state.recentRequests) || !state.recentRequests.every(key => typeof key === 'string'))) throw new Error('Invalid memory access state')
      if (state && (state.recentRequests.includes(requestHash) || receipt.capturedAt <= Date.parse(state.lastAccessAt))) return fact
      const anchor = Date.parse(state?.anchorAt ?? fact.lastSeenAt ?? fact.provenance.createdAt)
      if (Number.isFinite(anchor) && nowMs < anchor) return fact
      const boost = !state || nowMs - anchor >= MEMORY_ACCESS_COOLDOWN_MS
      const now = new Date(nowMs).toISOString()
      changed++
      return { ...fact, recallState: {
        strength: boost ? reheatHabitStrength(memoryStrength(fact, nowMs)) : state.strength,
        anchorAt: boost ? now : state.anchorAt,
        lastAccessAt: new Date(receipt.capturedAt).toISOString(),
        recentRequests: [...(state?.recentRequests ?? []), requestHash].slice(-MEMORY_ACCESS_REQUEST_LIMIT),
      } }
    })
    if (changed && !signal?.aborted) await writeFileAtomic(join(knowledgeRootPath(), 'facts/facts.jsonl'), next.map(fact => JSON.stringify(fact)).join('\n') + '\n')
    return signal?.aborted ? 0 : changed
  })
}

/** Ranking telemetry must not turn a successful delivery into a failed chat/tool call. */
export async function recordUserMemoryAccessBestEffort(receipt: UserMemoryDelivery | undefined, requestId: string, signal?: AbortSignal): Promise<void> {
  if (!receipt?.facts.length || signal?.aborted) return
  try { await recordUserMemoryAccess(receipt, requestId, Date.now(), signal) }
  catch (error) { console.warn('[knowledge] memory access was not recorded:', error instanceof Error ? error.message : String(error)) }
}

export async function recordProjectMemoryAccessBestEffort(receipt: ProjectMemoryDelivery | undefined, requestId: string, signal?: AbortSignal): Promise<void> {
  if (!receipt?.facts.length || signal?.aborted) return
  try { await recordProjectMemoryAccess(receipt, requestId, Date.now(), signal) }
  catch (error) { console.warn('[knowledge] project memory access was not recorded:', error instanceof Error ? error.message : String(error)) }
}

export { containsMemoryDelivery, trackMemoryStream } from '../personal-profile/delivery'
