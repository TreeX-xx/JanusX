import { describe, it, expect, onTestFinished, vi } from 'vitest'
import { registerCodexLive } from '../../src/main/computer/codex-preview'
import { CodexConversation, DesktopCodexConversation, codexLoopbackEnv } from '../../src/main/terminal/codex-conversation'
import { parseConversationSlashCommand } from '../../src/shared/conversation-display'
import { EventEmitter, once } from 'node:events'
import WebSocket, { WebSocketServer } from 'ws'
import { codexFixture } from './codex-conversation.fixture'
import { createConversationTurns } from '../../src/renderer/src/lib/conversation-turns'

describe('desktop Codex reading window', () => {
  function desktop() {
    const controller = new DesktopCodexConversation('desktop', () => {})
    onTestFinished(() => controller.dispose())
    const wire = controller as unknown as {
      attach(thread: object): void
      receive(event: object): void
      loadResumedHistory(threadId: string): Promise<void>
      call(method: string, params: { cursor?: string }): Promise<object>
    }
    wire.attach({ id: 'main', turns: [] })
    const emit = (method: string, params: object) => wire.receive({ method, params: { threadId: 'main', ...params } })
    const complete = (turnId: string, item: object) => emit('item/completed', { turnId, item })
    return { controller, wire, emit, complete }
  }
  const prompt = { id: 'input', type: 'userMessage', content: [{ type: 'text', text: 'Same question' }] }
  const answer = { id: 'reply', type: 'agentMessage', phase: 'final_answer', text: 'Final answer' }

  function predictionTurn(status = 'completed') {
    const { controller, wire, emit, complete } = desktop()
    controller.state.mode = 'conversation'
    emit('turn/started', { turn: { id: 'source' } })
    complete('source', prompt)
    complete('source', answer)
    emit('turn/completed', { turn: { id: 'source', status } })
    const owner = { threadId: 'main', turnId: 'source', controlEpoch: controller.state.controlEpoch, action: 'predict' as const }
    return { controller, wire, emit, owner, predictions: controller.predictions }
  }

  it('samples only the completed live turn once, leaving the transcript and draft alone', async () => {
    const { controller, wire, owner, predictions } = predictionTurn()
    const before = controller.snapshot()
    expect(before.codexPredictionTurnId).toBe('source')
    const call = vi.spyOn(wire, 'call').mockResolvedValue({ sourceTurnId: 'source', text: '  跑一下测试  ' })
    expect(await predictions.request({ ...owner, threadId: 'foreign' })).toBeNull()
    expect(await predictions.request({ ...owner, controlEpoch: -1 })).toBeNull()
    expect(await predictions.request({ ...owner, turnId: 'stale' })).toBeNull()
    expect(await predictions.request(owner)).toBe('跑一下测试')
    expect(await predictions.request(owner)).toBeNull()
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith('thread/sample', expect.objectContaining({ threadId: 'main', expectedTurnId: 'source', disableMcp: true }))
    expect(controller.snapshot()).toEqual(before)
  })

  it.each(['failed', 'interrupted'])('never samples a %s turn', async status => {
    const { wire, owner, predictions } = predictionTurn(status)
    const call = vi.spyOn(wire, 'call')
    expect(await predictions.request(owner)).toBeNull()
    expect(call).not.toHaveBeenCalled()
  })

  it.each([null, 'NONE', '/review', '[[ref:abc]]', 'first\nsecond', 'x'.repeat(180)])('ignores unusable predictions (%s)', async text => {
    const { wire, owner, predictions } = predictionTurn()
    vi.spyOn(wire, 'call').mockResolvedValue({ sourceTurnId: 'source', text })
    expect(await predictions.request(owner)).toBeNull()
  })

  it('drops late output and cancels only the JanusX sample when the user starts typing', async () => {
    const { wire, emit, owner, predictions } = predictionTurn()
    const call = vi.spyOn(wire, 'call').mockResolvedValue({ sourceTurnId: 'source', text: 'Late' })
    const pending = predictions.request(owner)
    void predictions.request({ ...owner, action: 'cancel' })
    emit('thread/sample/textDelta', { requestId: 'native' })
    emit('thread/sample/textDelta', { requestId: 'janusx:42' })
    expect(await pending).toBeNull()
    expect(call).toHaveBeenCalledTimes(2)
    expect(call).toHaveBeenLastCalledWith('thread/sample/cancel', { requestId: 'janusx:42' })
  })

  it('silently skips unsupported sampling without submitting a fallback turn', async () => {
    const { wire, predictions, owner } = predictionTurn()
    const call = vi.spyOn(wire, 'call').mockRejectedValue(Object.assign(new Error('not supported'), { code: -32601 }))
    expect(await predictions.request(owner)).toBeNull()
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('preserves async question IDs on the first live echo and never carries them to another thread', () => {
    const publish = vi.fn()
    const controller = new DesktopCodexConversation('desktop', publish)
    onTestFinished(() => controller.dispose())
    const wire = controller as any
    wire.attach({ id: 'main', turns: [] })
    const replies = ['First', 'Second'].map((answer, index) => ({
      questionItemId: JSON.stringify(['request_user_input_async', 'ask', index]), question: 'Choose', answer,
    }))
    const text = '<send_user_message_question_reply>\n' + JSON.stringify(replies) + '\n</send_user_message_question_reply>'
    const item = { ...prompt, content: [{ type: 'text', text }] }
    for (const method of ['item/started', 'item/completed']) {
      wire.receive({ method, params: { threadId: 'main', turnId: 'next', item } })
      expect(publish.mock.calls.at(-1)?.[0].items[0].questionReplies).toEqual(replies)
      expect(controller.snapshot().items[0]).toMatchObject({ questionReplies: replies, text: '> Choose\n\nFirst\n\n> Choose\n\nSecond' })
    }
    wire.attach({ id: 'other', turns: [] })
    wire.receive({ method: 'item/completed', params: { threadId: 'other', turnId: 'next', item: prompt } })
    expect(controller.snapshot().items[0].questionReplies).toBeUndefined()
  })

  it('routes live Computer Use to its own terminal only during the active turn', () => {
    const { complete, emit } = desktop()
    const host = { list: vi.fn(), show: vi.fn(), close: vi.fn() }
    registerCodexLive(host)
    const item = { id: 'cua', type: 'mcpToolCall', server: 'cua_repl', tool: 'js', status: 'completed', result: { content: [] } }
    complete('history', item)
    emit('turn/started', { turn: { id: 'work' } })
    emit('item/completed', { threadId: 'elsewhere', turnId: 'work', item })
    complete('history', item)
    expect(host.show).not.toHaveBeenCalled()
    complete('work', item)
    expect(host.show.mock.calls).toEqual([['terminal:desktop', 'codex:work']])
    emit('turn/completed', { turn: { id: 'work', status: 'interrupted' } })
    expect(host.close).toHaveBeenCalledWith('terminal:desktop', 'codex:work')
  })

  it('keeps prompts, steers and answers after both native limits, with failures and active output intact', () => {
    const { controller, complete, emit } = desktop()
    complete('first', prompt)
    complete('first', answer)
    emit('turn/started', { turn: { id: 'work' } })
    complete('work', prompt)
    const command = { type: 'commandExecution', command: 'check', aggregatedOutput: 'x'.repeat(24000) }
    for (let i = 0; i < 60; i++) complete('work', { ...command, id: String(i) })
    const earlier = controller.snapshot()
    expect(earlier.truncated).toBe(false)
    expect(earlier.items[3]).toMatchObject({ id: 'work:0', deferred: true, activity: 'check' })
    expect(earlier.items[3].text.length).toBeLessThanOrEqual(512)
    expect(earlier.items.at(-1)?.text).toContain(command.aggregatedOutput)
    complete('work', { ...prompt, id: 'steer' })
    complete('work', { id: 'failed', type: 'commandExecution', status: 'failed', command: 'check', aggregatedOutput: 'failure reason' })
    complete('work', { id: 'file', type: 'fileChange', changes: [{ path: 'file.txt', diff: '+changed' }] })
    for (let i = 60; i < 600; i++) complete('work', { type: 'commandExecution', id: String(i), command: 'check' })
    emit('item/started', { turnId: 'work', item: { id: 'active', type: 'commandExecution', command: 'running' } })
    emit('item/commandExecution/outputDelta', { turnId: 'work', itemId: 'active', delta: command.aggregatedOutput })
    expect(controller.snapshot().items.at(-1)).toMatchObject({ status: 'inProgress', text: 'running\n' + command.aggregatedOutput })
    complete('work', answer)
    emit('turn/completed', { turn: { id: 'work', status: 'completed' } })
    const result = controller.snapshot()
    expect(result.truncated).toBe(false)
    expect(result.items.length).toBeLessThanOrEqual(500)
    expect(result.items.filter(item => item.type === 'userMessage').map(item => item.id)).toEqual(['first:input', 'work:input', 'work:steer'])
    expect(result.items.filter(item => item.type === 'agentMessage').map(item => item.id)).toEqual(['first:reply', 'work:reply'])
    const turn = createConversationTurns('codex')(result.items, null)[1]
    expect(turn.changes?.files[0].patches).toEqual(['+changed'])
    expect(turn.groups.filter(group => group.process).map(group => [group.summary.count, group.summary.failed])).toEqual([[60, 0], [543, 1]])
    expect(result.items.find(item => item.id === 'work:failed')?.text).toContain('failure reason')
  })

  it('restores multiple native pages, matching repeated text by ID and keeping concurrent live rows', async () => {
    const { wire, controller, complete } = desktop()
    const entries = Array.from({ length: 45 }, (_, i) => [prompt, answer].map(item => ({ turnId: String(i), item }))).flat().reverse()
    const call = vi.spyOn(wire, 'call').mockImplementation(async (_method, params) => {
      const start = Number(params.cursor ?? 0)
      return { data: entries.slice(start, start + 40), nextCursor: start + 40 < entries.length ? String(start + 40) : null }
    })
    const loading = wire.loadResumedHistory('main')
    complete('44', { ...answer, text: 'Newer version' })
    complete('live', prompt)
    await loading
    const result = controller.snapshot()
    expect(call).toHaveBeenCalledTimes(2)
    expect(result.items[0].id).toBe('5:input')
    expect(result.items.filter(item => item.id === '44:reply').map(item => item.text)).toEqual(['Newer version'])
    expect(result.items.at(-1)?.id).toBe('live:input')
    expect(result.truncated).toBe(true)
  })

  it('recovers a prompt clipped during native attach without replacing the live tail', async () => {
    const { controller, wire } = desktop()
    const logs = Array.from({ length: 42 }, (_, i) => ({
      type: 'commandExecution', id: 'log' + i, command: 'build', aggregatedOutput: 'x'.repeat(30000),
    }))
    const entries = [prompt, ...logs, answer].map(item => ({ turnId: 'old', item })).reverse()
    vi.spyOn(wire, 'call').mockImplementation(async (_method, params) =>
      params.cursor ? { data: entries.slice(40) } : { data: entries.slice(0, 40), nextCursor: 'more' })
    wire.attach({ id: 'resumed', turns: [{ id: 'old', status: 'completed', items: [prompt, ...logs, answer] }] })
    expect(controller.state.truncated).toBe(true)
    await vi.waitFor(() => expect(controller.state.truncated).toBe(false))
    const { items } = controller.snapshot()
    expect(items.map(item => item.id)).toEqual(entries.reverse().map(entry => 'old:' + entry.item.id))
    expect(items.at(-2)?.text.length).toBeGreaterThan(30000)
  })

  it('retains long-answer and file anchors with bounded, Unicode-safe previews', () => {
    const { controller, complete } = desktop()
    complete('start', prompt)
    complete('start', { id: 'patch', type: 'fileChange', changes: [{ path: 'src/report.ts', diff: 'x'.repeat(511) + '🌲'.repeat(15000) }] })
    for (let i = 0; i < 40; i++) complete(String(i), { ...answer, text: 'x'.repeat(3999) + '🌲'.repeat(14000) })
    const { items, truncated } = controller.snapshot()
    expect(truncated).toBe(false)
    expect(items[0].id).toBe('start:input')
    expect(items[1]).toMatchObject({ truncated: true, files: [{ path: 'src/report.ts', diff: 'x'.repeat(511) }] })
    expect(items[2]).toMatchObject({ truncated: true, text: 'x'.repeat(3999) })
    expect(items.at(-1)?.text).toHaveLength(31999)
    expect(items.reduce((sum, item) => sum + item.text.length, 0)).toBeLessThan(1_000_000)
  })

  it('keeps the first page after a read failure and ignores late pages from a replaced thread', async () => {
    const { wire, controller } = desktop()
    const call = vi.spyOn(wire, 'call').mockResolvedValueOnce({ data: [{ turnId: 'old', item: prompt }], nextCursor: 'more' })
      .mockRejectedValueOnce(new Error('offline'))
    await wire.loadResumedHistory('main')
    expect(controller.snapshot()).toMatchObject({ truncated: true, items: [{ id: 'old:input' }] })
    call.mockResolvedValue({ data: [{ turnId: 'old', item: prompt }] })
    const late = wire.loadResumedHistory('main')
    wire.attach({ id: 'replacement', turns: [] })
    await late
    expect(controller.snapshot()).toMatchObject({ threadId: 'replacement', truncated: false, items: [] })
  })
})

it('configures the desktop app-server to consume steers at sampling boundaries', async () => {
  const session = new DesktopCodexConversation('desktop', () => {})
  const options = { command: 'codex', args: ['-c', 'tools.update_plan.enabled=true'], cwd: '/project', env: {} }
  const start = vi.spyOn(CodexConversation.prototype, 'start').mockResolvedValue(options)
  try {
    await session.start(options)
    expect(start).toHaveBeenCalledExactlyOnceWith({ ...options, args: [
      '-c', 'tools.update_plan.enabled=true', '-c', 'features.instant_interrupt=false',
    ] })
  } finally { start.mockRestore(); await session.dispose() }
})

async function openTransport() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  onTestFinished(async () => {
    for (const client of server.clients) client.terminate()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  })
  const endpoint = `ws://127.0.0.1:${(server.address() as { port: number }).port}`
  const downstream = Object.assign(new EventEmitter(), { readyState: WebSocket.OPEN, send: vi.fn(), close: vi.fn() })
  return { server, endpoint, downstream }
}

describe('Codex turn timing', () => {
  it('prefers the native total and associates it with the turn across multiple messages', () => {
    const { controller, emit } = codexFixture()
    emit('turn/started', { turn: { id: 't', startedAt: 1_763_000_000 } })
    expect(controller.state.turnStartedAt).toBe(1_763_000_000_000)
    for (const id of ['commentary', 'answer']) {
      emit('item/completed', { turnId: 't', item: { id, type: 'agentMessage', text: id } })
    }
    emit('turn/completed', { turn: { id: 't', status: 'completed', durationMs: 2765 } })
    expect(controller.state.turnDurations).toEqual({ t: 2765 })
    expect(controller.state.items.map(item => item.durationMs)).toEqual([undefined, undefined])
    expect(controller.state.turnStartedAt).toBeUndefined()
  })

  it('restores completed timing and the active start without assigning times to unknown history', () => {
    const { controller, wire } = codexFixture()
    wire.attach({ id: 'resumed', turns: [
      { id: 'old', status: 'completed', items: [{ id: 'first', type: 'agentMessage', text: 'Old' }] },
      { id: 'known', status: 'completed', durationMs: 2765, items: [{ id: 'second', type: 'agentMessage', text: 'Known' }] },
      { id: 'active', status: 'inProgress', startedAt: 1_763_000_000, items: [] },
    ] })
    expect(controller.state.turnDurations).toEqual({ known: 2765 })
    expect(controller.state.turnId).toBe('active')
    expect(controller.state.turnStartedAt).toBe(1_763_000_000_000)
    wire.attach({ id: 'resumed', turns: [{ id: 'active', status: 'completed', durationMs: 3250,
      items: [{ id: 'third', type: 'agentMessage', text: 'Finished while detached' }] }] })
    expect(controller.state.turnId).toBeNull()
    expect(controller.state.turnDurations).toEqual({ known: 2765, active: 3250 })
    wire.attach({ id: 'different', turns: [] })
    expect(controller.state.turnDurations).toBeUndefined()
    expect(controller.state.turnStartedAt).toBeUndefined()
  })

  it('uses observed elapsed time when a live turn has no native timing', () => {
    const { controller, wire, emit } = codexFixture()
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000)
    try {
      emit('turn/started', { turn: { id: 't' } })
      emit('item/completed', { turnId: 't', item: { id: 'answer', type: 'agentMessage', text: 'Answer' } })
      now.mockReturnValue(104_500)
      emit('turn/completed', { turn: { id: 't', status: 'completed' } })
      wire.attach({ id: 'main', turns: [{ id: 't', status: 'completed', durationMs: null }] })
      expect(controller.state.turnDurations).toEqual({ t: 4500 })
    } finally {
      now.mockRestore()
    }
  })
})

describe('Codex retry and turn failure lifecycle', () => {
  function startRetryingTurn(turnId: string, message = 'Reconnecting') {
    const fixture = codexFixture()
    fixture.emit('turn/started', { turn: { id: turnId } })
    fixture.emit('error', { turnId, willRetry: true, error: { message } })
    expect(fixture.controller.state.retry).toEqual({ turnId, message })
    return fixture
  }

  it('updates one retry status and clears it on model recovery without requiring new input', () => {
    const { controller, emit } = codexFixture()
    emit('turn/started', { turn: { id: 'active' } })
    controller.state.error = 'Answer delivery is unconfirmed'
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Reconnecting... 1/5' } })
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Reconnecting... 2/5' } })
    expect(controller.state.retry).toEqual({ turnId: 'active', message: 'Reconnecting... 2/5' })
    expect(controller.state.items).toEqual([])
    emit('item/agentMessage/delta', { turnId: 'active', itemId: 'answer', delta: 'Recovered' })
    expect(controller.state.retry).toBeUndefined()
    expect(controller.state.error).toBe('Answer delivery is unconfirmed')
    expect(controller.state.turnId).toBe('active')
  })
  it('keeps retry visible for prior work, user actions, empty text and unrelated events', () => {
    const { controller, emit } = codexFixture()
    emit('turn/started', { turn: { id: 'active' } })
    const item = { type: 'agentMessage', id: 'old', text: 'Previous output' }
    emit('item/completed', { turnId: 'active', item })
    const started = { type: 'agentMessage', id: 'answer', text: 'Before failure' }
    emit('item/started', { turnId: 'active', item: started })
    const command = { type: 'commandExecution', id: 'tool', command: 'git status' }
    const reasoning = { type: 'reasoning', id: 'thought', summary: ['Earlier summary'] }
    const streamed = { type: 'reasoning', id: 'streamed', summary: ['Already streamed'] }
    emit('item/started', { turnId: 'active', item: command })
    emit('item/completed', { turnId: 'active', item: reasoning })
    emit('item/reasoning/summaryTextDelta', { turnId: 'active', itemId: streamed.id, delta: streamed.summary[0] })
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Reconnecting... 1/5' } })
    const events = [
      ['item/completed', { turnId: 'active', item }],
      ['item/completed', { turnId: 'active', item: started }],
      ['item/started', { turnId: 'active', item: command }],
      ['item/started', { turnId: 'active', item: reasoning }],
      ['item/completed', { turnId: 'active', item: reasoning }],
      ['item/completed', { turnId: 'active', item: streamed }],
      ['item/commandExecution/outputDelta', { turnId: 'active', itemId: 'tool', delta: 'Tool output' }],
      ['item/completed', { turnId: 'active', item: { type: 'commandExecution', id: 'tool', aggregatedOutput: 'done' } }],
      ['item/completed', { turnId: 'active', item: { type: 'mcpToolCall', id: 'late' } }],
      ['item/started', { turnId: 'active', item: { ...command, id: 'shell', source: 'userShell' } }],
      ['item/started', { turnId: 'active', item: { type: 'functionCallOutput', id: 'result' } }],
      ['item/started', { turnId: 'active', item: { type: 'subAgentActivity', id: 'background' } }],
      ['item/started', { threadId: 'child', turnId: 'active', item: { ...command, id: 'child-tool' } }],
      ['item/started', { turnId: 'previous', item: { ...command, id: 'old-tool' } }],
      ['item/agentMessage/delta', { threadId: 'child', turnId: 'active', itemId: 'answer', delta: 'Other thread' }],
      ['item/agentMessage/delta', { turnId: 'other', itemId: 'other', delta: 'Unrelated' }],
      ['item/agentMessage/delta', { turnId: 'active', itemId: 'empty', delta: '' }],
      ['thread/settings/updated', { threadSettings: { model: 'probe' } }],
    ] as const
    for (const [method, params] of events) {
      emit(method, params)
      expect(controller.state.retry?.message, method).toBe('Reconnecting... 1/5')
    }
    emit('item/reasoning/summaryTextDelta', { turnId: 'active', itemId: 'reasoning', delta: 'Thinking again' })
    expect(controller.state.retry).toBeUndefined()
  })
  it.each([
    'reasoning', 'commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall',
    'collabAgentToolCall', 'webSearch', 'imageView', 'imageGeneration', 'sleep',
  ])('clears retry when a new %s starts before the assistant writes any text', type => {
    const { controller, emit } = startRetryingTurn('active')
    const params = { turnId: 'active', item: { id: 'work', type } }
    emit('item/started', params)
    expect(controller.snapshot()).toMatchObject({ turnId: 'active', retry: undefined, items: [{ type, status: 'inProgress' }] })
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Interrupted again' } })
    emit('item/started', params)
    expect(controller.state.retry?.message).toBe('Interrupted again')
    emit('item/started', { ...params, item: { id: 'next', type } })
    expect(controller.state.retry).toBeUndefined()
  })
  it.each(['summary', 'content'])('recognizes fresh reasoning %s delivered only at completion', field => {
    const { controller, emit } = codexFixture()
    const params = { turnId: 'active', item: { type: 'reasoning', id: 'thought', summary: [], content: [] } }
    emit('turn/started', { turn: { id: 'active' } })
    emit('item/started', params)
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Interrupted' } })
    const completed = { ...params, item: { ...params.item, [field]: ['New reasoning'] } }
    emit('item/completed', completed)
    expect(controller.state.retry).toBeUndefined()
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Interrupted again' } })
    emit('item/completed', completed)
    expect(controller.state.retry?.message).toBe('Interrupted again')
  })
  it('remembers restored work after the display window trims it and scopes its identity to the turn', () => {
    const { controller, wire, emit } = codexFixture()
    const command = { type: 'commandExecution', id: 'tool', command: 'git status' }
    wire.attach({ id: 'main', turns: [{ id: 'active', status: 'inProgress', items: [command,
      ...Array.from({ length: 500 }, (_, index) => ({ type: 'agentMessage', id: String(index), text: 'Earlier' }))] }] })
    expect(controller.state.items.some(item => item.type === 'commandExecution')).toBe(false)
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Interrupted' } })
    emit('item/started', { turnId: 'active', item: command })
    expect(controller.state.retry?.message).toBe('Interrupted')
    emit('turn/started', { turn: { id: 'next' } })
    emit('error', { turnId: 'next', willRetry: true, error: { message: 'Interrupted again' } })
    emit('item/started', { turnId: 'next', item: command })
    expect(controller.state.retry).toBeUndefined()
  })
  it.each(['completed', 'interrupted'])('clears retry when the turn is %s and ignores late retry events', status => {
    const { controller, emit } = startRetryingTurn('active')
    emit('turn/completed', { turn: { id: 'active', status } })
    emit('error', { turnId: 'active', willRetry: true, error: { message: 'Late retry' } })
    expect(controller.state.retry).toBeUndefined()
    expect(controller.state.error).toBeUndefined()
    expect(controller.state.items.some(item => item.type === 'turnError')).toBe(false)
  })
  it('keeps one final error in its own turn and does not contaminate the next turn', () => {
    const { controller, emit } = startRetryingTurn('failed')
    emit('error', { turnId: 'failed', willRetry: false, error: { message: 'Connection failed' } })
    emit('turn/completed', { turn: { id: 'failed', status: 'failed', error: { message: 'Retry limit reached' } } })
    expect(controller.state.retry).toBeUndefined()
    expect(controller.state.error).toBeUndefined()
    expect(controller.state.items).toEqual([expect.objectContaining({ type: 'turnError', turnId: 'failed', text: 'Retry limit reached' })])
    emit('turn/started', { turn: { id: 'next' } })
    emit('error', { turnId: 'failed', willRetry: true, error: { message: 'Late retry' } })
    expect(controller.state.retry).toBeUndefined()
    expect(controller.state.items).toHaveLength(1)
    expect(controller.state.turnId).toBe('next')
  })
  it.each([undefined, 'Retry exhausted'])('preserves a failed completion after late output (error: %s)', error => {
    const { controller, emit } = startRetryingTurn('failed', 'Rate limit exceeded')
    emit('turn/completed', { turn: { id: 'failed', status: 'failed', ...(error && { error: { message: error } }) } })
    const expected = { type: 'turnError', text: error ?? 'Rate limit exceeded' }
    expect(controller.state.items[0]).toMatchObject(expected)
    expect(controller.state.retry).toBeUndefined()
    emit('item/agentMessage/delta', { turnId: 'failed', itemId: 'answer', delta: 'Late output' })
    expect(controller.state.items[0]).toMatchObject(expected)
  })
  it('ignores late errors and completions from a retrying turn after a new turn starts', () => {
    const { controller, emit } = startRetryingTurn('old')
    emit('turn/started', { turn: { id: 'next' } })
    emit('error', { turnId: 'old', willRetry: true, error: { message: 'Late failure' } })
    emit('turn/completed', { turn: { id: 'old', status: 'failed', error: { message: 'Late completion' } } })
    expect(controller.state.retry).toBeUndefined()
    expect(controller.state.error).toBeUndefined()
    expect(controller.state.turnId).toBe('next')
  })
  it.each([true, false])('clears retry on thread switch (host disconnected: %s)', disconnected => {
    const { controller, wire } = startRetryingTurn('active')
    if (disconnected) {
      wire.fail('Local bridge closed')
      expect(controller.state).toMatchObject({ connection: 'disconnected', error: 'Local bridge closed' })
      expect(controller.state.retry).toBeUndefined()
    }
    wire.attach({ id: 'next', turns: [{ id: 'past', status: 'failed', items: [], error: { message: 'Past failure' } }] })
    expect(controller.state.retry).toBeUndefined()
    expect(controller.state.error).toBeUndefined()
    expect(controller.state.items[0]).toMatchObject({ type: 'turnError', turnId: 'past', text: 'Past failure' })
  })
  const delta = { turnId: 't', itemId: 'm', delta: 'resumed' }
  const message = { turnId: 't', item: { id: 'm', type: 'agentMessage', text: 'resumed' } }
  it.each([
    ['item/agentMessage/delta', delta],
    ['item/reasoning/textDelta', delta],
    ['item/reasoning/summaryTextDelta', delta],
    ['item/started', message],
    ['item/completed', message],
    ['turn/completed', { turn: { id: 't', status: 'completed' } }],
  ] as const)('clears a retry warning when the same turn recovers through %s', (method, params) => {
    const { controller, emit } = startRetryingTurn('t')
    emit(method, params)
    expect(controller.state.retry).toBeUndefined()
    expect(controller.state.error).toBeUndefined()
  })

  it.each([
    { completion: { status: 'completed' }, expected: 'Retry exhausted' },
    { completion: { status: 'failed', error: { message: 'Turn failed' } }, expected: 'Turn failed' },
  ])('preserves the terminal failure until a more specific failure arrives ($completion.status)', ({ completion, expected }) => {
    const { controller, emit } = startRetryingTurn('t')
    emit('error', { turnId: 't', willRetry: false, error: { message: 'Retry exhausted' } })
    emit('item/agentMessage/delta', { turnId: 't', itemId: 'm', delta: 'late' })
    expect(controller.state.items.find(item => item.type === 'turnError')?.text).toBe('Retry exhausted')
    emit('turn/completed', { turn: { id: 't', ...completion } })
    expect(controller.state.items.find(item => item.type === 'turnError')?.text).toBe(expected)
  })
})

describe('Codex conversation ownership and event projection', () => {
  it('relays native client callbacks in chat while keeping human requests pending', async () => {
    const { server, endpoint, downstream } = await openTransport()
    const desktop = new DesktopCodexConversation('desktop', () => {})
    onTestFinished(() => desktop.dispose())
    const wire = desktop as any
    wire.attach({ id: 'main', turns: [] })
    await desktop.command({ type: 'mode', mode: 'conversation' })
    wire.endpoint = endpoint
    const connected = once(server, 'connection')
    wire.connect(downstream)
    const [socket] = await connected as [WebSocket]

    for (const request of [
      { id: 1, method: 'attestation/generate', params: {} },
      { id: 2, method: 'account/chatgptAuthTokens/refresh', params: { reason: 'unauthorized' } },
    ]) {
      socket.send(JSON.stringify(request))
      await vi.waitFor(() => expect(downstream.send).toHaveBeenCalledWith(JSON.stringify(request)))
      expect(desktop.snapshot().needsTerminal, request.method).toBe(false)
      const reply = request.id === 1
        ? { id: request.id, error: { code: -32601, message: 'Unavailable in fixture client' } }
        : { id: request.id, result: { accessToken: 'fixture-only', chatgptAccountId: 'fixture-account' } }
      const received = once(socket, 'message')
      downstream.emit('message', Buffer.from(JSON.stringify(reply)))
      expect(JSON.parse((await received)[0].toString())).toEqual(reply)
    }

    const prompt = { id: 4, method: 'mcpServer/elicitation/request', params: {
      threadId: 'main', turnId: 't', serverName: 'fixture', mode: 'form', message: 'Choose a project',
      requestedSchema: { type: 'object', properties: { project: { type: 'string' } }, required: ['project'] },
    } }
    socket.send(JSON.stringify(prompt))
    await vi.waitFor(() => expect(desktop.snapshot().needsTerminal).toBe(true))
    socket.send(JSON.stringify({ method: 'serverRequest/resolved', params: { requestId: 2 } }))
    const approval = { id: 5, method: 'item/fileChange/requestApproval', params: { threadId: 'main', turnId: 't', itemId: 'edit' } }
    socket.send(JSON.stringify(approval))
    await vi.waitFor(() => expect(desktop.snapshot().approvals).toHaveLength(1))
    expect(desktop.snapshot().needsTerminal).toBe(true)
    expect(wire.acceptsNativeCommand({ id: approval.id, result: { decision: 'decline' } })).toBe(false)
    socket.send(JSON.stringify({ method: 'serverRequest/resolved', params: { requestId: prompt.id } }))
    await vi.waitFor(() => expect(desktop.snapshot().needsTerminal).toBe(false))
    expect(desktop.snapshot().approvals[0].id).toBe(approval.id)
    socket.send(JSON.stringify({ id: 8, method: 'fixture/unrecognizedRequest', params: {} }))
    await vi.waitFor(() => expect(desktop.snapshot().needsTerminal).toBe(true))
  })

  it('selects identity only from owned native start/resume responses, ignoring other thread notifications', async () => {
    const { server, endpoint, downstream } = await openTransport()
    const bind = vi.fn()
    const { wire } = codexFixture(null, bind)
    server.on('connection', socket => socket.on('message', bytes => {
      const request = JSON.parse(bytes.toString())
      if (request.method === 'thread/start' || request.method === 'thread/resume') {
        socket.send(JSON.stringify({ method: 'thread/started', params: { thread: { id: 'background' } } }))
        socket.send(JSON.stringify({ id: request.id, result: { thread: { id: request.method === 'thread/start' ? 'created' : 'resumed', turns: [] } } }))
      } else socket.send(JSON.stringify({ id: request.id, result: {} }))
    }))
    wire.endpoint = endpoint
    wire.connect(downstream)
    downstream.emit('message', Buffer.from(JSON.stringify({ id: 1, method: 'thread/start', params: { cwd: 'C:/repo' } })))
    await vi.waitFor(() => expect(bind).toHaveBeenLastCalledWith('created', undefined))
    downstream.emit('message', Buffer.from(JSON.stringify({ id: 2, method: 'thread/resume', params: { threadId: 'resumed' } })))
    await vi.waitFor(() => expect(bind).toHaveBeenLastCalledWith('resumed', undefined))
    expect(bind).toHaveBeenCalledTimes(2)
  })
  it('starts new sessions at standard speed while preserving resumes and explicit toggles', async () => {
    const { server, endpoint, downstream } = await openTransport()
    const { wire } = codexFixture()
    const received: any[] = []
    server.on('connection', socket => socket.on('message', data => received.push(JSON.parse(data.toString()))))
    wire.endpoint = endpoint
    wire.connect(downstream)
    const messages = [
      { id: 1, method: 'thread/start', params: { serviceTier: 'fast', cwd: 'C:/repo' } },
      { id: 2, method: 'thread/resume', params: { threadId: 'saved', serviceTier: 'fast' } },
      { id: 3, method: 'thread/settings/update', params: { threadId: 'main', serviceTier: 'fast' } },
    ]
    for (const message of messages) downstream.emit('message', Buffer.from(JSON.stringify(message)))
    await vi.waitFor(() => expect(received).toHaveLength(3))
    expect(received[0].params).toEqual({ serviceTier: 'default', cwd: 'C:/repo' })
    expect(received.slice(1)).toEqual(messages.slice(1))
  })
  it('chooses native speeds without changing model or effort and only projects confirmed settings', async () => {
    const { controller, wire, emit } = codexFixture()
    const { controlEpoch } = await controller.command({ type: 'mode', mode: 'conversation' })
    const call = vi.spyOn(wire, 'call').mockImplementation(async (method: string) => {
      if (method === 'model/list') return { data: [{ model: 'probe', serviceTiers: [{ id: 'priority' }, { id: 'ultrafast' }], supportedReasoningEfforts: [] }] }
      return { data: [{ name: 'fast_mode', enabled: true }, { name: 'ultrafast_mode', enabled: true }] }
    })
    await controller.command({ type: 'models', controlEpoch })
    expect(controller.state.models[0].speedTiers).toEqual(['priority', 'ultrafast'])
    await expect(controller.command({ type: 'speed', serviceTier: 'ultrafast', controlEpoch })).rejects.toThrow('unavailable')
    emit('thread/settings/updated', { threadSettings: { model: 'probe', effort: 'high', serviceTier: null } })
    call.mockImplementation(async () => {
      expect(controller.state.settingsUpdating).toBe(true)
      expect(controller.state.serviceTier).toBeNull()
      emit('thread/settings/updated', { threadSettings: { serviceTier: 'ultrafast' } })
      return {}
    })
    await controller.command({ type: 'speed', serviceTier: 'ultrafast', controlEpoch })
    expect(call).toHaveBeenLastCalledWith('thread/settings/update', { threadId: 'main', serviceTier: 'ultrafast' })
    expect(controller.state).toMatchObject({ model: 'probe', effort: 'high', serviceTier: 'ultrafast', settingsUpdating: false })
    call.mockRejectedValue(new Error('Unavailable for account'))
    await expect(controller.command({ type: 'speed', serviceTier: null, controlEpoch })).rejects.toThrow('Unavailable')
    expect(controller.state.serviceTier).toBe('ultrafast')
    call.mockResolvedValue({})
    await controller.command({ type: 'speed', serviceTier: null, controlEpoch })
    expect(call).toHaveBeenLastCalledWith('thread/settings/update', { threadId: 'main', serviceTier: 'default' })
    expect(controller.state.serviceTier).toBe('ultrafast')
    emit('thread/settings/updated', { threadId: 'child', threadSettings: { serviceTier: null } })
    expect(controller.state.serviceTier).toBe('ultrafast')
    emit('thread/settings/updated', { threadSettings: { serviceTier: null, model: 'unsupported' } })
    await expect(controller.command({ type: 'speed', serviceTier: 'ultrafast', controlEpoch })).rejects.toThrow('not available')
    wire.attach({ id: 'next', turns: [] })
    expect(controller.state.serviceTier).toBeUndefined()
  })
  it('filters speeds by effective features and discards a catalog superseded by an account update', async () => {
    const { controller, wire, emit } = codexFixture()
    wire.attach({ id: 'main', modelProvider: 'example', turns: [] }, { model: 'probe', serviceTier: 'default' })
    const { controlEpoch } = await controller.command({ type: 'mode', mode: 'conversation' })
    const models = { data: [
      { model: 'probe', serviceTiers: [{ id: 'priority' }, { id: 'ultrafast' }] },
      { model: 'old', additionalSpeedTiers: ['fast'] },
      { model: 'standard', serviceTiers: [], additionalSpeedTiers: ['ultrafast'] },
    ] }
    let finishOldFeatures!: (value: object) => void
    const oldFeatures = new Promise<object>(resolve => { finishOldFeatures = resolve })
    const call = vi.spyOn(wire, 'call').mockImplementation(async (method: string) => method === 'model/list' ? models : oldFeatures)
    const oldCatalog = controller.command({ type: 'models', controlEpoch })
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('experimentalFeature/list', { threadId: 'main', limit: 500 }))
    call.mockImplementation(async (method: string) => method === 'model/list' ? models : {
      data: [{ name: 'fast_mode', enabled: true }, { name: 'ultrafast_mode', enabled: false }],
    })
    emit('account/updated', { threadId: undefined })
    await vi.waitFor(() => expect(controller.state.models[0]?.speedTiers).toEqual(['priority']))
    expect(call).toHaveBeenCalledWith('model/list', { limit: 100, modelProvider: 'example' })
    finishOldFeatures({ data: [{ name: 'fast_mode', enabled: false }, { name: 'ultrafast_mode', enabled: true }] })
    await oldCatalog
    expect(controller.state.models.map(model => model.speedTiers)).toEqual([['priority'], ['fast'], []])
    await expect(controller.command({ type: 'speed', serviceTier: 'ultrafast', controlEpoch })).rejects.toThrow('not available')
    expect(call).not.toHaveBeenCalledWith('thread/settings/update', expect.anything())
  })

  it('steers the active turn once, pins its identity and never retries a failed steer as a new turn', async () => {
    const { controller, wire, emit } = codexFixture()
    const { controlEpoch } = await controller.command({ type: 'mode', mode: 'conversation' })
    emit('turn/started', { turn: { id: 'active' } })
    const call = vi.spyOn(wire, 'call').mockResolvedValue({ turnId: 'active' })
    const command = { type: 'send' as const, text: 'Change direction', commandId: 'live', controlEpoch }
    await controller.command(command); await controller.command(command)
    expect(call).toHaveBeenCalledExactlyOnceWith('turn/steer', { threadId: 'main', expectedTurnId: 'active', input: [{ type: 'text', text: 'Change direction', text_elements: [] }] })
    call.mockRejectedValue(new Error('Turn already completed'))
    await expect(controller.command({ ...command, commandId: 'race' })).rejects.toThrow('Turn already completed')
    expect(call.mock.calls.every(([method]) => method === 'turn/steer')).toBe(true)
  })
  it('preserves explicit assistant phase across completion events', () => {
    const { controller, emit } = codexFixture()
    emit('item/started', { turnId: 'turn', item: { id: 'message', type: 'agentMessage', phase: 'commentary', text: 'Checking' } })
    emit('item/completed', { turnId: 'turn', item: { id: 'message', type: 'agentMessage', text: 'Checked' } })
    expect(controller.state.items[0]).toMatchObject({ phase: 'commentary', text: 'Checked', status: 'completed' })
  })
  it('runs /new through the native client with a single-use start gate and waits for confirmed selection', async () => {
    const { controller, wire } = codexFixture()
    const input = vi.fn()
    controller.setNativeInput(input)
    const { controlEpoch } = await controller.command({ type: 'mode', mode: 'conversation' })
    const pending = controller.command({ type: 'new', controlEpoch })
    expect(controller.state.submitting).toBe(true)
    expect(input).toHaveBeenCalledWith('\x15\x0b/new')
    expect(controller.acceptsTerminalInput('accidental\r')).toBe(false)
    expect(wire.acceptsNativeCommand({ method: 'thread/start', params: {} })).toBe(true)
    expect(wire.acceptsNativeCommand({ method: 'thread/start', params: {} })).toBe(false)
    await expect(controller.command({ type: 'new', controlEpoch })).rejects.toThrow('idle')
    await vi.waitFor(() => expect(input).toHaveBeenCalledWith('\r'))
    expect(controller.state.threadId).toBe('main')
    wire.attach({ id: 'new-thread', turns: [] }); wire.newThread.resolve()
    await pending
    expect(controller.snapshot()).toMatchObject({ threadId: 'new-thread', items: [], submitting: false, mode: 'conversation' })
    await expect(controller.command({ type: 'new', controlEpoch })).rejects.toThrow('control changed')
  })
  it('forwards a large native plugin catalog intact and keeps the conversation connected', async () => {
    const { server, endpoint, downstream } = await openTransport()
    const { controller, wire } = codexFixture()
    wire.endpoint = endpoint
    // Real startup catalogs exceed 25 MiB; these are transport data, not conversation items.
    const catalog = JSON.stringify({ id: 'native-plugin-list', result: { marketplaces: [{
      name: 'large-marketplace', plugins: Array.from({ length: 10_689 }, (_, id) => ({ id: String(id), description: 'x'.repeat(2500) })),
    }] } })
    expect(Buffer.byteLength(catalog)).toBeGreaterThan(25 * 1024 * 1024)
    server.on('connection', socket => {
      socket.send(catalog)
      socket.send(JSON.stringify({ method: 'turn/started', params: { threadId: 'main', turn: { id: 'after-catalog' } } }))
    })
    wire.connect(downstream)
    await vi.waitFor(() => expect(controller.state.turnId).toBe('after-catalog'), { timeout: 5000 })
    expect(downstream.send.mock.calls[0]?.[0] === catalog).toBe(true)
    expect(downstream.close).not.toHaveBeenCalled()
    expect(controller.state.connection).toBe('ready')
    expect(controller.state.items).toEqual([])
    expect(controller.state.error).toBeUndefined()
  })
  it('preserves the transport error when the socket subsequently closes', async () => {
    const { endpoint, downstream } = await openTransport()
    const { controller, wire } = codexFixture()
    wire.endpoint = endpoint
    wire.connect(downstream)
    await vi.waitFor(() => expect(wire.socket.readyState).toBe(WebSocket.OPEN))
    wire.socket.emit('error', new Error('Specific transport failure'))
    wire.socket.close()
    await vi.waitFor(() => expect(downstream.close).toHaveBeenCalled())
    expect(controller.state).toMatchObject({ connection: 'disconnected', error: 'Specific transport failure' })
  })
  it('bypasses loopback on both native processes while preserving user proxies and exclusions', () => {
    const source = { HTTP_PROXY: 'http://proxy.invalid:8080', HTTPS_PROXY: 'http://proxy.invalid:8080', ALL_PROXY: 'socks5://proxy.invalid:1080', NO_PROXY: 'internal.example, 127.0.0.1', no_proxy: 'another.internal,localhost', OTHER: 'keep' }
    const env = codexLoopbackEnv(source)
    expect(env).toMatchObject({ HTTP_PROXY: source.HTTP_PROXY, HTTPS_PROXY: source.HTTPS_PROXY, ALL_PROXY: source.ALL_PROXY, OTHER: 'keep' })
    expect(env.NO_PROXY).toBe('internal.example,127.0.0.1,another.internal,localhost,::1')
    expect(env.no_proxy).toBe(env.NO_PROXY)
    expect(source.NO_PROXY).toBe('internal.example, 127.0.0.1')
    expect(codexLoopbackEnv({}).NO_PROXY).toBe('127.0.0.1,localhost,::1')
  })
  it('projects native plans with immutable revisions, ignores foreign/invalid events and never completes unfinished steps', async () => {
    const { controller, emit, wire } = codexFixture()
    emit('turn/started', { turn: { id: 't1' } })
    const first = [{ step: 'Read', status: 'completed' }, { step: 'Build', status: 'inProgress' }]
    emit('turn/plan/updated', { turnId: 't1', plan: first })
    emit('turn/plan/updated', { turnId: 't1', plan: first })
    emit('turn/plan/updated', { threadId: 'child', turnId: 't1', plan: [] })
    emit('turn/plan/updated', { turnId: 't1', plan: [{ step: 'Bad', status: 'invented' }] })
    expect(controller.snapshot().plans).toHaveLength(1)
    emit('turn/plan/updated', { turnId: 't1', explanation: 'New scope', plan: [{ step: 'Test', status: 'pending' }] })
    expect(controller.snapshot().plans?.map(plan => plan.version)).toEqual([1, 2])
    expect(controller.snapshot().plans?.[0].steps).toEqual(first)
    emit('turn/completed', { turn: { id: 't1', status: 'completed' } })
    expect(controller.snapshot().plans?.at(-1)).toMatchObject({ outcome: 'completed', steps: [{ status: 'pending' }] })
    emit('turn/plan/updated', { turnId: 't1', plan: [] })
    expect(controller.snapshot().plans).toHaveLength(2)
    emit('turn/started', { turn: { id: 't2' } })
    emit('turn/plan/updated', { turnId: 't2', plan: [{ step: 'Next', status: 'inProgress' }] })
    emit('turn/completed', { turn: { id: 't2', status: 'interrupted' } })
    expect(controller.snapshot().plans?.at(-1)).toMatchObject({ outcome: 'interrupted', steps: [{ status: 'inProgress' }] })
    wire.fail('Disconnected')
    expect(controller.snapshot().plans).toHaveLength(3)
    wire.attach({ id: 'other', turns: [] })
    expect(controller.snapshot().plans).toEqual([])
  })
  it('loads paged model capabilities, updates only from authoritative settings, and retains selection on failure', async () => {
    const { controller, wire, emit } = codexFixture()
    wire.attach({ id: 'main', turns: [] }, { model: 'custom', reasoningEffort: 'medium' })
    const call = vi.spyOn(wire, 'call').mockResolvedValueOnce({ data: [{ model: 'fast', displayName: 'Fast', defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'high' }] }], nextCursor: 'next' })
      .mockResolvedValueOnce({ data: [{ model: 'deep', hidden: false, defaultReasoningEffort: 'high', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }, { model: 'hidden', hidden: true }], nextCursor: null })
    const { controlEpoch } = await controller.command({ type: 'mode', mode: 'conversation' })
    await controller.command({ type: 'models', controlEpoch })
    expect(controller.snapshot().models.map(model => model.model)).toEqual(['fast', 'deep'])
    expect(call).toHaveBeenNthCalledWith(2, 'model/list', { limit: 100, cursor: 'next' })
    await expect(controller.command({ type: 'settings', model: 'deep', effort: 'low', controlEpoch })).rejects.toThrow('Unsupported')
    await expect(controller.command({ type: 'settings', model: 'invented', effort: null, controlEpoch })).rejects.toThrow('catalog')
    call.mockImplementationOnce(async () => {
      expect(controller.snapshot().model).toBe('custom')
      expect(controller.snapshot().settingsUpdating).toBe(true)
      await expect(controller.command({ type: 'send', text: 'race', commandId: 'r', controlEpoch })).rejects.toThrow('busy')
      emit('thread/settings/updated', { threadSettings: { model: 'deep', effort: 'high' } })
      return {}
    })
    await controller.command({ type: 'settings', model: 'deep', effort: 'high', controlEpoch })
    expect(call).toHaveBeenLastCalledWith('thread/settings/update', { threadId: 'main', model: 'deep', effort: 'high' })
    expect(controller.snapshot()).toMatchObject({ model: 'deep', effort: 'high', settingsUpdating: false })
    call.mockRejectedValueOnce(new Error('Rejected'))
    await expect(controller.command({ type: 'settings', model: 'fast', effort: 'medium', controlEpoch })).rejects.toThrow('Rejected')
    expect(controller.snapshot()).toMatchObject({ model: 'deep', effort: 'high', settingsUpdating: false })
    emit('thread/settings/updated', { threadId: 'child', threadSettings: { model: 'wrong', effort: 'low' } })
    expect(controller.snapshot().model).toBe('deep')
    await controller.command({ type: 'mode', mode: 'terminal' })
    await expect(controller.command({ type: 'settings', model: 'fast', effort: 'medium', controlEpoch })).rejects.toThrow('Display control')
    emit('thread/settings/updated', { threadSettings: { model: 'fast', effort: null } })
    expect(controller.snapshot()).toMatchObject({ model: 'fast', effort: null })
  })

  it('keeps a catalog error recoverable without disconnecting or losing the current model', async () => {
    const { controller, wire } = codexFixture()
    const call = vi.spyOn(wire, 'call').mockRejectedValueOnce(new Error('Catalog unavailable'))
    const { controlEpoch } = await controller.command({ type: 'mode', mode: 'conversation' })
    await controller.command({ type: 'models', controlEpoch })
    expect(controller.snapshot()).toMatchObject({ connection: 'ready', modelsLoading: false, modelsError: expect.stringContaining('Catalog unavailable') })
    call.mockResolvedValueOnce({ data: [], nextCursor: null })
    await controller.command({ type: 'models', controlEpoch })
    expect(controller.snapshot().modelsError).toBeUndefined()
  })

  it('never sends slash commands as prompts, but preserves absolute paths and ordinary text', async () => {
    const { controller, wire } = codexFixture()
    const call = vi.spyOn(wire, 'call').mockResolvedValue({})
    const { controlEpoch } = await controller.command({ type: 'mode', mode: 'conversation' })
    for (const text of ['/', '/model', '/model fast', '/effort high', '/unknown']) {
      await expect(controller.command({ type: 'send', text, commandId: text, controlEpoch })).rejects.toThrow('command menu')
    }
    expect(call).not.toHaveBeenCalled()
    expect(parseConversationSlashCommand('/model fast')).toEqual({ name: 'model', query: 'fast' })
    expect(parseConversationSlashCommand('/tmp/report.md')).toBeNull()
    await controller.command({ type: 'send', text: '/tmp/report.md', commandId: 'path', controlEpoch })
    expect(call).toHaveBeenCalledTimes(1)
  })
  it('does not block native initialization when conversation view is selected before the thread exists', async () => {
    const { controller, wire } = codexFixture(null)
    await controller.command({ type: 'mode', mode: 'conversation' })
    expect(wire.acceptsNativeCommand({ method: 'thread/start', params: {} })).toBe(true)
    expect(controller.acceptsTerminalInput('1\r')).toBe(false)
    expect(controller.acceptsTerminalInput('\x1b[1;1R')).toBe(true)
    wire.attach({ id: 'authorized', turns: [] })
    expect(controller.acceptsTerminalInput('1\r')).toBe(false)
  })
  it('ignores title/subagent announcements and unrelated deltas; uses turn/item identity', () => {
    const { controller, emit } = codexFixture()
    emit('thread/started', { thread: { id: 'title', ephemeral: true, threadSource: 'thread_title' } })
    emit('thread/started', { thread: { id: 'child', ephemeral: false } })
    emit('item/agentMessage/delta', { threadId: 'child', turnId: 't', itemId: 'm', delta: 'unrelated' })
    emit('item/agentMessage/delta', { turnId: 't1', itemId: 'm', delta: 'first' })
    emit('item/completed', { turnId: 't1', item: { id: 'm', type: 'agentMessage', text: 'first complete' } })
    emit('item/agentMessage/delta', { turnId: 't2', itemId: 'm', delta: 'second' })
    expect(controller.snapshot().threadId).toBe('main')
    expect(controller.snapshot().items.map(item => item.text)).toEqual(['first complete', 'second'])
    const copy = controller.snapshot(); copy.items[0].text = 'mutation'
    expect(controller.snapshot().items[0].text).toBe('first complete')
  })

  it('accepts once, rejects stale control epochs, and does not retry unknown delivery', async () => {
    const { controller, wire } = codexFixture()
    const call = vi.spyOn(wire, 'call').mockRejectedValue(new Error('Delivery unknown'))
    const first = await controller.command({ type: 'mode', mode: 'conversation' })
    const send = { type: 'send' as const, text: 'one', commandId: 'stable', controlEpoch: first.controlEpoch }
    await expect(controller.command(send)).rejects.toThrow('Delivery unknown')
    await expect(controller.command(send)).rejects.toThrow('Delivery unknown')
    expect(call).toHaveBeenCalledTimes(1)
    await controller.command({ type: 'mode', mode: 'terminal' })
    await controller.command({ type: 'mode', mode: 'conversation' })
    await expect(controller.command({ ...send, commandId: 'late' })).rejects.toThrow('Display control changed')
    expect(controller.acceptsTerminalInput('hidden Enter\r')).toBe(false)
    expect(controller.acceptsTerminalInput('\x1b[1;1R')).toBe(true)
    expect(wire.acceptsNativeCommand({ method: 'turn/start', params: { threadId: 'main' } })).toBe(false)
    expect(wire.acceptsNativeCommand({ method: 'turn/start', params: { threadId: 'title' } })).toBe(true)
    expect(wire.acceptsNativeCommand({ method: 'thread/start', params: { ephemeral: true } })).toBe(true)
  })

  it('tracks approval resolution from either view and prevents a second response', async () => {
    const { controller, wire, emit } = codexFixture()
    const send = vi.spyOn(wire, 'send').mockImplementation(() => {})
    const state = await controller.command({ type: 'mode', mode: 'conversation' })
    emit('item/fileChange/requestApproval', { turnId: 't', itemId: 'patch' }, 17)
    emit('item/fileChange/requestApproval', { turnId: 't', itemId: 'patch' }, 17)
    expect(controller.snapshot().approvals).toHaveLength(1)
    expect(wire.acceptsNativeCommand({ id: 17, result: { decision: 'accept' } })).toBe(false)
    const approval = { type: 'approve' as const, requestId: 17, decision: 'accept' as const, controlEpoch: state.controlEpoch }
    await controller.command(approval)
    await expect(controller.command(approval)).rejects.toThrow('no longer pending')
    expect(send).toHaveBeenCalledWith({ id: 17, result: { decision: 'accept' } })
    emit('item/commandExecution/requestApproval', { turnId: 't', itemId: 'cmd', command: 'test' }, 18)
    emit('serverRequest/resolved', { requestId: 18 })
    expect(controller.snapshot().approvals).toHaveLength(0)
    emit('item/tool/requestUserInput', { turnId: 't', itemId: 'question' }, 19)
    expect(controller.snapshot().needsTerminal).toBe(true)
    emit('serverRequest/resolved', { requestId: 19 })
    expect(controller.snapshot().needsTerminal).toBe(false)
  })

  it('bounds displayed text and history while preserving authoritative file paths and diffs', () => {
    const { controller, emit } = codexFixture()
    emit('item/completed', { turnId: 't', item: { id: 'f', type: 'fileChange', changes: [{ path: 'C:/repo/a.html', diff: '+hello' }], status: 'completed' } })
    expect(controller.snapshot().items[0].files).toEqual([{ path: 'C:/repo/a.html', diff: '+hello' }])
    emit('item/agentMessage/delta', { turnId: 't', itemId: 'long', delta: 'a'.repeat(40000) })
    expect(controller.snapshot().items[1]).toMatchObject({ text: 'a'.repeat(32000), truncated: true })
    for (let i = 0; i < 501; i++) emit('item/completed', { turnId: 't', item: { id: `item${i}`, type: 'agentMessage', text: 'ok' } })
    expect(controller.snapshot().items).toHaveLength(500)
    expect(controller.snapshot().truncated).toBe(true)
  })
  it('sends image references through native localImage input and rejects stale delivery intents', async () => {
    const { controller, wire } = codexFixture()
    const state = await controller.command({ type: 'mode', mode: 'conversation' })
    const call = vi.spyOn(wire, 'call').mockResolvedValue({ turn: { id: 'image-turn' } })
    await controller.command({ type: 'send', text: 'Inspect screenshot', commandId: 'image', controlEpoch: state.controlEpoch, delivery: 'queue', imagePaths: ['C:/attachments/screen.png'] })
    expect(call).toHaveBeenCalledWith('turn/start', { threadId: 'main', input: [{ type: 'text', text: 'Inspect screenshot', text_elements: [] }, { type: 'localImage', path: 'C:/attachments/screen.png' }] })
    await expect(controller.command({ type: 'send', text: 'Next task', commandId: 'queue', controlEpoch: state.controlEpoch, delivery: 'queue' })).rejects.toThrow('new turn')
    await expect(controller.command({ type: 'send', text: 'Correction', commandId: 'steer', controlEpoch: state.controlEpoch, delivery: 'steer', expectedTurnId: 'old-turn' })).rejects.toThrow('target turn')
    expect(call).toHaveBeenCalledTimes(1)
  })

})
