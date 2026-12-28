// weave:workbench-conversation-agent-monitor
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agyTranscript } from '../../src/main/sessions/agy-sessions'
import type { AgyAcp } from '../../src/main/terminal/agy-acp'
import { AgySubagents } from '../../src/main/terminal/agy-subagents'
import { ClaudeChildRestore, ClaudeSubagents } from '../../src/main/terminal/claude-subagents'
import { conversationState } from '../../src/main/terminal/conversation-session'
import { DshSubagents } from '../../src/main/terminal/dsh-subagents'
import { childHistory } from '../../src/main/terminal/native-subagents'
import { OpenCodeSubagents } from '../../src/main/terminal/opencode-subagents'
import type { ConversationItem, ConversationSnapshot } from '../../src/shared/conversation-display'
import type { SubagentRequest } from '../../src/shared/conversation-subagents'

const owner = { rootThreadId: 'root', parentTurnId: 'turn', threadId: 'child', controlEpoch: 3 }
const read = { ...owner, type: 'read', history: { type: 'page', threadId: 'child' } } as const
const send = { ...owner, type: 'send', text: 'check again', target: { mode: 'start', turnId: 'one' } } as const
const bound = () => true
const state = (): ConversationSnapshot => ({ ...conversationState('test', 'opencode', { submit: true }),
  threadId: 'root', turnId: 'turn', controlEpoch: 3, connection: 'ready', mode: 'conversation' })

describe('Native child history', () => {
  it('follows item identities across arrivals, verifies text versions and rejects invalid positions', () => {
    const items: ConversationItem[] = Array.from({ length: 131 }, (_, i) => ({ id: 'row:' + i, turnId: 'one',
      type: 'agentMessage', text: i === 130 ? 'x'.repeat(35_000) : 'answer ' + i, status: 'completed' }))
    const page = (cursor?: string) => {
      const result = childHistory(items, { ...read.history, cursor })
      if (result.type !== 'page') throw new Error('missing page')
      return result
    }
    const tail = page()
    expect(tail.items[0].id).toBe('row:71')
    expect(tail.items.at(-1)).toMatchObject({ textLength: 35_000, truncated: true, text: 'x'.repeat(4000) })
    items.push({ ...items[0], id: 'arrival' })
    const older = page(tail.olderCursor!)
    expect(older.items.at(-1)?.id).toBe('row:70')
    expect(page(older.newerCursor!).items).toEqual(tail.items)
    expect(page(older.olderCursor!).olderCursor).toBeNull()
    expect(() => page('123')).toThrow()
    expect(() => page('<deleted')).toThrow()
    const request = { type: 'text', threadId: 'child', itemId: 'row:130', turnId: 'one', offset: 16_000 } as const
    const chunk = childHistory(items, request)
    if (chunk.type !== 'text') throw new Error('missing text')
    expect(chunk).toMatchObject({ offset: 16_000, previousOffset: 0, nextOffset: 32_000, total: 35_000 })
    expect(childHistory(items, { ...request, offset: 32_000, version: chunk.version })).toMatchObject({ text: 'x'.repeat(3000), nextOffset: null })
    items[130].text += 'changed'
    expect(() => childHistory(items, { ...request, version: chunk.version })).toThrow()
    expect(() => childHistory(items, { ...request, offset: -1 })).toThrow()
    expect(() => childHistory(items, { ...request, turnId: 'other' })).toThrow()
  })
})

describe('Native routing and DSH', () => {
  it('keeps live reads outside the mutation budget without replaying writes or stalling the main session', async () => {
    const source = readFileSync('src/main/terminal/native-bridge.js', 'utf8').replace(/^import .*\r?\n/gm, '').replace('export function bridge', 'function bridge')
    let tick!: () => void, calls = 0, overflow = false
    const command = (id: string, type: string) => ({ id, type, sessionId: 'root' })
    const send = command('write', 'child-send')
    const host = {
      endpoint: 'fixture', token: 'fixture', randomUUID, AbortSignal,
      setInterval: (loop: () => void) => { tick = loop; return { unref() {} } }, clearInterval,
      fetch: async (_url: string, init: { body: string }) => {
        const data = JSON.parse(init.body)
        overflow ||= data.overflow
        const index = ++calls
        const commands = index === 1 ? [send, ...Array.from({ length: 2501 }, (_, i) => command('read:' + i, 'child-read'))] :
          index === 2 ? [send, command('root-input', 'send')] : [send]
        return { ok: true, json: () => ({ seq: 1, acks: data.acks.map((a: { id: string }) => a.id), commands }) }
      },
    }
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const writes: string[] = []
    let reads = 0
    const bridge = runInNewContext(source + '\nbridge', host)
    const link = bridge(async (c: { type: string }) => {
      if (c.type === 'child-read') { reads++; return gate }
      writes.push(c.type)
    })
    link.emit({ type: 'session', sessionId: 'root' })
    for (let i = 0; i < 4; i++) {
      tick()
      await new Promise(resolve => setImmediate(resolve))
      if (i === 1) release()
    }
    link.stop()
    expect(calls).toBe(4)
    expect(overflow).toBe(false)
    expect(reads).toBe(2501)
    expect(writes).toEqual(['child-send', 'send'])
  })

  const event = { sessionId: 'root', threadId: 'child', parentTurnId: 'turn', mode: 'continuable', title: 'Inspect', status: 'completed' } as const
  it('requires an owned child, the active control epoch and a matching history identity', async () => {
    const snapshot = state(), call = vi.fn(async () => ({ type: 'sent', turnId: 'two' }))
    const children = new DshSubagents(snapshot, vi.fn(), bound, call)
    children.observe({ ...event, sessionId: 'other' })
    children.observe({ ...event, parentTurnId: 'old' })
    children.observe({ ...event, threadId: '../other' })
    expect(snapshot.subagents).toBeUndefined()
    children.observe(event)
    const bad: SubagentRequest[] = [{ ...read, history: { ...read.history, threadId: 'sibling' } }, { ...send, threadId: 'unknown' },
      { ...send, controlEpoch: 2 }, { ...send, parentTurnId: 'other' }, { ...send, rootThreadId: 'other' },
      { ...read, history: { ...read.history, cursor: 'https://example.org' } },
      { ...send, text: ' ' }, { ...send, text: 'x'.repeat(32_001) }]
    for (const req of bad) expect(await children.request(req, bound)).toEqual({ type: 'blocked' })
    expect(await children.request(send, () => false)).toEqual({ type: 'blocked' })
    snapshot.needsTerminal = true
    expect(await children.request(send, bound)).toEqual({ type: 'blocked' })
    snapshot.needsTerminal = false
    children.observe({ ...event, status: 'waiting' })
    expect(await children.request(send, bound)).toEqual({ type: 'blocked' })
    expect(call).not.toHaveBeenCalled()
  })
  it('lets siblings progress independently and never replays an unconfirmed message', async () => {
    const snapshot = state()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const call = vi.fn(async (command: { id: string; threadId?: unknown }) => {
      if (command.threadId === 'child') await gate
      return { type: 'sent', turnId: 'two' }
    })
    const children = new DshSubagents(snapshot, vi.fn(), bound, call)
    children.observe(event)
    children.observe({ ...event, threadId: 'sibling' })
    const first = children.request(send, bound)
    expect(await children.request(send, bound)).toEqual({ type: 'blocked' })
    expect(await children.request({ ...send, threadId: 'sibling', text: 'second' }, bound)).toEqual({ type: 'sent', turnId: 'two' })
    children.reset()
    children.observe(event)
    release()
    expect(await first).toEqual({ type: 'unknown' })
    expect(call.mock.calls.map(([c]) => c)).toMatchObject([{ threadId: 'child', text: send.text }, { threadId: 'sibling', text: 'second' }])
  })
  it('shows one-shot tasks as history only, even when the runtime offers an input target', async () => {
    const call = vi.fn(async () => ({ type: 'history', history: { ...read.history, items: [] }, target: send.target }))
    const children = new DshSubagents(state(), vi.fn(), bound, call)
    children.observe({ ...event, mode: 'one-shot' })
    expect(await children.request(read, bound)).toMatchObject({ readOnly: true, target: null })
    expect(await children.request(send, bound)).toEqual({ type: 'blocked' })
    expect(call).toHaveBeenCalledOnce()
  })
})

describe('OpenCode direct children', () => {
  const root = { id: 'root', projectID: 'project' }
  const tool = (id: string) => ({ id: 'call_' + id, name: 'subagent', type: 'tool',
    state: { status: 'completed', input: { description: 'Inspect ' + id }, metadata: { sessionID: id } } })
  const user = { id: 'turn', type: 'user' }
  function fixture() {
    const snapshot = state()
    const record = { id: 'record', type: 'assistant', content: [tool('child')] }
    const info = { id: 'child', parentID: 'root', projectID: 'project', time: { idle: 2, busy: 1 }, outcome: 'succeeded' }
    const page = [{ id: 'idle', type: 'idle' }, { id: 'a', type: 'assistant', time: { created: 10, completed: 11 },
      content: [{ type: 'reasoning', text: 'private' }, { type: 'text', text: 'done' }] }, { id: 'one', type: 'user', text: 'task' }]
    const forms: string[] = [], writes: string[] = []
    const api = vi.fn(async (path: string, body?: unknown) => {
      if (body) {
        writes.push(path)
        return { data: { id: 'two', type: 'user', sessionID: 'sibling', payload: { text: send.text } } }
      }
      if (path === '/api/session/root/message/record') return { data: record }
      if (path.includes('/message?')) return { data: page }
      if (path.endsWith('/form')) return { data: forms }
      if (path.endsWith('/permission')) return { data: [] }
      if (path.endsWith('/fork')) return { data: { ...info, id: 'fork', fork: true } }
      if (path.endsWith('/foreign')) return { data: { ...info, id: 'foreign', parentID: 'another' } }
      if (path.endsWith('/outside')) return { data: { ...info, id: 'outside', projectID: 'outside' } }
      return { data: info }
    })
    const children = new OpenCodeSubagents(snapshot, vi.fn(), bound, api)
    const observe = () => children.observe(root, [user, record])
    const request = (req: SubagentRequest) => children.request(req, bound)
    return { snapshot, children, record, info, page, forms, api, writes, observe, request }
  }
  it('rejects fork and foreign rows, continuations and IDs found only in output', async () => {
    const { record, snapshot, api, observe, request } = fixture()
    record.content.push(tool('fork'), tool('foreign'), tool('outside'))
    Object.assign(record.content, { 4: { ...tool('fake'), state: { status: 'completed', content: [{ text: 'sessionID=fake' }] } },
      5: { ...tool('continue'), state: { ...tool('continue').state, input: { sessionID: 'continue' } } } })
    observe()
    await vi.waitFor(() => expect(snapshot.subagents?.map(a => a.threadId)).toEqual(['child']))
    expect(api).toHaveBeenCalledTimes(4)
    const result = await request(read)
    expect(result).toMatchObject({ type: 'history', target: send.target, history: { items: [{ text: 'task' }, { text: 'done' }] } })
  })
  it('checks live permissions, source and latest turn just before delivery, and requires an exact receipt', async () => {
    const { snapshot, forms, record, info, page, observe, request, writes } = fixture()
    observe()
    await vi.waitFor(() => expect(snapshot.subagents).toHaveLength(1))
    forms.push('question')
    expect(await request(read)).toMatchObject({ status: 'waiting', target: null })
    expect(await request(send)).toEqual({ type: 'blocked' })
    forms.pop()
    page[2].id = 'new'
    expect(await request(send)).toEqual({ type: 'blocked' })
    page[2].id = 'one'
    info.parentID = 'other'
    expect(await request(send)).toEqual({ type: 'blocked' })
    info.parentID = 'root'
    record.content = []
    expect(await request(send)).toEqual({ type: 'blocked' })
    record.content = [tool('child')]
    expect(await request(send)).toEqual({ type: 'unknown' })
    expect(writes).toEqual(['/api/session/child/prompt'])
  })
  it('retains the original parent on continuation and detects a pending question without opening the child', async () => {
    const { snapshot, children, forms, info, observe } = fixture()
    observe()
    await vi.waitFor(() => expect(snapshot.subagents).toHaveLength(1))
    const part = tool('child')
    Object.assign(part.state.input, { sessionID: 'child' })
    info.time.busy = 3
    forms.push('question')
    children.observe(root, [{ ...user, id: 'second' }, { id: 'new', type: 'assistant', content: [{ ...part, id: 'follow' }] }])
    await vi.waitFor(() => expect(snapshot.subagents).toMatchObject([{ status: 'waiting', parentTurnId: 'turn' }]))
  })
  it('finds the user before a long run, preserving turn and original text across provider pages', async () => {
    const snapshot = state(), { record, info } = fixture()
    const first = { type: 'user', id: 'one', text: 'start' }
    const replies = Array.from({ length: 125 }, (_, i) => ({ id: 'm' + i, type: 'assistant', time: { created: i, completed: i + 1 },
      content: [{ type: 'text', text: i === 110 ? 'a'.repeat(5000) : 'r' + i }] })).reverse()
    const api = vi.fn(async (path: string) => {
      if (path.endsWith('/child')) return { data: info }
      if (path.endsWith('type=user')) return { data: [first] }
      if (path.endsWith('cursor=opaque%2F2')) return { data: [...replies.slice(99), first] }
      if (path.endsWith('order=desc')) return { data: [{ type: 'idle' }, ...replies.slice(0, 99)], cursor: { next: 'opaque/2' } }
      return { data: [] }
    })
    const children = new OpenCodeSubagents(snapshot, vi.fn(), bound, api)
    children.observe(root, [user, record])
    await vi.waitFor(() => expect(snapshot.subagents).toHaveLength(1))
    const tail = await children.request(read, bound)
    if (tail.type !== 'history' || tail.history.type !== 'page') throw new Error('missing history')
    expect(tail.target).toEqual(send.target)
    expect(tail.history.items).toHaveLength(60)
    expect(tail.history.items.every(i => i.turnId === 'one')).toBe(true)
    expect(tail.history.olderCursor).toBe('<m65:0')
    const older = await children.request({ ...read, history: { ...read.history, cursor: tail.history.olderCursor! } }, bound)
    if (older.type !== 'history' || older.history.type !== 'page') throw new Error('missing older history')
    expect(older.history.items[0]).toMatchObject({ turnId: 'one', text: 'r5' })
    expect(older.history.newerCursor).toBe('>m64:0')
    const full = await children.request({ ...read, history: { type: 'text', threadId: 'child', turnId: 'one', itemId: 'm110:0', offset: 0 } }, bound)
    expect(full).toMatchObject({ history: { text: 'a'.repeat(5000) } })
    expect(api.mock.calls.some(([path]) => path.includes('m65'))).toBe(false)
  })
})

describe('Claude child recovery', () => {
  const dirs: string[] = []
  afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))) })
  it('only pairs native Agent calls with an unambiguous success in the same parent transcript', () => {
    const history = new ClaudeChildRestore('root')
    const tool = { id: 'call', type: 'tool_use', name: 'Agent', input: { description: 'Inspect' } }
    const result = { type: 'tool_result', tool_use_id: 'call' }
    const source = { sessionId: 'root', type: 'assistant', message: { content: [null, tool] } }
    const answer = { sessionId: 'root', type: 'user', message: { content: [result] }, toolUseResult: { agentId: 'child', status: 'completed' } }
    history.observe(answer, 1)
    history.observe(source, 2)
    history.observe({ ...answer, sessionId: 'foreign' }, 2)
    history.observe({ ...answer, isSidechain: true }, 2)
    history.observe({ ...answer, message: { content: [result, { ...result, tool_use_id: 'other' }] } }, 2)
    expect(history.rows.size).toBe(0)
    history.observe(answer, 3)
    expect(history.rows.get('child')).toMatchObject({ parentTurnId: 'history:2', title: 'Inspect' })
    history.observe({ ...answer, toolUseResult: { ...answer.toolUseResult, agentId: 'other' } }, 3)
    expect(history.rows.size).toBe(1)
  })
  it('reads only the verified public sidechain, omits internal data and never reactivates restored agents', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'janus-child-'))
    dirs.push(folder)
    const path = join(folder, 'root', 'subagents')
    await mkdir(path, { recursive: true })
    const file = join(path, 'agent-child.jsonl')
    const row = (type: string, uuid: string, content: unknown) => ({ type, sessionId: 'root', agentId: 'child', uuid,
      isSidechain: true, message: { content } })
    const lines = [row('user', 'task', 'check'), row('assistant', 'call', [{ type: 'thinking', thinking: 'private' },
      { type: 'tool_use', name: 'Bash', id: 'tool', input: { command: 'pwd' } }]),
      row('user', 'result', [{ type: 'tool_result', tool_use_id: 'tool', content: 'project' }]),
      { ...row('user', 'meta', 'secret'), isMeta: true }, row('assistant', 'answer', 'done')]
    await writeFile(file, lines.map(line => JSON.stringify(line)).join('\n') + '\n')
    const history = new ClaudeChildRestore('root')
    history.rows.set('child', { threadId: 'child', parentTurnId: 'turn', title: 'Inspect', status: 'completed' })
    const call = vi.fn()
    const children = new ClaudeSubagents(state(), vi.fn(), bound, vi.fn(), call)
    children.restore(history, join(folder, 'root.jsonl'), new Set(['turn']))
    expect(await children.request(read, bound)).toMatchObject({ type: 'history', readOnly: true, target: null,
      history: { items: [{ text: 'check' }, { type: 'commandExecution', text: 'pwd\nproject' }, { text: 'done' }] } })
    expect(await children.request(send, bound)).toEqual({ type: 'blocked' })
    expect(call).not.toHaveBeenCalled()
    await writeFile(file, JSON.stringify({ ...lines[0], sessionId: 'other' }) + '\n')
    await expect(children.request(read, bound)).rejects.toThrow('Wrong Claude child')
  })
})

describe('Antigravity native child binding', () => {
  function field(id: number, input: string | Buffer) {
    const uint = (n: number) => n > 127 ? [128 | n & 127, n >>> 7] : [n]
    const contents = Buffer.from(input)
    return Buffer.concat([Buffer.from([...uint(id * 8 + 2), ...uint(contents.length)]), contents])
  }
  it('requires exact causal fields, protects other workspaces, owns approvals and releases the loaded child on reset', async () => {
    const root = await mkdtemp(join(tmpdir(), 'janus-agy-child-'))
    const parent = randomUUID(), child = randomUUID(), tool = randomUUID()
    const snapshot = state()
    snapshot.threadId = parent
    const transcript = agyTranscript(root, child)
    const row = (value: object) => JSON.stringify({ status: 'DONE', ...value }) + '\n'
    await mkdir(join(root, 'conversations'))
    await mkdir(dirname(transcript), { recursive: true })
    await writeFile(transcript, row({ type: 'SYSTEM_MESSAGE', step_index: 0, content: 'internal' }) +
      row({ source: 'MODEL', type: 'PLANNER_RESPONSE', step_index: 1, content: 'first', tool_calls: [{ name: 'read_file' }] }))
    const db = new DatabaseSync(join(root, 'conversation_summaries.db'))
    const steps = new DatabaseSync(join(root, 'conversations', child + '.db'))
    db.exec('CREATE TABLE conversation_summaries(conversation_id, parent_conversation_id, nesting_depth, status, not_fully_idle, killed, workspace_uris)')
    db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, 1, 'CASCADE_RUN_STATUS_IDLE', 0, 0, '[]')").run(child, parent)
    steps.exec('CREATE TABLE steps(idx, step_type, step_payload)')
    const payload = (sender: string) => {
      const call = Buffer.concat([field(1, tool), field(2, 'invoke_subagent')])
      const origin = field(12, field(1, Buffer.concat([field(1, parent), field(3, call)])))
      const envelope = Buffer.concat([field(2, child), field(3, sender), field(4, 'task ' + tool), origin])
      return field(114, Buffer.concat([field(3, 'agent_message'), field(4, envelope)]))
    }
    steps.prepare('INSERT INTO steps VALUES (0, 101, ?)').run(payload(randomUUID()))
    const sendTo = { rootThreadId: parent, threadId: child }
    const readChild = { ...read, ...sendTo, history: { ...read.history, threadId: child } }
    let finish!: (result: object) => void
    const gate = new Promise<object>(resolve => { finish = resolve })
    const request = vi.fn(async (method: string, args: { sessionId: string }) => {
      expect(args.sessionId).toBe(child)
      if (method === 'session/load') return { sessionId: child }
      if (method !== 'session/prompt') throw new Error(method)
      await appendFile(transcript, row({ type: 'USER_INPUT', step_index: 2, source: 'USER_EXPLICIT', content: '<USER_REQUEST>check again</USER_REQUEST>' }))
      return gate
    })
    const acp = { request } as unknown as AgyAcp
    const access = { root, acp, launch: { cwd: root }, available: bound, claim: vi.fn(), release: vi.fn() }
    let switching = false
    const children = new AgySubagents(snapshot, vi.fn(), () => switching ? undefined : access)
    const call = { name: 'invoke_subagent', status: 'completed', toolCallId: tool, rawInput: { Role: 'Review' } }
    try {
      children.observe('turn', call)
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(snapshot.subagents).toBeUndefined()
      steps.prepare('UPDATE steps SET step_payload=?').run(payload(parent))
      children.observe('turn', call)
      await vi.waitFor(() => expect(snapshot.subagents).toMatchObject([{ threadId: child, title: 'Review' }]))
      snapshot.turnId = null
      expect(await children.request(readChild, bound)).toMatchObject({ target: null, readOnly: true })
      db.prepare('UPDATE conversation_summaries SET workspace_uris=?').run(JSON.stringify([pathToFileURL(root).href]))
      snapshot.turnId = 'stillBusy'
      expect(await children.request(readChild, bound)).toMatchObject({ target: null, readOnly: false })
      snapshot.turnId = null
      const result = await children.request(readChild, bound)
      if (result.type !== 'history' || !result.target) throw new Error('missing target')
      expect(result.history).toMatchObject({ items: [{ text: 'task ' + tool }, { text: 'first' }, { activity: 'read_file' }] })
      expect(request).not.toHaveBeenCalled()
      const directed = { ...send, ...sendTo, target: result.target }
      expect(await children.request(directed, bound)).toMatchObject({ type: 'sent' })
      expect(access.claim).toHaveBeenCalledWith(child)
      expect(children.permission('deny', parent)).toBeUndefined()
      expect(children.permission('first', child)).toBe('Review')
      expect(children.permission('second', child)).toBe('Review')
      expect(children.answered('first')).toBe(true)
      expect(await children.request(readChild, bound)).toMatchObject({ target: null, status: 'waiting' })
      expect(children.answered('second')).toBe(true)
      finish({ stopReason: 'end_turn' })
      await vi.waitFor(() => expect(children.busy).toBe(false))
      expect(await children.request(directed, bound)).toEqual({ type: 'blocked' })
      db.prepare('UPDATE conversation_summaries SET parent_conversation_id=?').run(randomUUID())
      expect(await children.request(readChild, bound)).toEqual({ type: 'blocked' })
      expect(request.mock.calls.map(([method]) => method)).toEqual(['session/load', 'session/prompt'])
      switching = true
      children.reset()
      expect(access.release).toHaveBeenCalledWith(child)
    } finally {
      finish({ stopReason: 'cancelled' })
      children.reset()
      db.close(); steps.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})

