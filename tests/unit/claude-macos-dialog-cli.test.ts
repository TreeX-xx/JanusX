import { it, expect, vi } from 'vitest'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import pty from 'node-pty'
import { ClaudeConversation } from '../../src/main/terminal/claude-conversation'
import { conversationOutbox, enqueueConversationMessage, observeConversationOutbox } from '../../src/renderer/src/stores/conversation-outbox'
import { claudeConversationFixture } from '../helpers/claude-conversation-fixture'
import { approvalProbe } from '../helpers/approval-probe'
import { pickedButtonPrompt } from '../helpers/element-picker-reference'

const binary = process.env.JANUSX_TEST_CLAUDE_BIN
async function startTrustedDialog(session: ClaudeConversation, fixture: Awaited<ReturnType<typeof claudeConversationFixture>>, toolArgs: string[]) {
  const cwd = await realpath(fixture.cwd)
  await writeFile(join(fixture.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true,
    customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] },
    projects: { [cwd]: { hasTrustDialogAccepted: true } } }))
  await session.command({ type: 'mode', mode: 'conversation' })
  return session.start({ command: binary!, args: ['--model', 'claude-sonnet-4-6', ...toolArgs],
    cwd, env: fixture.env, assetsDir: join(fixture.root, 'assets') })
}

it.skipIf(process.platform !== 'darwin' || !binary)('declines WebSearch in conversation and resolves a handed-off approval in the terminal', async () => {
  const fixture = await claudeConversationFixture()
  const session = new ClaudeConversation('mac-dialog-approval', () => {})
  let terminal: pty.IPty | undefined
  let output = ''
  const send = (text: string) => session.command({ type: 'send', text, commandId: text, controlEpoch: session.state.controlEpoch })
  const untilFinished = (marker: string) => expect.poll(() => !session.state.turnId &&
    session.state.items.some(item => item.type === 'agentMessage' && item.text.includes(`First ${marker} final`)),
  { timeout: 15000 }).toBe(true)
  try {
    const launch = await startTrustedDialog(session, fixture, ['--tools', 'WebSearch,Write', '--permission-mode', 'manual'])
    await send('CC_WEB_SEARCH')
    await expect.poll(() => session.state.approvals.map(approval => [approval.toolName, approval.description]).sort(), { timeout: 10000 })
      .toEqual([['WebSearch', 'JanusX isolated approval fixture'], ['WebSearch', 'Second isolated approval fixture']])
    for (const approval of session.state.approvals) {
      await session.command({ type: 'approve', requestId: approval.id, decision: 'decline', controlEpoch: session.state.controlEpoch })
    }
    await untilFinished('CC_WEB_SEARCH')
    expect(session.snapshot()).toMatchObject({ approvals: [], needsTerminal: false })

    terminal = pty.spawn(launch.command, launch.args, { cwd: fixture.cwd, env: fixture.env, cols: 130, rows: 36 })
    terminal.onData(data => { output = (output + data).slice(-64000) })
    const terminalText = () => output.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\s/g, '')
    await expect.poll(terminalText, { timeout: 10000 }).toContain('FirstCC_WEB_SEARCHfinal')
    await send('CC_NATIVE_APPROVAL')
    await expect.poll(() => session.state.approvals.length, { timeout: 10000 }).toBe(1)
    const requestId = session.state.approvals[0].id
    await session.command({ type: 'mode', mode: 'terminal' })
    expect(session.snapshot()).toMatchObject({ approvals: [], needsTerminal: true })
    await expect.poll(terminalText, { timeout: 10000 }).toContain('Doyouwanttocreate')
    terminal.write('\r')
    await untilFinished('CC_NATIVE_APPROVAL')
    await session.command({ type: 'mode', mode: 'conversation' })
    expect(session.snapshot()).toMatchObject({ needsTerminal: false, approvals: [], connection: 'ready' })
    expect(await readFile(join(fixture.cwd, 'CC_NATIVE_APPROVAL.txt'), 'utf8')).toBe('CC_NATIVE_APPROVAL')
    await expect(session.command({ type: 'approve', requestId, decision: 'accept', controlEpoch: session.state.controlEpoch })).rejects.toThrow('expired')
  } finally {
    terminal?.kill()
    try { await session.dispose() } finally { await fixture.close() }
  }
}, 60000)

it.skipIf(process.platform !== 'darwin' || !binary)('sends a Mac dialog turn and retains the session across view switches', async () => {
  const fixture = await claudeConversationFixture()
  const cwd = await realpath(fixture.cwd)
  const session = new ClaudeConversation('mac-dialog', () => {})
  try {
    await writeFile(join(fixture.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true,
      customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] },
      projects: {} }))
    const starting = session.start({ command: binary!, args: ['--model', 'claude-sonnet-4-6', '--tools', ''],
      cwd, env: fixture.env, assetsDir: join(fixture.root, 'assets') })
    void starting.catch(() => {})
    await expect.poll(() => session.state.startup?.kind, { timeout: 15000 }).toBe('trust')
    expect(session.state.mode).toBe('conversation')
    await session.command({ type: 'startup', action: 'trust', startupId: session.state.startup!.id, controlEpoch: session.state.controlEpoch })
    const launch = await starting
    expect(session.state.mode).toBe('terminal')
    await session.command({ type: 'mode', mode: 'conversation' })
    expect(launch.args[0]).toBe('attach')
    const thread = session.state.threadId
    expect(thread).toBeTruthy()
    const picked = await pickedButtonPrompt(fixture.cwd, 'CC_STREAM')
    await session.command({ type: 'send', text: picked.text, commandId: 'mac-dialog-turn', controlEpoch: session.state.controlEpoch })
    await expect.poll(() => session.state.items.some(item => item.type === 'agentMessage' && item.text?.includes('final')), { timeout: 20000 }).toBe(true)
    const request = fixture.requests.find(item => item.marker === 'CC_STREAM')
    const content = JSON.stringify(request.messages)
    expect(content).toContain(picked.selector)
    expect(content).toContain(picked.screenshotPath)
    await session.command({ type: 'mode', mode: 'terminal' })
    await session.command({ type: 'mode', mode: 'conversation' })
    expect(session.state.threadId).toBe(thread)
  } finally {
    try { await session.dispose() } finally { await fixture.close() }
  }
}, 70000)

it.skipIf(process.platform !== 'darwin' || !binary)('resets with /new and /clear and sends the next turn through the same Mac worker', async () => {
  const fixture = await claudeConversationFixture()
  const session = new ClaudeConversation('mac-dialog-reset', () => {})
  const send = async (text: string) => {
    await session.command({ type: 'send', text, commandId: text, controlEpoch: session.state.controlEpoch })
    await expect.poll(() => !session.state.turnId && session.state.items.at(-1)?.text, { timeout: 15000 }).toBe(`First ${text} final`)
    expect(session.state.items.map(item => item.type)).toEqual(['userMessage', 'agentMessage'])
  }
  try {
    await startTrustedDialog(session, fixture, ['--tools', ''])
    await send('CC_BEFORE_RESET')
    const initial = session.snapshot()
    // Exact input before the first command menu load.
    expect(initial.commands).toBeUndefined()
    const fresh = await session.command({ type: 'terminal-command', name: 'new', arguments: '', commandId: 'new', controlEpoch: initial.controlEpoch })
    expect(fresh).toMatchObject({ mode: 'conversation', connection: 'ready', items: [], commandReceipts: [{ id: 'new', status: 'accepted' }] })
    expect(fresh.threadId).not.toBe(initial.threadId)
    await send('CC_AFTER_NEW')

    const catalog = await session.command({ type: 'commands', controlEpoch: fresh.controlEpoch })
    for (const name of ['clear', 'new']) {
      expect(catalog.commands?.filter(entry => entry.name === name)).toEqual([expect.objectContaining({ id: 'command:' + name, execution: 'native' })])
    }
    const cleared = await session.command({ type: 'invoke', entryId: 'command:clear', catalogRevision: catalog.commandsRevision!,
      arguments: '', commandId: 'clear', controlEpoch: catalog.controlEpoch })
    expect(cleared).toMatchObject({ mode: 'conversation', connection: 'ready', items: [] })
    expect(cleared.threadId).not.toBe(fresh.threadId)
    await send('CC_AFTER_CLEAR')
    const turns = fixture.requests.filter(request => request.stream)
    expect(turns.map(request => request.marker)).toEqual(['CC_BEFORE_RESET', 'CC_AFTER_NEW', 'CC_AFTER_CLEAR'])
    expect(JSON.stringify(turns[1].messages)).not.toContain('CC_BEFORE_RESET')
    expect(JSON.stringify(turns[2].messages)).not.toContain('CC_AFTER_NEW')
  } finally {
    try { await session.dispose() } finally { await fixture.close() }
  }
}, 70000)

it.skipIf(process.platform !== 'darwin' || !binary)('delivers rapid dialog input and clears a missed completion in the same native Mac Claude session', async () => {
  const fixture = await claudeConversationFixture()
  const id = 'mac-dialog-burst'
  const session = new ClaudeConversation(id, observeConversationOutbox)
  const wire = session as unknown as { receive(event: { type: string; seq?: number; data: { turnId?: string } }): void }
  const receive = wire.receive.bind(session)
  let missedTurn: string | undefined
  vi.spyOn(wire, 'receive').mockImplementation(event => {
    if (!missedTurn && event.type === 'turn.complete' && event.seq && session.state.items.some(item => item.type === 'userMessage' &&
      item.turnId === event.data.turnId && item.text === 'CC_BURST_THIRD')) {
      missedTurn = event.data.turnId
      return
    }
    receive(event)
  })
  vi.stubGlobal('window', { electron: { terminal: { conversationCommand: (_id: string, command: Parameters<typeof session.command>[0]) => session.command(command) } } })
  try {
    await startTrustedDialog(session, fixture, ['--tools', ''])
    const { threadId, controlEpoch } = session.snapshot()
    const messages = ['CC_CANCEL', 'CC_BURST_SECOND', 'CC_BURST_THIRD']
    for (const message of messages) expect(enqueueConversationMessage(session.snapshot(), message)).toBe(true)
    await expect.poll(() => ({
      threadId: session.state.threadId, controlEpoch: session.state.controlEpoch, connection: session.state.connection,
      error: session.state.error, outbox: conversationOutbox(id).map(item => [item.text, item.status, item.error]),
      messages: session.state.items.filter(item => item.type === 'userMessage').map(item => item.text),
    }), { timeout: 25000 }).toEqual({ threadId, controlEpoch, connection: 'ready', error: undefined, outbox: [], messages })
    await expect.poll(() => missedTurn, { timeout: 15000 }).toBeTruthy()
    expect(session.state.turnId).toBe(missedTurn)
    await expect(session.command({ type: 'interrupt', controlEpoch })).resolves.toMatchObject({ threadId, controlEpoch, connection: 'ready', turnId: null })
    await session.command({ type: 'send', text: 'CC_BURST_RECOVERED', commandId: 'after-stale-turn', controlEpoch })
    await expect.poll(() => session.state.items.some(item => item.text === 'First CC_BURST_RECOVERED final'), { timeout: 15000 }).toBe(true)
  } finally {
    try { await session.dispose() } finally { vi.unstubAllGlobals(); await fixture.close() }
  }
}, 50000)

it.skipIf(process.platform !== 'darwin' || !binary)('projects two live inputs between tool steps and keeps their receipts across view switches', async () => {
  const gate = Promise.withResolvers<void>()
  const fixture = await claudeConversationFixture(gate.promise)
  const id = 'mac-dialog-tool-step'
  const session = new ClaudeConversation(id, observeConversationOutbox)
  const sent = vi.fn((_id: string, command: Parameters<typeof session.command>[0]) => session.command(command))
  vi.stubGlobal('window', { electron: { terminal: { conversationCommand: sent } } })
  const users = () => session.state.items.filter(item => item.type === 'userMessage')
  try {
    await startTrustedDialog(session, fixture, ['--tools', 'Read', '--allowedTools', 'Read'])
    expect(enqueueConversationMessage(session.snapshot(), 'CC_STAGES')).toBe(true)
    await expect.poll(() => session.state.items.some(item => item.text === 'Inspecting '), { timeout: 15000 }).toBe(true)
    const { threadId, turnId } = session.snapshot()
    expect(turnId).toBeTruthy()
    const supplements = ['请核对这项要求\nCC_NOTE_A', '然后处理 CC_NOTE_B']
    for (const text of supplements) expect(enqueueConversationMessage(session.snapshot(), text)).toBe(true)
    await expect.poll(() => conversationOutbox(id).map(item => item.status)).toEqual(['accepted', 'accepted'])
    await session.command({ type: 'mode', mode: 'terminal' })
    expect(conversationOutbox(id).map(item => item.status)).toEqual(['accepted', 'accepted'])
    gate.resolve()
    await expect.poll(() => session.state.items.at(-1)?.text, { timeout: 15000 }).toBe('First CC_NOTE_B final')
    const request = fixture.requests.find(row => row.stream && row.marker === 'CC_NOTE_B')
    const payload = JSON.stringify(request?.messages)
    for (const text of supplements) expect(payload).toContain(JSON.stringify(text).slice(1, -1))
    await session.command({ type: 'mode', mode: 'conversation' })
    expect(session.state.threadId).toBe(threadId)
    expect(users().map(item => [item.text, item.turnId])).toEqual(['CC_STAGES', ...supplements].map(text => [text, turnId]))
    expect(session.state.items.slice(-3).map(item => item.text)).toEqual([...supplements, 'First CC_NOTE_B final'])
    expect(conversationOutbox(id)).toEqual([])
    expect(enqueueConversationMessage(session.snapshot(), 'CC_NEXT')).toBe(true)
    await expect.poll(() => session.state.items.at(-1)?.text, { timeout: 15000 }).toBe('First CC_NEXT final')
    expect(users().map(item => item.text)).toEqual(['CC_STAGES', ...supplements, 'CC_NEXT'])
    expect(users().at(-1)?.turnId).not.toBe(turnId)
    expect(sent).toHaveBeenCalledTimes(4)
  } finally {
    gate.resolve()
    try { await session.dispose() } finally { vi.unstubAllGlobals(); await fixture.close() }
  }
}, 50000)

it.skipIf(process.platform !== 'darwin' || !binary)('handles a Claude MCP tool approval in conversation', async () => {
  const fixture = await claudeConversationFixture()
  const session = new ClaudeConversation('mac-dialog-mcp', () => {})
  try {
    const { server, calls } = await approvalProbe(fixture.root, 'weave_read')
    const mcp = { mcpServers: { weave: { command: process.execPath, args: [server, calls] } } }
    await startTrustedDialog(session, fixture, ['--strict-mcp-config', '--mcp-config', JSON.stringify(mcp), '--permission-mode', 'manual'])
    const controlEpoch = session.state.controlEpoch
    await session.command({ type: 'send', text: 'CC_WEAVE_READ', commandId: 'mcp', controlEpoch })
    await expect.poll(() => Boolean(session.state.needsTerminal || session.state.approvals.length), { timeout: 10000 }).toBe(true)
    const approval = session.snapshot().approvals[0]
    expect(approval.toolName).toBe('mcp__weave__weave_read')
    expect(approval.choices?.map(choice => choice.id)).toEqual(['accept', 'allowLocalRule', 'decline'])
    await session.command({ type: 'approve', requestId: approval.id, decision: 'allowLocalRule', controlEpoch })
    await expect.poll(() => !session.state.turnId, { timeout: 10000 }).toBe(true)
    expect(await readFile(calls, 'utf8')).toBe('weave_read')
    const settings = JSON.parse(await readFile(join(fixture.cwd, '.claude/settings.local.json'), 'utf8'))
    expect(settings.permissions.allow).toContain('mcp__weave__weave_read')
  } finally {
    try { await session.dispose() } finally { await fixture.close() }
  }
}, 60000)
