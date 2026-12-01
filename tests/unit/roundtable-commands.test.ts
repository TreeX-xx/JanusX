import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockLanguageModelV1 } from 'ai/test'
import { PluginError } from '@janusx/plugin-sdk'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { registerRoundtableHandlers } from '../../src/main/ipc/roundtable-handlers'
import { parseRoundtableProgram } from '../../src/main/roundtable/program'
import { RoundtableRuntime } from '../../src/main/roundtable/runtime'
import { ROUNDTABLE_CHANNELS as channels } from '../../src/shared/ipc/roundtable'
import type { RoundtableEventEnvelope, RoundtableState } from '../../src/shared/roundtable/events'
import { EMPTY_ROUNDTABLE_STATE, reduceRoundtableEvent, replayRoundtableEvents } from '../../src/shared/roundtable/state'
import { projectParchment } from '../../src/shared/roundtable/parchment'
import workflow from '../../plugins/roundtable/src/workflow.json'

const env = vi.hoisted(() => ({
  root: '', handlers: new Map<string, (...args: any[]) => Promise<any>>(), defaultModel: vi.fn(), languageModel: vi.fn(),
}))
vi.mock('electron', () => ({ app: { getPath: () => env.root }, ipcMain: { handle: (id: string, handle: () => Promise<unknown>) => env.handlers.set(id, handle) } }))
vi.mock('../../src/main/llm/LlmService', () => ({ llmService: { getDefaultModel: env.defaultModel, getLanguageModel: env.languageModel } }))
vi.mock('../../src/main/harness/service', () => ({ harnessNoteService: {} }))

const program = parseRoundtableProgram(JSON.stringify(workflow))
let controller: AbortController
let store: typeof import('../../src/main/roundtable/store').roundtableStore
const events: RoundtableEventEnvelope[] = []
function invoke(channel: string, ...args: unknown[]) { return env.handlers.get(channel)!({}, ...args) }
function restart() { controller = new AbortController() }

function useModel(respond: (system: string, user: string) => Promise<object> | object) {
  const calls = vi.fn(async ({ prompt }) => {
    const system = prompt.find((message: { role: string }) => message.role === 'system')?.content ?? ''
    const user = JSON.stringify(prompt.filter((message: { role: string }) => message.role === 'user'))
    return { text: JSON.stringify(await respond(system, user)), finishReason: 'stop' as const,
      usage: { promptTokens: 1, completionTokens: 1 }, rawCall: { rawPrompt: prompt, rawSettings: {} } }
  })
  env.languageModel.mockResolvedValue(new MockLanguageModelV1({ doGenerate: calls }))
  return calls
}

beforeAll(async () => {
  env.root = await mkdtemp(join(tmpdir(), 'roundtable-ipc-'))
  store = (await import('../../src/main/roundtable/store')).roundtableStore
  const window = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (_: string, event: RoundtableEventEnvelope) => events.push(event) } }
  registerRoundtableHandlers(() => window as unknown as BrowserWindow, {
    acquireRoundtable: async () => ({ program, signal: controller.signal, authorizeWorkspace(id) {
      if (id === 'ungranted-archive') throw new PluginError('PATH_NOT_GRANTED', 'Workspace not granted')
    }, release() {} }),
  })
})
beforeEach(() => {
  restart()
  events.length = 0
  env.defaultModel.mockReset().mockResolvedValue({ provider: { id: 'original' }, modelId: 'model-1' })
  env.languageModel.mockReset()
})
afterAll(() => rm(env.root, { recursive: true, force: true }))

it('revises the previous deliverable across rounds and restores and exports it without another model call', async () => {
  const first = '# Release announcement\n\nThe library opens on Friday. Entry is free.'
  const second = '# Release announcement\n\nThe library opens on Saturday. Entry is free.'
  const revisions: string[] = []
  const calls = useModel((system, user) => {
    if (system.includes('complete, standalone deliverable')) {
      revisions.push(user)
      return { summary: revisions.length === 1 ? first : second }
    }
    return { summary: 'Consider the opening date.' }
  })
  const state = await invoke(channels.start, { prompt: 'Write a short launch announcement.', requestId: 'document-editions' })
  const id = state.sessionId
  expect(await invoke(channels.export, id, 'minutes')).toBe(first + '\n')
  await invoke(channels.advance, id, 'Move the opening to Saturday. Keep free entry.', 'new-date')
  expect(revisions).toHaveLength(2)
  expect(revisions[1]).toContain('The library opens on Friday. Entry is free.')
  expect(revisions[1]).toContain('Move the opening to Saturday. Keep free entry.')
  expect(await invoke(channels.export, id, 'minutes')).toBe(second + '\n')
  const before = calls.mock.calls.length
  await invoke(channels.end, id)
  restart()
  expect(await invoke(channels.listMeetings)).toContainEqual({ sessionId: id, topic: 'Write a short launch announcement.', updatedAt: expect.any(Number) })
  expect((await invoke(channels.restore, id)).phase).toBe('ended')
  expect(await invoke(channels.export, id, 'minutes')).toBe(second + '\n')
  expect(await invoke(channels.export, id, 'record')).toContain('## Source Index')
  expect(calls.mock.calls).toHaveLength(before)
})

it('omits a meeting title when the plugin cannot access one of its workspaces', async () => {
  const id = 'restricted-meeting'
  const event: RoundtableEventEnvelope = { type: 'session:created', sessionId: id, eventId: 'restricted-created',
    workflowId: 'w', workflowVersion: '1', occurredAt: new Date().toISOString(),
    initialMessage: { id: 'm1', text: 'Restricted topic', roundNumber: 1, createdAt: new Date().toISOString() },
    workspaceResources: [{ workspaceId: 'ungranted-archive', workspaceName: 'Restricted', workspacePath: '/restricted' }] }
  await store.append(id, event, reduceRoundtableEvent(EMPTY_ROUNDTABLE_STATE, event))
  expect(await invoke(channels.listMeetings)).not.toContainEqual(expect.objectContaining({ sessionId: id }))
  expect(env.languageModel).not.toHaveBeenCalled()
})

it('edits late adoptions into the final copy once, and retries an unavailable editor without reopening a round', async () => {
  let edits = 0
  let unavailable = true
  useModel((system, user) => {
    if (system.includes('Propose a concrete improvement')) return { summary: 'A scheduling suggestion.', proposals: [{ kind: 'decision', text: 'Open on Saturday.' }] }
    if (!system.includes('complete, standalone deliverable')) return { summary: 'Review the schedule.' }
    edits++
    if (user.includes('Recorded user adoptions')) {
      expect(user.substring(user.indexOf('Recorded user adoptions'))).toContain('Open on Saturday.')
      if (unavailable) throw new Error('Editor offline')
      return { summary: '# Library opening\n\nJoin us on Saturday. Entry is free.' }
    }
    return { summary: '# Library opening\n\nAdmission will be free.' }
  })
  const state = await invoke(channels.start, { prompt: 'Write our public announcement.', requestId: 'adopt-before-finish' })
  const id = state.sessionId
  const decision = state.facts.find((fact: { content: string }) => fact.content === 'Open on Saturday.')
  await invoke(channels.adopt, id, decision.id)
  await expect(invoke(channels.end, id)).rejects.toThrow('Editor offline')
  expect((await invoke(channels.restore, id)).phase).toBe('ended')
  expect(await invoke(channels.export, id, 'minutes')).toBe('# Library opening\n\nAdmission will be free.\n')
  unavailable = false
  const before = edits
  await Promise.all([invoke(channels.end, id), invoke(channels.end, id)])
  expect(edits).toBe(before + 1)
  expect((await invoke(channels.restore, id)).roundNumber).toBe(1)
  expect(await invoke(channels.export, id, 'minutes')).toBe('# Library opening\n\nJoin us on Saturday. Entry is free.\n')
  restart()
  expect((await invoke(channels.end, id)).phase).toBe('ended')
  expect(edits).toBe(before + 1)
})

it('admits concurrent starts once, reuses the persisted identity, and binds answers and adoptions to sources across restart', async () => {
  let resume!: () => void
  const gate = new Promise<void>(resolve => { resume = resolve })
  const calls = useModel(async (system, user) => {
    await gate
    if (system.includes('Address the recorded challenges')) {
      expect(user).toContain('Which tradeoff')
      return { summary: 'Bound the work.' }
    }
    if (system.includes('Eligible IDs:')) return { summary: 'Capacity concern', requestReply: {
      targetCardId: system.split('Eligible IDs: ')[1].split(/[\s,]/)[0], question: 'Which tradeoff?' } }
    if (system.includes('Propose a concrete improvement')) return { summary: 'Set a queue limit', questions: ['Choose a capacity'],
      proposals: [{ kind: 'action', text: 'Measure peak queue length' }, { kind: 'action', text: 'Deploy the queue limit' }] }
    return { summary: 'Host synthesis' }
  })
  const request = { prompt: 'Capacity planning', requestId: 'opening-1' }
  const [first, retry] = await Promise.all([1, 2].map(() => invoke(channels.start, { ...request, returnOnStart: true })))
  const id = first.sessionId
  expect(retry.sessionId).toBe(id)
  expect((await store.load(id, true))?.state.userMessages[0].text).toBe(request.prompt)
  await expect(invoke(channels.start, { ...request, prompt: 'Another topic' })).rejects.toThrow('different input')
  const completion = invoke(channels.start, request)
  resume()
  const settled: RoundtableState = await completion
  expect(calls).toHaveBeenCalledTimes(6)
  expect(settled.cards.map(card => card.stageId)).toContain('directed-replies')
  const q = settled.hostDrafts!.at(-1)!.questions[0]
  const proposal = settled.cards.find(card => card.stageId === 'refiners')!
  expect(q).toMatchObject({ text: 'Choose a capacity', fromAgentId: proposal.agentId, sourceEventIds: proposal.sourceEventIds })
  restart()
  expect(await invoke(channels.start, request)).toEqual(settled)
  await expect(invoke(channels.start, { ...request, toolTimeoutMs: 5000 })).rejects.toThrow('different input')
  expect(calls).toHaveBeenCalledTimes(6)
  const factId = settled.facts.find(item => item.content === 'Measure peak queue length')!.id
  const [adopted, duplicate] = await Promise.all([1, 2].map(() => invoke(channels.adopt, id, factId)))
  expect(duplicate.adoptions).toEqual(adopted.adoptions)
  expect(adopted.adoptions[0].sourceEventIds).toContain(proposal.sourceEventIds[0])
  expect(adopted.adoptions).toMatchObject([{ content: 'Measure peak queue length', kind: 'action' }])
  expect(projectParchment(adopted).humanReadable.adoptions).toEqual(adopted.adoptions)
  expect(adopted.facts.find((item: { id: string }) => item.id === factId).status).toBe('proposal')
  await expect(invoke(channels.advance, id, '256', 'wrong', { questionId: 'missing' })).rejects.toThrow('open question')
  env.defaultModel.mockResolvedValue({ provider: { id: 'changed' }, modelId: 'different' })
  const options = { expectedRound: 1, questionId: q.id }
  const second = await invoke(channels.advance, id, '256', 'answer-1', options)
  expect(second.cards.filter((card: { roundId: string; requiresUserAction?: boolean }) =>
    card.roundId.endsWith('-round-2') && card.requiresUserAction)).toEqual([])
  expect(second.userMessages.at(-1)).toMatchObject({ text: '256', questionId: q.id })
  expect(second.facts.find((item: { id: string }) => item.id === q.factId)).toMatchObject({ status: 'resolved',
    sourceEventIds: expect.arrayContaining([proposal.sourceEventIds[0], second.userMessages.at(-1).sourceEventId]) })
  expect(env.defaultModel).toHaveBeenCalledTimes(1)
  expect(env.languageModel.mock.calls.every(args => args[1] === 'original' && args[2] === 'model-1')).toBe(true)
  const beforeRetry = calls.mock.calls.length
  restart()
  expect(await invoke(channels.advance, id, '256', 'answer-1', options)).toEqual(second)
  await expect(invoke(channels.advance, id, '256', 'answer-1', { expectedRound: 1 })).rejects.toThrow('different input')
  await expect(invoke(channels.advance, id, '', 'stale', { expectedRound: 1 })).rejects.toThrow('round has changed')
  expect(calls).toHaveBeenCalledTimes(beforeRetry)
  const ended = await invoke(channels.end, id)
  const history = await invoke(channels.eventsSince, id, 0)
  expect(replayRoundtableEvents(history)).toEqual(ended)
  expect((await invoke(channels.eventsSince, id, history[4].seq))[0].eventId).toBe(history[5].eventId)
  expect(await invoke(channels.eventsSince, id, ended.version)).toEqual([])
  expect(await invoke(channels.export, id)).toContain('## User adoptions')
})

it('recovers a buffered result into the journal once, without re-running any seats', async () => {
  const template = structuredClone(program)
  const refiners = template.participants.find(spec => spec.role === 'refiner')!
  refiners.instances.push({ ...refiners.instances[0], id: 'fast' })
  const runtime = new RoundtableRuntime({
    janusx: { run: async () => 'intake' }, 'refiner-1': { run: () => new Promise(() => {}) }, fast: { run: async () => 'finished before crash' },
  }, template)
  const prefix: Array<[RoundtableEventEnvelope, RoundtableState]> = []
  let ready!: () => void
  const buffered = new Promise<void>(resolve => { ready = resolve })
  const detach = runtime.onEvent(event => {
    prefix.push([event, runtime.getState()])
    if (event.type === 'agent:prepared') ready()
  })
  const running = runtime.start('Crash during parallel stage')
  await buffered
  detach()
  runtime.cancel()
  await running
  const id = prefix[0][0].sessionId
  for (const [event, state] of prefix) await store.append(id, event, state)
  const calls = useModel(() => ({ summary: 'unexpected' }))
  const [one, two] = await Promise.all([invoke(channels.restore, id), invoke(channels.state, id)])
  expect(one).toEqual(two)
  expect(one).toMatchObject({ phase: 'interrupted', stage: { id: 'refiners', status: 'interrupted' } })
  expect(one.pendingSeats).toBeUndefined()
  expect(one.cards.map((card: { summary: string }) => card.summary)).toEqual(['intake', 'finished before crash'])
  restart()
  expect(await invoke(channels.restore, id)).toEqual(one)
  const saved = (await store.load(id))!
  expect(saved.events.filter(event => event.type === 'round:interrupted')).toHaveLength(1)
  expect(replayRoundtableEvents(saved.events)).toEqual(one)
  const history: RoundtableEventEnvelope[] = await invoke(channels.eventsSince, id, 0)
  const bufferedEvent = history.find(event => event.type === 'agent:buffered')
  expect(bufferedEvent).toBeDefined()
  expect(bufferedEvent).not.toHaveProperty('outcome')
  expect(replayRoundtableEvents(history)).toEqual(one)
  expect(calls).not.toHaveBeenCalled()
})

it('continues an existing 1.1 meeting with its five stages, and keeps distinct unkeyed starts independent', async () => {
  const legacy = { ...program, version: '1.1.0', directedReplies: undefined, compatibleVersions: undefined, resultFormat: undefined }
  const seats = Object.fromEntries(legacy.participants.flatMap(group => group.instances.map(seat => [seat.id, { run: async () => 'old statement' }])))
  const original = new RoundtableRuntime(seats, legacy)
  const writes: Promise<void>[] = []
  original.onEvent(event => writes.push(store.append(event.sessionId, event, original.getState())))
  const before = await original.start('Old meeting')
  await Promise.all(writes)
  const calls = useModel(() => ({ summary: 'Legacy host returns plain text' }))
  const continued = await invoke(channels.advance, before.sessionId, 'Next round', 'old-next')
  expect(calls).toHaveBeenCalledTimes(5)
  expect(continued.workflowVersion).toBe('1.1.0')
  expect(continued.cards.slice(0, before.cards.length)).toEqual(before.cards)
  expect(continued.cards.slice(-5).map((card: { stageId: string }) => card.stageId)).toEqual(legacy.stages.map(stage => stage.id))
  const newMeetings = await Promise.all([invoke(channels.start, 'Repeat topic'), invoke(channels.start, 'Repeat topic')])
  expect(newMeetings[0].sessionId).not.toBe(newMeetings[1].sessionId)
})

it('preserves an admitted topic when round admission fails to save, and retries without model replay', async () => {
  const append = store.append.bind(store)
  const failed = vi.spyOn(store, 'append').mockImplementation((id, event, state) =>
    event.type === 'round:started' ? Promise.reject(new Error('disk unavailable')) : append(id, event, state))
  const calls = useModel(() => ({ summary: 'should not be called' }))
  const request = { requestId: 'disk-failure', prompt: 'Retain the topic', returnOnStart: true }
  try { await expect(invoke(channels.start, request)).rejects.toThrow('disk unavailable') }
  finally { failed.mockRestore() }
  restart()
  const saved = await invoke(channels.start, request)
  expect(saved).toMatchObject({ phase: 'interrupted', roundNumber: 1, userMessages: [{ text: request.prompt }] })
  expect(calls).not.toHaveBeenCalled()
})
