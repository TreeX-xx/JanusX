import { afterEach, expect, it, vi } from 'vitest'
import type { ConversationSnapshot } from '../../src/shared/conversation-display'
import type { SuperAgentWorkerSnapshot } from '../../src/shared/superagent-worker'
import { clearPetRequests, clearWorkerPetRequests, observePetHook, observePetRequests, observeWorkerPetRequests, pendingPetRequests, subscribePetRequests } from '../../src/main/terminal/pet-requests'

const snapshot = (changes: Partial<ConversationSnapshot>) => ({
  id: 'a', threadId: 'thread', connection: 'ready', engine: 'codex', approvals: [], questions: [], ...changes,
} as ConversationSnapshot)
const approval = { id: 1, itemId: 'patch', kind: 'file' as const, description: 'settings.json' }
const question = { id: '1', version: 1, questions: [{ id: 'env', text: 'Which environment?', options: [] }] }
afterEach(() => { clearPetRequests('a'); clearPetRequests('b'); clearWorkerPetRequests() })

it('reconciles distinct pending requests across terminals and stays silent for ordinary revisions', () => {
  const listener = vi.fn(), off = subscribePetRequests(listener)
  try {
    const send = (changes: Partial<ConversationSnapshot>) => observePetRequests(snapshot(changes), 'ws', 'Codex')
    send({ revision: 2 })
    expect(listener).not.toHaveBeenCalled()
    send({ approvals: [approval], questions: [question] })
    send({ id: 'b', questions: [question] })
    send({ revision: 3, approvals: [approval], questions: [question] })
    expect(listener).toHaveBeenCalledTimes(2)
    expect(new Set(pendingPetRequests().map(row => row.key)).size).toBe(3)
    send({ approvals: [approval] })
    expect(pendingPetRequests().map(row => row.summary)).toEqual(['settings.json', 'Which environment?'])
    send({ connection: 'closed', approvals: [approval] })
    send({ id: 'b', questions: [{ ...question, status: 'unknown' }] })
    expect(pendingPetRequests()).toEqual([])
  } finally { off() }
})

it('tracks native terminal waits through resume and Worker approval through retirement', () => {
  const terminal = { terminalId: 'a', engine: 'codex' as const }, payload = { source: 'codex' as const, event: 'permission' }
  observePetHook(payload, terminal, { type: 'waiting-user', kind: 'approval' })
  observePetHook(payload, terminal, { type: 'session-update' })
  expect(pendingPetRequests()[0]).toMatchObject({ native: true, kind: 'approval' })
  observePetHook(payload, terminal, { type: 'turn-start', resume: true })
  const worker = { workId: 'work', executionId: 'exec', conversationId: 'chat', workspaceId: 'ws', phase: 'waiting',
    conversation: snapshot({ approvals: [approval] }), commitRequest: { id: 'commit1', message: 'Commit this patch?', status: 'pending' },
  } as SuperAgentWorkerSnapshot
  observeWorkerPetRequests(worker)
  expect(pendingPetRequests().map(row => row.summary)).toEqual(['settings.json', 'Commit this patch?'])
  observeWorkerPetRequests({ ...worker, retiredAt: 1 })
  expect(pendingPetRequests()).toEqual([])
})
