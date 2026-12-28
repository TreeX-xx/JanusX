// weave:agent-superagent-independence
import { expect, it, vi } from 'vitest'
import type { JsonValue } from '@janusx/plugin-sdk'
import { createCoordinator } from '../../plugins/superagent/src/coordinator'
import { historyMatch } from '../../src/main/janus/superagent/work-history'
import { PluginOrchestration, type SuperAgentActivation, type PlanNode } from '../../src/main/janus/superagent/plugin-orchestration'

const method = 'orchestration.decide'
const signal = new AbortController().signal
const fixture = () => {
  const coordinator = createCoordinator()
  const call = vi.fn<SuperAgentActivation['call']>((name, value, abort) => coordinator.call(name, value, abort ?? signal))
  const activation = { active: true, signal, declares: (name: string) => name === method, call }
  let current: SuperAgentActivation | undefined = activation
  const bridge = new PluginOrchestration(() => current)
  const reply = (operation: string, result: JsonValue) => call.mockResolvedValueOnce({ version: 1, operation, result })
  return { activation, call, reply, bridge, replace: (next?: SuperAgentActivation) => { current = next } }
}

it('negotiates at activation time and keeps pre-extension packages on their original path', async () => {
  const { activation, call, bridge, replace } = fixture()
  replace({ ...activation, declares: undefined })
  expect(await bridge.instructions(signal)).toBeUndefined()
  expect(await bridge.history('登陆')).toBeUndefined()
  expect(await bridge.recipes()).toEqual([])
  replace({ ...activation, declares: () => false })
  expect(await bridge.order('group', [node()])).toBeUndefined()
  expect(await bridge.advance([waiting()], signal)).toEqual({ ready: [0], blocked: [] })
  replace()
  expect(await bridge.history('账户')).toBeUndefined()
  expect(call).not.toHaveBeenCalled()
  replace(activation)
  expect(await bridge.instructions(signal)).toMatchObject({
    dispatch: expect.stringContaining('work_route'), parallel: expect.stringContaining('work_parallel'),
    continuity: expect.stringContaining('work_group'),
  })
  expect(call).toHaveBeenCalledWith(method, { version: 1, input: { operation: 'instructions' } }, expect.anything(), 5000)
})

it('rejects wrong versions, wrong operations, errors, late replies and inactive services without legacy dispatch', async () => {
  const { activation, call, bridge, replace } = fixture()
  for (const reply of [null, { version: 2, operation: 'history.recipes', result: [] },
    { version: 1, operation: 'history.search', result: [] }, { version: 1, operation: 'history.recipes', result: [], execute: true }]) {
    call.mockResolvedValueOnce(reply)
    await expect(bridge.recipes()).rejects.toThrow(/Invalid/)
  }
  call.mockRejectedValueOnce(new Error('TIMEOUT'))
  await expect(bridge.history('登录')).rejects.toThrow('TIMEOUT')
  const abort = new AbortController()
  const cancelled = bridge.history('登录', abort.signal)
  abort.abort()
  await expect(cancelled).rejects.toThrow()
  const pending = bridge.order('parallel', [node()], signal)
  replace({ ...activation })
  await expect(pending).rejects.toThrow(/changed/)
  replace({ ...activation, active: false })
  await expect(bridge.recipes()).rejects.toThrow(/inactive/)
  const native = new AbortController()
  replace({ ...activation, signal: native.signal })
  const retired = bridge.recipes()
  native.abort()
  await expect(retired).rejects.toThrow()
  await expect(bridge.history('登录')).rejects.toThrow()
})

it('keeps original text local and applies bounded literal aliases and prioritized verification gaps', async () => {
  const { call, bridge, reply } = fixture()
  const plan = await bridge.history('登陆')
  expect(historyMatch('登陆', ['登录表单'])).toBe(0)
  expect(historyMatch('登陆', ['登录表单'], plan)).toBeGreaterThan(0)
  expect(historyMatch('登陆', ['登陆表单'], plan)).toBeGreaterThan(historyMatch('登陆', ['登录表单'], plan))
  expect(historyMatch('.*', ['unrelated'], await bridge.history('.*'))).toBe(0)
  expect(call.mock.calls[0][1]).toEqual({ version: 1, input: { operation: 'history.search', query: '登陆' } })
  const input = { action: 'fix', supplements: 7, changes: 100, completed: 5, limitations: 0,
    checks: [...Array<string>(12).fill('passed'), 'not_run', 'failed'] }
  const result = await bridge.select(input, signal)
  expect(result).toEqual({ recent: 4, changes: 20, completed: 5, limitations: 0,
    checks: [0, 1, 2, 3, 4, 5, 6, 7, 12, 13], excerpt: 2200 })
  expect(call.mock.calls.at(-1)![1]).toEqual({ version: 1, input: { operation: 'history.material', ...input } })
  for (const edit of [{ checks: [0, 0] }, { checks: [14] }, { limitations: 1 }, { recent: 5 }, { excerpt: 10000 }, { path: 'other' }]) {
    reply('history.material', { ...result!, ...edit })
    await expect(bridge.select(input, signal)).rejects.toThrow(/Invalid/)
  }
})

it('validates plain recipes and binds the version to the full definition including undisplayed steps', async () => {
  const { bridge, reply } = fixture()
  const [{ version, ...recipe }] = await bridge.recipes()
  expect(version).toMatch(/^[a-f0-9]{64}$/)
  const revised = structuredClone(recipe)
  revised.followups[0].goal.en += ' Review the documentation.'
  reply('history.recipes', [revised])
  expect((await bridge.recipes())[0].version).not.toBe(version)
  for (const edit of [{ action: 'handoff' }, { workerBackend: 'claude' }, { label: { en: 'approve', 'zh-CN': 'x\u202e' } },
    { followups: Array(4).fill(recipe.followups[0]) }, { followups: [{ ...recipe.followups[0], workspaceId: 'other' }] }]) {
    reply('history.recipes', [{ ...recipe, ...edit }])
    await expect(bridge.recipes()).rejects.toThrow(/Invalid/)
  }
  reply('history.recipes', [recipe, recipe])
  await expect(bridge.recipes()).rejects.toThrow(/Invalid/)
})

const node = (patch: Partial<PlanNode> = {}): PlanNode => ({
  dependencies: [], conflicts: [], role: 'other', added: true, mutable: true, ...patch,
})

it('orders conflicts and verification, retaining deliberate test-first plans', async () => {
  const { bridge } = fixture()
  const test = node({ role: 'test', conflicts: [1] })
  const implementation = node({ role: 'develop', conflicts: [0] })
  expect(await bridge.order('parallel', [test, implementation])).toEqual({ order: [1, 0], dependencies: [[1], []] })
  expect(await bridge.order('parallel', [test, { ...implementation, dependencies: [0] }]))
    .toEqual({ order: [0, 1], dependencies: [[], [0]] })
  expect(await bridge.order('group', [test, implementation])).toEqual({ order: [0, 1], dependencies: [[], [0]] })
  await expect(bridge.order('parallel', [node({ dependencies: [1] }), node({ dependencies: [0] })])).rejects.toThrow()
  await expect(bridge.order('group', [node({ dependencies: [1] })])).rejects.toThrow()
})

it('rejects missing barriers, forged prerequisites, reversed final tests and rewrites to live steps', async () => {
  const { bridge, reply } = fixture()
  const conflicts = [node({ conflicts: [1], role: 'develop' }), node({ conflicts: [0], role: 'test' })]
  for (const [order, dependencies] of [
    [[0], [[], [0]]], [[1, 0], [[1], []]], [[0, 1], [[], []]],
    [[0, 1], [[1], [0]]], [[0, 0], [[], [0]]], [[0, 1], [[], [0, 0]]],
  ]) {
    reply('plan.order', { order, dependencies })
    await expect(bridge.order('parallel', conflicts)).rejects.toThrow(/Invalid/)
  }
  for (const nodes of [[node(), node()], [conflicts[0], { ...conflicts[1], mutable: false, added: false }]]) {
    reply('plan.order', { order: [0, 1], dependencies: [[], [0]] })
    await expect(bridge.order('parallel', nodes)).rejects.toThrow(/Invalid/)
  }
  reply('plan.order', { order: [0, 1], dependencies: [[], []] })
  await expect(bridge.order('group', [node(), node({ dependencies: [0] })])).rejects.toThrow(/Invalid/)
})

const waiting = (...dependencies: number[]) => ({ state: 'waiting', dependencies })
it('prioritizes long chains, accepts a bounded batch and never makes a blocked dependency runnable', async () => {
  const { bridge, reply, call } = fixture()
  const nodes = [waiting(), waiting(), waiting(1), waiting(2), waiting()]
  expect(await bridge.advance(nodes, signal)).toEqual({ ready: [1, 0, 4], blocked: [] })
  reply('group.advance', { ready: [4], blocked: [] })
  expect(await bridge.advance(nodes, signal)).toEqual({ ready: [4], blocked: [] })
  nodes[1].state = 'stale'
  expect(await bridge.advance(nodes, signal)).toEqual({ ready: [0, 4], blocked: [2, 3] })
  for (const next of [{ ready: [2], blocked: [2, 3] }, { ready: [0], blocked: [] },
    { ready: [], blocked: [2, 3] }, { ready: [0, 0], blocked: [2, 3] }]) {
    reply('group.advance', next)
    await expect(bridge.advance(nodes, signal)).rejects.toThrow(/Invalid/)
  }
  call.mockClear()
  expect(await bridge.advance([{ state: 'active', dependencies: [] }, waiting(0)], signal)).toEqual({ ready: [], blocked: [] })
  expect(call).not.toHaveBeenCalled()
})
