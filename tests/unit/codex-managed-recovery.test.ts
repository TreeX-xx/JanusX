import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodexConversation } from '../../src/main/terminal/codex-conversation'
import { CodexManagedRpcError, CodexManagedTransport } from '../../src/main/terminal/codex-managed-transport'

afterEach(() => vi.restoreAllMocks())
function fixture(error: Error, recover = vi.fn(async () => {})) {
  vi.spyOn(CodexManagedTransport.prototype, 'start').mockResolvedValue(undefined)
  vi.spyOn(CodexManagedTransport.prototype, 'stop').mockResolvedValue(undefined)
  const call = vi.spyOn(CodexManagedTransport.prototype, 'call').mockImplementation(async method => {
    if (method === 'config/read') return { config: { projects: { [process.cwd()]: { trust_level: 'trusted' } } } }
    if (method === 'environment/status') return { status: 'ready' }
    if (method === 'account/read') return { requiresOpenaiAuth: false }
    if (method === 'thread/resume') throw error
    if (method === 'thread/start') return { thread: { id: 'rebuilt-thread', turns: [] } }
    throw new Error('Unexpected request: ' + method)
  })
  const engine = new CodexConversation('recovery-fixture', () => {})
  const start = () => engine.startManaged({ command: 'fixture.exe', args: [], cwd: process.cwd(), env: {}, threadId: 'old-thread',
    configure: async () => ({ permissions: 'unchanged-profile' }), onMissingThread: recover })
  return { call, engine, start, recover }
}
const archived = (id: string) => `session ${id} is archived. Run \`codex unarchive ${id}\` to unarchive it first.`
const unavailable = ['no rollout found for thread id old-thread', archived('old-thread')]
describe('native history recovery boundary', () => {
  it.each(unavailable)('rebuilds once after host checks with unchanged permissions for %s', async message => {
    const f = fixture(new CodexManagedRpcError(-32600, message))
    await f.start()
    expect(f.recover).toHaveBeenCalledTimes(1)
    expect(f.engine.snapshot().threadId).toBe('rebuilt-thread')
    expect(f.call.mock.calls.filter(([method]) => method === 'thread/start')).toEqual([['thread/start', { permissions: 'unchanged-profile', cwd: process.cwd() }]])
    expect(f.call.mock.calls.filter(([method]) => method.startsWith('thread/') || method === 'turn/start').map(([method]) => method))
      .toEqual(['thread/resume', 'thread/start'])
    await f.engine.dispose()
  })
  it.each([
    new Error('thread/resume timed out; delivery is unknown'),
    new CodexManagedRpcError(-32600, 'model provider mismatch', { type: 'modelProviderMismatch' }),
    new CodexManagedRpcError(-32600, 'no rollout found for thread id another-thread'),
    new CodexManagedRpcError(-32600, archived('another-thread')),
    new CodexManagedRpcError(-32600, archived('old-thread').replace('unarchive old-thread', 'unarchive another-thread')),
    new CodexManagedRpcError(-32603, archived('old-thread')),
    new Error(archived('old-thread')),
    new CodexManagedRpcError(-32603, 'failed to read saved thread'),
  ])('does not reinterpret an unconfirmed or unrelated native error as absence: %s', async error => {
    const f = fixture(error)
    await expect(f.start()).rejects.toThrow(error.message)
    expect(f.recover).not.toHaveBeenCalled()
    expect(f.call.mock.calls.some(([method]) => method === 'thread/start')).toBe(false)
    await f.engine.dispose()
  })
  it.each(unavailable)('requires the original resources before rebuilding for %s', async message => {
    const f = fixture(new CodexManagedRpcError(-32600, message), vi.fn(async () => { throw new Error('Critical original missing') }))
    await expect(f.start()).rejects.toThrow('Critical original missing')
    expect(f.call.mock.calls.some(([method]) => method === 'thread/start')).toBe(false)
    await f.engine.dispose()
  })
})

it('holds managed startup at directory trust and resumes the original launch after native confirmation', async () => {
  vi.spyOn(CodexManagedTransport.prototype, 'start').mockResolvedValue(undefined)
  vi.spyOn(CodexManagedTransport.prototype, 'stop').mockResolvedValue(undefined)
  let trusted = false
  const call = vi.spyOn(CodexManagedTransport.prototype, 'call').mockImplementation(async method => {
    if (method === 'config/read') return { config: { projects: trusted ? { [process.cwd()]: { trust_level: 'trusted' } } : {} } }
    if (method === 'config/batchWrite') { trusted = true; return {} }
    if (method === 'environment/status') return { status: 'ready' }
    if (method === 'account/read') return { requiresOpenaiAuth: false }
    if (method === 'thread/start') return { thread: { id: 'confirmed', turns: [] } }
    throw new Error(method)
  })
  const engine = new CodexConversation('trust-fixture', () => {})
  const pending = engine.startManaged({ command: 'fixture.exe', args: [], cwd: process.cwd(), env: {}, configure: () => ({}) })
  try {
    await vi.waitFor(() => expect(engine.snapshot().startup?.kind).toBe('trust'))
    expect(call.mock.calls.some(([method]) => method === 'thread/start')).toBe(false)
    const state = engine.snapshot()
    await engine.command({ type: 'startup', startupId: state.startup!.id, controlEpoch: state.controlEpoch, action: 'trust' })
    await pending
    expect(engine.snapshot().threadId).toBe('confirmed')
    expect(call.mock.calls.filter(([method]) => method === 'thread/start')).toHaveLength(1)
  } finally { await engine.dispose() }
})
