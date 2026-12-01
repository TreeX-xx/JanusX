import { it, expect, vi } from 'vitest'
import { realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ClaudeConversation } from '../../src/main/terminal/claude-conversation'
import { conversationOutbox, enqueueConversationMessage, observeConversationOutbox } from '../../src/renderer/src/stores/conversation-outbox'
import { claudeConversationFixture } from '../helpers/claude-conversation-fixture'
import { pickedButtonPrompt } from '../helpers/element-picker-reference'

const binary = process.env.JANUSX_TEST_CLAUDE_BIN
async function startTrustedDialog(session: ClaudeConversation, fixture: Awaited<ReturnType<typeof claudeConversationFixture>>, toolArgs: string[]) {
  const cwd = await realpath(fixture.cwd)
  await writeFile(join(fixture.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true,
    customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] },
    projects: { [cwd]: { hasTrustDialogAccepted: true } } }))
  await session.command({ type: 'mode', mode: 'conversation' })
  await session.start({ command: binary!, args: ['--model', 'claude-sonnet-4-6', ...toolArgs],
    cwd, env: fixture.env, assetsDir: join(fixture.root, 'assets') })
}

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
