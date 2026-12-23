// weave:blueprint-agi-interfaces weave:blueprint-scenarios
import { expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { blueprintBrief } from '../../plugins/blueprint/src/main/brief'
import { planView } from '../../plugins/blueprint/src/main/view-plan'
import { appendScenario, importScenario, scenarioBasis, scenarioFile } from '../../plugins/blueprint/src/shared/scenario'
import { AgentHookBridge } from '../../src/main/notifications/agent-hook-bridge'
import { briefQuery, queryWeave } from '../../src/main/plugins/weave-query'
import { blueprintViewTools, configureBlueprintViews, sessionBlueprintTools } from '../../src/main/plugins/workflow-chat'
import { capabilityPrompt, capabilityPromptParts, capabilityToken, scenarioShortcut } from '../../src/shared/conversation-capabilities'

const reconnect = { id: 'remote', title: 'Devices', path: '.weave/remote.md', hash: 'a'.repeat(64), role: 'requirement',
  inputs: ['src/remote.ts'], state: 'confirmed', sections: [{ key: 'why', kind: 'decision', title: 'Why' }],
  checks: [{ key: 'lost', status: 'stale', expect: 'Resume' }, { key: 'deny', status: 'pass', expect: 'Deny' }],
}
const spec = {
  title: 'Reconnect', question: 'What if access is revoked?', assumption: 'Check authorization again',
  steps: reconnect.checks.map(c => ({ label: c.key, source: { topic: 'remote', check: c.key }, current: c.expect, proposed: c.expect })),
  conclusion: 'Revalidate before reconnect',
}
const topics = [reconnect, { ...reconnect, id: 'maybe', role: 'idea', state: 'draft' }]
const index = new Map(topics.map(t => [t.id, t]))
it('retrieves versioned evidence without conversation history or workspace arguments, separating draft and stale proof', async () => {
  const query = { question: 'Resume?', ref: 'remote#why' }
  const read = vi.fn(async (name: string, params: Record<string, string>) => {
    if (name === 'weave_list') return { items: [{ ref: params.view === 'ideas' ? 'maybe' : params.view === 'decisions' ? 'remote#section/why' : 'remote' }] }
    return { hash: reconnect.hash, text: 'Reason for the decision' }
  })
  const data = { topics, revision: '123', issues: [] }
  const result = blueprintBrief(await queryWeave(data, query, read))
  expect(result).toMatchObject({ revision: '123', decisions: ['remote#section/why'], review: ['remote#lost'],
    drafts: [{ ref: 'maybe' }], gaps: ['unknown_ref:remote#why'] })
  expect(result.confirmed[0]).toMatchObject({ hash: reconnect.hash, inputs: ['src/remote.ts'], excerpt: 'Reason for the decision' })
  expect(read.mock.calls.filter(([name]) => name === 'weave_list').map(([, args]) => args.view))
    .toEqual(['topics', 'decisions', 'ideas'])
  expect(read.mock.calls.filter(([name]) => name === 'weave_get').map(([, args]) => args.ref))
    .toEqual(['remote', 'remote#section/why', 'maybe'])
  for (const invalid of [{ question: ' ' }, { ...query, root: '/tmp' }, { ...query, ref: '../other' }]) {
    expect(briefQuery.safeParse(invalid).success).toBe(false)
  }
  await expect(queryWeave(data, { ...query, ref: 'remote' }, async () => ({ hash: 'new', text: '{}' }))).rejects.toThrow('STALE')
  const miss = vi.fn(async () => ({ items: [] }))
  const root = { ...reconnect, id: 'project', role: 'module', path: '.weave/module.md' }
  const empty = blueprintBrief(await queryWeave({ ...data, topics: [...topics, root] }, { question: 'unknown' }, miss))
  expect(miss).toHaveBeenCalledTimes(1)
  expect(empty.gaps).toContain('no_matches')
  expect(empty.confirmed).toEqual([])
})

it('uses live check text and scoped quotes, reading each needed original once without bursts', async () => {
  const data = { topics, revision: '123', issues: [{ path: reconnect.path }] }
  let active = 0
  const read = vi.fn(async (name: string, args: Record<string, string>) => {
    expect(++active).toBe(1)
    await Promise.resolve()
    active--
    if (name === 'weave_list') {
      if (args.view === 'topics') return { items: [{ ref: 'remote' }, { ref: 'maybe', quote: 'Possible change' }] }
      return { items: [] }
    }
    return { hash: reconnect.hash, text: '---\nid: remote\n---\n# Real body', next: 'more' }
  })
  const result = blueprintBrief(await queryWeave(data, { question: 'Resume?', ref: 'remote#lost' }, read))
  expect(read.mock.calls.map(([name, args]) => [name, args.ref ?? args.view])).toEqual([
    ['weave_list', 'topics'], ['weave_list', 'decisions'], ['weave_get', 'remote'],
  ])
  expect(result.confirmed.map(item => item.excerpt)).toEqual(['Resume', '# Real body'])
  expect(result.drafts[0].excerpt).toBe('Possible change')
  expect(result.gaps).toEqual(expect.arrayContaining(['anchor_issues', 'partial:remote', 'partial:maybe']))
})

it('branches without overwriting a saved version and only suspends changed evidence on re-import', async () => {
  const first = await appendScenario(index, undefined, spec)
  first.versions[0].saved = true
  first.versions[0].adopted = 'decision'
  const second = await appendScenario(index, first, { ...spec, title: 'Second' }, 1)
  const branch = await appendScenario(index, second, { ...spec, title: 'Branch' }, 1)
  expect(branch.versions.map(v => v.parent)).toEqual([undefined, 1, 1])
  const restored = importScenario(JSON.parse(JSON.stringify(branch)))
  expect(restored.versions[0].saved).toBe(false)
  expect(restored.versions[0].adopted).toBeUndefined()
  expect(restored.versions[0].basis).toEqual(first.versions[0].basis)
  const scoped = { ...spec, steps: [{ ...spec.steps[0], wholeTopic: true }, spec.steps[1]] }
  const before = await scenarioBasis(index, scoped)
  const after = await scenarioBasis(new Map([['remote', { ...reconnect, hash: 'b'.repeat(64) }]]), scoped)
  expect(after[0]).not.toBe(before[0])
  expect(after[1]).toBe(before[1])
  const retest = structuredClone(reconnect)
  retest.checks[1].status = 'stale'
  const checked = await scenarioBasis(new Map([[retest.id, retest]]), spec)
  expect(checked[0]).toBe(first.versions[0].basis[0])
  expect(checked[1]).not.toBe(first.versions[0].basis[1])
  const changed = structuredClone(reconnect)
  changed.checks[0].expect = 'Require confirmation'
  const actual = await scenarioBasis(new Map([[changed.id, changed]]), spec)
  expect(actual[0]).not.toBe(first.versions[0].basis[0])
  expect(actual[1]).toBe(first.versions[0].basis[1])
  const review = await planView({ topics: [changed], book: branch, command: { op: 'scenario-read', file: 1, version: 1 } })
  expect(review.result).toMatchObject({ reviewSteps: ['lost'], parent: 1, spec })
  await expect(appendScenario(index, branch, spec)).rejects.toThrow()
  await expect(appendScenario(index, { ...branch, archived: true }, spec, 1)).rejects.toThrow()
  await expect(appendScenario(index, undefined, { ...spec, steps: [{ ...spec.steps[0], source: { topic: 'maybe' } }] })).rejects.toThrow('unconfirmed')
  expect(() => scenarioFile({ ...branch, script: 'alert(1)' })).toThrow()
  expect(() => scenarioFile({ ...branch, title: '中'.repeat(24000) })).toThrow('SCENARIO_LIMIT')
})

it('recognizes only explicit scenario requests and projects the composer chip back from history', () => {
  expect(scenarioShortcut('#推演 改动')).toBe('改动')
  expect(scenarioShortcut('  #Scenario: End session')).toBe('End session')
  expect(scenarioShortcut('改动' + capabilityToken('scenario'))).toBe('改动')
  for (const text of ['#推演文档', '## 推演', '解释 #推演 的用法', '#123', '普通推演']) expect(scenarioShortcut(text)).toBeUndefined()
  const prompt = capabilityPrompt('revoke?', ['scenario'])
  expect(prompt).toContain('blueprint_view_preview')
  expect(capabilityPromptParts(prompt)).toEqual({ text: 'revoke?', capabilities: ['scenario'] })
})

it('exposes a read-only brief in plan mode, respects revocation and keeps drafts off ordinary tools', async () => {
  const run = vi.fn(async () => ({ revision: 0, result: 'brief' }))
  configureBlueprintViews(() => run)
  const life = new AbortController()
  let active = true
  try {
    const tools = blueprintViewTools('project', '/tree', {} as never, () => active ? 'plan' : undefined, life.signal, 'scenario')
    const invoke = (name: string, args: object) => tools.find(t => t.name === name)!.execute({ name, id: name, arguments: args }, life.signal)
    expect(await invoke('blueprint_brief', { question: 'Reconnect?' })).toMatchObject({ content: expect.stringContaining('brief') })
    expect(await invoke('blueprint_view_preview', { revision: 0, file: 1, spec: '{}', snapshot: reconnect.hash })).toMatchObject({ isError: true })
    active = false
    expect(await invoke('blueprint_brief', { question: 'Retry?' })).toMatchObject({ isError: true })
    expect(run).toHaveBeenCalledTimes(1)
    const normal = blueprintViewTools('project', '/tree', {} as never, () => 'auto-run', life.signal)
    expect(normal.find(t => t.name === 'blueprint_view_preview')!.parameters.safeParse({ revision: 0, file: 1, spec: '{}' }).success).toBe(false)
  } finally { life.abort(); configureBlueprintViews(() => undefined) }
})

it('drops an in-flight brief after cancellation or workspace revocation', async () => {
  for (const cause of ['cancel', 'revoke']) {
    let active = true
    const life = new AbortController()
    const session = sessionBlueprintTools({ valid: () => active, run: async (_args, _expected, _signal, valid) => {
      expect(valid()).toBe(true)
      if (cause === 'cancel') life.abort()
      else active = false
      expect(valid()).toBe(false)
      return { revision: 0, result: 'prior workspace data' }
    } })
    const result = await session.call('blueprint_brief', { question: 'Reconnect?' }, life.signal)
    expect(result).toMatchObject({ isError: true })
    expect(JSON.stringify(result)).not.toContain('prior workspace data')
  }
})

it('connects a real MCP client to the scoped terminal and rejects a wrong token, injected paths and inactive scenario turns', async () => {
  let selected = false
  const run = vi.fn(async () => ({ revision: 2, result: 'ok' }))
  const bridge = new AgentHookBridge({ onPayload() {}, onBlueprint: (id, token) => id === 'terminal' && token === 'fixture'
    ? sessionBlueprintTools({ run, valid: scenario => !scenario || selected }) : undefined })
  const client = new Client({ name: 'test', version: '1' })
  await bridge.start()
  try {
    const url = new URL('http://127.0.0.1:' + bridge.getEnv().JANUSX_HOOK_PORT + '/api/blueprint/terminal')
    const headers = { authorization: 'Bearer fixture' }
    expect((await fetch(url, { method: 'POST', headers: { authorization: 'Bearer wrong' } })).status).toBe(403)
    expect((await fetch(url, { method: 'POST', headers: { ...headers, origin: 'https://example.test' } })).status).toBe(403)
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }))
    const tools = (await client.listTools()).tools
    expect(tools.map(t => t.name)).toEqual(['blueprint_brief', 'blueprint_view_read', 'blueprint_view_preview'])
    expect(tools[0].inputSchema.properties).toHaveProperty('question')
    expect((await client.callTool({ name: 'blueprint_brief', arguments: { question: 'What?', root: '/other' } })).isError).toBe(true)
    expect((await client.callTool({ name: 'blueprint_view_read', arguments: {} })).isError).toBe(true)
    expect(run).not.toHaveBeenCalled()
    expect((await client.callTool({ name: 'blueprint_brief', arguments: { question: 'What?' } })).isError).toBeFalsy()
    selected = true
    await client.callTool({ name: 'blueprint_view_preview', arguments: { file: 2, revision: 3, snapshot: reconnect.hash, spec: '{}' } })
    expect(run.mock.calls[1].slice(0, 2)).toEqual([{ op: 'scenario-preview', file: 2, snapshot: reconnect.hash, spec: '{}' }, 3])
  } finally { await client.close(); await bridge.stop() }
}, 15000)
