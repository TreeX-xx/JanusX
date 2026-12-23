// weave:blueprint-knowledge-to-delivery
import { describe, expect, it } from 'vitest'
import { planView } from '../../plugins/blueprint/src/main/view-plan'
import {
  acceptPreview, inspectView, library, prepareView, replaceView, resolveSource, viewSchema,
  type ViewIndex, type ViewTopic,
} from '../../plugins/blueprint/src/shared/personal-view'
import { groupIdeas, impact, moduleGraph } from '../../plugins/blueprint/src/ui/weave/map-data'
import { project, type Topic } from '../../plugins/blueprint/src/ui/weave/model'
import { blueprintViewTools, configureBlueprintViews } from '../../src/main/plugins/workflow-chat'

function topic(id: string, overrides: Partial<Topic> = {}): Topic {
  return { id, hash: id, title: id, state: 'confirmed', role: 'module', path: id + '/module.md',
    checks: [], sections: [], ...overrides }
}
const base = () => topic('remote', {
  role: 'requirement', rules: ['rule'],
  checks: [{ key: 'access', expect: 'deny access', status: 'untested' }, { key: 'drop', expect: 'continue', status: 'untested' }],
})
function index(value: ViewTopic = base()): ViewIndex {
  return new Map([[value.id, value], ['rule', topic('rule')]])
}
const source = { topic: 'remote', check: 'drop' }
const scene = {
  version: 1, id: 'terminal', kind: 'scene', title: 'Terminal',
  nodes: [{ id: 'host', x: 90, y: 50, source, field: 'expect' }, { id: 'phone', x: 10, y: 50, label: 'Phone', go: 'lost' }],
  edges: [{ from: 'phone', to: 'host', when: ['lost'] }],
  steps: [{ id: 'lost', label: 'Network', source }, { id: 'unpair', label: 'Revoke', source: { topic: 'remote', check: 'access' }, wholeTopic: true }],
}
describe('declarative personal views', () => {
  it('rejects scripts, remote resources, arbitrary actions, unsupported versions and unbounded scenes', () => {
    expect(viewSchema.safeParse(scene).success).toBe(true)
    const node = scene.nodes[0]
    for (const extra of [{ version: 2 }, { html: '<script/>' }, { action: 'weave_write' }, { nodes: Array(61).fill(node) },
      { steps: [...scene.steps, scene.steps[0]] }, { edges: [{ from: 'phone', to: 'absent' }] },
      ...[{ url: 'https://example.test' }, { x: Infinity }, { x: 101 }, { when: ['missing'] }, { source: { topic: '../path' } },
        { onClick: 'shell' }, { line: [[1, 2], [3, -1]] }, { id: 'constructor' }].map(bad => ({ nodes: [{ ...node, ...bad }, scene.nodes[1]] }))]) {
      expect(viewSchema.safeParse({ ...scene, ...extra }).success, JSON.stringify(extra)).toBe(false)
    }
    expect(() => library({ saved: [], more: '中'.repeat(24000) })).toThrow('VIEW_LIMIT')
  })
  it('keeps the original out of storage and distinguishes live data from interpretations', async () => {
    const saved = await prepareView(index(), scene)
    expect(JSON.stringify(saved)).not.toContain('deny access')
    const changed = base()
    changed.path = 'moved.md'; changed.title = 'Renamed'; changed.hash = 'new'; changed.checks[0].status = 'fail'
    expect((await inspectView(index(changed), saved.spec)).basis).toEqual(saved.basis)
    expect(resolveSource(index(changed), source)?.title).toBe('Renamed')
    changed.checks.push({ key: 'new', expect: 'new constraint', status: 'untested' })
    const current = (await inspectView(index(changed), saved.spec)).basis
    expect(current[0]).toBe(saved.basis[0])
    expect(current[1]).not.toBe(saved.basis[1])
    changed.checks[1].expect = 'stop'
    expect((await inspectView(index(changed), saved.spec)).basis[0]).not.toBe(saved.basis[0])
    const rules = index()
    rules.delete('rule')
    expect([...(await inspectView(rules, saved.spec)).missing]).toEqual(['remote'])
    changed.checks.splice(1, 1)
    await expect(prepareView(index(changed), scene)).rejects.toThrow('Missing source')
    expect(resolveSource(index({ ...base(), state: 'retired' }), source)).toBeUndefined()
  })
  it('rejects a stale confirmation and preserves personal positions and a recoverable version through partial edits', async () => {
    const topics = [...index().values()]
    const plan = await planView({ topics, command: { op: 'preview', spec: JSON.stringify(scene) } })
    const pending = library('next' in plan && plan.next)
    const token = pending.preview!.token
    await expect(acceptPreview(index(), pending, 'another')).rejects.toThrow('CONFLICT')
    const changed = base()
    changed.checks[1].expect = 'stop'
    await expect(acceptPreview(index(changed), pending, token)).rejects.toThrow('STALE')
    const book = await acceptPreview(index(), pending, token)
    book.saved[0].positions = [{ id: 'phone', x: 33, y: 45 }]
    const patch = { update: 'terminal', node: { ...scene.nodes[1], label: 'Device' } }
    const modified = await planView({ topics, book, command: { op: 'preview', spec: JSON.stringify(patch) } })
    const next = library('next' in modified && modified.next)
    const accepted = await acceptPreview(index(), next, next.preview!.token)
    expect(accepted.preview).toBeUndefined()
    expect(accepted.saved[0].positions).toEqual(book.saved[0].positions)
    expect(accepted.saved[0].spec).toMatchObject({ nodes: [{ id: 'host' }, { label: 'Device' }] })
    expect(replaceView(accepted, accepted.previous!).saved[0]).toEqual(book.saved[0])
    const read = await planView({ topics: [...index(changed).values()], book, command: { op: 'read', id: 'terminal', step: 'lost' } })
    expect(read.result).toMatchObject({ reviewSteps: ['lost', 'unpair'], step: scene.steps[0] })
    expect(read.result).toHaveProperty('spec', undefined)
  })
  it('groups only active ideas and follows explicit, cross-level module paths with cycles and missing targets', () => {
    const m = project({ state: 'ready', revision: '1', writable: false, assets: [], issues: [], topics: [
      topic('a', { dependsOn: ['b', 'absent'] }), topic('b', { dependsOn: ['c'] }), topic('c', { dependsOn: ['a'] }),
      topic('sub', { module: 'b' }), topic('new', { module: 'sub', role: 'idea', state: 'draft' }),
      topic('dismissed', { module: 'sub', role: 'idea', state: 'retired' }), topic('other', { role: 'requirement', needs: ['b'] }),
    ] })
    expect(groupIdeas(m, 'b', 'NEW')[0][1].map(i => i.ref)).toEqual(['new'])
    expect(groupIdeas(m, 'a')).toEqual([])
    const graph = moduleGraph(m)
    expect(graph.get('a')?.uses).toEqual(['b', 'absent'])
    expect(graph.get('b')?.callers).toEqual(['a'])
    expect(impact(graph, 'c')).toMatchObject({ indirect: ['a'], cycle: ['c', 'a', 'b', 'c'] })
    expect(impact(graph, 'c').pathTo('a')).toEqual(['a', 'b', 'c'])
  })
  it('never invokes a view write after cancellation, during planning or after the workspace session ends', async () => {
    let calls = 0
    configureBlueprintViews(() => async () => { calls++; return { revision: 1, result: 'ok' } })
    try {
      let mode: 'plan' | undefined = 'plan'
      const life = new AbortController()
      const tools = blueprintViewTools('project', '/workspace', {} as never, () => mode, life.signal)
      const invoke = (op: string, args: object) => {
        const name = 'blueprint_view_' + op
        return tools.find(t => t.name === name)!.execute({ name, id: name, arguments: args }, new AbortController().signal)
      }
      expect(await invoke('preview', { spec: '{}', revision: 0 })).toMatchObject({ isError: true })
      mode = undefined
      expect(await invoke('read', {})).toMatchObject({ isError: true })
      life.abort()
      await expect(invoke('read', {})).rejects.toThrow()
      expect(calls).toBe(0)
    } finally { configureBlueprintViews(() => undefined) }
  })
})
