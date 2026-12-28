// weave:workbench-conversation-agent-monitor
import { expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { once } from 'node:events'
import { realpath, rm, writeFile } from 'node:fs/promises'
import type { ConversationController } from '../../src/main/terminal/conversations'
import type { SubagentTarget } from '../../src/shared/conversation-subagents'
import { OpenCodeConversation } from '../../src/main/terminal/opencode-conversation'
import { agyChildFixture, dshChildFixture, openCodeChildFixture } from '../helpers/native-subagent-fixture'
import { ClaudeConversation } from '../../src/main/terminal/claude-conversation'
import { claudeConversationFixture } from '../helpers/claude-conversation-fixture'
import { prepareSessionRecovery } from '../../src/main/sessions/session-recovery'

async function nativeChild(session: ConversationController) {
  await vi.waitFor(() => expect(session.state.subagents).toHaveLength(1), { timeout: 12000 })
  const { threadId, parentTurnId } = session.state.subagents![0]
  const owner = { threadId, parentTurnId, rootThreadId: session.state.threadId!, controlEpoch: session.state.controlEpoch }
  const read = async () => {
    const result = await session.subagents!.request({ ...owner, type: 'read', history: { type: 'page', threadId } }, () => true)
    if (result.type !== 'history' || result.history.type !== 'page') throw new Error('Child read failed: ' + result.type)
    return { ...result, items: result.history.items }
  }
  const send = (target: SubagentTarget, text: string) => session.subagents!.request({ ...owner, type: 'send', target, text }, () => true)
  const wait = (mode: SubagentTarget['mode'], text: string) => vi.waitFor(async () => {
    const result = await read()
    expect(result.items.map(item => item.text).join('\n')).toContain(text)
    expect(result.target?.mode).toBe(mode)
    return result
  }, { timeout: 12000, interval: 150 })
  return { owner, read, send, wait }
}

const openCode = process.env.JANUSX_TEST_OPENCODE_BIN
it.skipIf(!openCode)('OpenCode routes steer and follow-up to a real subagent and restores its transcript', async () => {
  const f = await openCodeChildFixture()
  const launch = { command: openCode!, args: [], cwd: f.cwd, env: f.env, assetsDir: join(f.root, 'assets') }
  const session = new OpenCodeConversation('oc-child', () => {})
  const resumed = new OpenCodeConversation('oc-resume', () => {})
  try {
    await session.start(launch)
    const { controlEpoch, threadId } = await session.command({ type: 'mode', mode: 'conversation' })
    await session.command({ type: 'send', commandId: 'delegate', text: 'NATIVE_DELEGATE', controlEpoch })
    const child = await nativeChild(session)
    const live = await child.wait('steer', 'NATIVE_LIVE')
    expect(await child.send(live.target!, 'NATIVE_STEER')).toMatchObject({ type: 'sent' })
    const idle = await child.wait('start', 'First NATIVE_STEER final')
    expect(await child.send(live.target!, 'NATIVE_STALE')).toEqual({ type: 'blocked' })
    expect(await child.send(idle.target!, 'NATIVE_FOLLOW')).toMatchObject({ type: 'sent' })
    const done = await child.wait('start', 'First NATIVE_FOLLOW final')
    expect(done.items.filter(i => i.type === 'userMessage').map(i => i.text)).toEqual([expect.stringContaining('NATIVE_LIVE'), 'NATIVE_STEER', 'NATIVE_FOLLOW'])
    expect(session.state.threadId).toBe(threadId)
    expect(session.state.items.filter(i => i.type === 'userMessage').map(i => i.text)).toEqual(['NATIVE_DELEGATE'])
    await session.dispose()
    await resumed.start({ ...launch, resumeSessionId: threadId! })
    await resumed.command({ type: 'mode', mode: 'conversation' })
    const restored = await nativeChild(resumed)
    expect(restored.owner.threadId).toBe(child.owner.threadId)
    await restored.wait('start', 'First NATIVE_FOLLOW final')
  } finally {
    await session.dispose(); await resumed.dispose(); f.close()
    await rm(f.root, { recursive: true, force: true })
  }
}, 45000)

const claude = process.env.JANUSX_TEST_CLAUDE_BIN
it.skipIf(!claude || !['darwin', 'win32'].includes(process.platform))('Claude uses agent ID delivery and preserves child-only turns and tools on resume', async () => {
  let release!: () => void
  const f = await claudeConversationFixture(new Promise<void>(resolve => { release = resolve }))
  const session = new ClaudeConversation('cc-child', () => {})
  const cwd = await realpath(f.cwd)
  try {
    await writeFile(join(f.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true,
      customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] }, projects: { [cwd]: { hasTrustDialogAccepted: true } } }))
    await session.command({ type: 'mode', mode: 'conversation' })
    const launch = { command: claude!, args: ['--model', 'claude-sonnet-4-6', '--tools', 'Agent,SendMessage,Read'], cwd,
      env: f.env, assetsDir: join(f.root, 'assets') }
    await session.start(launch)
    const { controlEpoch, threadId } = session.state
    await session.command({ type: 'send', commandId: 'delegate', text: 'CC_DELEGATE', controlEpoch })
    const child = await nativeChild(session)
    const live = await child.wait('steer', 'Inspecting ')
    expect(live.items.at(-1)).toMatchObject({ type: 'agentMessage', status: 'inProgress' })
    expect(await child.send(live.target!, 'CC_STEER')).toMatchObject({ type: 'sent' })
    release()
    const idle = await child.wait('start', 'First CC_STEER final')
    expect(idle.items.some(i => i.type === 'commandExecution' && i.text.includes('Local staged streaming fixture'))).toBe(true)
    expect(await child.send(live.target!, 'CC_STALE')).toEqual({ type: 'blocked' })
    expect(await child.send(idle.target!, 'CC_FOLLOW')).toMatchObject({ type: 'sent' })
    const done = await child.wait('start', 'First CC_FOLLOW final')
    expect(done.items.filter(i => i.type === 'userMessage').map(i => i.text)).toEqual(['CC_STAGES', 'CC_STEER', 'CC_FOLLOW'])
    expect(session.state.threadId).toBe(threadId)
    expect(session.state.items.filter(i => i.type === 'userMessage').map(i => i.text)).toEqual(['CC_DELEGATE'])
    const recovery = await prepareSessionRecovery({ engine: 'claude', providerSessionId: threadId!, cwd }, { env: f.env })
    await session.dispose()
    const resumed = new ClaudeConversation('cc-resume', () => {})
    try {
      await resumed.start({ ...launch, foreground: true, resumeSessionId: threadId!, resumeTranscriptPath: recovery.transcriptPath })
      await vi.waitFor(() => expect(resumed.state.subagents?.[0]?.threadId).toBe(child.owner.threadId), { timeout: 5000 })
      expect(resumed.state.items.some(i => i.turnId === resumed.state.subagents?.[0]?.parentTurnId && i.text === 'CC_DELEGATE')).toBe(true)
    } finally { await resumed.dispose() }
  } finally {
    release(); await session.dispose(); await f.close()
    await rm(f.root, { recursive: true, force: true, maxRetries: 5 })
  }
}, 45000)

const dsh = process.env.JANUSX_TEST_DSH_BIN
it.skipIf(!dsh)('DSH admits a user prompt to the same native child while running and after it goes idle', async () => {
  const { spawnProcess } = await import('../../src/main/platform/process-host')
  const { DshConversation } = await import('../../src/main/terminal/extension-conversation')
  const f = await dshChildFixture(dsh!)
  const { binary } = f
  const session = new DshConversation('dsh-child', () => {})
  let proc: ReturnType<typeof spawnProcess> | undefined
  let output = ''
  try {
    const launch = await session.start({ command: binary, args: ['--profile', 'dsh-tui'], cwd: f.cwd, env: f.env, assetsDir: join(f.root, 'assets') })
    proc = spawnProcess(launch.command, launch.args, { cwd: f.cwd, env: f.env, stdio: ['pipe', 'pipe', 'pipe'] })
    proc.stdout?.on('data', data => { output = (output + data).slice(-8000) })
    proc.stderr?.on('data', data => { output = (output + data).slice(-8000) })
    await vi.waitFor(() => expect(session.state.connection, output).toBe('ready'), { timeout: 15000 })
    const { controlEpoch, threadId } = await session.command({ type: 'mode', mode: 'conversation' })
    await session.command({ type: 'send', commandId: 'delegate', text: 'NATIVE_DELEGATE', controlEpoch })
    const child = await nativeChild(session)
    const live = await child.wait('steer', 'Answer NATIVE_LIVE')
    expect(live.items.at(-1)).toMatchObject({ type: 'agentMessage', status: 'inProgress' })
    expect(await child.send(live.target!, 'NATIVE_STEER')).toMatchObject({ type: 'sent' })
    const idle = await child.wait('start', 'Answer NATIVE_STEER')
    expect(await child.send(live.target!, 'NATIVE_STALE')).toEqual({ type: 'blocked' })
    expect(await child.send(idle.target!, 'NATIVE_FOLLOW')).toMatchObject({ type: 'sent' })
    await child.wait('start', 'Answer NATIVE_FOLLOW')
    expect(session.state.threadId).toBe(threadId)
    expect(session.state.items.filter(i => i.type === 'userMessage').map(i => i.text)).toEqual(['NATIVE_DELEGATE'])
  } finally {
    if (proc?.exitCode === null && proc.signalCode === null) {
      const done = once(proc, 'close')
      proc.kill(); await done
    }
    await session.dispose(); f.close()
    await rm(f.root, { recursive: true, force: true, maxRetries: 5 })
  }
}, 45000)

const agy = process.env.JANUSX_TEST_AGY_CLI
it.skipIf(!agy)('Antigravity binds the native invoke_subagent receipt, reads while active and loads the idle child only on send', async () => {
  const { spawn } = await import('node:child_process')
  const { AgyConversation } = await import('../../src/main/terminal/agy-conversation')
  const { root: home, cwd, env, release, history, close } = await agyChildFixture()
  const sessions: InstanceType<typeof AgyConversation>[] = [], processes: ReturnType<typeof spawn>[] = []
  const open = async (id?: string) => {
    const session = new AgyConversation('agy-child-' + sessions.length, () => {})
    sessions.push(session)
    await session.command({ type: 'mode', mode: 'conversation' })
    const launch = await session.start({ command: agy!, cwd, env, assetsDir: join(home, 'assets'), args: id ? ['--conversation', id] : [] })
    processes.push(spawn(launch.command, launch.args, { cwd, env: { ...env, ...launch.env }, stdio: 'ignore' }))
    await vi.waitFor(() => expect(session.state.connection, session.state.error).toBe('ready'), { timeout: 15000 })
    return session
  }
  try {
    const session = await open()
    const { threadId, controlEpoch } = session.state
    await session.command({ type: 'send', text: 'NATIVE_DELEGATE', commandId: 'launch', controlEpoch })
    const child = await nativeChild(session)
    const active = await child.read()
    expect(active.items[0].text).toBe('NATIVE_LIVE')
    expect(active.target).toBeNull()
    release()
    const idle = await child.wait('start', 'Child work done')
    expect(await child.send(idle.target!, 'DIRECT_FOLLOW')).toMatchObject({ type: 'sent' })
    await child.wait('start', 'Child follow-up done')
    expect(await child.send(idle.target!, 'STALE')).toEqual({ type: 'blocked' })
    expect(history.filter(body => body.includes('DIRECT_FOLLOW'))).toEqual([expect.stringContaining('NATIVE_LIVE')])
    expect(history.find(body => body.includes('DIRECT_FOLLOW'))).not.toContain('NATIVE_DELEGATE')
    expect(session.state.threadId).toBe(threadId)
    expect(session.state.items.filter(i => i.type === 'userMessage').map(i => i.text)).toEqual(['NATIVE_DELEGATE'])
    await session.dispose()
    const restored = await nativeChild(await open(threadId!))
    expect(restored.owner.threadId).toBe(child.owner.threadId)
    await restored.wait('start', 'Child follow-up done')
  } finally {
    release()
    for (const session of sessions) await session.dispose()
    for (const proc of processes) if (proc.exitCode === null && proc.signalCode === null) proc.kill()
    close()
    await rm(home, { recursive: true, force: true, maxRetries: 5 })
  }
}, 55000)
