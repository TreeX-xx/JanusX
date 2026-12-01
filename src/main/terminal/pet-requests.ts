import type { ConversationSnapshot } from '../../shared/conversation-display'
import { petRequestKey, type PetRequest } from '../../shared/ipc/janus-pet'
import type { SuperAgentWorkerSnapshot } from '../../shared/superagent-worker'
import type { AgentHookPayload, AgentHookSemantic, RegisteredHookTerminal } from '../notifications/agent-hook-types'
import { basename } from 'node:path'

const pending = new Map<string, PetRequest[]>()
const listeners = new Set<() => void>()
export const pendingPetRequests = () => Array.from(pending.values()).flat()
export function subscribePetRequests(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function clearPetRequests(id: string) {
  if (pending.delete(id)) listeners.forEach(listener => listener())
}
function reconcile(id: string, requests: PetRequest[]) {
  if (!requests.length) return clearPetRequests(id)
  if (JSON.stringify(pending.get(id)) === JSON.stringify(requests)) return
  pending.set(id, requests)
  listeners.forEach(listener => listener())
}

function conversationRequests(snapshot: ConversationSnapshot, owner: Pick<PetRequest, 'terminalId' | 'source' | 'workspaceId' | 'worker'>) {
  const make = (kind: PetRequest['kind'], id: string | number, summary: string): PetRequest => ({
    ...owner, key: petRequestKey(owner.terminalId, snapshot.threadId, kind, id), kind, summary: summary.slice(0, 320),
  })
  return snapshot.connection === 'ready' ? [
    ...snapshot.approvals.map(item => make('approval', item.id, item.description)),
    ...(snapshot.questions ?? []).filter(item => !item.status || item.status === 'pending')
      .map(item => make('question', item.id, item.questions[0]?.text ?? '')),
  ] : []
}

export function observePetRequests(snapshot: ConversationSnapshot, workspaceId: string, source: string) {
  reconcile(snapshot.id, conversationRequests(snapshot, { terminalId: snapshot.id, workspaceId, source }))
}

// Hook-only sessions expose one native prompt in their terminal at a time.
// Only the accepted provider lifecycle opens or retires that prompt.
export function observePetHook(payload: AgentHookPayload, terminal: RegisteredHookTerminal, semantic: AgentHookSemantic) {
  const id = terminal.terminalId
  if (semantic.type === 'session-update') return
  if (semantic.type !== 'waiting-user') return clearPetRequests(id)
  const kind = semantic.kind === 'input' ? 'question' : 'approval'
  reconcile(id, [{ key: petRequestKey(id, payload.sessionId ?? null, kind, 'native'), kind, native: true,
    terminalId: id, workspaceId: terminal.workspaceId ?? '', source: [terminal.engine, basename(terminal.cwd ?? '')].filter(Boolean).join(' · '),
    summary: (payload.message ?? '').slice(0, 320) }])
}

export function observeWorkerPetRequests(worker: SuperAgentWorkerSnapshot) {
  const { workId, executionId, conversationId, workspaceId } = worker
  const id = 'worker:' + executionId
  if (worker.retiredAt !== undefined || worker.restored || worker.stopConfirmed || ['stopping', 'failed', 'stopped', 'interrupted'].includes(worker.phase)) return clearPetRequests(id)
  const owner = { terminalId: id, worker: { workId, conversationId }, workspaceId, source: 'Worker · ' + worker.conversation.engine }
  const requests = conversationRequests(worker.conversation, owner)
  const commit = worker.commitRequest
  if (commit?.status === 'pending') requests.push({ ...owner, kind: 'approval', key: petRequestKey(id, 'commit', 'approval', commit.id), summary: commit.message.slice(0, 320) })
  reconcile(id, requests)
}
export function clearWorkerPetRequests() {
  for (const [id, items] of pending) if (items[0]?.worker) clearPetRequests(id)
}
