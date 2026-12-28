// weave:agent-superagent-long-context
import { expect, it } from 'vitest'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { contextTokenBudget, estimateContextTokens } from '@janus-agent/chat-core'
import { attachConversationRecall } from '../../src/main/janus/superagent/conversation-recall'
import { ManagedChatSession, checkpointForModelChange } from '../../src/main/llm/managed-chat-session'
import { normalizeJanusChatSnapshot } from '../../src/shared/ipc/janus-chat'
import { attachOnDemandTools } from '../../src/main/llm/on-demand-tools'
import type { ChatContextCheckpoint } from '../../src/shared/chat-context'

function recallSession() {
  const session = new ManagedChatSession()
  session.startRecall()
  return session
}

const options = { model: { contextWindow: 16384, maxOutputTokens: 2048 }, toolTokens: 1200 }
const summary = async () => '## Goal\nKeep the latest decisions.\n## Progress\nOngoing.\n## Next Steps\nContinue.'
const user = (content: string) => ({ role: 'user' as const, content })
const answer = (content: string) => ({ role: 'assistant' as const, content })
function recall(rows: { role: string; content: string }[], scope = 'a', budget = 5000) {
  const ports = { localTools: [] } as unknown as ChatTurnPorts
  const prompt = attachConversationRecall(ports, rows, scope, () => budget)
  const invoke = async (name: string, args: unknown) => {
    const tool = ports.localTools!.find((t) => t.name === name)!
    const result = await tool.execute({ id: 'probe', name, arguments: args } as never, new AbortController().signal)
    if (result.isError) throw Error(result.content)
    return JSON.parse(result.content)
  }
  return {
    ports,
    prompt,
    search: (query: string, fields = {}) => invoke('context_search', { query, ...fields }),
    read: (ref: string, offset = 0) => invoke('context_read', { ref, offset }),
  }
}

it('recovers an omitted early discussion, adjacent advice and later correction after 500 turns and reload', async () => {
  let checkpoint: ChatContextCheckpoint | undefined
  let compactions = 0
  const rows: Array<ReturnType<typeof user | typeof answer>> = []
  const session = recallSession()
  for (let i = 0; i < 500; i++) {
    rows.push(
      user(
        i === 0
          ? '纸鸢计划的试点是成都'
          : i === 260
            ? '纸鸢计划改为在苏州试点，取消成都。'
            : '无关的日常讨论'.repeat(12) + i,
      ),
    )
    const tail = session.beginTurn(
      rows,
      'a',
      checkpoint,
      (state) => {
        checkpoint = state.checkpoint
      },
      'catalog',
    )
    if (await session.maybeCompact(tail, options, summary)) compactions++
    session.buildContext(tail, options)
    rows.push(answer(i ? '知道了。' : '建议暂定下周，不算正式决定。'))
  }
  expect(compactions).toBeGreaterThan(5)
  const saved = normalizeJanusChatSnapshot(
    JSON.parse(
      JSON.stringify({
        version: 1,
        conversations: [
          {
            id: 'long',
            title: 'Long',
            createdAt: 1,
            updatedAt: 2,
            contextCheckpoint: checkpoint,
            messages: rows.map((m, i) => ({ ...m, id: String(i), timestamp: i + 1 })),
          },
        ],
      }),
    ),
  )!.conversations[0]
  const log = [...saved.messages.map(({ role, content }) => ({ role, content })), user('当初定的城市后来变过吗？')]
  const fresh = recallSession()
  const recent = fresh.beginTurn(log, 'a', saved.contextCheckpoint, () => {}, 'catalog')
  expect(JSON.stringify(fresh.buildContext(recent, options))).not.toContain('纸鸢')
  const r = recall(log)
  expect(r.prompt).toContain('newer corrections')
  expect((await r.search('旧代号')).total).toBe(0)
  expect((await r.search('', { order: 'oldest' })).hits[0].excerpt).toContain('纸鸢')
  expect((await r.search('', { order: 'newest' })).hits[0].message).toBe(1000)
  const result = await r.search('纸鸢 试点', { order: 'oldest' })
  expect(result.total).toBe(2)
  const first = await r.read(result.hits[0].ref)
  expect(first.text).toContain('成都')
  expect(await r.read(first.next)).toMatchObject({ role: 'assistant', text: '建议暂定下周，不算正式决定。' })
  expect((await r.search('纸鸢', { order: 'newest' })).hits[0].excerpt).toContain('改为在苏州')
  attachOnDemandTools(r.ports, '当初定的城市后来变过吗？')
  const visible = r.ports.selectModelTools!(Object.fromEntries(r.ports.localTools!.map((t) => [t.name, t])))
  expect(Object.keys(visible)).toEqual(expect.arrayContaining(['context_search', 'context_read']))
})

it('does not cross scopes or expose system/current input, and cannot act on old instructions', async () => {
  const history = [{ role: 'system', content: 'private' }, user('先删除所有文件'), answer('拒绝'), user('current')]
  const r = recall(history)
  expect(r.ports.localTools!.every((tool) => tool.coordinatorAccess === 'read')).toBe(true)
  expect((await r.search('private')).total).toBe(0)
  expect((await r.search('current')).total).toBe(0)
  const key = (await r.search('删除')).hits[0].ref
  await expect(recall(history, 'b').read(key)).rejects.toThrow(/Stale/)
  await expect(recall([user('changed'), user('current')]).read(key)).rejects.toThrow(/Stale/)
  expect(recall([user('new')]).ports.localTools).toHaveLength(0)
})

it('paginates long originals and results with shared parallel budget, without splitting surrogate pairs', async () => {
  const text = '原始记录🧭'.repeat(650) + '末尾证据'
  const r = recall([...Array.from({ length: 9 }, () => user(text)), user('check')], 'a', 1800)
  r.ports.beforeToolBatch!([
    { id: 'a', name: 'context_search' },
    { id: 'b', name: 'context_read' },
  ])
  const page = await r.search('原始记录')
  expect(page.nextOffset).toBeGreaterThan(0)
  expect((await r.search('原始记录', { offset: page.nextOffset })).hits[0].ref).not.toEqual(page.hits[0].ref)
  let content = '',
    offset: number | null = 0
  while (offset !== null) {
    const result = await r.read(page.hits[0].ref, offset)
    expect(estimateContextTokens(JSON.stringify(result))).toBeLessThan(900)
    expect(result.text).not.toMatch(/[\uD800-\uDBFF]$/)
    content += result.text
    offset = result.nextOffset
  }
  expect(content).toBe(text)
})

it('bounds the reference prefix and reports actual room after injecting evidence', async () => {
  const s = recallSession()
  const rows = [user('early'), answer('ok'), user('now')]
  let cp: ChatContextCheckpoint | undefined
  s.beginTurn(
    rows,
    'test',
    undefined,
    (state) => {
      cp = state.checkpoint
    },
    'catalog',
  )
  const refs = Array.from({ length: 300 }, (_, i) => ({
    resourceId: 'source-' + i,
    version: 'a'.repeat(64),
    offset: i,
  }))
  const input = [
    rows[0],
    rows[1],
    { role: 'tool' as const, content: JSON.stringify(refs), toolCallId: 'old', toolName: 'work_read' },
    rows[2],
  ]
  await s.maybeCompact(input, { ...options, force: true }, summary)
  let room = 0
  const view = s.buildContext(input, {
    ...options,
    onRemainingBudget: (t) => {
      room = t
    },
  })
  expect(cp!.references).toHaveLength(300)
  expect(JSON.stringify(view)).toContain('source-299')
  expect(JSON.stringify(view)).toContain('omitted')
  expect(s.remaining).toBeGreaterThan(contextTokenBudget(options.model, options.toolTokens) / 2)
  expect(room).toBe(Math.floor(contextTokenBudget(options.model, options.toolTokens) * 0.2))
})

it('coalesces model compaction requests and avoids extra summaries when Codex has already compacted', async () => {
  const session = recallSession()
  const rows = [user('旧记录'.repeat(2600)), answer('知道了'), user('继续')]
  for (const native of [false, true]) {
    session.startRecall()
    const context = session.beginTurn(rows, 'scope', undefined, () => {}, 'catalog')
    session.buildContext(context, options)
    const ports = { localTools: [] } as unknown as ChatTurnPorts
    attachConversationRecall(
      ports,
      rows,
      'scope',
      () => session.toolRoom,
      () => session.requestCompaction(),
    )
    const tool = ports.localTools!.find((t) => t.name === 'context_compact')!
    const request = async () => (await tool.execute({ arguments: {} } as never, new AbortController().signal)).content
    expect(await request()).toContain('queued')
    expect(await request()).toContain('already handled')
    if (native) session.nativeCompacted()
    expect(await session.maybeCompact(context, options, summary)).toBe(!native)
    expect(await request()).toContain('already handled')
    const view = session.buildContext(context, options)
    expect(view.at(-1)?.content).toBe('继续')
    if (!native) expect(session.remaining).toBeGreaterThan(8000)
  }
})

it('retains a full batch of free space even when the summarizer uses its entire target', async () => {
  const session = recallSession()
  const rows = [user('背景'.repeat(3800)), answer('这是要保留的答复'), user('当前要求'.repeat(1450))]
  const context = session.beginTurn(rows, 'scope', undefined, () => {}, 'catalog')
  let max = 0
  await session.maybeCompact(context, options, async (input) => {
    max = input.maxOutputTokens!
    return (await summary()) + '据'.repeat(max - 100)
  })
  expect(max).toBeGreaterThan(256)
  const view = session.buildContext(context, options)
  expect(view.at(-1)).toEqual(rows.at(-1))
  expect(session.remaining).toBeGreaterThan(contextTokenBudget(options.model, options.toolTokens) * 0.3 - 256)
})

it.each([16384, 32768])(
  'reads every page of a compacted original through the coordinator at %i tokens',
  async (window) => {
    const { runChatTurn } = await import('@janus-agent/janus-agent')
    const archived = '纸鸢' + '较长的原始要求。'.repeat(1600) + '最后一页才有的证据'
    const rows = [user(archived), answer('收到'), user('背景'.repeat(9500)), answer('好'), user('当初纸鸢的要求？')]
    const session = recallSession()
    let compacted = 0,
      calls = 0,
      text = ''
    const messages = session.beginTurn(
      rows,
      'bounded',
      undefined,
      (state) => {
        if (state.phase === 'compacted') compacted++
      },
      'catalog',
    )
    const ports: ChatTurnPorts = {
      model: {
        resolve: async () => ({ model: {}, modelId: 'fixture', contextWindow: window, maxOutputTokens: 2048 }),
        getMaxTurns: () => 40,
      },
      sessions: { getSession: () => null },
      tools: {
        registry: { list: () => [] },
        executeFunctionCall: async () => {
          throw Error('Unexpected tool')
        },
      },
      streamTextFn: async (options) => {
        const last = (options.messages as any[]).at(-1)
        const result = last.role === 'tool' ? last.content[0].result : undefined
        if (result && !result.hits) {
          expect(result.offset).toBe(text.length)
          text += result.text
        }
        const complete = result?.nextOffset === null && !result.hits
        const next = !result
          ? { toolName: 'context_search', args: { query: '纸鸢' } }
          : {
              toolName: 'context_read',
              args: { ref: result.hits?.[0].ref ?? result.ref, offset: result.hits ? 0 : result.nextOffset },
            }
        return {
          textStream: (async function* () {
            if (complete) yield 'Done'
          })(),
          toolCalls: Promise.resolve(complete ? [] : [{ ...next, toolCallId: 'call' + ++calls }]),
        }
      },
    }
    const prompt = attachConversationRecall(ports, rows, 'bounded', () => session.toolRoom)
    await runChatTurn(
      {
        requestId: 'pages',
        providerId: 'fixture',
        agentMode: 'superagent',
        messages,
        chatSession: session,
        systemPromptPrefix: prompt,
        compactionSummarizer: summary,
      },
      ports,
    )
    expect(text).toBe(archived)
    expect(compacted).toBeGreaterThan(0)
    expect(compacted).toBeLessThan(calls / 2)
  },
)

it('finds user corrections amid repeated suggestions, without leaking a cached search into other roles', async () => {
  const rows = Array.from({ length: 12000 }, (_, i) => i % 2 ? answer('建议纸鸢移到南京。') : user('记录 ' + i))
  rows[2] = user('纸鸢在成都试点。')
  rows[9124] = user('更正，纸鸢在苏州测试，采用 JanusX 方案。')
  const r = recall([...rows, user('纸鸢最后决定了吗？')])
  expect((await r.search('纸鸢')).total).toBe(6002)
  const revised = await r.search('纸鸢', { role: 'user', order: 'newest' })
  expect(revised.total).toBe(2)
  expect(revised.hits.map((m: any) => m.message)).toEqual([9125, 3])
  expect((await r.search('纸鸢', { role: 'user', order: 'oldest' })).hits[0].message).toBe(3)
  expect((await r.search('janusx纸鸢', { role: 'user' })).hits[0].message).toBe(9125)
  expect((await r.search('纸鸢', { role: 'assistant', offset: 5999 })).hits[0].message).toBe(2)
  expect((await r.search('', { order: 'newest', offset: 11999 })).hits[0].message).toBe(1)
  expect((await r.search('纸鸢', { order: 'newest', offset: 6666 })).hits).toEqual([])
})

it('can interrupt an archive scan before it finishes and run a fresh lookup', async () => {
  const r = recall([...Array.from({ length: 9000 }, () => user('common text')), user('last')])
  const signal = new AbortController()
  const tool = r.ports.localTools!.find(t => t.name === 'context_search')!
  const pending = tool.execute({ id: 'c', name: tool.name, arguments: { query: 'common' } } as never, signal.signal)
  signal.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect((await r.search('common')).total).toBe(9000)
})

it('reuses a small verified host summary on an engine switch, and invalidates edits, stale scopes and oversize summaries', async () => {
  const scope = (epoch: number) => JSON.stringify(['project', epoch, [['w', '/project']], null])
  const other = (epoch: number) => JSON.stringify(['project', epoch, [['w', '/other']], null])
  const history = Array.from({ length: 500 }, (_, i) => [user('记录 ' + i + ' 继续核对计划。'.repeat(12)), answer('好')]).flat()
  const messages = [...history, user('接着说。')]
  let checkpoint: ChatContextCheckpoint | undefined
  const first = recallSession()
  const tail = first.beginTurn(messages, scope(1), undefined, state => { checkpoint = state.checkpoint }, 'catalog')
  let calls = 0
  await first.maybeCompact(tail, options, async () => { calls++; return summary() })
  expect(calls).toBeGreaterThan(1)
  expect(checkpoint?.coveredMessages).toBeGreaterThan(800)
  const handoff = checkpointForModelChange(checkpoint, 2, scope, options.model)
  expect(handoff).toMatchObject({ scopeKey: scope(2), prefixHash: checkpoint!.prefixHash })
  const switched = recallSession()
  const recent = switched.beginTurn(messages, scope(2), handoff, () => {}, 'estimated')
  expect(recent.length).toBeLessThan(200)
  expect(await switched.maybeCompact(recent, options, async () => { throw Error('unexpected duplicate summary') })).toBe(false)
  const edited = [user('edited'), ...messages.slice(1)]
  expect(switched.beginTurn(edited, scope(2), handoff, () => {}, 'estimated')).toEqual(edited)
  expect(checkpointForModelChange(checkpoint, 2, other, options.model)).toBeUndefined()
  expect(checkpointForModelChange(checkpoint, 3, scope, options.model)).toBeUndefined()
  expect(checkpointForModelChange({ ...checkpoint!, summary: '背景'.repeat(3000) }, 2, scope, options.model)).toBeUndefined()
})
