import { beforeEach, expect, it, vi } from 'vitest'

const { connect, registry, close } = vi.hoisted(() => ({ connect: vi.fn(), registry: {}, close: vi.fn() }))
vi.mock('@janus-agent/node-hosts', () => ({ connectConfiguredMcp: connect }))
vi.mock('../../src/main/agent/runtime/shell-runtime', () => ({ workspaceAgentRuntime: { registry } }))

beforeEach(() => {
  vi.resetModules()
  connect.mockReset()
  close.mockReset()
})

it('leaves unused servers stopped and retries a rejected initialization on next use', async () => {
  const { ensureAgentMcp, closeAgentMcp } = await import('../../src/main/agent/runtime/configured-mcp')
  await closeAgentMcp()
  expect(connect).not.toHaveBeenCalled()
  connect.mockRejectedValueOnce(new Error('connect failed')).mockResolvedValueOnce({ close })
  await expect(ensureAgentMcp()).rejects.toThrow('connect failed')
  await ensureAgentMcp()
  await ensureAgentMcp()
  expect(connect).toHaveBeenCalledTimes(2)
  expect(connect).toHaveBeenCalledWith(registry, undefined, {
    defer: true, catalogCache: expect.any(Object), reserveWeave: true,
  })
  await closeAgentMcp()
  expect(close).toHaveBeenCalledOnce()
})

it('cancels a waiting conversation independently of other callers and the shared connection', async () => {
  const { ensureAgentMcp, closeAgentMcp } = await import('../../src/main/agent/runtime/configured-mcp')
  const abort = new AbortController()
  let finish!: () => void
  connect.mockImplementation(() => new Promise(resolve => { finish = () => resolve({ close }) }))
  const chat = ensureAgentMcp(abort.signal)
  const session = ensureAgentMcp()
  abort.abort(new Error('cancelled turn'))
  await expect(chat).rejects.toThrow('cancelled turn')
  expect(close).not.toHaveBeenCalled()
  finish()
  await session
  expect(connect).toHaveBeenCalledOnce()
  await closeAgentMcp()
  expect(close).toHaveBeenCalledOnce()
})

it('stops admitting callers during shutdown and cleans up a connection completing after quit', async () => {
  const { ensureAgentMcp, closeAgentMcp } = await import('../../src/main/agent/runtime/configured-mcp')
  const { markApplicationQuitting } = await import('../../src/main/shutdown/quit-state')
  let finish!: () => void
  connect.mockImplementation(() => new Promise(resolve => { finish = () => resolve({ close }) }))
  const opening = ensureAgentMcp()
  markApplicationQuitting()
  const closing = closeAgentMcp()
  await expect(ensureAgentMcp()).rejects.toThrow('quitting')
  finish()
  await expect(opening).rejects.toThrow('quitting')
  await closing
  expect(connect).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})

it('rotates changed configuration once across simultaneous new turns', async () => {
  const { ensureAgentMcp, closeAgentMcp } = await import('../../src/main/agent/runtime/configured-mcp')
  const next = vi.fn().mockResolvedValue(undefined)
  connect.mockResolvedValueOnce({ close: close.mockResolvedValue(undefined), isCurrent: async () => false })
    .mockResolvedValueOnce({ close: next })
  await ensureAgentMcp()
  await Promise.all([ensureAgentMcp(), ensureAgentMcp()])
  expect(connect).toHaveBeenCalledTimes(2)
  expect(close).toHaveBeenCalledOnce()
  await closeAgentMcp()
  expect(next).toHaveBeenCalledOnce()
})
