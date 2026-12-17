// 只读演算固定样例，所有变更只作用于内存。设计见 .agents/notes/blueprint/asset-model.md。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, posix, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { parse } from 'yaml'

const sha = text => createHash('sha256').update(text).digest('hex')
const unique = items => [...new Set(items)].sort()
const inKnowledge = path => path.startsWith('.weave/')
const isAsset = path => inKnowledge(path) && path.includes('/assets/')
const isTopic = path => inKnowledge(path) && !isAsset(path) && path.endsWith('.md')

function load(sample = 'project') {
  const root = join(import.meta.dirname, sample)
  const topics = new Map()
  const files = new Map()
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!item.isFile()) continue
    const path = join(item.parentPath, item.name)
    const key = relative(root, path).split(sep).join('/')
    const text = readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
    if (!isTopic(key)) {
      files.set(key, text)
      continue
    }
    const match = /^---\n([\s\S]*?)\n---\n+# ([^\n]+)\n([\s\S]*)$/.exec(text)
    assert.ok(match, key)
    const topic = parse(match[1], { maxAliasCount: 0 })
    assert.ok(!topics.has(topic.id), '主题标识重复 ' + topic.id)
    topics.set(topic.id, { ...topic, path: key, title: match[2].trim(), body: match[3].trim() })
  }
  return { topics, files }
}

// 只读固定的工程输入，不执行文档中的命令，也不跟随任意资料路径。
function janusX() {
  const project = load('janusx')
  for (const path of [
    'plugins/blueprint/src/ui/App.tsx',
    'plugins/blueprint/src/ui/Graph.tsx',
    'plugins/blueprint/src/ui/graph/module-browsing.ts',
    'plugins/blueprint/src/ui/graph/navigation-history.ts',
    'tests/unit/blueprint-plugin-navigation.test.ts'
  ]) {
    const file = join(import.meta.dirname, '../../..', path)
    project.files.set(path, readFileSync(file, 'utf8').replace(/\r\n?/g, '\n'))
  }
  return project
}

// 从正文取章节范围，忽略代码和引用里的标记。原文位置可以重算，身份由作者保留。
function readSections(topic) {
  if (!topic.body.includes('<!-- weave:')) return []
  const { children } = fromMarkdown(topic.body)
  const sections = []
  const ids = new Set()
  for (const [i, node] of children.entries()) {
    if (node.type !== 'html' || !node.value.startsWith('<!-- weave:')) continue
    const marker = /^<!-- weave: (architecture|decision) id=([a-z][a-z0-9]*(?:-[a-z0-9]+)*) -->$/.exec(node.value)
    const heading = children[i - 1]
    assert.ok(marker && heading?.type === 'heading' && heading.depth === 2 &&
      node.position.start.line === heading.position.end.line + 1, '无效章节标记 ' + topic.id)
    const [, kind, id] = marker
    assert.ok(!ids.has(id), '章节标识重复 ' + topic.id + ' ' + id)
    ids.add(id)
    const start = heading.position.start.offset
    const next = children.slice(i + 1).find(n => n.type === 'heading' && n.depth <= 2)
    const end = next?.position.start.offset ?? topic.body.length
    sections.push({
      ref: topic.id + '#section/' + id, kind, topic: topic.id, state: topic.state ?? 'draft',
      title: topic.body.slice(start, heading.position.end.offset).replace(/^##\s+/, ''), start, end
    })
  }
  return sections
}

// 只计算该条件的输入。引用规则取正文，排除本主题的标题、说明和检查结果。
function basis({ topics, files }, topic, key) {
  const check = topic.checks[key]
  const rules = new Map()
  const inputs = new Set([...(topic.inputs ?? []), ...(check.inputs ?? [])])
  const stack = new Set([topic.id])
  function visit(id) {
    if (stack.has(id)) return false
    if (rules.has(id)) return true
    const rule = topics.get(id)
    if (rule?.state !== 'confirmed' || !rule.body) return false
    stack.add(id)
    if (!(rule.rules ?? []).every(visit)) return false
    stack.delete(id)
    rules.set(id, sha(rule.body))
    for (const path of rule.inputs ?? []) inputs.add(path)
    return true
  }
  if (![...(topic.rules ?? []), ...(check.rules ?? [])].every(visit)) return null
  if ([...inputs].some(path => !files.has(path))) return null
  const constraints = unique(rules.keys()).map(id => [id, rules.get(id)])
  const versions = unique(inputs).map(path => [path, sha(files.get(path))])
  return sha(JSON.stringify([1, topic.id, key, check.expect, constraints, versions]))
}

function status(project, topic, key) {
  if (topic.state !== 'confirmed') return topic.state ?? 'draft'
  const digest = basis(project, topic, key)
  if (!digest) return 'unknown'
  const proof = topic.checks[key].proof
  if (!proof) return 'untested'
  if (proof.basis !== digest) return 'stale'
  let result = proof.result
  if (proof.report) {
    const { path, sha256, at } = proof.report
    const text = project.files.get(path)
    if (!text || sha(text) !== sha256) return 'unknown'
    // 仅演示样例报告的用例定位，不解析任意报告。
    try {
      result = JSON.parse(text).cases?.[at]?.result
    } catch {
      return 'unknown'
    }
  }
  return ['pass', 'fail'].includes(result) ? result : 'unknown'
}

function projectChecks(project) {
  return Object.fromEntries([...project.topics.values()].flatMap(topic =>
    Object.keys(topic.checks ?? {}).map(key => [topic.id + '#' + key, status(project, topic, key)])))
}

function projectViews(project) {
  const topics = [...project.topics.values()].filter(t => t.state !== 'retired')
  // 目录只用于浏览归属。架构连线只认已确认模块的显式依赖。
  const modules = topics.filter(t => t.role === 'module' && t.state === 'confirmed')
  const nodes = new Map(modules.map(t => [t.id, t.title]))
  const edges = []
  const unresolved = []
  const owners = new Map()
  for (const t of modules) {
    const dir = posix.dirname(t.path)
    assert.ok(!owners.has(dir), '同一目录声明了多个模块 ' + dir)
    owners.set(dir, t.id)
    for (const id of t.dependsOn ?? []) {
      if (id !== t.id && nodes.has(id)) edges.push([t.id, id])
      else unresolved.push([t.id, id])
    }
  }
  function nearestModule(directory) {
    for (let dir = directory; dir !== '.'; dir = posix.dirname(dir)) {
      if (owners.has(dir)) return owners.get(dir)
    }
  }

  // 模块向上找父模块，普通主题从自身目录开始找归属。两者都跳过普通分组目录。
  const parents = new Map([...owners].map(([dir, id]) => [id, nearestModule(posix.dirname(dir))]))
  const owner = path => nearestModule(posix.dirname(path))
  const cards = topics.filter(t => t.role === 'requirement').map(t => ({
    id: t.id, title: t.title, module: owner(t.path), state: t.state ?? 'draft',
    checks: Object.entries(t.checks ?? {}).map(([key, check]) => ({
      key, expect: check.expect, status: status(project, t, key)
    }))
  }))
  const decisions = new Map(topics.filter(t => t.role === 'decision').map(t => [t.id, []]))
  const designs = []
  const sections = new Map()
  const assets = new Map()
  const assetOwners = new Map()
  const assetIssues = []
  const moduleAssets = new Map(modules.map(t => [t.id, new Set()]))
  for (const path of project.files.keys()) {
    if (!isAsset(path)) continue
    // 原件随第一个 assets/ 的所属模块归档，尚无引用时也能浏览。
    const home = owners.get(path.slice(0, path.indexOf('/assets/')))
    assetOwners.set(path, home)
    assets.set(path, new Set())
    moduleAssets.get(home)?.add(path)
  }
  for (const t of topics) {
    for (const section of readSections(t)) {
      sections.set(section.ref, section)
      if (section.kind === 'architecture') designs.push({ module: owner(t.path), ref: section.ref })
      else decisions.set(section.ref, [t.id])
    }
    const checks = Object.values(t.checks ?? {})
    const refs = [t, ...checks].flatMap(item => item.rules ?? [])
    for (const id of unique(refs)) decisions.get(id)?.push(t.id)
    const reports = checks.map(c => c.proof?.report).filter(r => r && isAsset(r.path))
    for (const { path, sha256 } of [...(t.sources ?? []), ...reports]) {
      if (!assets.has(path) || sha(project.files.get(path)) !== sha256) {
        assetIssues.push([t.id, path])
        continue
      }
      assets.get(path).add(t.id)
      moduleAssets.get(owner(t.path))?.add(path)
    }
  }
  return { cards, decisions, nodes, parents, edges, unresolved, assets, assetOwners, moduleAssets, assetIssues, sections, designs }
}

test('两套样例都从 .weave 读取，原文链接可以回到工程和设计依据', () => {
  for (const sample of ['janusx', 'project']) {
    const { topics } = load(sample)
    assert.ok(topics.size > 0)
    for (const { path, body } of topics.values()) {
      const base = join(import.meta.dirname, sample, dirname(path))
      for (const [, target] of body.matchAll(/\]\(([^)#]+)\)/g)) {
        if (!/^\w+:/.test(target)) assert.ok(existsSync(join(base, target)), path + ' → ' + target)
      }
    }
  }
})

test('JanusX 导航拆出关注子模块时，原件仍归导航所有，跨模块使用不复制原件', () => {
  const p = janusX()
  const browse = p.topics.get('module-browsing')
  const focus = p.topics.get('module-focus')
  const { path, sha256 } = browse.sources[0]
  const dir = posix.dirname(browse.path)
  const before = projectViews(p)
  assert.deepEqual(before.assetIssues, [])
  assert.equal(before.assetOwners.get(path), 'navigation')
  assert.deepEqual(before.moduleAssets.get('navigation'), new Set([path]))

  focus.path = dir + '/tools/focus/module-focus.md'
  const grouped = projectViews(p)
  assert.equal(grouped.cards.find(c => c.id === focus.id).module, 'navigation')
  assert.deepEqual(grouped.moduleAssets, before.moduleAssets)
  p.topics.set('focus', {
    id: 'focus', role: 'module', state: 'confirmed',
    path: dir + '/tools/focus/module.md', title: '关注定位', body: ''
  })
  const after = projectViews(p)
  assert.equal(after.parents.get('focus'), 'navigation')
  assert.equal(after.cards.find(c => c.id === focus.id).module, 'focus')
  assert.deepEqual(after.edges, [])
  assert.deepEqual(after.moduleAssets.get('navigation'), new Set([path]))
  assert.deepEqual(after.moduleAssets.get('focus'), new Set([path]))
  assert.deepEqual(after.assets.get(path), new Set([browse.id, focus.id]))
  assert.equal(after.assets.size, 1)
  assert.equal(after.assetOwners.get(path), 'navigation')
  delete browse.sources
  delete focus.sources
  const detached = projectViews(p)
  assert.deepEqual(detached.assets.get(path), new Set())
  assert.deepEqual(detached.moduleAssets.get('focus'), new Set())
  assert.deepEqual(detached.moduleAssets.get('navigation'), new Set([path]))
  assert.equal(sha(p.files.get(path)), sha256)
})

test('JanusX 的同一篇需求同时提供卡片、模块设计和局部决策，共用规则独立显示', t => {
  const p = janusX()
  const v = projectViews(p)
  const local = 'module-browsing#section/root-home'
  const design = 'module-browsing#section/browse-scope'
  assert.deepEqual(v.cards.map(c => c.id).sort(), ['module-browsing', 'module-focus'])
  assert.deepEqual([...v.nodes.keys()].sort(), ['blueprint', 'navigation'])
  assert.equal(v.parents.get('navigation'), 'blueprint')
  assert.deepEqual(v.edges, [])
  assert.deepEqual(v.designs, [{ module: 'navigation', ref: design }])
  assert.deepEqual(v.decisions.get(local), ['module-browsing'])
  assert.deepEqual(v.decisions.get('shared-navigation').sort(), ['module-browsing', 'module-focus'])
  const { topic, start, end } = v.sections.get(design)
  const excerpt = p.topics.get(topic).body.slice(start, end)
  assert.match(excerpt, /### 返回时恢复什么/)
  assert.doesNotMatch(excerpt, /单根项目直接打开根模块/)
  const results = projectChecks(p)
  t.diagnostic(JSON.stringify(results))
  // 正式工程输入后续可能变化，届时旧证据应显示待复核。
  assert.ok(['pass', 'stale'].includes(results['module-browsing#restore']))
  assert.equal(results['module-browsing#home'], 'untested')
  assert.equal(results['module-focus#locate'], 'untested')
})

test('章节改名不改引用，草稿不冒充已采纳，示例代码和停用主题不生成条目', () => {
  const p = janusX()
  const t = p.topics.get('module-browsing')
  t.body = t.body.replace('单根项目直接打开根模块', '单根首页')
  t.body += '\n\n~~~md\n## 示例\n<!-- weave: decision id=example -->\n~~~'
  t.state = 'draft'
  const v = projectViews(p)
  const section = v.sections.get('module-browsing#section/root-home')
  assert.equal(section.title, '单根首页')
  assert.equal(section.state, 'draft')
  assert.equal(v.sections.size, 2)
  t.state = 'retired'
  assert.equal(projectViews(p).sections.size, 0)
})

test('章节标识重复或标记脱离标题时拒绝样例，不能按相似标题替代', () => {
  const t = janusX().topics.get('module-browsing')
  assert.throws(() => readSections({ ...t, body: t.body.replace('id=root-home', 'id=browse-scope') }), /标识重复/)
  assert.throws(() => readSections({ ...t, body: t.body.replace('<!-- weave:', '\n<!-- weave:') }), /无效章节标记/)
})

test('提取后的共用决策变更只影响两个返回条件，同篇的首页条件保持原依据', () => {
  const p = janusX()
  const browse = p.topics.get('module-browsing')
  const focus = p.topics.get('module-focus')
  const home = basis(p, browse, 'home')
  const locate = basis(p, focus, 'locate')
  p.topics.get('shared-navigation').body += ' 模拟新的返回规则。'
  assert.notEqual(basis(p, focus, 'locate'), locate)
  assert.equal(basis(p, browse, 'home'), home)
  assert.equal(status(p, browse, 'restore'), 'stale')
  assert.equal(status(p, focus, 'locate'), 'untested')
})

const initial = { 'reconnect#resume': 'pass', 'reconnect#revoked': 'untested', 'handoff#transfer': 'pass' }

test('整体移动模块后定位失效的引用，同时修复模块内、跨模块和报告路径', () => {
  const p = load()
  const demand = p.topics.get('reconnect')
  const handoff = p.topics.get('handoff')
  handoff.sources = [{ ...demand.sources[0] }]
  const report = demand.checks.resume.proof.report
  const rename = path => path.replace('/network/', '/connection/')
  for (const t of p.topics.values()) t.path = rename(t.path)
  for (const [path, data] of [...p.files]) {
    if (rename(path) === path) continue
    p.files.delete(path)
    p.files.set(rename(path), data)
  }
  assert.equal(projectViews(p).assetIssues.length, 3)
  assert.equal(status(p, demand, 'resume'), 'unknown')
  for (const ref of [demand.sources[0], handoff.sources[0], report]) ref.path = rename(ref.path)
  const view = projectViews(p)
  assert.deepEqual(view.assetIssues, [])
  assert.equal(view.assetOwners.get(handoff.sources[0].path), 'network')
  assert.deepEqual(view.assets.get(handoff.sources[0].path), new Set(['reconnect', 'handoff']))
  assert.deepEqual(projectChecks(p), initial)
})

test('项目级资料可待归属，其他模块的同名原件不能替代缺失版本', () => {
  const p = load()
  const path = '.weave/assets/interview.txt'
  const ref = p.topics.get('reconnect').sources[0]
  p.files.set(path, '同名的新访谈')
  p.files.delete(ref.path)
  const view = projectViews(p)
  assert.equal(view.assetOwners.get(path), undefined)
  assert.deepEqual(view.assets.get(path), new Set())
  assert.deepEqual(view.assetIssues, [['reconnect', ref.path]])
})

test('从原文重新读取，两个主题共用一条规则，各自保留检查结果', () => {
  const p = load()
  const source = p.topics.get('reconnect').sources[0]
  assert.equal(sha(p.files.get(source.path)), source.sha256)
  assert.equal(p.topics.size, 6)
  assert.deepEqual(projectChecks(p), initial)
  assert.deepEqual(projectChecks(load()), initial)
})

test('需求卡片按主题生成，共用决策可反查，模块依赖只画声明的方向', () => {
  const v = projectViews(load())
  assert.equal(v.cards.length, 2)
  const card = v.cards.find(c => c.id === 'reconnect')
  assert.equal(card.title, '弱网自动重连')
  assert.equal(card.module, 'network')
  assert.deepEqual(card.checks.map(c => [c.key, c.status]), [['resume', 'pass'], ['revoked', 'untested']])
  assert.deepEqual(v.decisions.get('device-auth').sort(), ['handoff', 'reconnect'])
  assert.equal(v.nodes.size, 3)
  assert.deepEqual(v.edges.sort(), [['network', 'identity'], ['session', 'identity']])
  assert.deepEqual(v.unresolved, [])
})

test('未写条件的草稿仍有卡片，普通知识、带检查的模块不生成卡片', () => {
  const p = load()
  const t = p.topics.get('reconnect')
  delete t.checks
  delete t.state
  delete p.topics.get('handoff').role
  p.topics.get('network').checks = { ping: { expect: '可以连接' } }
  const v = projectViews(p)
  assert.deepEqual(v.cards.map(c => [c.id, c.state, c.checks]), [['reconnect', 'draft', []]])
})

test('原始资料按文件列出，能反查多个引用，未整理的 Markdown 也留在资料夹', () => {
  const p = load()
  const t = p.topics.get('reconnect')
  p.topics.get('handoff').sources = t.sources
  const raw = '.weave/network/assets/interviews/module.md'
  p.files.set(raw, '---\nid: example\nrole: requirement\n---\n# 访谈原稿')
  assert.equal(isTopic(raw), false)
  const { assets, assetOwners, moduleAssets } = projectViews(p)
  assert.equal(assetOwners.get(raw), 'network')
  assert.ok(moduleAssets.get('network').has(raw))
  assert.equal(assets.size, 3)
  assert.deepEqual(assets.get(raw), new Set())
  assert.deepEqual(assets.get(t.sources[0].path), new Set(['handoff', 'reconnect']))
  assert.deepEqual(assets.get(t.checks.resume.proof.report.path), new Set(['reconnect']))
})

test('工作前置、规则、普通链接不补架构线，错误或已停用的依赖目标可定位', () => {
  const p = load()
  const t = p.topics.get('network')
  t.needs = ['session']
  t.rules = ['device-auth']
  t.body += ' 参见[会话管理](../session/module.md)。'
  t.dependsOn.push('missing', 'handoff')
  p.topics.get('identity').state = 'retired'
  const v = projectViews(p)
  assert.deepEqual(v.edges, [])
  assert.deepEqual(v.unresolved.sort(), [
    ['network', 'handoff'], ['network', 'identity'], ['network', 'missing'], ['session', 'identity']
  ])
})

test('只改共用规则，两条已有结果都需要复核，未测项保持未测', () => {
  const p = load()
  p.topics.get('device-auth').body += ' 增加一次授权时效检查。'
  assert.deepEqual(projectChecks(p), { ...initial, 'reconnect#resume': 'stale', 'handoff#transfer': 'stale' })
})

test('只改重连实现，跨端续接的证据仍有效', () => {
  const p = load()
  p.files.set('src/reconnect.js', '// 实现发生变化')
  assert.deepEqual(projectChecks(p), { ...initial, 'reconnect#resume': 'stale' })
})

test('未确认主题不能以旧证据宣称已通过', () => {
  const p = load()
  delete p.topics.get('reconnect').state
  assert.deepEqual(projectChecks(p), { ...initial, 'reconnect#resume': 'draft', 'reconnect#revoked': 'draft' })
  p.topics.get('reconnect').state = 'retired'
  assert.equal(projectChecks(p)['reconnect#resume'], 'retired')
})

test('只给一条条件补充输入，不影响同一主题的另一条条件', () => {
  const p = load()
  const t = p.topics.get('reconnect')
  t.checks.revoked.inputs = ['src/removed-device.js']
  assert.deepEqual(projectChecks(p), { ...initial, 'reconnect#revoked': 'unknown' })
  p.files.set('src/removed-device.js', '// 补齐依赖')
  assert.deepEqual(projectChecks(p), initial)
})

test('有结果的条件被修改时，旧证据不能证明新要求', () => {
  const p = load()
  p.topics.get('handoff').checks.transfer.expect += ' 同时恢复光标位置。'
  assert.deepEqual(projectChecks(p), { ...initial, 'handoff#transfer': 'stale' })
})

test('仅修改背景说明不影响验证，报告被替换后不能继续显示通过', () => {
  const p = load()
  p.topics.get('reconnect').body += ' 背景补充。'
  assert.deepEqual(projectChecks(p), initial)
  p.files.set(p.topics.get('reconnect').checks.resume.proof.report.path, '{}')
  assert.deepEqual(projectChecks(p), { ...initial, 'reconnect#resume': 'unknown' })
})

test('补验一条条件只影响该项，失败也有独立记录', () => {
  const p = load()
  const t = p.topics.get('reconnect')
  t.checks.revoked.proof = { basis: basis(p, t, 'revoked'), method: '离线期间移除设备后重试', result: 'fail' }
  assert.deepEqual(projectChecks(p), { ...initial, 'reconnect#revoked': 'fail' })
})

test('循环引用、缺失的依据都无法给出有效结论', () => {
  const p = load()
  const unresolved = { 'reconnect#resume': 'unknown', 'reconnect#revoked': 'unknown', 'handoff#transfer': 'unknown' }
  p.topics.get('device-auth').rules = ['reconnect']
  assert.deepEqual(projectChecks(p), unresolved)
  p.topics.delete('device-auth')
  assert.deepEqual(projectChecks(p), unresolved)
})
