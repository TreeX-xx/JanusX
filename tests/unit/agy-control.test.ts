import { afterEach, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgyConversation } from '../../src/main/terminal/agy-conversation'
import type { AgyObject } from '../../src/main/terminal/agy-acp'

const sessionId = 'faecf113-aa45-4bbe-899c-1ae70c43ec47'
const io = vi.hoisted(() => ({
  ready: () => {}, status: (_frame: AgyObject) => {},
  receive: (_method: string, _params: AgyObject, _id?: number) => {}, lost: (_reason: string) => {},
  transport: [] as string[], replies: vi.fn(), notify: vi.fn(), end: (_result: AgyObject) => {},
}))
vi.mock('../../src/main/terminal/agy-acp', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/main/terminal/agy-acp')>(),
  AgyAcp: class {
    constructor(_: unknown, receive: typeof io.receive, lost: typeof io.lost) { io.receive = receive; io.lost = lost; io.transport.push('open ACP') }
    async request(method: string) {
      if (method === 'initialize') return { protocolVersion: 1 }
      if (method === 'session/prompt') return new Promise<AgyObject>(resolve => { io.end = resolve })
      if (method === 'session/load' || method === 'session/new') return { sessionId }
      throw Error(method)
    }
    reply = io.replies
    notify = io.notify
    async close() { io.transport.push('close ACP') }
  },
}))
vi.mock('../../src/main/terminal/agy-terminal-bridge', () => ({
  AgyTerminalBridge: class {
    constructor(ready: typeof io.ready, status: typeof io.status) { io.ready = ready; io.status = status }
    async prepare() { return { command: '', args: [] } }
    async start(id?: string) { io.transport.push('start TUI ' + (id || '')) }
    async stop() { io.transport.push('stop TUI') }
    async dispose() {}
  },
}))
const controllers: AgyConversation[] = []
afterEach(async () => {
  for (const c of controllers.splice(0)) await c.dispose()
  io.transport.length = 0; io.replies.mockClear(); io.notify.mockClear()
})
async function open(conversation: boolean) {
  const c = new AgyConversation('terminal', () => {})
  controllers.push(c)
  if (conversation) await c.command({ type: 'mode', mode: 'conversation' })
  await c.start({ command: 'agy', args: [], env: {}, cwd: tmpdir(), assetsDir: join(tmpdir(), 'test') })
  io.ready()
  if (conversation) await vi.waitFor(() => expect(c.state.connection).toBe('ready'))
  return c
}
const ask = (id: number) => io.receive('session/request_permission', { sessionId, toolCall: { title: 'Read file', toolCallId: 'tool' },
  options: [{ optionId: 'yes', name: 'Allow once' }, { optionId: 'no', name: 'Deny' }] }, id)

it('binds approvals to their control epoch and reports interruption and disconnection without a success notification', async () => {
  const c = await open(true), events = vi.fn(); c.onEvent = events
  const controlEpoch = c.state.controlEpoch
  await c.command({ type: 'send', text: 'check', commandId: '1', controlEpoch })
  ask(17)
  expect(c.state.approvals[0].choices).toEqual([{ id: 'yes', label: 'Allow once' }, { id: 'no', label: 'Deny' }])
  await expect(c.command({ type: 'approve', requestId: 17, decision: 'no', controlEpoch: controlEpoch - 1 })).rejects.toThrow('Stale')
  await c.command({ type: 'approve', requestId: 17, decision: 'no', controlEpoch })
  await expect(c.command({ type: 'approve', requestId: 17, decision: 'no', controlEpoch })).rejects.toThrow('expired')
  expect(io.replies.mock.calls).toEqual([[17, { outcome: { outcome: 'selected', optionId: 'no' } }]])
  ask(18)
  await c.command({ type: 'interrupt', controlEpoch })
  expect(c.state.agyStopping).toBe(true)
  expect(io.notify).toHaveBeenCalledWith('session/cancel', { sessionId })
  expect(c.state.approvals).toHaveLength(0)
  ask(19); expect(io.replies).toHaveBeenLastCalledWith(19, { outcome: { outcome: 'cancelled' } })
  io.end({ stopReason: 'cancelled' })
  await vi.waitFor(() => expect(c.state.turnId).toBeNull())
  expect(c.state.agyStopping).toBe(false)
  await c.command({ type: 'send', text: 'again', commandId: '2', controlEpoch })
  io.lost('lost connection')
  expect(c.state.connection).toBe('disconnected')
  expect(events.mock.calls.map(args => args[0])).toEqual(['UserPromptSubmit', 'PermissionRequest', 'permission.replied', 'PermissionRequest', 'Interrupt', 'UserPromptSubmit', 'StopFailure'])
})

it('retains native background activity, ignores queued input as approval and transfers an idle session in order', async () => {
  const c = await open(false), events = vi.fn(); c.onEvent = events
  const hook = (name: string, at: number, fields = {}) => io.status({ type: 'hook', name, at, value: { conversationId: sessionId, ...fields } })
  const status = (at: number, fields: AgyObject) => io.status({ type: 'status', at, value: { conversation_id: sessionId, ...fields } })
  hook('SessionStart', 1); hook('PreInvocation', 2); hook('PreInvocation', 3)
  hook('Stop', 1, { fullyIdle: true })
  status(4, { agent_state: 'working', pending_input_count: 1 })
  expect(events.mock.calls.map(args => args[0])).toEqual(['UserPromptSubmit'])
  status(5, { agent_state: 'working', tool_confirmation_pending: true })
  await expect(c.command({ type: 'mode', mode: 'conversation' })).rejects.toThrow('idle')
  status(6, { agent_state: 'working', tool_confirmation_pending: false })
  hook('PreToolUse', 6.1); status(6.2, { agent_state: 'tool_use' }); hook('PostToolUse', 6.3)
  hook('Stop', 7, { fullyIdle: false })
  expect(c.state.backgroundTasks).toBe(1)
  status(8, { agent_state: 'idle', plan_tier: 'Pro', quota: { weekly: { remaining_fraction: 0.6 } },
    cost: { total_usd: 0.2, subagent_usd: 0.01, estimated: true } })
  expect(c.state.agyUsage).toEqual({ observedAt: 8, plan: 'Pro', buckets: [{ id: 'weekly', fraction: 0.6 }],
    cost: { totalUsd: 0.2, subagentUsd: 0.01, estimated: true } })
  await expect(c.command({ type: 'mode', mode: 'conversation' })).rejects.toThrow('idle')
  expect(events.mock.calls.some(args => args[0] === 'Stop')).toBe(false)
  hook('Stop', 9, { fullyIdle: true })
  hook('PreInvocation', 3)
  status(4, { tool_confirmation_pending: true })
  await c.command({ type: 'mode', mode: 'conversation' })
  expect(c.state.threadId).toBe(sessionId)
  await c.command({ type: 'mode', mode: 'terminal' })
  expect(io.transport).toEqual(['start TUI ', 'stop TUI', 'open ACP', 'close ACP', 'start TUI ' + sessionId])
  expect(events.mock.calls.map(args => args[0])).toEqual(['UserPromptSubmit', 'PermissionRequest', 'permission.replied', 'Notification', 'permission.replied', 'Stop'])
})
