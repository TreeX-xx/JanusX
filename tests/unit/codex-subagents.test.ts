import { describe, expect, it, vi } from 'vitest'
import { CodexSubagents } from '../../src/main/terminal/codex-subagents'
import type { CodexRpc } from '../../src/main/terminal/codex-managed-transport'
import type { ConversationSnapshot } from '../../src/shared/conversation-display'
import type { SubagentRequest } from '../../src/shared/conversation-subagents'

const owner = { rootThreadId: 'root', parentTurnId: 'turn', controlEpoch: 2, threadId: 'child' }
const read = { ...owner, type: 'read', history: { type: 'page', threadId: 'child' } } as const
const steer = { ...owner, type: 'send', text: 'check once', target: { mode: 'steer', turnId: 'one' } } as const
const follow = { ...steer, target: { mode: 'start', turnId: 'one' } } as const
const spawn = { type: 'collabAgentToolCall', tool: 'spawnAgent', status: 'completed', senderThreadId: 'root',
  receiverThreadIds: ['child'], prompt: 'Check\nlogin', agentsStates: { child: { status: 'running' } } }

function fixture() {
  const state = { threadId: 'root', controlEpoch: 2, connection: 'ready', mode: 'conversation', capabilities: { submit: true } } as ConversationSnapshot
  const thread = { id: 'child', parentThreadId: 'root', source: { subAgent: { thread_spawn: { parent_thread_id: 'root' } } },
    status: { type: 'active', activeFlags: [] as string[] } }
  const latest = { id: 'one', status: 'inProgress' }
  const history: CodexRpc[] = []
  const rpc = vi.fn(async (method: string, args: CodexRpc): Promise<CodexRpc> => {
    expect(args.threadId).toBe('child')
    if (method === 'thread/read') return { thread }
    if (method === 'thread/turns/list') return { data: [latest] }
    if (method === 'thread/items/list') return { data: structuredClone(history) }
    if (method === 'turn/steer') return { turnId: latest.id }
    if (method === 'turn/start') return { turn: { id: 'two' } }
    throw new Error(method)
  })
  const publish = vi.fn()
  const api = new CodexSubagents(state, rpc, publish)
  const emit = (method: string, params: CodexRpc) => api.observe({ method, params: { threadId: 'child', ...params } })
  const rows = () => api.rows(new Set(['turn']))
  const request = (input: SubagentRequest, bound = () => true) => api.request(input, bound)
  const writes = () => rpc.mock.calls.filter(([method]) => method.startsWith('turn/'))
  return { state, thread, latest, history, api, rpc, publish, emit, rows, request, writes }
}

describe('Codex native child conversations', () => {
  it('only accepts children introduced by this root and attaches them once to the originating turn', () => {
    const { api, emit, rows, publish } = fixture()
    api.record('turn', { ...spawn, tool: 'wait' })
    api.record('turn', { ...spawn, senderThreadId: 'other' })
    api.record('turn', { ...spawn, status: 'failed' })
    emit('item/completed', { turnId: 'turn', item: spawn })
    expect(rows()).toBeUndefined()
    emit('item/completed', { threadId: 'root', turnId: 'turn', item: spawn })
    api.record('turn', spawn)
    api.record('next', { type: 'subAgentActivity', agentThreadId: 'child', kind: 'started' })
    expect(rows()).toEqual([{ threadId: 'child', parentTurnId: 'turn', title: 'Check login', status: 'running' }])
    expect(api.rows(new Set(['next']))).toBeUndefined()
    emit('turn/started', { turn: { id: 'one' } })
    emit('thread/status/changed', { status: { type: 'active', activeFlags: ['waitingOnApproval'] } })
    expect(rows()?.[0].status).toBe('waiting')
    emit('turn/completed', { turn: { id: 'stale', status: 'completed' } })
    expect(rows()?.[0].status).toBe('waiting')
    emit('turn/completed', { turn: { id: 'one', status: 'failed' } })
    expect(rows()?.[0].status).toBe('failed')
    expect(publish).toHaveBeenCalled()
    api.reset()
    expect(rows()).toBeUndefined()
  })

  it('rejects stale bindings, mismatched cursors and forged IDs before a native call', async () => {
    const { api, request, state, rpc } = fixture()
    api.record('turn', spawn)
    for (const input of [{ ...steer, controlEpoch: 1 }, { ...steer, parentTurnId: 'other' }, { ...steer, threadId: 'root' },
      { ...steer, text: '  ' }, { ...steer, text: 'x'.repeat(32001) }, { ...steer, rootThreadId: 'stale' },
      { ...read, history: { ...read.history, threadId: 'other' } }]) expect(await request(input)).toEqual({ type: 'blocked' })
    expect(await request(read, () => false)).toEqual({ type: 'blocked' })
    state.mode = 'terminal'
    expect(await request(steer)).toEqual({ type: 'blocked' })
    state.mode = 'conversation'
    api.dispose()
    expect(await request(steer)).toEqual({ type: 'blocked' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('checks both native parent fields and the current binding again after awaits', async () => {
    const { api, request, thread, state, writes, rpc } = fixture()
    api.record('turn', spawn)
    thread.source.subAgent.thread_spawn.parent_thread_id = 'other'
    expect(await request(steer)).toEqual({ type: 'blocked' })
    await expect(request(read)).rejects.toThrow('ancestry')
    thread.source.subAgent.thread_spawn.parent_thread_id = 'root'
    let current = true
    const pending = request(steer, () => current)
    current = false
    expect(await pending).toEqual({ type: 'blocked' })
    const obsolete = request(steer)
    state.controlEpoch++
    expect(await obsolete).toEqual({ type: 'blocked' })
    expect(rpc.mock.calls.some(([method]) => method === 'thread/items/list')).toBe(false)
    expect(writes()).toEqual([])
  })

  it('uses the native reader for messages and tools and excludes raw reasoning from pages and expanded text', async () => {
    const { api, history, request, rpc } = fixture()
    api.record('turn', spawn)
    history.push({ turnId: 'one', item: { id: 'why', type: 'reasoning', summary: ['Public'], content: ['private'] } })
    const result = await request(read)
    expect(result).toMatchObject({ type: 'history', target: steer.target, history: { items: [{ text: 'Public' }] } })
    expect(JSON.stringify(result)).not.toContain('private')
    rpc.mockResolvedValueOnce({ thread: { id: 'child', parentThreadId: 'root' } }).mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] })
    expect(await request({ ...read, history: { type: 'text', threadId: 'child', turnId: 'one', itemId: 'one:why', offset: 0 } }))
      .toMatchObject({ type: 'history', history: { type: 'text', text: 'Public' } })
    history.push({ turnId: 'one', item: { id: 'cmd', type: 'commandExecution', command: 'npm test', aggregatedOutput: 'ok' } },
      { turnId: 'one', item: { id: 'q', type: 'userMessage', content: [{ type: 'text', text: 'Task' }] } })
    expect(await request(read)).toMatchObject({ history: { items: [{ text: 'Task' }, { text: 'npm test\nok' }, { text: 'Public' }] } })
  })

  it('merges unfinished public text and command deltas once and drops them when the native item completes', async () => {
    const { api, history, request, emit } = fixture()
    api.record('turn', spawn)
    emit('turn/started', { turn: { id: 'one' } })
    const message = { id: 'm', type: 'agentMessage', text: '' }
    history.push({ turnId: 'one', item: message })
    emit('item/started', { turnId: 'one', item: message })
    emit('item/agentMessage/delta', { turnId: 'one', itemId: 'm', delta: 'Working' })
    emit('item/reasoning/textDelta', { turnId: 'one', itemId: 'm', delta: 'hidden' })
    emit('item/started', { turnId: 'one', item: { id: 'cmd', type: 'commandExecution', command: 'npm test' } })
    emit('item/commandExecution/outputDelta', { turnId: 'one', itemId: 'cmd', delta: 'ok' })
    const page = await request(read)
    expect(page).toMatchObject({ history: { items: [{ text: 'Working' }, { text: 'npm test\nok' }] } })
    expect(JSON.stringify(page)).not.toContain('hidden')
    emit('item/completed', { turnId: 'one', item: message })
    history[0].item.text = 'Done'
    emit('turn/started', { turn: { id: 'next' } })
    expect(await request(read)).toMatchObject({ history: { items: [{ text: 'Done' }] } })
  })

  it('never converts stale steer to start, resumes an unloaded child or writes through waiting and disconnected states', async () => {
    const { api, request, thread, state, latest, writes } = fixture()
    api.record('turn', spawn)
    thread.status.activeFlags.push('waitingOnUserInput')
    expect(await request(read)).toMatchObject({ type: 'history', status: 'waiting', target: null })
    expect(await request(steer)).toEqual({ type: 'blocked' })
    thread.status.activeFlags = []
    latest.id = 'replacement'
    expect(await request(steer)).toEqual({ type: 'blocked' })
    latest.id = 'one'
    latest.status = 'completed'
    thread.status.type = 'idle'
    expect(await request(steer)).toEqual({ type: 'blocked' })
    thread.status.type = 'notLoaded'
    expect(await request(read)).toMatchObject({ type: 'history', target: null })
    expect(await request(follow)).toEqual({ type: 'blocked' })
    thread.status.type = 'idle'
    state.needsTerminal = true
    expect(await request(follow)).toEqual({ type: 'blocked' })
    state.connection = 'disconnected'
    expect(await request(follow)).toEqual({ type: 'blocked' })
    expect(writes()).toEqual([])
  })

  it('serializes per child, addresses the expected turn and never automatically replays uncertain sends', async () => {
    const { api, request, rpc, writes, thread, latest } = fixture()
    api.record('turn', spawn)
    const pending = request(steer)
    expect(await request(steer)).toEqual({ type: 'blocked' })
    expect(await pending).toEqual({ type: 'sent', turnId: 'one' })
    expect(writes()).toEqual([['turn/steer', { threadId: 'child', expectedTurnId: 'one', input: [{ type: 'text', text: 'check once', text_elements: [] }] }]])
    thread.status.type = 'idle'
    latest.status = 'completed'
    rpc.mockResolvedValueOnce({ thread }).mockResolvedValueOnce({ data: [latest] }).mockRejectedValueOnce(new Error('timeout'))
    expect(await request(follow)).toEqual({ type: 'unknown' })
    expect(writes()).toHaveLength(2)
    expect(writes()[1]).toEqual(['turn/start', { threadId: 'child', input: [{ type: 'text', text: 'check once', text_elements: [] }] }])
  })
})
