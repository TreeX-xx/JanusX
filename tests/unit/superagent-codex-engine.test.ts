// weave:agent-superagent-engines
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { runChatTurn, type ChatTurnPorts } from '@janus-agent/janus-agent'
import {
  CodexEngine,
  codexEndpoint,
  codexModels,
  createCodexCatalog,
  resetCodexConnections,
  verifySubscription,
  type CodexConnection,
} from '../../src/main/janus/superagent/codex-engine'
import { attachConversationRecall } from '../../src/main/janus/superagent/conversation-recall'
import { CODEX_DEFAULT, CODEX_ENGINE, codexDefaultEffort } from '../../src/shared/superagent-engine'
import { normalizeJanusChatSnapshot } from '../../src/shared/ipc/janus-chat'

type Rpc = Record<string, any>
const scope = { threadId: 'thread', turnId: 'turn' }
const tool = (name: string, args: unknown, id = 1) => ({
  id,
  method: 'item/tool/call',
  params: { ...scope, tool: name, arguments: args, callId: 'call' + id },
})
const compact = (phase: 'started' | 'completed') => ({
  method: 'item/' + phase,
  params: { ...scope, item: { type: 'contextCompaction', id: 'c' } },
})
const done = [
  { method: 'item/agentMessage/delta', params: { ...scope, itemId: 'i', delta: 'Done' } },
  { method: 'item/completed', params: { ...scope, item: { type: 'agentMessage', id: 'i', text: 'Done' } } },
  { method: 'turn/completed', params: { ...scope, turn: { id: 'turn', status: 'completed' } } },
]
function connection(first: Rpc[], onResult: (message: Rpc) => Rpc[] = () => done, confirm: Rpc = {}) {
  const stop = vi.fn(async () => {})
  const rpc = vi.fn((method: string, params: Rpc) => {
    if (method === 'thread/start')
      return {
        isolatedDynamicTools: true,
        thread: { ephemeral: true, id: 'thread' },
        modelProvider: 'openai',
        model: params.model,
        ...confirm,
      }
    if (method === 'turn/start') return { turn: { id: 'turn' } }
    if (method === 'model/list')
      return { data: [{ model: 'm1' }, { model: 'hidden', hidden: true }, { model: 'bad id' }] }
    return {}
  })
  const send = vi.fn(onResult)
  const open: CodexConnection = async (receive) => ({
    stop,
    send(message) {
      send(message).forEach(receive)
    },
    async call(method, params) {
      if (method === 'turn/start') (send.mock.calls.length ? done : first).forEach(receive)
      return rpc(method, params)
    },
  })
  return { open, stop, send, rpc, engine: new CodexEngine(CODEX_DEFAULT, open) }
}
const user = (content: string) => ({ role: 'user' as const, content })
const input = { messages: [{ role: 'system', content: 'Only read' }, user('history'), user('now')] }
const tools = { lookup: { description: 'Look up', parameters: z.object({ q: z.string() }) } }
const ask = tool('lookup', { q: 'needle' })
const reply = {
  role: 'tool',
  content: [{ type: 'tool-result', toolCallId: 'call1', toolName: 'lookup', result: 'original' }],
}
async function read(engine: CodexEngine, options: Rpc = input) {
  const stream = await engine.stream(options)
  let result = ''
  for await (const text of stream.textStream) result += text
  return result
}

it('keeps the subscription choice on reload without changing the ordinary provider', async () => {
  const selected = { providerId: CODEX_ENGINE, modelId: CODEX_DEFAULT, reasoningEffort: 'persistent' }
  const snapshot = normalizeJanusChatSnapshot({
    version: 1,
    conversations: [
      {
        id: 'test',
        title: 't',
        createdAt: 1,
        updatedAt: 2,
        providerId: 'api',
        modelId: 'base',
        superAgentModel: selected,
        messages: [],
      },
    ],
  })
  expect(snapshot!.conversations[0]).toMatchObject({ providerId: 'api', modelId: 'base', superAgentModel: selected })
  const c = connection([])
  expect(await codexModels(c.open)).toEqual(['m1'])
  expect(c.stop).toHaveBeenCalledOnce()
  expect(() => new CodexEngine('../model')).toThrow(/Invalid/)
})

it('publishes ordered, per-model reasoning levels across pages without exposing arbitrary fields', async () => {
  const catalog = createCodexCatalog(async () => ({
    stop: async () => {}, send: vi.fn(),
    call: async (_method, p) => p.cursor
      ? { data: [{ model: 'b', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }] }] }
      : { nextCursor: 'next', data: [{ model: 'a', isDefault: true, defaultReasoningEffort: 'low', supportedReasoningEfforts:
          ['high', 'low', 'high', 'invalid', 'persistent', 'ultra', 'max'].map(reasoningEffort => ({ reasoningEffort, private: 1 })) }] },
  }))
  expect(await catalog()).toEqual({ state: 'ready', models: ['a', 'b'], defaultModel: 'a',
    defaultsByModel: { a: 'low' }, effortsByModel: { a: ['low', 'high', 'max', 'ultra', 'persistent'], b: ['medium'] } })
  expect(codexDefaultEffort(await catalog(), CODEX_DEFAULT)).toBe('low')
})

it.each(['high', 'max', 'ultra', 'persistent'] as const)('sends %s only on explicitly configured turns and never changes the CLI configuration', async effort => {
  const c = connection(done)
  await read(new CodexEngine('m1', c.open, effort))
  await read(c.engine)
  const starts = c.rpc.mock.calls.filter(([method]) => method === 'turn/start')
  expect(starts[0][1]).toMatchObject({ effort })
  expect(starts[1][1]).not.toHaveProperty('effort')
  expect(c.rpc.mock.calls.some(([method]) => method.startsWith('config/'))).toBe(false)
  expect(() => new CodexEngine('m1', c.open, 'wrong' as never)).toThrow(/effort/)
})

it('merges concurrent probes, refreshes explicitly and discards failed catalog results', async () => {
  const c = connection([])
  let fail = false
  const catalog = createCodexCatalog(async (...args) => {
    if (fail) throw Error('private CLI diagnostics')
    return c.open(...args)
  })
  const [a, b] = await Promise.all([catalog(), catalog()])
  expect(a).toEqual(b)
  expect(a).toMatchObject({ state: 'ready', models: ['m1'] })
  await catalog()
  expect(c.stop).toHaveBeenCalledOnce()
  fail = true
  expect(await catalog(true)).toEqual({ state: 'unavailable' })
  fail = false
  await catalog()
  expect(c.stop).toHaveBeenCalledTimes(2)
})

it('returns only safe account fields and distinguishes login from route problems', async () => {
  const config = {
    model_provider: 'openai',
    openai_base_url: 'https://chatgpt.com/backend-api/codex',
    model: 'gpt-test',
    model_reasoning_effort: 'high',
    extra: 'private',
  }
  const call = async () => ({ config, account: { type: 'chatgpt', planType: 'pro', email: 'private' } })
  expect(await verifySubscription({ call, stop: vi.fn(), send: vi.fn() })).toEqual({
    plan: 'pro',
    defaultModel: 'gpt-test',
    reasoningEffort: 'high',
  })
  const probe = (route: boolean) =>
    createCodexCatalog(async () => {
      const transport = {
        call: async () => ({ config: route ? config : {}, account: null }),
        send: vi.fn(),
        stop: vi.fn(),
      }
      await verifySubscription(transport)
      return transport
    })()
  expect(await probe(false)).toEqual({ state: 'route-unavailable' })
  expect(await probe(true)).toEqual({ state: 'login-required' })
})

it('checks effective config before account type and fails closed on API login, an intermediary or ignored isolation', async () => {
  const config = { model_provider: 'openai', openai_base_url: 'https://chatgpt.com/backend-api/codex' }
  const transport = (overrides = {}, type = 'chatgpt') => ({
    call: async () => ({ config: { ...config, ...overrides }, account: { type } }),
    send: vi.fn(),
    stop: vi.fn(),
  })
  await verifySubscription(transport())
  await expect(verifySubscription(transport({}, 'apiKey'))).rejects.toThrow(/Sign in/)
  await expect(verifySubscription(transport({ openai_base_url: 'http://localhost' }))).rejects.toThrow(/route/)
  for (const override of [
    { isolatedDynamicTools: false },
    { thread: { id: 't', ephemeral: false } },
    { modelProvider: 'other' },
  ]) {
    const c = connection([], undefined, override)
    await expect(read(c.engine)).rejects.toThrow(/isolated/)
    expect(c.rpc).toHaveBeenCalledTimes(1)
    expect(c.stop).toHaveBeenCalledOnce()
  }
})

it('runs search and original reads through the installed coordinator loop across native compaction', async () => {
  const c = connection([tool('context_search', { query: '纸鸢' })], (msg) => {
    const value = JSON.parse(msg.result.contentItems[0].text)
    if (msg.id === 1)
      return [compact('started'), compact('completed'), tool('context_read', { ref: value.hits[0].ref }, 2)]
    expect(value.text).toBe('纸鸢先在苏州试点')
    return done
  })
  const ports: ChatTurnPorts = {
    model: { resolve: async () => codexEndpoint(), getMaxTurns: () => 6 },
    sessions: { getSession: () => null },
    tools: { registry: { list: () => [] }, executeFunctionCall: vi.fn() },
    streamTextFn: c.engine.stream,
  }
  const current = user('最早的约定是什么？')
  const prompt = attachConversationRecall(ports, [user('纸鸢先在苏州试点'), current], 'test', () => 4000)
  try {
    const answer = await runChatTurn(
      {
        requestId: 'test',
        providerId: CODEX_ENGINE,
        agentMode: 'superagent',
        systemPromptPrefix: prompt,
        messages: [current],
      },
      ports,
    )
    expect(answer.text).toBe('Done')
    expect(c.send).toHaveBeenCalledTimes(2)
    expect(c.rpc.mock.calls.filter(([method]) => method === 'thread/start')).toHaveLength(1)
    const options = c.rpc.mock.calls[0][1]
    expect(options).toMatchObject({
      environments: [],
      approvalPolicy: 'never',
      sandbox: 'read-only',
      ephemeral: true,
      isolatedDynamicTools: true,
    })
    expect(options.dynamicTools.find((t: Rpc) => t.name === 'context_read').inputSchema.properties.ref.type).toBe(
      'string',
    )
    expect(JSON.stringify(c.rpc.mock.calls)).not.toContain('苏州')
  } finally {
    await c.engine.close()
  }
})

it.each(['blocked', 'invalid'])('Janus handles %s tool calls without running the action', async (mode) => {
  const c = connection([tool('lookup', mode === 'blocked' ? { q: 'q' } : { bad: 1 })])
  const execute = vi.fn(async () => ({ content: 'executed' }))
  const ports: ChatTurnPorts = {
    model: { resolve: async () => codexEndpoint(), getMaxTurns: () => 4 },
    sessions: { getSession: () => null },
    tools: { registry: { list: () => [] }, executeFunctionCall: vi.fn() },
    streamTextFn: c.engine.stream,
    localTools: [{ name: 'lookup', ...tools.lookup, coordinatorAccess: 'read', execute }],
  }
  try {
    await runChatTurn(
      {
        requestId: 'test',
        providerId: CODEX_ENGINE,
        agentMode: 'superagent',
        messages: [user('test')],
        toolGate: mode === 'blocked' ? async () => ({ block: true, reason: 'no approval' }) : undefined,
      },
      ports,
      {
        onEvent(event) {
          if (event.type === 'tool_execution_end') c.engine.toolFinished(event.callId, event.status)
        },
      },
    )
    expect(execute).not.toHaveBeenCalled()
    expect(c.send.mock.calls[0][0].result.success).toBe(false)
    expect(c.send).toHaveBeenCalledOnce()
    expect(c.send.mock.calls[0][0].result.contentItems[0].text).toMatch(/no approval|invalid|expected|required/i)
  } finally {
    await c.engine.close()
  }
})

it('rejects foreign, undeclared and duplicate requests and never resends an accepted output on compaction failure', async () => {
  for (const changes of [{ threadId: 'elsewhere' }, { turnId: 'elsewhere' }, { tool: 'shell' }, { namespace: 'mcp' }]) {
    const c = connection([{ ...ask, params: { ...ask.params, ...changes } }])
    await expect(read(c.engine, { ...input, tools })).rejects.toThrow(/Unexpected/)
    expect(c.send).not.toHaveBeenCalled()
  }
  for (const events of [
    [ask],
    [compact('started'), ...done],
    [{ method: 'error', params: { ...scope, error: { message: 'limit' } } }],
  ]) {
    const c = connection([ask], () => events)
    await read(c.engine, { ...input, tools })
    await expect(read(c.engine, { messages: [...input.messages, reply], tools })).rejects.toThrow(
      /repeated|compaction|limit/,
    )
    expect(c.send).toHaveBeenCalledOnce()
    expect(c.stop).toHaveBeenCalledOnce()
  }
})

it('rebuilds an isolated thread for changed tools with prior receipts, and stops a silent stream on abort', async () => {
  const c = connection([ask])
  await read(c.engine, { ...input, tools })
  const controller = new AbortController()
  const pending = read(c.engine, { messages: [...input.messages, reply], tools: {}, abortSignal: controller.signal })
  await expect(pending).rejects.toThrow(/Unexpected/)
  expect(c.send).not.toHaveBeenCalled()
  expect(c.stop).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(c.rpc.mock.calls)).toContain('original')
  const silent = connection([])
  const waiting = read(silent.engine, { ...input, abortSignal: controller.signal })
  await vi.waitFor(() => expect(silent.rpc).toHaveBeenCalledTimes(3))
  controller.abort()
  await expect(waiting).rejects.toThrow()
  expect(silent.stop).toHaveBeenCalled()
})

// Explicit opt-in only. Uses the signed-in CLI and synthetic data, never a real conversation.
it.runIf(process.env.JANUS_CODEX_SMOKE === '1').each(['explicit', 'natural'])(
  'retrieves the revised value through the signed-in Codex CLI (%s)',
  async (scenario) => {
    vi.doMock('electron', () => ({ app: { getPath: () => '/tmp/janus-codex-smoke' } }))
    const engine = new CodexEngine(CODEX_DEFAULT)
    const queries: string[] = []
    const inspected: string[] = []
    const ports: ChatTurnPorts = {
      model: { resolve: async () => codexEndpoint(), getMaxTurns: () => 6 },
      sessions: { getSession: () => null },
      tools: { registry: { list: () => [] }, executeFunctionCall: vi.fn() },
      streamTextFn: engine.stream,
      beforeToolBatch: (calls) => queries.push(...calls.map((c) => c.name)),
    }
    const current = user(
      scenario === 'explicit'
        ? '查找纸鸢的最终试点编号。先搜索纸鸢，再读取最后一次更正的原文。只回答编号。'
        : '好久前我们讨论过纸鸢的试点编号，最后定的是哪个？只回答编号。',
    )
    const history = Array.from({ length: 500 }, (_, i) => [
      user('第' + (i + 1) + '轮，核对本周的会议安排。'),
      { role: 'assistant', content: '已核对。' },
    ]).flat()
    history[12] = user('纸鸢的试点编号为 A331。')
    history[384] = user('更正，纸鸢的试点编号有改动。' + '请保留完整记录方便后续查证。'.repeat(22) + '最终改成 Q749。')
    history[711] = { role: 'assistant', content: '也可以考虑将纸鸢的试点编号换成 M841，只是一个备选建议。' }
    const prompt = attachConversationRecall(ports, [...history, current], 'smoke', () => 4000)
    for (const tool of ports.localTools!) {
      const execute = tool.execute
      tool.execute = async (call, signal) => {
        const args = call.arguments as { ref?: string; role?: string; order?: string }
        inspected.push([call.name, args.ref?.split('-')[0], args.role, args.order].filter(Boolean).join('/'))
        return execute(call, signal)
      }
    }
    try {
      const answer = await runChatTurn(
        {
          requestId: 'smoke',
          providerId: CODEX_ENGINE,
          agentMode: 'superagent',
          systemPromptPrefix: prompt,
          messages: [user('请用中文回答'), { role: 'assistant', content: '好的。' }, current],
        },
        ports,
        {},
        AbortSignal.timeout(75_000),
      )
      console.log('Synthetic recall tools', scenario, inspected)
      expect(answer.text).toContain('Q749')
      expect(answer.text).not.toMatch(/A331|M841/)
      expect(queries).toEqual(expect.arrayContaining(['context_search', 'context_read']))
    } finally {
      await engine.close()
      await resetCodexConnections(true)
      vi.doUnmock('electron')
    }
  },
  90_000,
)

it('keeps native progress text out of tool-free JSON answers', async () => {
  const item = { type: 'agentMessage', id: 'progress', phase: 'commentary', text: 'Checking' }
  const c = connection([
    { method: 'item/started', params: { ...scope, item } },
    { method: 'item/agentMessage/delta', params: { ...scope, itemId: item.id, delta: item.text } },
    { method: 'item/completed', params: { ...scope, item } },
    {
      method: 'item/completed',
      params: { ...scope, item: { type: 'agentMessage', id: 'final', text: '{"kind":"new"}' } },
    },
    done[2],
  ])
  expect(await read(c.engine)).toBe('{"kind":"new"}')
})
