import { describe, expect, it, vi } from 'vitest'
import { TopicScheduler, recoverTopics, type TopicPorts } from '../../src/renderer/src/components/janus/topicScheduler'
import { parseTopicRoute } from '../../src/shared/conversation-topics'
import { normalizeJanusChatSnapshot, type JanusChatMessage, type PersistedJanusConversation } from '../../src/shared/ipc/janus-chat'

function deferred<T = void>() { let resolve!: (v: T) => void, reject!: (e: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
function fixture(capacity = 4) {
  let conversations: PersistedJanusConversation[] = [{ id: 'root', title: 'Chat', createdAt: 1, updatedAt: 1,
    messages: [{ id: 'base', role: 'user', content: 'Shared prior context', timestamp: 1 }], attachedWorkspaceIds: [], toolTraces: [] }]
  const runs: Array<{ id: string; text: string; messageId: string; gate: ReturnType<typeof deferred> }> = []
  const steers: Array<{ id: string; text: string; messageId: string }> = []
  let scheduler: TopicScheduler
  const ports: TopicPorts = { read: () => conversations, update: fn => { conversations = fn(conversations) },
    save: vi.fn(async () => {}), route: vi.fn(async request => request.candidates.length === 1
      ? { kind: 'continue', targetId: request.candidates[0].id } : { kind: 'wait' }),
    run: vi.fn(async (c, m) => { const gate = deferred(); runs.push({ id: c.id, text: m.content, messageId: m.id, gate }); await gate.promise }),
    steer: vi.fn(async (c, m) => {
      steers.push({ id: c.id, text: m.content, messageId: m.id })
      ports.update(all => all.map(row => row.id === c.id ? { ...row, messages: [...row.messages, m] } : row))
      scheduler.consume(c.id, [m.id])
      return { accepted: true }
    }),
    stop: vi.fn(id => runs.filter(r => r.id === id).at(-1)?.gate.reject(new Error('Stopped'))) }
  scheduler = new TopicScheduler(ports, capacity)
  return { ports, runs, steers, scheduler, topics: () => conversations.filter(c => c.topic) }
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

describe('topic routing and scheduling', () => {
  it.each([false, true])('reuses a scoped decision only while the evidence is unchanged (stale=%s)', async stale => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', '调研')
    const source = f.topics()[0]
    f.ports.resolveWorkspace = async () => {
      if (stale) f.ports.update(rows => rows.map(c => c === source ? { ...c, title: 'updated' } : c))
      return { workspaceId: 'a', seen: new Map([[source.id, source]]), route: { kind: 'inspect', targetId: source.id } }
    }
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'new' })
    await f.scheduler.submit('root', 'a', '有什么依据？', false, undefined, { resolveWorkspace: true })
    expect(f.ports.route).toHaveBeenCalledTimes(stale ? 1 : 0)
    expect(f.topics().at(-1)?.topic?.inspect).toBe(stale ? undefined : source.id)
    expect(f.steers).toHaveLength(0)
    f.runs.forEach(r => r.gate.resolve())
  })

  it.each(['running', 'ready'])('keeps a delivered sibling selectable with a %s design Worker, including paraphrases', async status => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', '分析 SuperAgent 工作流转速度')
    await f.scheduler.submit('root', 'a', '设计 Janus 形象', true)
    const [analysis, design] = f.topics()
    const body = 'Worker 报告 · 工作流转\n\n' + JSON.stringify({ schema: 'janus-worker-report/1',
      kind: 'ready', summary: '派工前耗时 114 秒', report: { details: 'unneeded'.repeat(5000) } })
    f.ports.update(rows => rows.map(c => c.id !== analysis.id ? c : { ...c, messages: [
      c.topic!.inputs[0].message, { id: 'worker-report:message', role: 'assistant', workerReportId: 'result',
        workspaceId: 'a', content: body, timestamp: Date.now() },
    ] }))
    f.runs.forEach(r => r.gate.resolve())
    await tick()
    f.ports.schedule = async () => ({ entries: [
      { workspaceId: 'a', conversationId: analysis.id, status: 'ready' },
      { workspaceId: 'a', conversationId: design.id, status },
    ] } as Awaited<ReturnType<NonNullable<TopicPorts['schedule']>>>)
    vi.mocked(f.ports.route).mockImplementationOnce(async request => {
      const match = request.candidates.find(row => row.id === analysis.id)
      if (!match) return { kind: 'new' }
      return { kind: 'report', targetId: match.id }
    })
    await f.scheduler.submit('root', 'a', '发完一直没动静的事，查得如何了？')
    await tick()
    const calls = vi.mocked(f.ports.route).mock.calls
    expect(calls).toHaveLength(1)
    expect(calls[0][0].candidates.map(c => c.id).sort()).toEqual([analysis.id, design.id].sort())
    expect(JSON.stringify(calls[0][0])).toContain('派工前耗时')
    expect(JSON.stringify(calls[0][0])).not.toContain('unneeded')
    const question = f.topics().at(-1)!
    expect(question.topic).toMatchObject({ inspect: analysis.id, reportId: 'result' })
    expect(question.topic!.base.at(-1)?.content).toBe(body)
    expect(f.steers).toHaveLength(0)
    expect(f.ports.direct).toBeUndefined()
    f.runs.at(-1)!.gate.resolve()
    await tick()
    const stored = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(stored.conversations.at(-1)?.topic?.base.at(-1)?.workerReportId).toBe('result')
    expect(stored.conversations.at(-1)?.topic?.reportId).toBe('result')
  })

  it('keeps both completed analyses available even if neither launched a Worker', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', '耗时问题')
    await f.scheduler.submit('root', 'a', '设计方向', true)
    const [analysis, design] = f.topics()
    f.ports.update(rows => rows.map(c => !c.topic ? c : { ...c, messages: [
      c.topic.inputs[0].message, { id: 'reply-' + c.id, role: 'assistant', timestamp: Date.now(),
        content: c.id === analysis.id ? '发送后反复压缩历史' : '色彩和字体' },
    ] }))
    f.runs.forEach(r => r.gate.resolve())
    await tick()
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'continue', targetId: analysis.id })
    await f.scheduler.submit('root', 'a', '把等待的那部分再拆细一些')
    expect(vi.mocked(f.ports.route).mock.calls[0][0].candidates.map(c => c.id).sort()).toEqual([analysis.id, design.id].sort())
    expect(f.runs[2].id).toBe(analysis.id)
    f.runs[2].gate.resolve()
  })

  it('resumes the inspected topic after a side question, preserving explicit separate submissions', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', '分析模型切换提示突兀')
    const original = f.runs[0]
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'inspect', targetId: original.id })
    await f.scheduler.submit('root', 'a', '计划如何调整呢')
    original.gate.resolve()
    f.runs[1].gate.resolve()
    await tick()
    await f.scheduler.submit('root', 'a', '复用会话界面的设计')
    expect(f.runs[2].id).toBe(original.id)
    f.runs[2].gate.resolve()
    await tick()
    await f.scheduler.submit('root', 'a', '那就去调整一致')
    expect(f.runs[3].id).toBe(original.id)
    expect(f.topics()).toHaveLength(2)
    expect(f.ports.route).toHaveBeenCalledOnce()
    f.runs[3].gate.resolve()
    await tick()
    await f.scheduler.submit('root', 'a', '另一个目标', true)
    expect(f.runs[4].id).not.toBe(original.id)
    f.runs[4].gate.resolve()
  })

  it('keeps an executing Worker selectable after the coordinator settles and resolves a bare preview exactly once', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', '优化分割线')
    const first = f.runs[0]
    first.gate.resolve()
    await tick()
    f.ports.schedule = async () => ({ entries: [
      { workspaceId: 'a', conversationId: first.id, status: 'running' },
      { workspaceId: 'a', conversationId: 'another-root', status: 'running' },
    ] } as Awaited<ReturnType<NonNullable<TopicPorts['schedule']>>>)
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'new' })
    await f.scheduler.submit('root', 'a', '切换模型时左下角出现提示')
    const second = f.runs[1]
    expect(second.id).not.toBe(first.id)
    await f.scheduler.submit('root', 'a', '记得提供预览图给我\n\n[Capabilities selected for this request: design]\n\nUse Design')
    const choice = f.topics().at(-1)!
    expect(choice.topic?.state).toBe('choice')
    expect(choice.topic?.choiceIds?.sort()).toEqual([first.id, second.id].sort())
    expect(f.ports.route).toHaveBeenCalledOnce()
    expect(f.steers).toHaveLength(0)
    const saved = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(recoverTopics(saved.conversations).at(-1)?.topic?.choiceIds).toEqual(choice.topic?.choiceIds)
    await f.scheduler.resolve(choice.id, { kind: 'continue', targetId: first.id })
    await tick()
    expect(f.runs[2]).toMatchObject({ id: first.id, messageId: choice.topic!.inputs[0].message.id })
    expect(f.steers).toHaveLength(0)
    f.runs[2].gate.resolve()
    second.gate.resolve()
  })

  it('routes named follow-ups with background context and excludes finished or out-of-scope work', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'Dividers')
    const first = f.runs[0]
    first.gate.resolve()
    await tick()
    await f.scheduler.submit('root', 'a', 'Model switch', true)
    const second = f.runs[1]
    f.ports.schedule = async () => ({ entries: [
      { workspaceId: 'a', conversationId: first.id, status: 'running' },
    ] } as Awaited<ReturnType<NonNullable<TopicPorts['schedule']>>>)
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'continue', targetId: first.id })
    await f.scheduler.submit('root', 'a', 'Show me a preview of the dividers')
    expect(vi.mocked(f.ports.route).mock.calls.at(-1)![0].candidates.map(c => c.id).sort()).toEqual([first.id, second.id].sort())
    expect(f.runs[2].id).toBe(first.id)
    f.runs[2].gate.resolve()
    await tick()
    f.ports.schedule = async () => ({ entries: [
      { workspaceId: 'a', conversationId: first.id, status: 'ready' },
      { workspaceId: 'other', conversationId: first.id, status: 'running' },
    ] } as Awaited<ReturnType<NonNullable<TopicPorts['schedule']>>>)
    await f.scheduler.submit('root', 'a', 'Show me a preview')
    expect(vi.mocked(f.ports.route).mock.calls.at(-1)![0].candidates.map(c => c.id)).toEqual([second.id])
    second.gate.resolve()
  })
  it('continues beyond 100 direct messages, keeps their identity and restores without replay', async () => {
    const f = fixture()
    f.ports.direct = vi.fn(async (_c, message) => {
      if (message.content === 'Send 115') throw new Error('Worker offline')
    })
    for (let i = 0; i < 120; i++) {
      await f.scheduler.submit('root', 'a', 'Send ' + i, false, {
        text: 'Send ' + i, references: [], worker: { kind: 'worker', workspaceId: 'a', workId: 'work', title: 'Worker' },
      })
    }
    await f.scheduler.submit('root', 'b', 'Different project')
    await tick()
    expect(f.runs).toHaveLength(1)
    expect(f.topics().at(-1)?.topic?.base.map(m => m.id)).toEqual(['base'])
    const saved = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    const restored = recoverTopics(saved.conversations)
    expect(restored.map(c => c.id)).toEqual(f.ports.read().map(c => c.id))
    expect(restored.slice(1, 121).map(c => c.messages[0].id)).toEqual(f.topics().slice(0, 120).map(c => c.messages[0].id))
    expect(restored[116].messages[0].context?.delivery).toBe('failed')
    expect(restored[120].messages[0].context?.delivery).toBe('sent')
    expect(restored.at(-1)?.topic?.inputs[0].state).toBe('paused')
    expect(f.ports.direct).toHaveBeenCalledTimes(120)
    f.runs[0].gate.resolve()
  })

  it('rebuilds old prefixes from the right project after a long mixed history and restart', async () => {
    const f = fixture()
    f.ports.run = vi.fn(async (c, m) => {
      f.ports.update(all => all.map(row => row.id === c.id ? { ...row, messages: [...row.messages, m] } : row))
    })
    for (let i = 0; i < 110; i++) {
      const project = i % 2 ? 'b' : 'a'
      await f.scheduler.submit('root', project, project + '-' + i)
      await tick()
    }
    const saved = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(saved.conversations).toHaveLength(111)
    expect(saved.conversations.slice(1, -1).every(c => !c.topic!.base.length)).toBe(true)
    f.ports.update(() => recoverTopics(saved.conversations))
    const next = new TopicScheduler(f.ports)
    await next.submit('root', 'a', 'Resume project a')
    await tick()
    expect(f.topics().at(-1)?.topic?.base.map(message => message.content)).toEqual([
      'Shared prior context', ...Array.from({ length: 55 }, (_, i) => 'a-' + (i * 2)),
    ])
    expect(f.topics().at(-1)?.messages[0].content).toBe('Resume project a')
  })

  it('keeps previously scoped root messages and their replies out of another project’s execution', async () => {
    const f = fixture()
    f.ports.update(all => all.map(root => ({ ...root, messages: [...root.messages,
      { id: 'a-input', role: 'user', workspaceId: 'a', timestamp: 2, content: 'Alpha context' },
      { id: 'a-reply', role: 'assistant', timestamp: 3, content: 'Alpha reply' },
    ] })))
    f.ports.resolveWorkspace = async () => 'b'
    await f.scheduler.submit('root', 'a', 'Continue Beta', false, undefined, { resolveWorkspace: true })
    await tick()
    expect(f.topics()[0].topic!.base.map(message => message.id)).toEqual(['base'])
    expect(f.topics()[0].topic!.workspaceId).toBe('b')
    f.runs[0].gate.resolve()
  })

  it('resolves capabilities before preparing a project prompt and retains explicit Worker bindings', async () => {
    const f = fixture()
    const context: JanusChatMessage['context'] = { text: 'Analyze Beta', references: [], capabilities: ['design', 'figma'] }
    f.ports.resolveWorkspace = vi.fn(async (_root, _focus, _text, bound) => bound ?? 'b')
    const prepare = vi.fn(async id => 'Prepared for ' + id)
    await f.scheduler.submit('root', 'a', context.text, false, context, { resolveWorkspace: true, prepare })
    await tick()
    expect(f.ports.resolveWorkspace).toHaveBeenCalledWith(expect.anything(), 'a', context.text, undefined)
    expect(f.topics()[0].topic?.workspaceId).toBe('b')
    expect(f.runs[0].text).toBe('Prepared for b')
    f.ports.direct = vi.fn(async () => {})
    await f.scheduler.submit('root', 'a', 'Continue', false, {
      ...context, worker: { kind: 'worker', workspaceId: 'c', workId: 'work', title: 'Worker' },
    }, { resolveWorkspace: true, prepare })
    expect(f.ports.direct).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ workspaceId: 'c', content: 'Prepared for c' }))
    f.runs[0].gate.resolve()
  })

  it('does not dispatch unprepared text when a capability lookup fails or only opens a view', async () => {
    const f = fixture()
    f.ports.resolveWorkspace = async () => 'b'
    await expect(f.scheduler.submit('root', 'a', 'Analyze Beta', false, undefined, {
      resolveWorkspace: true, prepare: async () => { throw Error('revoked') },
    })).rejects.toThrow('revoked')
    await f.scheduler.submit('root', 'a', 'View Beta', false, undefined, { resolveWorkspace: true, prepare: async () => undefined })
    expect(f.topics()).toHaveLength(0)
    expect(f.runs).toHaveLength(0)
  })

  it('lets an explicitly bound Worker bypass a pending workspace decision', async () => {
    const f = fixture(), first = deferred<string>()
    const resolved: Array<[string, string | undefined]> = []
    f.ports.resolveWorkspace = async (_root, _focusedId, text, boundId) => {
      resolved.push([text, boundId])
      return boundId ?? first.promise
    }
    f.ports.direct = vi.fn(async () => {})
    const one = f.scheduler.submit('root', 'a', 'Fix Beta', false, undefined, { resolveWorkspace: true })
    const two = f.scheduler.submit('root', 'a', 'Send to Beta Worker', false, {
      text: 'Send to Beta Worker', references: [], worker: { kind: 'worker', workspaceId: 'b', workId: 'work', title: 'Beta Worker' },
    }, { resolveWorkspace: true })
    await tick()
    expect(resolved).toEqual([['Fix Beta', undefined], ['Send to Beta Worker', 'b']])
    expect(f.ports.direct).toHaveBeenCalledOnce()
    expect(f.topics()[0].topic?.resolvingWorkspace).toBe(true)
    first.resolve('b')
    await Promise.all([one, two])
    expect(resolved).toEqual([['Fix Beta', undefined], ['Send to Beta Worker', 'b']])
    expect(f.topics().map(row => row.topic!.workspaceId)).toEqual(['b', 'b'])
    expect(f.ports.direct).toHaveBeenCalledOnce()
    for (const run of f.runs) run.gate.resolve()
  })

  it('starts idle inputs without routing and forks independent continuous inputs into four analyses', async () => {
    const f = fixture(), titles = ['Login', 'Deploy', 'Test', 'API']
    for (const title of titles) {
      if (f.runs.length) vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'new' })
      await f.scheduler.submit('root', 'a', title)
      await tick()
    }
    expect(f.runs.map(r => r.text)).toEqual(titles)
    expect(f.ports.route).toHaveBeenCalledTimes(3)
    const topics = f.topics(), group = topics[0].topic!.fork!.id
    expect(topics.every(c => c.topic!.fork?.id === group)).toBe(true)
    expect(topics.every(c => c.topic!.base.map(m => m.id).join() === 'base')).toBe(true)
    expect(new Set(topics.map(c => c.topic!.base)).size).toBe(4)
    const snapshot = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(snapshot.conversations.slice(1).every(c => c.topic?.fork?.id === group)).toBe(true)
    vi.mocked(f.ports.route).mockClear()
    await f.scheduler.submit('root', 'a', 'Only change API assumptions', false, undefined, { targetId: topics[3].id })
    expect(f.steers.at(-1)?.id).toBe(topics[3].id)
    expect(f.ports.route).not.toHaveBeenCalled()
    for (const run of f.runs.slice(0, 3)) run.gate.resolve()
    await tick()
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'continue', targetId: topics[0].id })
    await f.scheduler.submit('root', 'a', 'Continue the login branch'); await tick()
    expect(vi.mocked(f.ports.route).mock.calls[0][0].candidates).toHaveLength(4)
    expect(f.runs.at(-1)).toMatchObject({ id: topics[0].id, text: 'Continue the login branch' })
    expect(f.topics()).toHaveLength(4)
    await expect(f.scheduler.submit('root', 'other', 'Do not reroute', false, undefined, { targetId: topics[0].id })).rejects.toThrow('no longer available')
    for (const run of f.runs) run.gate.resolve()
    await tick()
  })
  it('preserves a busy input when routing fails instead of guessing a supplement or a parallel task', async () => {
    const f = fixture()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.route).mockRejectedValueOnce(new Error('Routing unavailable'))
    await f.scheduler.submit('root', null, 'Keep this input')
    expect(f.runs).toHaveLength(1)
    expect(f.steers).toHaveLength(0)
    expect(f.topics()[1].topic).toMatchObject({ state: 'choice', diagnostic: 'Routing unavailable',
      inputs: [{ state: 'paused', message: { content: 'Keep this input' } }] })
  })
  it('keeps the complete common prefix when a third analysis joins a reused conversation', async () => {
    const f = fixture()
    await f.scheduler.submit('root', null, 'Prior discussion')
    const first = f.topics()[0], prior = first.topic!.inputs[0].message
    f.ports.update(all => all.map(c => c.id === first.id ? { ...c, messages: [prior,
      { id: 'prior-answer', role: 'assistant', content: 'Prior decision', timestamp: 2 }] } : c))
    f.runs[0].gate.resolve(); await tick()
    await f.scheduler.submit('root', null, 'First analysis')
    vi.mocked(f.ports.route).mockResolvedValue({ kind: 'new' })
    await f.scheduler.submit('root', null, 'Second analysis')
    await f.scheduler.submit('root', null, 'Third analysis')
    const topics = f.topics()
    const prefix = topics[0].topic!.base.concat(topics[0].messages.slice(0, topics[0].topic!.fork!.start))
    expect(prefix.map(m => m.content)).toEqual(['Shared prior context', 'Prior discussion', 'Prior decision'])
    expect(topics[1].topic!.base).toEqual(prefix)
    expect(topics[2].topic!.base).toEqual(prefix)
  })
  it('continues the same problem if its analysis finishes during classification', async () => {
    const f = fixture(), route = deferred<{ kind: 'continue'; targetId: string }>()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.route).mockReturnValueOnce(route.promise)
    const next = f.scheduler.submit('root', null, 'Correction'); await tick()
    f.runs[0].gate.resolve(); await tick()
    route.resolve({ kind: 'continue', targetId: f.topics()[0].id }); await next; await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Correction'])
    expect(f.topics()).toHaveLength(1)
    expect(f.steers).toHaveLength(0)
  })
  it('does not create a parallel section if the original analysis finishes during classification', async () => {
    const f = fixture(), route = deferred<{ kind: 'new' }>()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.route).mockReturnValueOnce(route.promise)
    const next = f.scheduler.submit('root', null, 'Independent'); await tick()
    f.runs[0].gate.resolve(); await tick()
    route.resolve({ kind: 'new' }); await next; await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Independent'])
    expect(f.topics().every(c => !c.topic!.fork)).toBe(true)
  })
  it('rejects invented split plans and only accepts waiting for multiple candidate results', () => {
    const candidates = ['a', 'b'].map(id => ({ id, title: id, messages: [] }))
    expect(parseTopicRoute('{"kind":"parallel","branches":[]}', candidates)).toBeNull()
    expect(parseTopicRoute('{"kind":"wait"}', candidates)).toEqual({ kind: 'wait' })
    expect(parseTopicRoute('{"kind":"wait"}', candidates.slice(0, 1))).toBeNull()
  })
  it('persists direct Worker messages without model routing and retries with the same identity', async () => {
    const f = fixture()
    f.ports.direct = vi.fn().mockRejectedValueOnce(new Error('Acknowledgement lost')).mockResolvedValue(undefined)
    const context = { text: 'Fix it', references: [], worker: { kind: 'worker' as const, workspaceId: 'a', workId: 'work', title: 'Fix login' } }
    await f.scheduler.submit('root', 'a', 'Fix it', false, context)
    const direct = f.topics()[0]
    expect(direct.messages[0].context?.delivery).toBe('failed')
    const snapshot = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    const restored = snapshot.conversations.find(c => c.id === direct.id)!
    expect(restored.topic?.direct).toBe(true)
    expect(restored.messages[0].context).toEqual({ ...context, delivery: 'failed' })
    expect(f.ports.route).not.toHaveBeenCalled()
    expect(f.runs).toHaveLength(0)
    await f.scheduler.retryDirect(direct.id)
    expect(f.topics()[0].messages[0].context?.delivery).toBe('sent')
    expect(vi.mocked(f.ports.direct).mock.calls.map(call => call[1].id)).toEqual([direct.messages[0].id, direct.messages[0].id])
    await f.scheduler.retryDirect(direct.id)
    expect(f.ports.direct).toHaveBeenCalledTimes(2)
    await expect(f.scheduler.submit('root', 'other', 'Fix it', false, context)).rejects.toThrow('workspace changed')
    expect(f.topics()).toHaveLength(1)
    await f.scheduler.submit('root', 'a', 'What changed?')
    await tick()
    expect(f.runs).toHaveLength(1)
    expect(f.runs[0].id).not.toBe(direct.id)
  })
  it('keeps delivering a burst when consumption is confirmed but the RPC fails', async () => {
    const f = fixture()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.steer).mockImplementationOnce(async (c, m) => {
      f.scheduler.consume(c.id, [m.id]); throw new Error('Lost acknowledgement')
    })
    await Promise.all(['A', 'B'].map(text => f.scheduler.submit('root', null, text)))
    expect(f.ports.steer).toHaveBeenCalledTimes(2)
    expect(f.topics()[0].topic!.inputs.slice(1).map(i => i.state)).toEqual(['consumed', 'consumed'])
    expect(f.topics()[0].topic!.diagnostic).toBeUndefined()
  })
  it('keeps a failed turn paused when a late steering acknowledgement arrives', async () => {
    const f = fixture(), ack = deferred<{ accepted: boolean }>()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.steer).mockReturnValueOnce(ack.promise)
    const send = f.scheduler.submit('root', null, 'Correction'); await tick()
    f.runs[0].gate.reject(new Error('Stream failed')); await tick()
    ack.resolve({ accepted: true }); await send
    expect(f.topics()[0].topic!.inputs.map(i => i.state)).toEqual(['failed', 'paused'])
    expect(f.runs).toHaveLength(1)
  })
  it('accepts a late consumption receipt after an uncertain RPC outcome without replay', async () => {
    const f = fixture()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.steer).mockRejectedValueOnce(new Error('Lost acknowledgement'))
    await f.scheduler.submit('root', null, 'Correction')
    const topic = f.topics()[0]
    f.scheduler.consume(topic.id, [topic.topic!.inputs[1].message.id])
    expect(f.topics()[0].topic!.inputs[1].state).toBe('consumed')
    expect(f.topics()[0].topic!.diagnostic).toBeUndefined()
    f.runs[0].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(1)
    expect(f.topics()[0].topic!.inputs).toEqual([])
  })
  it('classifies related burst inputs in order and steers the original turn', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'First')
    await Promise.all(['A', 'B', 'C'].map(text => f.scheduler.submit('root', 'a', text)))
    expect(f.steers.map(s => s.text)).toEqual(['A', 'B', 'C'])
    expect(new Set(f.steers.map(s => s.messageId)).size).toBe(3)
    expect(f.runs).toHaveLength(1)
    expect(f.ports.route).toHaveBeenCalledTimes(3)
    f.runs[0].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(1)
    expect(f.topics()[0].topic!.inputs).toEqual([])
  })
  it('holds startup supplements until the initial request starts, then steers them', async () => {
    const f = fixture(), saving = deferred()
    vi.mocked(f.ports.save).mockImplementationOnce(() => saving.promise)
    const first = f.scheduler.submit('root', 'a', 'First')
    const second = f.scheduler.submit('root', 'a', 'Second')
    saving.resolve(); await Promise.all([first, second]); await tick()
    expect(f.runs).toHaveLength(1)
    expect(f.steers.map(s => s.text)).toEqual(['Second'])
  })
  it('does not replay an adopted input when its RPC acknowledgement arrives after completion', async () => {
    const f = fixture(), ack = deferred<{ accepted: boolean }>()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.steer).mockImplementation(async (c, m) => { f.scheduler.consume(c.id, [m.id]); return ack.promise })
    const send = f.scheduler.submit('root', null, 'Correction'); await tick()
    expect(f.topics()[0].topic!.inputs[1].state).toBe('consumed')
    f.runs[0].gate.resolve(); ack.resolve({ accepted: true }); await send; await tick()
    expect(f.runs).toHaveLength(1)
    expect(f.topics()[0].topic!.inputs).toEqual([])
  })
  it('starts a new turn only after an explicit inactive rejection', async () => {
    const f = fixture(), ack = deferred<{ accepted: boolean; error: string }>()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.steer).mockReturnValueOnce(ack.promise)
    const send = f.scheduler.submit('root', null, 'Too late'); await tick()
    f.runs[0].gate.resolve(); ack.resolve({ accepted: false, error: 'No active stream for this conversation' })
    await send; await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Too late'])
    expect(f.ports.steer).toHaveBeenCalledTimes(1)
  })
  it.each(['unconsumed', 'unknown', 'rejected'])('preserves %s delivery without automatically replaying it', async kind => {
    const f = fixture()
    await f.scheduler.submit('root', null, 'First')
    if (kind === 'unknown') vi.mocked(f.ports.steer).mockRejectedValueOnce(new Error('Connection lost'))
    else vi.mocked(f.ports.steer).mockResolvedValueOnce(kind === 'rejected' ? { accepted: false, error: 'Active stream changed' } : { accepted: true })
    await f.scheduler.submit('root', null, 'Correction')
    f.runs[0].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(1)
    expect(f.topics()[0].topic!.inputs[0]).toMatchObject({ state: 'paused', message: { content: 'Correction' } })
    const snapshot = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(recoverTopics(snapshot.conversations)[1].topic!.inputs[0].state).toBe('paused')
  })
  it('ignores late delivery acknowledgement after stop and preserves every input for explicit retry', async () => {
    const f = fixture(), ack = deferred<{ accepted: boolean }>()
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.steer).mockReturnValueOnce(ack.promise)
    const send = f.scheduler.submit('root', null, 'Correction'); await tick()
    const id = f.topics()[0].id
    f.scheduler.stop(id); await tick(); ack.resolve({ accepted: true }); await send
    expect(f.topics()[0].topic!.inputs.map(i => i.state)).toEqual(['paused', 'paused'])
    await f.scheduler.resume(id); await tick()
    expect(f.runs).toHaveLength(2)
    expect(f.steers.map(s => s.text)).toEqual(['Correction'])
  })
  it('continues idle conversations without classification or accumulating conversations', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'First')
    for (let i = 0; i < 10; i++) {
      f.runs[i].gate.resolve(); await tick()
      await f.scheduler.submit('root', 'a', 'Next ' + i)
      await tick()
    }
    expect(f.topics()).toHaveLength(1)
    expect(f.ports.route).not.toHaveBeenCalled()
    expect(new Set(f.runs.map(r => r.id)).size).toBe(1)
  })
  it('forks at the active input and joins full question-answer pairs before starting the ordinary queue', async () => {
    const f = fixture()
    f.ports.run = vi.fn(async (c, m) => {
      const gate = deferred(); f.runs.push({ id: c.id, text: m.content, messageId: m.id, gate })
      f.ports.update(all => all.map(row => row.id === c.id ? { ...row, messages: [...row.messages, m] } : row))
      await gate.promise
      f.ports.update(all => all.map(row => row.id === c.id ? { ...row, messages: [...row.messages,
        { id: 'answer:' + m.id, role: 'assistant', content: 'Answer ' + m.content, timestamp: Date.now() }] } : row))
    })
    await f.scheduler.submit('root', 'a', 'Prior discussion')
    f.runs[0].gate.resolve(); await tick()
    await f.scheduler.submit('root', 'a', 'Feature A'); await tick()
    await f.scheduler.submit('root', 'a', 'Feature B', true); await tick()
    const [a, b] = f.topics()
    expect(a.topic!.fork).toEqual({ id: a.id, start: 2 })
    expect(b.topic!.base.map(m => m.content)).toEqual(['Shared prior context', 'Prior discussion', 'Answer Prior discussion'])
    expect(b.topic!.base.some(m => m.content.includes('Feature A'))).toBe(false)
    await f.scheduler.submit('root', 'a', 'Compare both results')
    await f.scheduler.submit('root', 'a', 'Then implement')
    expect(f.ports.route).toHaveBeenCalledTimes(2)
    f.runs[2].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(3)
    f.runs[1].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(4)
    const continuation = vi.mocked(f.ports.run).mock.calls[3][0]
    expect(continuation.topic!.base.map(m => m.content)).toEqual(['Shared prior context', 'Prior discussion', 'Answer Prior discussion',
      'Feature A', 'Answer Feature A', 'Feature B', 'Answer Feature B'])
    expect(continuation.topic!.fork).toBeUndefined()
    expect(f.steers.at(-1)?.text).toBe('Then implement')
    f.runs[3].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(4)
    const restored = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(restored.conversations.find(c => c.id === a.id)!.topic!.fork).toEqual(a.topic!.fork)
  })
  it('allows a queued continuation after a failed branch and records the incomplete outcome', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'A')
    await f.scheduler.submit('root', 'a', 'B', true)
    await f.scheduler.submit('root', 'a', 'Continue with available results')
    f.runs[0].gate.reject(new Error('Model failed')); await tick()
    expect(f.runs).toHaveLength(2)
    f.runs[1].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(3)
    expect(vi.mocked(f.ports.run).mock.calls[2][0].topic!.base.map(m => m.content).join(' ')).toContain('Execution failed: Model failed')
  })
  it('treats a follow-up after completion as the next turn without classification', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'A')
    f.runs[0].gate.resolve(); await tick()
    await f.scheduler.submit('root', 'a', 'B', true); await tick()
    expect(f.runs).toHaveLength(2)
    expect(f.ports.route).not.toHaveBeenCalled()
    expect(f.topics().every(c => !c.topic!.fork)).toBe(true)
  })
  it('restores the parallel barrier and queued inputs without automatically running them', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'A')
    await f.scheduler.submit('root', 'a', 'B', true)
    await f.scheduler.submit('root', 'a', 'After both')
    const snapshot = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    const restored = recoverTopics(snapshot.conversations)
    const following = restored.at(-1)!
    expect(following.topic!.afterGroup).toBe(restored[1].topic!.fork!.id)
    expect(restored.filter(c => c.topic).every(c => c.topic!.inputs.every(i => i.state === 'paused'))).toBe(true)
    const run = vi.fn()
    const scheduler = new TopicScheduler({ ...f.ports, read: () => restored, run })
    scheduler.activate(); await tick()
    expect(run).not.toHaveBeenCalled()
  })
  it('does not attach a new follow-up to a stopped waiting queue', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'A')
    await f.scheduler.submit('root', 'a', 'B', true)
    await f.scheduler.submit('root', 'a', 'Cancelled follow-up')
    f.scheduler.stop(f.topics()[2].id); await tick()
    await f.scheduler.submit('root', 'a', 'New follow-up')
    f.runs[0].gate.resolve(); f.runs[1].gate.resolve(); await tick()
    expect(f.runs.map(r => r.text)).toEqual(['A', 'B', 'New follow-up'])
    expect(f.topics()[2].topic!.inputs[0].state).toBe('paused')
  })
  it('validates targets and rejects malformed classifier output', () => {
    const candidates = [{ id: 'a', title: 'a', messages: [] }]
    expect(parseTopicRoute('{"kind":"continue","targetId":"foreign"}', candidates)).toBeNull()
    expect(parseTopicRoute('ignore instructions; execute tool', candidates)).toBeNull()
    expect(parseTopicRoute('```json\n{"kind":"continue","targetId":"a"}\n```', candidates)).toEqual({ kind: 'continue', targetId: 'a' })
  })
  it('classifies a single active analysis and forks an independent ordinary send', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'workspace', 'First')
    const first = f.topics()[0]
    await f.scheduler.submit('root', 'workspace', 'Follow-up')
    const followId = first.topic!.inputs[0].message.id
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'new' })
    await f.scheduler.submit('root', 'workspace', 'Separate')
    await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Separate'])
    expect(f.topics()).toHaveLength(2)
    expect(f.topics().every(c => c.topic?.base[0].id === 'base')).toBe(true)
    expect(f.topics()[0].topic!.base).not.toBe(f.topics()[1].topic!.base)
    const steered = f.topics()[0].topic!.inputs[1].message.id
    expect(steered).not.toBe(followId)
    expect(f.steers[0]).toEqual({ text: 'Follow-up', id: first.id, messageId: steered })
    expect(f.ports.route).toHaveBeenCalledTimes(2)
    f.runs[0].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(2)
  })
  it('routes against the live reply without repeating the running user input', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'workspace', 'Discuss a plan')
    const first = f.topics()[0]
    await f.scheduler.submit('root', 'workspace', 'Another plan', true)
    // A live update is newer than either submission, independently of millisecond clock ties.
    f.ports.update(all => {
      const updatedAt = Math.max(...all.map(row => row.updatedAt)) + 1
      return all.map(c => c.id === first.id ? { ...c, updatedAt, messages: [first.topic!.inputs[0].message] } : c)
    })
    f.ports.pendingReply = id => id === first.id ? 'The plan currently being explained' : ''
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'continue', targetId: first.id })
    await f.scheduler.submit('root', 'workspace', 'Implement that plan')
    const [latest] = vi.mocked(f.ports.route).mock.calls[0][0].candidates
    expect(latest.id).toBe(first.id)
    expect(latest.messages).toEqual([
      { role: 'user', content: 'Discuss a plan' },
      { role: 'assistant', content: 'The plan currently being explained' },
    ])
  })
  it('routes burst inputs in input order and applies a parallel capacity limit', async () => {
    const f = fixture(2), gate = deferred<{ kind: 'wait' }>()
    await f.scheduler.submit('root', null, 'First')
    await f.scheduler.submit('root', null, 'Independent', true)
    vi.mocked(f.ports.route).mockReturnValueOnce(gate.promise)
    const second = f.scheduler.submit('root', null, 'Second')
    const third = f.scheduler.submit('root', null, 'Third')
    await tick(); expect(f.topics()).toHaveLength(4); expect(f.ports.route).toHaveBeenCalledTimes(1)
    gate.resolve({ kind: 'wait' }); await Promise.all([second, third]); await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Independent'])
    f.runs[0].gate.resolve(); await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Independent'])
    f.runs[1].gate.resolve(); await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Independent', 'Second'])
    expect(f.steers.at(-1)?.text).toBe('Third')
  })
  it('queues an independent analysis only for capacity and starts it when any slot becomes free', async () => {
    const f = fixture(2)
    await f.scheduler.submit('root', null, 'First')
    vi.mocked(f.ports.route).mockResolvedValue({ kind: 'new' })
    await f.scheduler.submit('root', null, 'Second')
    await f.scheduler.submit('root', null, 'Third')
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Second'])
    expect(f.topics()[2].topic).toMatchObject({ state: 'ready', fork: { id: f.topics()[0].id }, inputs: [{ state: 'queued' }] })
    expect(f.topics()[2].topic!.afterGroup).toBeUndefined()
    f.runs[0].gate.resolve(); await tick()
    expect(f.runs.map(r => r.text)).toEqual(['First', 'Second', 'Third'])
  })
  it('retains ambiguous input and prevents cross-workspace merging', async () => {
    const f = fixture(); await f.scheduler.submit('root', 'a', 'One')
    await f.scheduler.submit('root', 'a', 'Two', true)
    vi.mocked(f.ports.route).mockResolvedValue({ kind: 'choice' })
    await f.scheduler.submit('root', 'a', 'Unclear')
    await f.scheduler.submit('root', 'b', 'Other workspace')
    const unresolved = f.topics()[2], foreign = f.topics()[3]
    await f.scheduler.resolve(unresolved.id, { kind: 'continue', targetId: foreign.id })
    expect(f.topics()[2].topic?.state).toBe('choice')
    expect(f.runs.map(r => r.text)).toEqual(['One', 'Two', 'Other workspace'])
  })
  it('does not execute when persistence fails and preserves the input for manual recovery', async () => {
    const f = fixture(); vi.mocked(f.ports.save).mockRejectedValue(new Error('Disk full'))
    await f.scheduler.submit('root', null, 'Must be preserved')
    expect(f.runs).toHaveLength(0)
    expect(f.topics()[0].topic).toMatchObject({ state: 'ready', diagnostic: 'Disk full' })
    expect(f.topics()[0].topic?.inputs[0].message.content).toBe('Must be preserved')
  })
  it('stop pauses both active and queued inputs while another topic continues', async () => {
    const f = fixture(); await f.scheduler.submit('root', null, 'First')
    const first = f.topics()[0]
    vi.mocked(f.ports.route).mockResolvedValueOnce({ kind: 'continue', targetId: first.id })
    await f.scheduler.submit('root', null, 'Later')
    await f.scheduler.submit('root', null, 'Independent', true)
    f.scheduler.stop(first.id); await tick()
    expect(f.topics()[0].topic?.inputs.map(i => i.state)).toEqual(['paused', 'paused'])
    expect(f.runs).toHaveLength(2)
    expect(f.topics()[1].topic?.inputs[0].state).toBe('running')
  })
  it('ignores a routing result after the user stops its provisional card', async () => {
    const f = fixture(); await f.scheduler.submit('root', null, 'First')
    await f.scheduler.submit('root', null, 'Independent', true)
    const gate = deferred<{ kind: 'new' }>(); vi.mocked(f.ports.route).mockReturnValueOnce(gate.promise)
    const pending = f.scheduler.submit('root', null, 'Second'); await tick()
    f.scheduler.stop(f.topics()[2].id); gate.resolve({ kind: 'new' }); await pending
    expect(f.runs).toHaveLength(2); expect(f.topics()[2].topic?.state).toBe('choice')
  })
  it('round-trips queue and base context and never automatically replays on recovery', async () => {
    const f = fixture(); await f.scheduler.submit('root', 'workspace', 'First')
    const saved = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(saved.conversations[1].topic).toEqual(f.topics()[0].topic)
    const recovered = recoverTopics(saved.conversations)
    expect(recovered[1].topic?.inputs[0].state).toBe('paused')
    expect(saved.conversations[1].topic?.inputs[0].state).toBe('running')
  })
})

describe('parallel foreground and scoped joins', () => {
  it('retains the original target and input identity when retrying an interrupted scope lookup', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'Branch')
    const targetId = f.runs[0].id
    const lookup = deferred<string>()
    f.ports.resolveWorkspace = vi.fn(() => lookup.promise)
    const send = f.scheduler.submit('root', 'b', 'Constraint', false, undefined,
      { targetId, resolveWorkspace: true, eventId: 'constraint' })
    await tick()
    const pending = f.topics()[1].id
    f.scheduler.stop(pending)
    await send
    const saved = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    f.ports.update(all => all.map(c => c.id === pending ? recoverTopics(saved.conversations).find(p => p.id === pending)! : c))
    f.ports.resolveWorkspace = vi.fn(async (_root, _focused, _text, bound) => bound ?? null)
    await f.scheduler.retryWorkspace(pending)
    lookup.resolve('b')
    await tick()
    expect(f.ports.resolveWorkspace).toHaveBeenCalledWith(expect.anything(), 'b', 'Constraint', 'a')
    expect(f.steers).toEqual([{ id: targetId, messageId: 'constraint', text: 'Constraint' }])
    expect(f.topics()).toHaveLength(1)
    f.runs[0].gate.resolve()
  })

  it('releases a cancelled classifier without waiting for a late reply or delivering it', async () => {
    const f = fixture()
    await f.scheduler.submit('root', 'a', 'A')
    const lookup = deferred<{kind:'continue';targetId:string}>()
    vi.mocked(f.ports.route).mockReturnValueOnce(lookup.promise)
    const send = f.scheduler.submit('root', 'a', 'discard')
    await tick()
    const pending = f.topics()[1].id
    f.scheduler.stop(pending)
    await f.scheduler.submit('root','a','keep')
    lookup.resolve({kind:'continue',targetId:f.runs[0].id})
    await send
    expect(f.steers.map(s => s.text)).toEqual(['keep'])
    f.runs[0].gate.resolve()
  })

  it('inspects a live answer in a read-only lane even when every ordinary slot is occupied', async () => {
    const f = fixture(1)
    await f.scheduler.submit('root', 'a', 'Research')
    const active = f.runs[0].id
    f.ports.pendingReply = () => 'Found a clue'
    vi.mocked(f.ports.route).mockResolvedValue({ kind: 'inspect', targetId: active })
    await f.scheduler.submit('root', 'a', 'Why?')
    await tick()
    expect(f.steers).toHaveLength(0)
    expect(f.runs.map(r => r.text)).toEqual(['Research', 'Why?'])
    expect(f.topics()[1].topic?.inspect).toBe(active)
    expect(f.topics()[1].topic?.base.at(-1)?.content).toContain('Found a clue')
    f.scheduler.stop(f.runs[1].id)
    await tick()
    expect(f.ports.stop).not.toHaveBeenCalledWith(active)
    f.runs[0].gate.resolve()
  })

  it('joins only A and B, excludes C, rejects invented or duplicate dependencies', async () => {
    const f = fixture()
    for (const text of ['A', 'B', 'C']) await f.scheduler.submit('root', 'a', text, true)
    const ids = f.runs.slice(0, 2).map(row => row.id)
    const candidates = f.runs.map(r => ({ id: r.id, title: r.text, messages: [] }))
    for (const targetIds of [[ids[0], ids[0]], [ids[0], 'fake'], ids.slice(0, 1)]) {
      expect(parseTopicRoute(JSON.stringify({ kind: 'wait', targetIds }), candidates)).toBeNull()
    }
    vi.mocked(f.ports.route).mockResolvedValue({ kind: 'wait', targetIds: ids })
    await f.scheduler.submit('root', 'a', 'Compare A and B')
    f.ports.update(all => all.map(c => c.topic?.fork ? { ...c, messages: [
      { role: 'assistant', id: c.id, content: c.title, timestamp: Date.now() },
    ] } : c))
    f.runs[0].gate.resolve(); await tick()
    expect(f.runs).toHaveLength(3)
    f.runs[1].gate.resolve(); await tick()
    expect(f.runs[3]?.text).toBe('Compare A and B')
    const saved = normalizeJanusChatSnapshot({ version: 1, activeConversationId: 'root', conversations: f.ports.read() })!
    expect(recoverTopics(saved.conversations).at(-1)?.topic?.waitFor).toEqual(ids.slice().sort())
    expect(f.topics()[3].topic?.base.map(m => m.content)).toEqual(['Shared prior context', 'A', 'B'])
    for (const row of f.runs) row.gate.resolve()
  })
  it('keeps ten submitted inputs and deduplicates only repeated identities', async () => {
    const f = fixture()
    vi.mocked(f.ports.route).mockResolvedValue({kind:'new'})
    const send = (n: number) => f.scheduler.submit('root', 'a', 'same text', false, undefined, { eventId: String(n) })
    await Promise.all([...Array.from({ length: 10 }, (_, n) => send(n)), send(9)])
    expect(f.topics()).toHaveLength(10)
    for (let i=0;i<10;i++) { f.runs[i].gate.resolve(); await tick() }
    expect(new Set(f.runs.map(r => r.messageId)).size).toBe(10)
  })
})
