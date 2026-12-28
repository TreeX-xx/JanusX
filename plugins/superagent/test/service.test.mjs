// weave:agent-superagent-independence
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { NativePeer } from '@janusx/plugin-sdk/native'

const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'))
const method = 'orchestration.decide'

async function launch(t) {
  assert.ok(manifest.native.methods.includes(method))
  const generation = randomUUID()
  const child = fork(new URL('../' + manifest.native.entry, import.meta.url), ['--janusx-native-generation=' + generation], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'], execArgv: [],
  })
  const calls = []
  const peer = new NativePeer({
    send: packet => child.send(packet),
    listen(fn) { child.on('message', fn); return () => child.off('message', fn) },
  }, generation, async name => { calls.push(name); return null })
  const invoke = (name, input) => peer.call(name, input, undefined, 5000)
  const exited = once(child, 'exit')
  child.once('exit', () => peer.close())
  t.after(async () => {
    try { await invoke('lifecycle.stop', null) }
    finally {
      peer.close()
      child.kill()
      await exited
    }
    assert.deepEqual(calls, [], 'Decisions must not require host callbacks')
  })
  await invoke('lifecycle.start', {})
  const decide = async (operation, fields = {}) => {
    const response = await invoke(method, { version: 1, input: { operation, ...fields } })
    assert.equal(response.operation, operation)
    assert.equal(response.version, 1)
    return response.result
  }
  return { decide, invoke }
}

test('the packaged service supports history and workflow decisions without JanusX', async t => {
  const { decide } = await launch(t)
  assert.match((await decide('instructions')).continuity, /work_history/)
  assert.ok((await decide('history.search', { query: '登陆' })).variants.includes('登录'))
  assert.ok((await decide('history.recipes')).some(recipe => recipe.action === 'fix' && recipe.followups.length))
  const checks = [...Array(12).fill('passed'), 'not_run']
  const selection = await decide('history.material', { action: 'fix', changes: 40, completed: 2, limitations: 1, supplements: 3, checks })
  assert.ok(selection.checks.includes(12))
  const node = { added: true, mutable: true, dependencies: [], conflicts: [] }
  const graph = await decide('plan.order', { kind: 'parallel', nodes: [
    { ...node, role: 'test' }, { ...node, role: 'develop' }, { ...node, role: 'develop' },
  ] })
  assert.deepEqual(graph.dependencies, [[1, 2], [], []])
  const waiting = { state: 'waiting', dependencies: [] }
  assert.deepEqual(await decide('group.advance', { nodes: [waiting, waiting, { ...waiting, dependencies: [1] }] }),
    { ready: [1, 0], blocked: [] })
})

test('invalid requests fail without invalidating the service or accepting a project override', async t => {
  const { invoke, decide } = await launch(t)
  await assert.rejects(invoke(method, { version: 2, input: { operation: 'history.recipes' } }))
  await assert.rejects(decide('history.search', { query: 'login', workspaceId: 'other' }))
  await assert.rejects(decide('group.advance', { nodes: [{ state: 'waiting', dependencies: [0] }] }))
  await assert.rejects(decide('launch'))
  assert.deepEqual(await decide('group.advance', { nodes: [
    { state: 'blocked', dependencies: [] }, { state: 'waiting', dependencies: [0] },
  ] }), { ready: [], blocked: [1] })
})
