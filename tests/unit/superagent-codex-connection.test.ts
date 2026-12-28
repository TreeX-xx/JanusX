// weave:agent-superagent-engines
import { expect, it, vi } from 'vitest'
import {
  createCodexConnections,
  codexUsage,
  createCodexCatalog,
  type CodexConnection,
} from '../../src/main/janus/superagent/codex-connection'
import { CodexEngine } from '../../src/main/janus/superagent/codex-engine'
import { CODEX_DEFAULT } from '../../src/shared/superagent-engine'

function setup() {
  const state = { version: 'a', account: 'chatgpt', store: 'file', unsubscribe: 'unsubscribed', complete: true }
  const children: { receive: Parameters<CodexConnection>[0]; stop: ReturnType<typeof vi.fn>; calls: string[] }[] = []
  let thread = 0
  const pool = createCodexConnections(
    async (receive) => {
      const stop = vi.fn(async () => {})
      const calls: string[] = []
      children.push({ receive, stop, calls })
      return {
        stop,
        send: vi.fn(),
        async call(method, params) {
          calls.push(method)
          switch (method) {
            case 'config/read':
              return {
                config: {
                  model_provider: 'openai',
                  cli_auth_credentials_store: state.store,
                  openai_base_url: 'https://chatgpt.com/backend-api/codex',
                },
              }
            case 'account/read':
              return { account: { type: state.account } }
            case 'model/list':
              return { data: [{ model: 'unit', isDefault: true }] }
            case 'thread/start':
              return {
                thread: { id: String(++thread), ephemeral: true },
                isolatedDynamicTools: true,
                modelProvider: 'openai',
              }
            case 'thread/unsubscribe':
              return { status: state.unsubscribe }
            case 'turn/start': {
              const scope = { threadId: params.threadId, turnId: 'turn-' + params.threadId }
              receive({
                method: 'item/agentMessage/delta',
                params: { threadId: 'stale', itemId: 'ignored', delta: 'private' },
              })
              receive({
                method: 'item/agentMessage/delta',
                params: { ...scope, itemId: 'a', delta: 'ok-' + params.threadId },
              })
              if (state.complete)
                receive({
                  method: 'turn/completed',
                  params: { ...scope, turn: { id: scope.turnId, status: 'completed' } },
                })
              return { turn: { id: scope.turnId } }
            }
          }
          return {}
        },
      }
    },
    async () => state.version || undefined,
  )
  const read = async () => {
    const engine = new CodexEngine(CODEX_DEFAULT, pool.connect)
    const out = await engine.stream({ messages: [{ role: 'user', content: 'Hi' }] })
    let text = ''
    for await (const delta of out.textStream) text += delta
    return text
  }
  const lease = () => pool.connect(vi.fn(), vi.fn(), new AbortController().signal)
  return { pool, state, children, read, lease }
}

it('reuses the catalog child only after verification, opens new threads and detaches previous listeners', async () => {
  const { pool, children, read } = setup()
  expect(await createCodexCatalog(pool.connect)()).toMatchObject({ state: 'ready', defaultModel: 'unit' })
  expect(await read()).toBe('ok-1')
  expect(await read()).toBe('ok-2')
  expect(children).toHaveLength(1)
  const child = children[0]!
  expect(child.calls.filter((c) => c === 'account/read')).toHaveLength(3)
  expect(child.calls.filter((c) => c === 'thread/unsubscribe')).toHaveLength(2)
  expect(child.stop).not.toHaveBeenCalled()
  await pool.clear(true)
  expect(child.stop).toHaveBeenCalledOnce()
})

it('never shares an active lease and rejects writes by a retired lease', async () => {
  const { pool, lease, children } = setup()
  const [a, b] = await Promise.all([lease(), lease()])
  expect(children).toHaveLength(2)
  await Promise.all([a.release!('a'), b.release!('b')])
  expect(children.filter((c) => c.stop.mock.calls.length)).toHaveLength(1)
  const next = await lease()
  expect(() => a.send({ id: 1 })).toThrow(/closed/)
  await a.stop()
  await expect(next.call('model/list', {})).resolves.toBeTruthy()
  await next.stop()
  await pool.clear(true)
  expect(children.every((c) => c.stop.mock.calls.length === 1)).toBe(true)
})

it('retires on changed credentials, failed sign-in or an unconfirmed unsubscribe', async () => {
  const { pool, state, read, children } = setup()
  await read()
  state.version = 'b'
  await read()
  expect(children[0]!.stop).toHaveBeenCalledOnce()
  state.account = 'apiKey'
  await expect(read()).rejects.toThrow(/Sign in/)
  expect(children[1]!.stop).toHaveBeenCalledOnce()
  expect(children[1]!.calls.filter((c) => c === 'turn/start')).toHaveLength(1)
  state.account = 'chatgpt'
  state.unsubscribe = 'notLoaded'
  await read()
  expect(children[2]!.stop).toHaveBeenCalledOnce()
  state.store = 'keyring'
  await read()
  expect(children[3]!.stop).toHaveBeenCalledOnce()
  state.store = 'file'
  state.version = ''
  await read()
  expect(children[4]!.stop).toHaveBeenCalledOnce()
  await pool.clear(true)
})

it('stops an abandoned stream and expires the idle process', async () => {
  vi.useFakeTimers()
  const { pool, children, state, read } = setup()
  try {
    await read()
    await vi.advanceTimersByTimeAsync(46_000)
    expect(children[0]!.stop).toHaveBeenCalledOnce()
    state.complete = false
    const engine = new CodexEngine(CODEX_DEFAULT, pool.connect)
    const out = await engine.stream({ messages: [{ role: 'user', content: 'Stop' }] })
    for await (const _ of out.textStream) break
    expect(children[1]!.stop).toHaveBeenCalledOnce()
    expect(children[1]!.calls).not.toContain('thread/unsubscribe')
  } finally {
    await pool.clear(true)
    vi.useRealTimers()
  }
})

it('projects only Codex quota windows, without billing and account details or other products', async () => {
  const stop = vi.fn(async () => {})
  const primary = { usedPercent: 13, windowDurationMins: 300, resetsAt: 1900000000 }
  const secondary = { usedPercent: 84, windowDurationMins: 10080 }
  const read = (data: object) =>
    codexUsage(async () => ({
      stop,
      send: vi.fn(),
      call: async (method) => {
        expect(method).toBe('account/rateLimits/read')
        return data
      },
    }))
  expect(
    await read({
      rateLimitsByLimitId: { codex: { primary: { ...primary, email: 'hidden' }, secondary, credits: 'private' } },
      rateLimits: { limitId: 'another', primary },
    }),
  ).toEqual([primary, secondary])
  expect(await read({ rateLimits: { limitId: 'another', primary } })).toEqual([])
  expect(await read({ rateLimits: { primary, secondary: { ...secondary, usedPercent: -1 } } })).toEqual([primary])
  expect(stop).toHaveBeenCalledTimes(3)
})
