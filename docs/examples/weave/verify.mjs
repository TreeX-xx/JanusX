// 只读演算固定样例，所有变更只作用于内存。设计见 .agents/notes/blueprint/asset-model.md。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'

const root = join(import.meta.dirname, 'project')
const sha = text => createHash('sha256').update(text).digest('hex')
const unique = items => [...new Set(items)].sort()

function load() {
  const topics = new Map()
  const files = new Map()
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!item.isFile()) continue
    const path = join(item.parentPath, item.name)
    const key = relative(root, path).split(sep).join('/')
    const text = readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
    if (!key.startsWith('topics/') || !key.endsWith('.md')) {
      files.set(key, text)
      continue
    }
    const match = /^---\n([\s\S]*?)\n---\n+# ([^\n]+)\n([\s\S]*)$/.exec(text)
    assert.ok(match, key)
    const topic = parse(match[1], { maxAliasCount: 0 })
    assert.ok(!topics.has(topic.id), '主题标识重复 ' + topic.id)
    topics.set(topic.id, { ...topic, body: match[3].trim() })
  }
  return { topics, files }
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

const initial = { 'reconnect#resume': 'pass', 'reconnect#revoked': 'untested', 'handoff#transfer': 'pass' }

test('从原文重新读取，两个主题共用一条规则，各自保留检查结果', () => {
  const p = load()
  const source = p.topics.get('reconnect').sources[0]
  assert.equal(sha(p.files.get(source.path)), source.sha256)
  assert.equal(p.topics.size, 3)
  assert.deepEqual(projectChecks(p), initial)
  assert.deepEqual(projectChecks(load()), initial)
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
  p.files.set('reports/reconnect.json', '{}')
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
