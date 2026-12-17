// Note: .agents/notes/blueprint/note-mcp.md
export type State = 'confirmed' | 'draft' | 'retired'
export type Evidence = 'pass' | 'fail' | 'unknown' | 'untested' | 'stale' | 'draft' | 'retired'
export type Kind = 'idea' | 'requirement' | 'decision' | 'module' | 'knowledge' | 'architecture' | 'asset' | 'input'
type Source = { path: string; sha256: string; at?: string }
type Constraints = { rules?: string[]; inputs?: string[] }
export type Check = Constraints & { key: string; expect: string; status: Evidence; proof?: { basis: string; method?: string; report?: Source } }
export type Topic = Constraints & {
  id: string; path: string; title: string; state: State; hash: string; module?: string
  role?: 'idea' | 'requirement' | 'decision' | 'module'; dependsOn?: string[]; needs?: string[]
  sources?: Source[]; checks: Check[]; sections: { key: string; kind: 'architecture' | 'decision'; title: string; line: number }[]
}
export type Snapshot = {
  state: 'ready'; revision: string; writable: boolean; topics: Topic[]
  assets: { path: string; hash: string; module?: string; users: string[] }[]
  issues: { path: string; error: string }[]
}
export type Item = {
  ref: string; title: string; kind: Kind; path: string; hash?: string; module?: string
  topic?: Topic; parent?: string; line?: number; status?: Evidence | 'blocked' | 'confirmed'
}
export type Link = { ref: string; label: string; note?: string; incoming: boolean; changed?: boolean }
export type Selection = { mode: 'overview' | 'focus' | 'trace'; ref: string; scope?: string }
export const kindName: Record<Kind, string> = {
  idea: '想法', requirement: '需求', decision: '决策', module: '模块', knowledge: '知识',
  architecture: '架构', asset: '资料', input: '实现',
}
export const statusName = {
  pass: '已通过', fail: '未通过', stale: '待复核', untested: '待验证', unknown: '证据不明',
  blocked: '受阻', draft: '草稿', confirmed: '已确认', retired: '已归档',
}
export const inputRef = (path: string) => 'input:' + path
const basename = (path: string) => path.split('/').at(-1)!
export const isModule = (item?: Item) => item?.kind === 'module' && item.topic?.state === 'confirmed'

// Only explicit needs gate progress. A module dependency or a rule is never a work prerequisite.
export function project(snapshot: Snapshot) {
  const items = new Map<string, Item>(), links = new Map<string, Link[]>()
  const topics = new Map(snapshot.topics.map(topic => [topic.id, topic]))
  const progress = new Map<string, Item['status']>()
  const priority = ['fail', 'stale', 'unknown', 'untested', 'pass'] as const
  function status(topic: Topic): Item['status'] {
    if (topic.state !== 'confirmed') return topic.state
    if (progress.has(topic.id)) return progress.get(topic.id)
    progress.set(topic.id, 'blocked')
    if (topic.needs?.some(ref => {
      const target = topics.get(ref)
      return !target || !['confirmed', 'pass'].includes(status(target)!)
    })) return 'blocked'
    const value = priority.find(key => topic.checks.some(c => c.status === key)) ?? 'confirmed'
    progress.set(topic.id, value)
    return value
  }
  for (const topic of snapshot.topics) {
    const { id, title, path, hash, module, role } = topic
    items.set(id, { ref: id, title, path, hash, module, topic, kind: role ?? 'knowledge', status: status(topic) })
    for (const section of topic.sections) {
      const ref = id + '#section/' + section.key
      items.set(ref, { ref, title: section.title, kind: section.kind, path, hash, module, parent: id, line: section.line, status: topic.state })
    }
  }
  for (const a of snapshot.assets) items.set(a.path, { ref: a.path, path: a.path, hash: a.hash, module: a.module, title: basename(a.path), kind: 'asset' })
  function append(from: string, link: Link) {
    const list = links.get(from) ?? []
    if (!list.some(l => l.ref === link.ref && l.label === link.label && l.note === link.note)) list.push(link)
    links.set(from, list)
  }
  function pair(from: string, to: string, label: string, reverse: string, source?: Source) {
    const meta = source && { note: source.at, changed: items.get(to)?.hash !== source.sha256 }
    append(from, { ref: to, label, incoming: false, ...meta })
    append(to, { ref: from, label: reverse, incoming: true, ...meta })
  }
  for (const item of items.values()) {
    if (item.parent) pair(item.parent, item.ref, '章节', '所属文档')
    else if (item.module) pair(item.ref, item.module, '所属模块', '模块内容')
    const topic = item.topic
    if (!topic) continue
    for (const dep of topic.dependsOn ?? []) pair(topic.id, dep, '依赖', '被依赖')
    for (const dep of topic.needs ?? []) pair(topic.id, dep, '前置条件', '后续工作')
    for (const s of topic.sources ?? []) pair(topic.id, s.path, '原始资料', '引用文档', s)
    for (const c of [topic, ...topic.checks]) {
      for (const rule of c.rules ?? []) pair(topic.id, rule, '约束', '适用文档')
      for (const path of c.inputs ?? []) {
        const ref = inputRef(path)
        items.set(ref, { ref, path, title: basename(path), kind: 'input' })
        pair(topic.id, ref, '实现', '关联文档')
      }
    }
    for (const check of topic.checks) {
      const report = check.proof?.report
      if (report) pair(topic.id, report.path, '验证报告', '验收依据', report)
    }
  }
  const all = [...items.values()]
  const modules = all.filter(isModule)
  const first = all.find(i => i.kind === 'requirement' && i.topic?.state === 'confirmed') ?? modules[0] ?? all[0]
  const trail = (scope?: string) => {
    const path: Item[] = []
    for (let next = scope && items.get(scope); next && !path.includes(next); next = next.module && items.get(next.module)) path.unshift(next)
    return path
  }
  return { ...snapshot, items, links, all, modules, first, trail }
}
export type Project = ReturnType<typeof project>
export function initialScope(model: Project, item?: Item) {
  const root = model.modules.filter(m => !m.module)
  const parent = item?.parent ? model.items.get(item.parent) : item
  const module = isModule(parent) ? parent : model.items.get(parent?.module ?? '')
  if (module?.module) return module.module
  return root.length === 1 && root[0].ref === module?.ref ? module.ref : undefined
}
export function body(text: string, item: Item) {
  if (item.kind === 'asset') return text
  if (item.parent) return text.replace(/^##[^\n]*\n<!-- weave:[^\n]*-->\r?\n?/, '')
  return text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n(?:[ \t]*\r?\n)*# [^\n]*(?:\n|$)/, '').trim()
}
