import { expect, it, onTestFinished, vi } from 'vitest'
import { DesktopCodexConversation } from '../../src/main/terminal/codex-conversation'

const meta = { codex_approval_kind: 'mcp_tool_call', tool_name: 'hello', persist: ['session', 'always'] }
const params = { threadId: 'main', turnId: 'first', serverName: 'probe', mode: 'form', _meta: meta,
  requestedSchema: { type: 'object', properties: {} } }

function fixture() {
  const c = new DesktopCodexConversation('desktop', () => {})
  onTestFinished(() => c.dispose())
  const wire = c as any
  wire.attach({ id: 'main', turns: [] })
  c.state.mode = 'conversation'
  const send = vi.spyOn(wire, 'send').mockImplementation(() => {})
  const receive = (changes: object = {}) => wire.receive({ id: 0, method: 'mcpServer/elicitation/request', params: { ...params, ...changes } })
  const decide = (decision: string) => c.command({ type: 'approve', requestId: 0, decision, controlEpoch: c.state.controlEpoch })
  return { c, wire, send, receive, decide }
}

it.each([
  ['accept', 'accept', null],
  ['acceptForSession', 'accept', { persist: 'session' }],
  ['acceptAlways', 'accept', { persist: 'always' }],
  ['cancelTool', 'cancel', { codex_approval_cancellation_reason: 'user' }],
] as const)('returns the native MCP result for %s exactly once', async (decision, action, _meta) => {
  const { c, wire, send, receive, decide } = fixture()
  receive()
  receive()
  expect(c.state.approvals).toHaveLength(1)
  expect(c.state.needsTerminal).toBe(false)
  expect(wire.acceptsNativeCommand({ id: 0, result: { action } })).toBe(false)
  await decide(decision)
  expect(send).toHaveBeenCalledWith({ id: 0, result: { action, content: null, _meta } })
  receive() // The original RPC is still resolving.
  expect(c.state.approvals).toHaveLength(0)
  await expect(decide(decision)).rejects.toThrow('no longer pending')
  expect(send).toHaveBeenCalledTimes(1)
})

it('does not invent a persistent grant or keep a terminal-resolved decision', async () => {
  const { c, wire, send, receive, decide } = fixture()
  receive({ threadId: 'foreign' })
  expect(c.state.approvals).toHaveLength(0)
  receive({ _meta: { ...meta, persist: ['session'] } })
  expect(c.state.approvals[0].choices?.map(row => row.id)).toEqual(['accept', 'acceptForSession', 'cancelTool'])
  await expect(decide('acceptAlways')).rejects.toThrow('Invalid approval')
  await c.command({ type: 'mode', mode: 'terminal' })
  expect(wire.acceptsNativeCommand({ id: 0, result: { action: 'accept' } })).toBe(true)
  wire.receive({ method: 'serverRequest/resolved', params: { requestId: 0 } })
  await c.command({ type: 'mode', mode: 'conversation' })
  await expect(decide('accept')).rejects.toThrow('no longer pending')
  expect(send).not.toHaveBeenCalled()
})

it.each([
  { mode: 'url' }, { _meta: {} }, { requestedSchema: { type: 'object', properties: { text: { type: 'string' } } } },
])('retains terminal handling for unsupported MCP input %j', changes => {
  const { c, receive } = fixture()
  receive(changes)
  expect(c.state.needsTerminal).toBe(true)
  expect(c.state.approvals).toHaveLength(0)
})

it('keeps the native decision order, argument boundaries and short policy label', async () => {
  const { c, wire, send, decide } = fixture()
  const prefix = ['node', '-e', 'console.log("two words");'.repeat(50)]
  const decision = { acceptWithExecpolicyAmendment: { execpolicy_amendment: prefix } }
  wire.receive({ id: 0, method: 'item/commandExecution/requestApproval', params: {
    threadId: 'main', itemId: 'cmd', command: prefix.join(' '), proposedExecpolicyAmendment: prefix,
    availableDecisions: ['accept', decision, 'cancel'],
  } })
  const choices = c.state.approvals[0].choices!
  expect(choices.map(row => row.id)).toEqual(['accept', 'execpolicy', 'cancel'])
  expect(choices[1]).toMatchObject({ label: 'Always allow matching commands', description: JSON.stringify(prefix) })
  await expect(decide('acceptForSession')).rejects.toThrow('Invalid approval')
  await decide('execpolicy')
  expect(send).toHaveBeenCalledWith({ id: 0, result: { decision } })
})
