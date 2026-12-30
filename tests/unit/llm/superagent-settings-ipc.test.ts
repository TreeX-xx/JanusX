// weave:agent-superagent-engines
import { beforeEach, expect, it, vi } from 'vitest'
import { LLM_CHANNELS } from '../../../src/shared/ipc/llm'
import { CODEX_DEFAULT, CODEX_ENGINE } from '../../../src/shared/superagent-engine'

const state = vi.hoisted(() => ({
  handles: new Map<string, (event: unknown, value?: unknown) => Promise<unknown>>(),
  sender: { mainFrame: {} },
  destroyed: false,
  status: vi.fn(),
  probeModel: vi.fn(),
  save: vi.fn(),
  load: vi.fn(),
  probe: vi.fn(),
  usage: vi.fn(),
  clear: vi.fn(),
  login: vi.fn(),
  stop: vi.fn(),
}))
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/janusx-test' },
  ipcMain: { handle: (channel: string, fn: never) => state.handles.set(channel, fn), on: vi.fn() },
  BrowserWindow: { getAllWindows: () => [{ isDestroyed: () => state.destroyed, webContents: state.sender }] },
}))
vi.mock('../../../src/main/llm/ConfigStore', () => ({
  llmConfigStore: { getTerminalDefaultSettings: state.status, getSuperAgentDefault: state.load, setSuperAgentDefault: state.save },
}))
vi.mock('../../../src/main/janus/superagent/codex-engine', () => ({
  codexStatus: state.probe,
  resetCodexConnections: state.clear,
}))
vi.mock('../../../src/main/janus/superagent/codex-connection', () => ({ codexUsage: state.usage }))
vi.mock('../../../src/main/llm/native-login', () => ({ startNativeLogin: state.login, stopNativeLogin: state.stop }))
vi.mock('../../../src/main/llm/chat-orchestrator', () => ({}))
vi.mock('../../../src/main/llm/LlmService', () => ({ llmService: { testConnection: state.probeModel } }))
vi.mock('../../../src/main/llm/configuration-service', () => ({}))
vi.mock('../../../src/main/agent/runtime/configured-mcp', () => ({}))
vi.mock('../../../src/main/personal-profile/port', () => ({}))
import { registerLlmHandlers } from '../../../src/main/ipc/llm-handlers'

const frame = { sender: state.sender, senderFrame: state.sender.mainFrame }
const invoke = (key: keyof typeof LLM_CHANNELS, value?: unknown, event: unknown = frame) =>
  state.handles.get(LLM_CHANNELS[key])!(event, value)
const selection = { providerId: CODEX_ENGINE, modelId: 'selected' }
beforeEach(() => {
  vi.resetAllMocks()
  state.destroyed = false
  registerLlmHandlers()
})

it('rejects iframes, foreign web contents, null frames and closed windows before probing or saving', async () => {
  for (const key of [
    'testConnection',
    'discoverModels',
    'getSuperAgentDefault',
    'applySuperAgentDefault',
    'getCodexUsage',
    'getCodexStatus',
    'startNativeLogin',
    'stopNativeLogin',
  ] as const) {
    state.destroyed = false
    for (const invalid of [
      { ...frame, senderFrame: {} },
      { ...frame, sender: { ...state.sender } },
      { ...frame, senderFrame: null },
    ]) {
      await expect(invoke(key, selection, invalid)).rejects.toThrow('Unauthorized')
    }
    state.destroyed = true
    await expect(invoke(key, selection)).rejects.toThrow('Unauthorized')
  }
  for (const op of [state.save, state.load, state.probe, state.usage, state.clear, state.login, state.stop])
    expect(op).not.toHaveBeenCalled()
})

it('rechecks the current account and model before saving and never stores rejected or extra fields', async () => {
  const apply = (value: unknown) => invoke('applySuperAgentDefault', value)
  for (const invalid of [
    undefined,
    {},
    { ...selection, modelId: 'invalid id' },
    { ...selection, providerId: '__proto__' },
  ]) {
    expect(await apply(invalid)).toMatchObject({ success: false })
  }
  expect(state.probe).not.toHaveBeenCalled()
  state.probe
    .mockResolvedValueOnce({ state: 'login-required' })
    .mockResolvedValueOnce({ state: 'ready', models: ['other'] })
  expect(await apply(selection)).toMatchObject({ success: false, status: { state: 'login-required' } })
  expect(await apply(selection)).toMatchObject({ success: false, status: { state: 'ready' } })
  expect(state.save).not.toHaveBeenCalled()
  state.probe.mockResolvedValue({ state: 'ready', models: ['selected'] })
  for (const option of [selection, { ...selection, modelId: CODEX_DEFAULT }]) {
    expect(await apply({ ...option, extra: 'ignored' })).toEqual({ success: true })
    expect(state.save).toHaveBeenLastCalledWith(option)
  }
  expect(await apply(null)).toEqual({ success: true })
  expect(state.save).toHaveBeenLastCalledWith(null)
  expect(state.probe.mock.calls).toEqual([[true], [true], [true], [true]])
})

it('only saves advertised reasoning levels for the selected Codex model, including CLI default', async () => {
  state.probe.mockResolvedValue({ state: 'ready', models: ['selected', 'other'], defaultModel: 'selected',
    effortsByModel: { selected: ['low', 'high', 'persistent'], other: ['medium'] } })
  const apply = (value: unknown) => invoke('applySuperAgentDefault', value)
  for (const invalid of [
    { ...selection, reasoningEffort: 'unknown' }, { ...selection, reasoningEffort: 'medium' },
    { ...selection, providerId: 'api', reasoningEffort: 'high' },
  ]) expect(await apply(invalid)).toMatchObject({ success: false })
  expect(state.save).not.toHaveBeenCalled()
  const value = { ...selection, modelId: CODEX_DEFAULT, reasoningEffort: 'persistent' }
  expect(await apply(value)).toEqual({ success: true })
  expect(state.save).toHaveBeenCalledWith(value)
})

it('keeps unavailable usage separate from authentication and clears idle children before explicit sign-in', async () => {
  state.usage.mockRejectedValueOnce(Error('unavailable'))
  state.probe.mockRejectedValueOnce(Error('unavailable'))
  expect(await invoke('getCodexUsage')).toEqual([])
  expect(await invoke('getCodexStatus')).toEqual({ state: 'unavailable' })
  expect(state.login).not.toHaveBeenCalled()
  state.login.mockResolvedValue({ success: true })
  expect(await invoke('startNativeLogin', 'codex')).toEqual({ success: true })
  expect(state.clear).toHaveBeenCalledBefore(state.login)
  expect(state.save).not.toHaveBeenCalled()
})

it('reads Janus configuration locally and tests only the requested model and capability', async () => {
  state.status.mockResolvedValue({ id: 'janus-default' })
  expect(await invoke('runtimeStatus')).toMatchObject({ connection: { state: 'untested', providerId: 'janus-default' } })
  expect(state.probeModel).not.toHaveBeenCalled()
  const input = { id: 'selected', testModel: 'model-b', testKind: 'stream' }
  await invoke('testConnection', input)
  expect(state.probeModel).toHaveBeenCalledWith(input, 'model-b', 'stream')
})
