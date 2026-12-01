// Opt-in native test. The provider account, model endpoint and workspace are isolated.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { expect, it, vi } from 'vitest'
import { AgyTerminalBridge } from '../../src/main/terminal/agy-terminal-bridge'
import { AgyConversation } from '../../src/main/terminal/agy-conversation'
import { agyTranscript } from '../../src/main/sessions/agy-sessions'
import { readAgyUsage } from '../../src/main/runtime-telemetry/agy-usage'
import { pickedButtonPrompt } from '../helpers/element-picker-reference'

const cli = process.env.JANUSX_TEST_AGY_CLI
it.skipIf(!cli)('uses native ACP for two turns, settings, exact usage and replay across restart', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'JanusX agy 真实-'))
  const cwd = join(temp, 'project'), storage = join(temp, '.gemini', 'antigravity-cli'), assetsDir = join(temp, 'janusx', 'conversations')
  await mkdir(cwd); await mkdir(storage, { recursive: true })
  await writeFile(join(storage, 'settings.json'), JSON.stringify({ modelProvider: 'gemini' }))
  const picked = await pickedButtonPrompt(cwd, 'Fixture turn 0')
  let receivedElement = false
  let hold = false, started = false, askQuestion = false, nativeAnswer = ''
  let release: (() => void) | undefined
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    if (request.contents?.some((message: any) => message.parts?.some((part: any) => part.text?.includes(picked.selector))
      && message.parts.some((part: any) => part.inlineData?.data === picked.image))) receivedElement = true
    for (const message of request.contents ?? []) for (const part of message.parts ?? []) {
      if (part.functionResponse?.name === 'ask_question') nativeAnswer = part.functionResponse.response?.output ?? ''
    }
    const question = askQuestion && Boolean(request.tools?.length)
    if (question) askQuestion = false
    if (hold) { started = true; await new Promise<void>(ok => { release = ok }) }
    const part = question ? { functionCall: { name: 'ask_question', args: { questions: [{ question: 'Choose a value', options: ['A', 'B'] }] } } } : { text: 'Fixture reply.' }
    const payload = { candidates: [{ content: { role: 'model', parts: [part] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 5, cachedContentTokenCount: 40, thoughtsTokenCount: 7, totalTokenCount: 112 } }
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: ' + JSON.stringify(payload) + '\n\n')
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('fixture failed')
  const env = { ...process.env, HOME: temp, USERPROFILE: temp, GEMINI_API_KEY: 'local-fixture-only', GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:' + addr.port }
  const controllers: AgyConversation[] = [], children: ReturnType<typeof spawn>[] = []
  async function open(id?: string) {
    const c = new AgyConversation(String(controllers.length), () => {}); controllers.push(c)
    await c.command({ type: 'mode', mode: 'conversation' })
    const launch = await c.start({ command: cli!, cwd, env, assetsDir, args: id ? ['--conversation', id] : [] })
    const child = spawn(launch.command, launch.args, { cwd, env: { ...env, ...launch.env }, stdio: 'ignore' }); children.push(child)
    await vi.waitFor(() => expect(c.state.connection, c.state.error).toBe('ready'), { timeout: 15000 })
    return c
  }
  try {
    const c = await open(), id = c.state.threadId!, epoch = c.state.controlEpoch
    expect(c.state.models.length).toBeGreaterThan(0)
    const telemetry = vi.fn(), events = vi.fn(); c.onTelemetry = telemetry; c.onEvent = events
    for (let i = 0; i < 2; i++) {
      hold = i === 0
      const command = { type: 'send' as const, controlEpoch: epoch, commandId: 'send' + i,
        text: i === 0 ? picked.text : 'Fixture turn ' + i, imagePaths: i === 0 ? [picked.screenshotPath] : undefined }
      await c.command(command); await c.command(command)
      if (hold) {
        await vi.waitFor(() => expect(started).toBe(true))
        await expect(c.command({ type: 'mode', mode: 'terminal' })).rejects.toThrow('idle')
        release!(); hold = false
      }
      await vi.waitFor(() => expect(c.state.turnId).toBeNull(), { timeout: 15000 })
    }
    expect(receivedElement).toBe(true)
    expect(events.mock.calls.filter(e => e[0] === 'Stop')).toHaveLength(2)
    expect(c.state.items.filter(i => i.type === 'agentMessage').map(i => i.text)).toEqual(['Fixture reply.', 'Fixture reply.'])
    expect(telemetry.mock.calls.some(([e]) => e.contextTokens === 112)).toBe(true)
    expect(c.state.agyMode?.options.some(option => option.id === 'plan')).toBe(true)
    await c.setModeOption({ type: 'agyMode', value: 'plan', controlEpoch: epoch })
    expect(c.state.agyMode?.value).toBe('plan')
    const path = agyTranscript(storage, id)
    await vi.waitFor(async () => expect((await readFile(path, 'utf8')).match(/PLANNER_RESPONSE/g)).toHaveLength(2))
    expect((await readAgyUsage(storage, storage, { id }, Date.now())).events?.reduce((n, e) => n + e.totalTokens, 0)).toBe(224)
    await c.dispose()
    const resumed = await open(id)
    expect(resumed.state.threadId).toBe(id)
    expect(resumed.state.items.filter(i => i.type === 'userMessage')).toHaveLength(2)
    expect((await resumed.readHistory({ type: 'page', threadId: id })).type).toBe('page')
    askQuestion = true
    const stateEvents = vi.fn(); resumed.onEvent = stateEvents
    await resumed.command({ type: 'send', commandId: 'ask', text: 'Ask the question', controlEpoch: resumed.state.controlEpoch })
    await vi.waitFor(() => expect(resumed.state.questions?.[0]?.status).toBe('pending'), { timeout: 10000 })
    expect(stateEvents.mock.calls.map(event => event[0])).toEqual(['UserPromptSubmit', 'Notification'])
    const question = resumed.state.questions![0]
    const answer = { type: 'answer' as const, requestId: question.id, version: question.version, controlEpoch: resumed.state.controlEpoch,
      answer: { answers: [{ id: question.questions[0].id, selected: [question.questions[0].options[1].id] }] } }
    await resumed.command(answer)
    await vi.waitFor(() => expect(resumed.state.turnId).toBeNull(), { timeout: 10000 })
    expect(nativeAnswer).toContain('A1: B')
    expect(stateEvents.mock.calls.map(event => event[0])).toEqual(['UserPromptSubmit', 'Notification', 'permission.replied', 'Stop'])
    await expect(resumed.command(answer)).rejects.toThrow('expired')
    // Execute the exact managed native-hook launch with print mode so the test
    // requires neither a terminal emulator nor acceptance of account terms.
    const frames: Array<Record<string, unknown>> = []
    const bridge = new AgyTerminalBridge(() => { void bridge.start().catch(error => frames.push({ error })) }, frame => frames.push(frame), () => {})
    try {
      const launch = await bridge.prepare({ command: cli!, cwd, env, args: ['-p', 'Hook fixture'], assetsDir })
      const proc = spawn(launch.command, launch.args, { cwd, env: { ...env, ...launch.env }, stdio: 'ignore' })
      children.push(proc)
      await once(proc, 'exit')
      expect(frames.map(f => f.name)).toEqual(expect.arrayContaining(['PreInvocation', 'Stop']))
      expect(frames.find(f => f.name === 'Stop')?.value).toMatchObject({ fullyIdle: true })
    } finally { await bridge.dispose() }
  } finally {
    release?.()
    for (const c of controllers) await c.dispose()
    for (const child of children) child.kill()
    server.closeAllConnections(); server.close()
    await rm(temp, { recursive: true, force: true })
  }
}, 60000)
