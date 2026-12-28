import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import {
  TERMINAL_EVENT_CHANNELS,
  TERMINAL_INVOKE_CHANNELS,
  TERMINAL_SEND_CHANNELS,
  type TerminalAPI,
} from '../../src/shared/ipc/terminal'

const mocks = vi.hoisted(() => ({
  expose: vi.fn(),
  handle: vi.fn(),
  invoke: vi.fn(),
  onMain: vi.fn(),
  onRenderer: vi.fn(),
  removeListener: vi.fn(),
  send: vi.fn(),
  hookOptions: undefined as any,
  trackTelemetry: vi.fn(),
  bindTelemetry: vi.fn(),
  bindNativeTelemetry: vi.fn(),
  snapshotTelemetry: vi.fn(),
  officeProbe: vi.fn(() => new Promise(() => {})),
}))

let terminalApi: TerminalAPI
let host: Electron.BrowserWindow | null = null

vi.mock('electron', () => ({
  BrowserWindow: class {},
  contextBridge: {
    exposeInMainWorld: (_name: string, api: { terminal: TerminalAPI }) => {
      terminalApi = api.terminal
      mocks.expose(api)
    },
  },
  ipcMain: { handle: mocks.handle, on: mocks.onMain },
  ipcRenderer: {
    invoke: mocks.invoke,
    on: mocks.onRenderer,
    removeListener: mocks.removeListener,
    send: mocks.send,
  },
}))

vi.mock('../../src/main/design/preview', () => ({ designSource: vi.fn() }))
vi.mock('../../src/main/terminal/manager', () => ({
  terminalManager: { appendOutput: vi.fn(), create: vi.fn(() => ({ pty: { pid: 42, onData: vi.fn(), onExit: vi.fn() } })), getInstance: vi.fn(), endRemote: vi.fn(async () => false), getOutputReplay: vi.fn(), kill: vi.fn(), killAll: vi.fn(), resize: vi.fn(), write: vi.fn() },
}))
vi.mock('@janus-agent/agent-core', async (importOriginal) => ({ ...(await importOriginal()), checkpointManager: { initialize: vi.fn(async () => {}) } }))
vi.mock('../../src/main/janus/analyzer', () => ({ analyzer: {} }))
vi.mock('../../src/main/janus-runner/cli-resolver', () => ({ resolveCLIPath: vi.fn(async () => null) }))
vi.mock('../../src/main/janus-runner/subagent-run-registry', () => ({ subAgentRunRegistry: {} }))
vi.mock('../../src/main/terminal/shell-profiles', () => ({ resolveShellProfileLaunch: vi.fn(async () => ({ program: { command: 'powershell.exe', args: [] } })) }))
vi.mock('../../src/main/runtime-telemetry/coordinator', () => ({ terminalContextCoordinator: { startCorpusScan: vi.fn(), trackTerminal: mocks.trackTelemetry, bindSession: mocks.bindTelemetry, bindNativeSession: mocks.bindNativeTelemetry, getSnapshot: mocks.snapshotTelemetry, runAttributionPass: vi.fn(async () => {}), releaseTerminal: vi.fn(async () => {}) } }))
vi.mock('../../src/main/notifications/agent-hook-bridge', () => ({ AgentHookBridge: class { start = vi.fn(async () => {}); stop = vi.fn(); getEnv = vi.fn(() => ({})) } }))
vi.mock('../../src/main/notifications/agent-hook-config', () => ({ AgentHookConfigManager: class {} }))
vi.mock('../../src/main/notifications/agent-hook-coordinator', () => ({ getRawString: (raw: Record<string, unknown> | undefined, keys: string[]) => keys.map(key => raw?.[key]).find(value => typeof value === 'string'), AgentHookCoordinator: class { constructor(_window: unknown, options: unknown) { mocks.hookOptions = options }; dispose = vi.fn() } }))
vi.mock('../../src/main/notifications/agent-hook-diagnostics', () => ({ AgentHookDiagnostics: class { record = vi.fn() }, summarizeCoordinatorEvent: vi.fn(), summarizeHookPayload: vi.fn() }))
vi.mock('../../src/main/terminal/diagnostics', () => ({ logTerminalDiagnostic: vi.fn() }))
vi.mock('../../src/main/knowledge/agent-turn-recorder', () => ({ agentTurnRecorder: { dispose: vi.fn(), setEventSink: vi.fn(), isCaptureEnabled: vi.fn(async () => false), handleHookPayload: vi.fn() } }))
vi.mock('../../src/main/shutdown/AppShutdown', () => ({ appShutdown: { configure: vi.fn(), isQuitting: false } }))
vi.mock('../../src/main/office/officecli-manager', () => ({ officecliManager: { resolveBinary: mocks.officeProbe, getVerifiedBinary: vi.fn(), resolveAgentPathDir: vi.fn(), refreshAgentPathDir: mocks.officeProbe } }))
vi.mock('../../src/main/office/office-agent-policy', () => ({ buildOfficeAgentSession: vi.fn(() => ({ env: {}, mode: 'managed' })), mergeOfficeAgentEnv: vi.fn(() => ({})) }))

beforeAll(async () => {
  await import('../../src/preload/index')
  const { registerTerminalHandlers } = await import('../../src/main/ipc/terminal-handlers')
  registerTerminalHandlers(() => host, async () => undefined)
})

describe('overlapping launch preparation', () => {
  it('routes Figma actions to the original Codex thread and rejects a foreign frame', async () => {
    await terminalApi.codexFigma!('terminal-1', 'thread-1', 3, 'check')
    expect(mocks.invoke).toHaveBeenCalledWith(TERMINAL_INVOKE_CHANNELS.codexFigma,
      { id: 'terminal-1', threadId: 'thread-1', epoch: 3, action: 'check' })
    const handle = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.codexFigma)![1]
    await expect(handle({ sender: {}, senderFrame: {} }, { action: 'connect' })).rejects.toThrow('Invalid Figma request')
  })
  it('starts capture during CLI resolution and waits for both before spawning', async () => {
    const { TerminalTurnChangeTracker } = await import('../../src/main/terminal/turn-change-tracker')
    const { resolveCLIPath } = await import('../../src/main/janus-runner/cli-resolver')
    const { terminalManager } = await import('../../src/main/terminal/manager')
    const create = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.create)![1]
    let finishCapture!: () => void, finishResolve!: (value: string | null) => void
    const capture = vi.spyOn(TerminalTurnChangeTracker.prototype, 'register').mockImplementation(() => new Promise(resolve => { finishCapture = resolve }))
    vi.mocked(resolveCLIPath).mockImplementationOnce(() => new Promise(resolve => { finishResolve = resolve }))
    const spawn = vi.mocked(terminalManager.create).mockImplementationOnce(() => { throw new Error('probe spawn boundary') })
    const previous = spawn.mock.calls.length
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = create({}, { id: 'parallel-prepare', cwd: process.cwd(), preset: 'codex', extraArgs: ['resume', 'session-id'] }).then(() => null, (error: Error) => error)
    try {
      expect(capture).toHaveBeenCalledWith('parallel-prepare', process.cwd())
      expect(finishResolve).toBeTypeOf('function')
      finishResolve(process.execPath)
      await new Promise(resolve => setImmediate(resolve))
      expect(spawn.mock.calls.length).toBe(previous)
      finishCapture()
      expect((await result)?.message).toBe('probe spawn boundary')
      expect(spawn.mock.calls.length).toBe(previous + 1)
      expect(spawn.mock.calls[previous][0].programArgs).toEqual(['-c', 'features.instant_interrupt=false', 'resume', 'session-id'])
    } finally { finishResolve(null); finishCapture(); await result; capture.mockRestore(); errors.mockRestore() }
  })

  it.each(['shutdown', 'close'])('drains cancelled capture and never spawns after %s during preparation', async cause => {
    const { TerminalTurnChangeTracker } = await import('../../src/main/terminal/turn-change-tracker')
    const { resolveCLIPath } = await import('../../src/main/janus-runner/cli-resolver')
    const { terminalManager } = await import('../../src/main/terminal/manager')
    const { appShutdown } = await import('../../src/main/shutdown/AppShutdown')
    const create = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.create)![1]
    const kill = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.kill)![1]
    let finishCapture!: () => void, finishResolve!: (value: null) => void, settled = false
    const capture = vi.spyOn(TerminalTurnChangeTracker.prototype, 'register').mockImplementation(() => new Promise(resolve => { finishCapture = resolve }))
    const unregister = vi.spyOn(TerminalTurnChangeTracker.prototype, 'unregister')
    vi.mocked(resolveCLIPath).mockImplementationOnce(() => new Promise(resolve => { finishResolve = resolve }))
    const previous = vi.mocked(terminalManager.create).mock.calls.length
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = create({}, { id: 'cancel-prepare', cwd: process.cwd(), preset: 'codex' }).then(() => null, (error: Error) => error).finally(() => { settled = true })
    try {
      if (cause === 'shutdown') appShutdown.isQuitting = true
      else await kill({}, { id: 'cancel-prepare' })
      finishResolve(null)
      await vi.waitFor(() => expect(unregister).toHaveBeenCalledWith('cancel-prepare'))
      expect(settled).toBe(false)
      finishCapture()
      expect((await result)?.message).toBe('Terminal launch cancelled')
      expect(vi.mocked(terminalManager.create).mock.calls.length).toBe(previous)
    } finally { finishResolve(null); finishCapture(); await result; appShutdown.isQuitting = false; capture.mockRestore(); unregister.mockRestore(); errors.mockRestore() }
  })

  it('releases the creation lock after a rejected shell preparation so retry can succeed', async () => {
    const { resolveShellProfileLaunch } = await import('../../src/main/terminal/shell-profiles')
    const create = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.create)![1]
    const config = { id: 'retry-preparation', cwd: process.cwd(), preset: 'shell' }
    vi.mocked(resolveShellProfileLaunch).mockRejectedValueOnce(new Error('profile unavailable'))
    await expect(create({}, config)).rejects.toThrow('profile unavailable')
    await expect(create({}, config)).resolves.toEqual({ pid: 42 })
  })
})

describe('Terminal IPC contract', () => {
  it('sends speed only for the current controller and releases interest on renderer exit', async () => {
    const { conversations } = await import('../../src/main/terminal/conversations')
    const { DesktopCodexConversation } = await import('../../src/main/terminal/codex-conversation')
    const owner = new DesktopCodexConversation('speed', () => {})
    const sender = Object.assign(new EventEmitter(), { mainFrame: {}, isDestroyed: () => false, send: vi.fn() })
    host = { webContents: sender, isDestroyed: () => false } as unknown as Electron.BrowserWindow
    const subscribe = mocks.onMain.mock.calls.find(([channel]) => channel === TERMINAL_SEND_CHANNELS.outputSpeedInterest)![1]
    const watch = vi.spyOn(owner.outputSpeed, 'watch')
    conversations.set('speed', owner)
    try {
      subscribe({ sender, senderFrame: {} }, ['speed'])
      expect(watch).not.toHaveBeenCalled()
      subscribe({ sender, senderFrame: sender.mainFrame }, ['speed'])
      expect(sender.send).toHaveBeenCalledWith(TERMINAL_EVENT_CHANNELS.outputSpeed, { id: 'speed', speed: {} })
      const push = watch.mock.calls.at(-1)![0]!
      sender.emit('render-process-gone')
      expect(watch).toHaveBeenLastCalledWith(undefined)
      push({ live: 100 })
      expect(sender.send).toHaveBeenCalledTimes(1)
    } finally {
      host = null
      conversations.delete('speed')
      await owner.dispose()
    }
  })

  it('subscribes only the visible terminal to output speed and releases it on unmount', () => {
    const listener = vi.fn()
    const off = terminalApi.onOutputSpeed!(listener, 'one')
    const [channel, handler] = mocks.onRenderer.mock.calls.at(-1)!
    expect(channel).toBe(TERMINAL_EVENT_CHANNELS.outputSpeed)
    expect(mocks.send).toHaveBeenLastCalledWith(TERMINAL_SEND_CHANNELS.outputSpeedInterest, ['one'])
    handler({}, { id: 'two', speed: { live: 90 } })
    expect(listener).not.toHaveBeenCalled()
    handler({}, { id: 'one', speed: { live: 30 } })
    expect(listener).toHaveBeenCalledWith({ id: 'one', speed: { live: 30 } })
    off()
    expect(mocks.send).toHaveBeenLastCalledWith(TERMINAL_SEND_CHANNELS.outputSpeedInterest, [])
    expect(mocks.removeListener).toHaveBeenCalledWith(channel, handler)
  })

  it('routes quota reads and scoped updates through the preload bridge', async () => {
    await terminalApi.readCodexQuota!('terminal-1', 'manual')
    expect(mocks.invoke).toHaveBeenCalledWith(TERMINAL_INVOKE_CHANNELS.readCodexQuota, { id: 'terminal-1', reason: 'manual' })
    const callback = vi.fn()
    const unsubscribe = terminalApi.onCodexQuota!(callback)
    const [channel, handler] = mocks.onRenderer.mock.calls.at(-1)!
    expect(channel).toBe(TERMINAL_EVENT_CHANNELS.codexQuota)
    const payload = { id: 'terminal-1', quota: null }
    handler({}, payload)
    expect(callback).toHaveBeenCalledWith(payload)
    unsubscribe()
    expect(mocks.removeListener).toHaveBeenCalledWith(channel, handler)
  })

  it('blocks local terminal creation while explicit legacy Hook cleanup owns the gate', async () => {
    const { retireLegacyHooks } = await import('../../src/main/notifications/retire-legacy-hooks')
    const create = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.create)![1]
    const cleanup = retireLegacyHooks({ homeDir: 'C:/janus-unused-hook-home', userDataDir: 'C:/janus-unused-hook-profile' }, () => { throw new Error('active cleanup fixture') })
    const result = expect(cleanup).rejects.toThrow('active cleanup fixture')
    await expect(create({}, { id: 'blocked-by-cleanup', cwd: 'C:/janus-terminal-fixture', preset: 'shell' })).rejects.toThrow('cleanup is in progress')
    await result
  })
  it('holds workspace usage from terminal spawn until exit, even when exit cleanup partly fails', async () => {
    const { workspaceStorageInUse } = await import('@janus-agent/agent-core')
    const { terminalManager } = await import('../../src/main/terminal/manager')
    const create = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.create)![1]
    const cwd = 'C:/janus-terminal-storage-fixture'
    await create({}, { id: 'usage-guard', cwd, shell: 'powershell.exe', preset: 'shell' })
    expect(workspaceStorageInUse(cwd)).toBe(true)
    const instance = vi.mocked(terminalManager.create).mock.results.at(-1)!.value
    const exit = instance.pty.onExit.mock.calls[0][0]
    const { agentSessionRegistry } = await import('../../src/main/sessions/session-registry')
    const detach = vi.spyOn(agentSessionRegistry, 'detachTerminal').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try { await exit({ exitCode: 0 }) } finally { error.mockRestore(); detach.mockRestore() }
    expect(workspaceStorageInUse(cwd)).toBe(false)
  })
  it('starts repeated shells without invoking a blocked OfficeCLI probe', async () => {
    const create = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.create)![1]
    const warmup = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.warmup)![1]
    await warmup({}, { engines: [] })
    for (const id of ['shell-start-1', 'shell-start-2']) {
      await expect(create({}, { id, cwd: process.cwd(), shell: 'powershell.exe', preset: 'shell' })).resolves.toEqual({ pid: 42 })
    }
    expect(mocks.officeProbe).not.toHaveBeenCalled()
  }, 2000)

  it('dispatches session/start/wait/end events without any telemetry binding, read or delayed refresh', async () => {
    const create = mocks.handle.mock.calls.find(([channel]) => channel === TERMINAL_INVOKE_CHANNELS.create)![1]
    await create({}, { id: 'hook-boundary', cwd: process.cwd(), shell: 'powershell.exe', preset: 'shell' })
    const { normalizeHookLifecycle } = await import('../../src/main/notifications/agent-hook-lifecycle')
    const { agentTurnRecorder } = await import('../../src/main/knowledge/agent-turn-recorder')
    mocks.trackTelemetry.mockClear(); mocks.bindTelemetry.mockClear(); mocks.bindNativeTelemetry.mockClear(); mocks.snapshotTelemetry.mockClear()
    const timeout = vi.spyOn(globalThis, 'setTimeout')
    try {
      for (const event of ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'Stop', 'Stop', 'SessionEnd']) {
        const payload = { source: 'codex' as const, terminalId: 'hook-boundary', sessionId: 'hook-session', event }
        await mocks.hookOptions.onResolvedPayload(payload, { terminalId: 'hook-boundary', engine: 'codex' }, normalizeHookLifecycle(payload))
      }
      expect(mocks.trackTelemetry).not.toHaveBeenCalled()
      expect(mocks.bindTelemetry).not.toHaveBeenCalled()
      expect(mocks.bindNativeTelemetry).not.toHaveBeenCalled()
      expect(mocks.snapshotTelemetry).not.toHaveBeenCalled()
      expect(timeout).not.toHaveBeenCalled()
      expect(agentTurnRecorder.handleHookPayload).not.toHaveBeenCalled()
    } finally { timeout.mockRestore() }
  })

  beforeEach(() => {
    mocks.invoke.mockReset()
    mocks.onRenderer.mockReset()
    mocks.removeListener.mockReset()
    mocks.send.mockReset()
  })

  it('defines unique channels and registers every main command', () => {
    const invokeChannels = Object.values(TERMINAL_INVOKE_CHANNELS)
    const sendChannels = Object.values(TERMINAL_SEND_CHANNELS)

    expect(new Set([...invokeChannels, ...sendChannels, ...Object.values(TERMINAL_EVENT_CHANNELS)]).size)
      .toBe(invokeChannels.length + sendChannels.length + Object.keys(TERMINAL_EVENT_CHANNELS).length)
    expect(mocks.handle.mock.calls.map(([channel]) => channel)).toEqual(expect.arrayContaining(invokeChannels))
    expect(mocks.onMain.mock.calls.map(([channel]) => channel)).toEqual(expect.arrayContaining(sendChannels))
  })

  it('routes typed commands with compatible payloads', async () => {
    const create = { id: 'terminal-1', workspaceId: 'workspace-1', cwd: 'C:\\repo', shell: 'pwsh.exe', preset: 'codex' }
    mocks.invoke.mockResolvedValue({ pid: 42 })

    await terminalApi.create(create)
    await terminalApi.replay(create.id)
    await terminalApi.kill(create.id)
    terminalApi.input(create.id, 'hello')
    terminalApi.resize(create.id, 120, 40)
    terminalApi.submitLine(create.id, 'prompt')

    expect(mocks.invoke).toHaveBeenNthCalledWith(1, TERMINAL_INVOKE_CHANNELS.create, create)
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, TERMINAL_INVOKE_CHANNELS.replay, { id: create.id })
    expect(mocks.invoke).toHaveBeenNthCalledWith(3, TERMINAL_INVOKE_CHANNELS.kill, { id: create.id })
    expect(mocks.send).toHaveBeenCalledWith(TERMINAL_SEND_CHANNELS.input, { id: create.id, data: 'hello' })
    expect(mocks.send).toHaveBeenCalledWith(TERMINAL_SEND_CHANNELS.resize, { id: create.id, cols: 120, rows: 40 })
    expect(mocks.send).toHaveBeenCalledWith(TERMINAL_SEND_CHANNELS.submitLine, { id: create.id, text: 'prompt' })
  })

  it('routes transcript events by terminal before crossing the bridge and publishes current interest', () => {
    const one = vi.fn(), two = vi.fn(), every = vi.fn()
    const offOne = terminalApi.onConversation(one, 'one')
    const handler = mocks.onRenderer.mock.calls.at(-1)![1]
    const offTwo = terminalApi.onConversation(two, 'two')
    const offEvery = terminalApi.onConversation(every)
    expect(mocks.send).toHaveBeenLastCalledWith(TERMINAL_SEND_CHANNELS.conversationInterest, ['one', 'two', null])
    handler({}, { id: 'two', revision: 3 })
    expect(one).not.toHaveBeenCalled()
    expect(two).toHaveBeenCalledTimes(1)
    expect(every).toHaveBeenCalledTimes(1)
    offTwo(); offEvery()
    expect(mocks.send).toHaveBeenLastCalledWith(TERMINAL_SEND_CHANNELS.conversationInterest, ['one'])
    offOne()
    expect(mocks.send).toHaveBeenLastCalledWith(TERMINAL_SEND_CHANNELS.conversationInterest, [])
    expect(mocks.removeListener).toHaveBeenCalledWith(TERMINAL_EVENT_CHANNELS.conversation, handler)
  })

  it('forwards event payloads and removes the exact listener', () => {
    const callback = vi.fn()
    const unsubscribe = terminalApi.onData(callback)
    const handler = mocks.onRenderer.mock.calls.at(-1)?.[1]
    const payload = { id: 'terminal-1', data: 'output', seq: 3 }

    handler({}, payload)
    expect(callback).toHaveBeenCalledWith(payload)
    unsubscribe()
    expect(mocks.removeListener).toHaveBeenCalledWith(TERMINAL_EVENT_CHANNELS.data, handler)
  })

  it('forwards structured telemetry events', () => {
    const callback = vi.fn()
    const unsubscribe = terminalApi.onTelemetry(callback)
    const handler = mocks.onRenderer.mock.calls.at(-1)?.[1]
    const payload = {
      id: 'terminal-1',
      telemetry: { contextTokens: 8_000, source: 'history', observedAt: 1_000 },
    }

    handler({}, payload)
    expect(callback).toHaveBeenCalledWith(payload)
    unsubscribe()
    expect(mocks.removeListener).toHaveBeenCalledWith(TERMINAL_EVENT_CHANNELS.telemetry, handler)
  })

  it('shares one telemetry listener and crosses the bridge only for matching panes and global subscribers', () => {
    const panes = Array.from({ length: 40 }, () => vi.fn())
    const off = panes.map((callback, i) => terminalApi.onTelemetry(callback, 'term-' + i))
    const global = vi.fn()
    const stop = terminalApi.onTelemetry(global)
    const listeners = mocks.onRenderer.mock.calls.filter(([channel]) => channel === TERMINAL_EVENT_CHANNELS.telemetry)
    expect(listeners).toHaveLength(1)
    const handler = listeners[0][1]
    const event = { id: 'term-17', telemetry: { contextTokens: 15000, observedAt: 1000 } }
    handler({}, event)
    expect(panes[17]).toHaveBeenCalledWith(event)
    expect(panes.filter(callback => callback.mock.calls.length)).toEqual([panes[17]])
    off.forEach(unsubscribe => unsubscribe())
    expect(mocks.removeListener).not.toHaveBeenCalledWith(TERMINAL_EVENT_CHANNELS.telemetry, handler)
    handler({}, event)
    expect(panes[17]).toHaveBeenCalledTimes(1)
    expect(global).toHaveBeenCalledTimes(2)
    stop()
    expect(mocks.removeListener).toHaveBeenCalledWith(TERMINAL_EVENT_CHANNELS.telemetry, handler)
  })

  it('forwards turn-change events', () => {
    const callback = vi.fn()
    const unsubscribe = terminalApi.onTurnChanges(callback)
    const handler = mocks.onRenderer.mock.calls.at(-1)?.[1]
    const payload = {
      id: 'terminal-1',
      kind: 'done',
      checkpointId: 'cp-1',
      files: [{ path: 'a.ts', status: 'modified', additions: 2, deletions: 1, size: 40 }],
      fileCount: 1,
      additions: 2,
      deletions: 1,
      endedAt: '2026-09-21T00:00:00.000Z',
    }

    handler({}, payload)
    expect(callback).toHaveBeenCalledWith(payload)
    unsubscribe()
    expect(mocks.removeListener).toHaveBeenCalledWith(TERMINAL_EVENT_CHANNELS.turnChanges, handler)
  })

  it('does not expose a generic bridge', () => {
    expect(mocks.expose.mock.calls[0]?.[0]).not.toHaveProperty('invoke')
  })
})
