// weave:blueprint-mcp
import { afterEach, expect, it } from 'vitest'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { JsonValue } from '@janusx/plugin-sdk'
import { openWorkflowChat } from '../../src/main/plugins/workflow-chat'
import { projectWorkflowLaunch } from '../../src/main/plugins/session-mcp'
import { WeaveWorkbench } from '../../src/main/plugins/weave-workbench'
import { assetReferences, body, inLibrary, initialScope, linkedItem, project, type Snapshot, type Topic } from '../../plugins/blueprint/src/ui/weave/model'
import { assetSummary } from '../../plugins/blueprint/src/ui/weave/asset-summary'
import type { Original, Plan } from '../../plugins/blueprint/src/ui/weave/api'
import { dependencies, dependencyGrid } from '../../plugins/blueprint/src/ui/weave/dependencies'

const cleanup: Array<() => Promise<unknown>> = []
it('uses a readable Markdown heading and excerpt without leaking markup into cards', () => {
  const md = '\uFEFF---\r\nid: sample\r\n---\r\n<!-- note -->\n# **蓝图** [导航](guide.md)\n\n' +
    '用 `Esc` 关闭面板，再回到选中的资料。下一句可以在预览中阅读。\n\n## 更多'
  expect(assetSummary(md, 'md')).toEqual({ title: '蓝图 导航', text: '用 Esc 关闭面板，再回到选中的资料。' })
  expect(assetSummary('# 标题', 'md')).toEqual({ title: '标题', text: '' })
  expect(assetSummary('没有标题\n也可以阅读。', 'md')).toEqual({ text: '没有标题 也可以阅读。' })
  expect(assetSummary('  访谈\n\n  讨论  ', 'txt').text).toBe('访谈 讨论')
  expect(assetSummary('x'.repeat(3000), 'txt').text).toHaveLength(240)
  expect(assetSummary('{"name":"private value","cases":[]}', 'json').text).toBe('2 个字段 · name, cases')
  expect(assetSummary('[1,2,3]', 'json').text).toBe('数组 · 3 项')
  expect(assetSummary('{invalid', 'json').text).toBe('{invalid')
})

it('counts referring documents consistently without mixing in their owner or dropping changed citations', () => {
  const original = { incoming: true, ref: 'guide', label: '引用文档', note: '第 1 页' }
  const links = [{ incoming: false, ref: 'module', label: '所属模块' }, original,
    { ...original, note: '第 3 页', changed: true }]
  expect(assetReferences(links)).toEqual([{ ...original, changed: true, note: '第 1 页 · 第 3 页' }])
  expect(original.note).toBe('第 1 页')
})
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close() })
async function fixture() {
  const home = await mkdtemp(join(tmpdir(), 'weave-bridge-'))
  const root = join(home, 'main'), other = join(home, 'other'), entry = join(home, 'weave.cjs')
  const life = new AbortController()
  cleanup.push(async () => { life.abort(); await rm(home, { recursive: true, force: true, maxRetries: 5 }) })
  await cp(resolve('docs/examples/weave/project'), root, { recursive: true })
  await mkdir(other)
  await writeFile(entry, gunzipSync(await readFile('plugins/weave/upstream/weave-mcp.cjs.gz')))
  const launch = { command: process.execPath, args: [entry], env: {} }
  const bridge = new WeaveWorkbench()
  const binding = { owner: 'page', project: 'demo', root, lifetime: life.signal, launch }
  const ui = <T = unknown>(op: JsonValue, owner = 'page', cwd = root) =>
    bridge.call({ ...binding, owner, root: cwd }, op) as Promise<T>
  return { bridge, root, other, launch, life, binding, ui }
}

it('keeps the original body and exact check in a brief when the header exceeds the first page', async () => {
  const { ui, root } = await fixture()
  const source = '---\nid: long-header\nrole: requirement\nstate: confirmed\n' +
    '# Long metadata comment\n'.repeat(220) + 'checks:\n  resume:\n    expect: Reconnect\n---\n# Restore\n\nCheck access first.\n'
  await writeFile(join(root, '.weave/network/long-header.md'), source)
  const result = await ui<{ excerpts: { ref: string; excerpt: string }[] }>({
    op: 'brief', question: 'Restore', ref: 'long-header#resume',
  })
  expect(result.excerpts.slice(0, 2)).toMatchObject([
    { ref: 'long-header#resume', excerpt: 'Reconnect' },
    { ref: 'long-header', excerpt: '# Restore\n\nCheck access first.' },
  ])
})

it('round trips the same Topic through chat and Blueprint and refuses a preview invalidated by the other writer', async () => {
  const { ui, root, launch, life } = await fixture()
  const approvals: Array<{ args: Record<string, unknown>; preview?: boolean }> = []
  const chat = await openWorkflowChat(projectWorkflowLaunch(launch, root), life.signal,
    async (name, _id, args, _signal, preview) => { if (name === 'weave_write') approvals.push({ args, preview }) })
  cleanup.push(chat.close)
  async function invoke<T>(tool: string, args: Record<string, unknown>): Promise<T> {
    const name = tool === 'read' ? 'weave_get' : 'weave_' + tool
    const response = await chat.tools.find(t => t.name === name)!.execute({ id: name, name, arguments: args }, life.signal)
    expect(response.isError, response.content).not.toBe(true)
    return JSON.parse(response.content)
  }
  const ref = 'reconnect'
  async function readTopic() {
    type Page = Original & { next?: string }
    let page = await invoke<Page>('read', { ref })
    let text = page.text
    while (page.next) {
      page = await invoke<Page>('read', { ref, cursor: page.next })
      text += page.text
    }
    return { ...page, text }
  }
  const before = await ui<Original>({ op: 'read', ref })
  const plan = await ui<Plan>({ op: 'preview', ref, hash: before.hash, text: before.text + '\nPending change\n' })
  expect(plan.status).toBe('preview')
  const topic = await readTopic()
  expect(topic.hash).toBe(before.hash)
  const section = '\n## 恢复路径\n<!-- weave: architecture id=restore -->\n\n先核验授权。\n\n## 采用授权校验\n<!-- weave: decision id=auth -->\n\n避免未授权重连。\n'
  const proposal = await invoke<Plan>('write', { path: topic.path, expectedHash: topic.hash, text: topic.text + section })
  await invoke('write', { path: topic.path, previewId: proposal.previewId })
  expect(approvals[0].preview).toBe(true)
  expect(approvals[1]).toMatchObject({ preview: false, args: { diff: expect.stringContaining('恢复路径') } })
  expect(await ui({ op: 'apply', previewId: plan.previewId })).toMatchObject({ state: 'conflict' })
  expect(await ui({ op: 'preview', ref, hash: before.hash, text: before.text })).toMatchObject({ state: 'conflict' })
  const index = project(await ui<Snapshot>({ op: 'snapshot' }))
  expect(index.items.get(ref)?.kind).toBe('requirement')
  expect(index.items.get(ref + '#section/auth')).toMatchObject({ kind: 'decision', parent: ref })
  const key = ref + '#section/restore'
  const sub = await ui<Original>({ op: 'read', ref: key })
  expect(body(sub.text, index.items.get(key)!).trim()).toBe('先核验授权。')
  expect(await ui({ op: 'preview', ref: key, hash: sub.hash, text: 'unsafe' })).toMatchObject({ state: 'conflict' })
  const current = await ui<Original>({ op: 'read', ref })
  const updated = current.text.replace('先核验授权。', '先核验设备授权。')
  const edit = await ui<Plan>({ op: 'preview', ref, hash: current.hash, text: updated })
  expect(await ui({ op: 'apply', previewId: edit.previewId }, 'unrelated')).toEqual({ state: 'conflict' })
  const applied = await ui({ op: 'apply', previewId: edit.previewId })
  expect(applied).toMatchObject({ status: 'applied', path: topic.path, hash: edit.hash })
  expect(await readTopic()).toMatchObject({ text: updated, hash: edit.hash, path: topic.path })
  expect(await ui({ op: 'apply', previewId: edit.previewId })).toEqual({ state: 'conflict' })
  const matches = await invoke<{ items: { ref: string }[] }>('list', { file: 'src/reconnect.js' })
  expect(matches.items.map(i => i.ref)).toContain(ref)
  await invoke('read', { ref: ref + '#work/progress' })
  const progress = { stage: 'done', summary: '恢复流程已交付。' }
  const change = await invoke<Plan>('write', { ref, progress })
  expect(change.status).toBe('preview')
  await invoke('write', { path: topic.path, previewId: change.previewId })
  const refreshed = project(await ui<Snapshot>({ op: 'snapshot' }))
  expect(refreshed.items.get(ref)).toMatchObject({ stage: 'done', status: 'untested', topic: { progress } })
  expect(refreshed.items.get(ref)?.topic?.checks).toEqual(index.items.get(ref)?.topic?.checks)
  expect(await readdir(root)).not.toContain('.agents')
})

it('keeps evidence tied to implementation bytes and exposes only declared inputs and versioned assets', async () => {
  const { bridge, ui, root, binding } = await fixture()
  const snapshot = await ui<Snapshot>({ op: 'snapshot' })
  expect(snapshot.state).toBe('ready')
  expect(JSON.stringify(snapshot)).not.toContain('短暂断网时')
  const model = project(snapshot)
  expect(model.first?.ref).toBe('reconnect')
  expect(model.items.get('reconnect')).toMatchObject({ status: 'untested', stage: 'active' })
  expect(model.items.get('handoff')?.status).toBe('pass')
  expect(await ui({ op: 'snapshot', revision: snapshot.revision })).toEqual({ state: 'current' })
  const path = 'src/reconnect.js', asset = '.weave/network/assets/interviews/interview.txt'
  const input = { ...binding, version: async (file: string) => { expect(file).toBe(path); return 'test-version' } }
  expect(await bridge.call(input, { op: 'input', path: '.env' })).toEqual({ state: 'unavailable' })
  expect(await bridge.call(input, { op: 'input', path })).toEqual({ version: 'test-version' })
  expect(await ui({ op: 'read', ref: '../package.json' })).toEqual({ state: 'unavailable' })
  expect(await ui({ op: 'read', ref: asset })).toMatchObject({ text: expect.any(String) })
  expect(await ui({ op: 'preview', ref: asset, hash: model.items.get(asset)!.hash!, text: 'overwritten' })).toEqual({ state: 'conflict' })
  await writeFile(join(root, path), 'changed')
  await writeFile(join(root, asset), 'replaced')
  const next = project(await ui<Snapshot>({ op: 'snapshot', revision: snapshot.revision }))
  expect(next.items.get('reconnect')).toMatchObject({ status: 'stale', stage: 'active' })
  expect(next.links.get('reconnect')).toContainEqual(expect.objectContaining({ ref: asset, changed: true }))
  expect(next.items.get('handoff')?.status).toBe('pass')
  expect(next.items.get('network')?.status).toBe('confirmed')
})

it('previews a new original inside a confirmed module and reuses identical content across modules', async () => {
  const { ui, root } = await fixture()
  const path = '.weave/network/assets/访谈记录.md'
  const original = { op: 'import', module: 'network', name: '访谈记录.md', text: '# 访谈记录\n字节保留。\r\n' }
  expect(await ui({ ...original, name: '../test.md' })).toEqual({ state: 'invalid' })
  expect(await ui({ ...original, name: 'credentials.json' })).toEqual({ state: 'invalid' })
  expect(await ui({ ...original, module: 'reconnect' })).toEqual({ state: 'conflict' })
  const draft = await ui<Plan>(original)
  expect(draft).toMatchObject({ status: 'preview', path })
  await expect(readFile(join(root, path))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await ui({ op: 'apply', previewId: draft.previewId })).toMatchObject({ status: 'applied' })
  expect(await readFile(join(root, path), 'utf8')).toBe(original.text)
  expect(await ui({ ...original, name: 'copy.md', module: 'identity' })).toEqual({ status: 'reused', path })
  expect(await ui({ ...original, text: 'changed' })).toEqual({ state: 'exists' })
  const model = project(await ui<Snapshot>({ op: 'snapshot' }))
  expect(model.materials.filter(i => inLibrary(model, i, { module: 'network', extension: 'md' })).map(i => i.path)).toEqual([path])
  expect(model.links.get(path)?.filter(link => link.incoming)).toEqual([])
})

it('binds preview bytes to a current indexed image and rejects outside paths and changed versions', async () => {
  const { root, ui, binding, bridge } = await fixture()
  const ref = '.weave/network/assets/preview.png'
  const bytes = Buffer.from([137, 80, 78, 71, 0, 1])
  await writeFile(join(root, ref), bytes)
  const hash = (await ui<Snapshot>({ op: 'snapshot' })).assets.find(item => item.path === ref)!.hash
  const media = async (file: string) => { expect(file).toBe(ref); return bytes }
  const request = { op: 'media', ref, hash }
  expect(await bridge.call({ ...binding, media }, request)).toEqual({ bytes: bytes.length, data: bytes.toString('base64') })
  expect(await bridge.call({ ...binding, media }, { ...request, ref: 'elsewhere.png' })).toEqual({ state: 'conflict' })
  expect(await bridge.call({ ...binding, media: async () => Buffer.from('changed') }, request)).toEqual({ state: 'conflict' })
  expect(await bridge.call({ ...binding, media }, { ...request, ref: '.env' })).toEqual({ state: 'unavailable' })
})

it('binds creation and pending edits to one page, one worktree and an active provider', async () => {
  const { ui, other, root, life, bridge } = await fixture()
  const init = await ui<Plan>({ op: 'init', name: 'JanusX' }, 'page', other)
  expect(await readdir(other)).toEqual([])
  expect(await ui({ op: 'apply', previewId: init.previewId })).toEqual({ state: 'conflict' })
  expect(await ui({ op: 'apply', previewId: init.previewId }, 'page', other)).toEqual({ state: 'conflict' })
  const current = await ui<Plan>({ op: 'init', name: 'JanusX' }, 'page', other)
  expect(await ui({ op: 'apply', previewId: current.previewId }, 'page', other)).toMatchObject({ status: 'applied' })
  expect(await readdir(other)).toEqual(['.weave'])
  expect(await readdir(join(root, '.weave'))).not.toContain('module.md')
  const create = { op: 'create', module: 'network', id: 'wifi', folder: false, text: '---\nid: wifi\nrole: idea\n---\n# Wi-Fi\n' }
  expect(await ui({ ...create, id: '../outside' })).toEqual({ state: 'invalid' })
  expect(await ui({ ...create, module: 'handoff' })).toEqual({ state: 'conflict' })
  const draft = await ui<Plan>(create)
  expect(draft.path).toBe('.weave/network/wifi.md')
  bridge.release('page')
  expect(await ui({ op: 'apply', previewId: draft.previewId })).toEqual({ state: 'conflict' })
  life.abort()
  await expect(ui({ op: 'snapshot' })).rejects.toThrow()
  await expect(readFile(join(root, draft.path))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('keeps module edges, evidence and prerequisites separate even when work is cyclic', () => {
  const base = { path: 'one.md', hash: '1', state: 'confirmed' as const, checks: [], sections: [] }
  const model = project({ state: 'ready', revision: 'v', writable: true, issues: [], assets: [], topics: [
    { ...base, id: 'a', title: 'A', needs: ['b'] }, { ...base, id: 'b', title: 'B', needs: ['a'] },
    { ...base, id: 'c', title: 'C', needs: ['missing'] }, { ...base, id: 'd', title: 'D', rules: ['a'] },
    { ...base, id: 'e', title: 'E', role: 'module', dependsOn: ['a'] },
  ] })
  expect(model.all.map(i => i.status)).toEqual(['unknown', 'unknown', 'unknown', 'confirmed', 'confirmed'])
  expect(model.items.get('a')?.work).toMatchObject({ lane: 'review', refs: ['a', 'b', 'a'] })
  expect(model.items.get('c')?.work).toMatchObject({ lane: 'review', refs: ['missing'] })
})

it('orders requirements by explicit prerequisites and current evidence without a schedule', () => {
  const sample = (id: string, data: Partial<Topic> = {}): Topic => ({
    id, path: '.weave/' + id + '.md', title: id, role: 'requirement', state: 'confirmed', hash: 'a', checks: [], sections: [], ...data,
  })
  const check = { key: 'ready', expect: 'Reopen the session', status: 'pass' as const }
  const model = project({ state: 'ready', writable: false, revision: '0', assets: [], issues: [], topics: [
    sample('auth', { role: 'decision' }), sample('sketch', { state: 'draft' }),
    sample('idea', { role: 'idea' }), sample('old', { state: 'retired' }),
    sample('resume', { rules: ['auth'], checks: [check] }),
    sample('switch', { rules: ['auth'], needs: ['resume'] }),
    sample('offline', { needs: ['switch'], checks: [check] }),
    sample('fresh', { checks: [{ ...check, status: 'untested' }] }),
    sample('again', { progress: { stage: 'done', summary: 'Shipped' }, checks: [{ ...check, status: 'stale' }] }),
    sample('missing', { rules: ['old'] }),
    sample('bug', { checks: [{ ...check, status: 'fail' }] }),
  ] })
  expect(Object.fromEntries(model.requirements.map(i => [i.ref, i.work?.lane]))).toEqual({
    sketch: 'draft', resume: 'done', switch: 'ready', offline: 'blocked', fresh: 'verify', again: 'verify', missing: 'review', bug: 'ready',
  })
  expect(Object.fromEntries(model.requirements.map(i => [i.ref, i.stage]))).toEqual({
    sketch: 'planned', resume: 'confirmed', switch: 'confirmed', offline: 'confirmed',
    fresh: 'confirmed', again: 'done', missing: 'confirmed', bug: 'confirmed',
  })
  expect(model.items.get('offline')?.work?.refs).toEqual(['switch'])
  expect(model.links.get('auth')?.map(l => l.ref)).toEqual(['resume', 'switch'])
  expect(model.items.get('bug')?.work?.detail).toBe(check.expect)
})

it('layers only visible dependencies, preserving cycles and keeping disconnected modules outside the routes', () => {
  const group = (id: string, dependsOn: string[] = []) => {
    const topic: Topic = { id, path: id + '/module.md', title: id, role: 'module', state: 'confirmed', hash: 'a', dependsOn, checks: [], sections: [] }
    return { id, module: { ref: id, kind: 'module' as const, title: id, path: topic.path, topic }, current: false, selected: false, children: [] }
  }
  const nodes = dependencies([group('entry', ['base', 'api']), group('api', ['base']), group('base'), group('alone', ['outside'])])
  const grid = dependencyGrid(nodes)
  expect(nodes.get('base')!.incoming).toEqual(['entry', 'api'])
  expect(nodes.get('alone')!.outgoing).toEqual([])
  expect(['entry', 'api', 'base'].map(id => grid.get(id)!.col)).toEqual([0, 1, 2])
  expect(grid.get('alone')!.row).toBeGreaterThan(grid.get('entry')!.row)
  const loop = dependencies([group('a', ['b']), group('b', ['a'])])
  const cyclic = dependencyGrid(loop)
  expect(cyclic.get('a')!.col).not.toEqual(cyclic.get('b')!.col)
  expect(loop.get('a')!.incoming).toEqual(['b'])
  expect(loop.get('b')!.incoming).toEqual(['a'])
})

it('keeps a single root, nested counts, inline sections and indexed Markdown links in the same model', () => {
  const base = { state: 'confirmed' as const, hash: 'a', checks: [], sections: [] }
  const model = project({ state: 'ready', writable: false, revision: '0', issues: [], assets: [], topics: [
    { ...base, id: 'root', path: '.weave/module.md', title: 'Project', role: 'module' },
    { ...base, id: 'sub', path: '.weave/sub/module.md', title: 'Sub', role: 'module', module: 'root' },
    { ...base, id: 'topic', path: '.weave/sub/a b.md', title: 'A', role: 'requirement', module: 'sub',
      sections: [{ kind: 'architecture', key: 'diagram', title: 'Diagram', line: 10 }] },
  ] })
  expect(model.first?.ref).toBe('root')
  expect(initialScope(model, model.first)).toBe('root')
  expect(model.totals.get('root')).toBe(1)
  expect(model.children.get('sub')?.map(i => i.ref)).toEqual(['topic'])
  expect(model.trail('sub').map(i => i.ref)).toEqual(['root', 'sub'])
  const item = model.items.get('topic')!
  expect(linkedItem(model, model.root!, './sub/a%20b.md#part')).toBe(item)
  expect(linkedItem(model, item, '../module.md')).toBe(model.root)
  for (const path of ['https://example.org/module.md', '//module.md', '../../.weave/module.md', '%2e%2e/../.env', 'bad%zz', 'no.md']) {
    expect(linkedItem(model, item, path)).toBeUndefined()
  }
})
