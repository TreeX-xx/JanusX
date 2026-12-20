// weave:blueprint-mcp
import { assess, delivery, stages, type Work, type Stage, type Progress } from './work'

export type State = 'confirmed' | 'draft' | 'retired'
export type Evidence = 'pass' | 'fail' | 'unknown' | 'untested' | 'stale' | 'draft' | 'retired'
export type Kind = 'idea' | 'requirement' | 'decision' | 'module' | 'knowledge' | 'architecture' | 'asset' | 'input'
type Source = { path: string; sha256: string; at?: string }
type Constraints = { rules?: string[]; inputs?: string[] }
export type Check = Constraints & { key: string; expect: string; status: Evidence; proof?: { basis: string; method?: string; report?: Source } }
export type Topic = Constraints & {
  id: string; path: string; title: string; state: State; hash: string; module?: string
  progress?: Progress; role?: 'idea' | 'requirement' | 'decision' | 'module'; dependsOn?: string[]; needs?: string[]
  sources?: Source[]; checks: Check[]; sections: { key: string; kind: 'architecture' | 'decision'; title: string; line: number }[]
}
export type Snapshot = {
  state: 'ready'; revision: string; writable: boolean; topics: Topic[]
  assets: { path: string; hash: string; module?: string; users: string[] }[]
  issues: { path: string; error: string }[]
}
export type Item = {
  ref: string; title: string; kind: Kind; path: string; hash?: string; module?: string
  topic?: Topic; work?: Work; stage?: Stage; parent?: string; line?: number; status?: Evidence | 'blocked' | 'confirmed'
}
export type Link = { ref: string; label: string; note?: string; incoming: boolean; changed?: boolean }
export type BoardFilter = { lane?: Stage; module?: string }
export type AssetFilter = { module?: string; extension?: string; list?: boolean }
export type Selection = {
  mode: 'overview' | 'focus' | 'trace' | 'work' | 'ideas' | 'dependencies' | 'personal' | 'scenarios' | 'assets'; ref: string; scope?: string
  assets?: AssetFilter; branch?: string
  personal?: string; map?: { module?: string; query?: string }
  anchor?: string; check?: string; filter?: BoardFilter; related?: boolean; graph?: boolean; page?: number
}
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
  const progress = assess(snapshot.topics, new Map(snapshot.assets.map(a => [a.path, a.hash])))
  for (const topic of snapshot.topics) {
    const { id, title, path, hash, module, role } = topic
    const work = progress.get(id)!
    items.set(id, { ref: id, title, path, hash, module, topic, kind: role ?? 'knowledge', stage: delivery(topic), status: work.status, work })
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
  const root = modules.find(i => i.path === '.weave/module.md')
  const order = Object.keys(stages)
  const requirements = all.filter(i => i.stage).sort((a, b) => order.indexOf(a.stage!) - order.indexOf(b.stage!))
  const byPath = new Map<string, Item>()
  const children = new Map<string | undefined, Item[]>()
  for (const item of all) {
    if (item.kind === 'input' || item.parent) continue
    byPath.set(item.path, item)
    if (item.status === 'retired') continue
    const group = children.get(item.module) ?? []
    group.push(item)
    children.set(item.module, group)
  }
  const totals = new Map<string, number>()
  const count = (m: Item): number => {
    if (!isModule(m)) return 1
    if (!totals.has(m.ref)) {
      totals.set(m.ref, 0)
      totals.set(m.ref, (children.get(m.ref) ?? []).reduce((n, child) => n + count(child), 0))
    }
    return totals.get(m.ref)!
  }
  modules.forEach(count)
  const first = root ?? all.find(i => i.kind === 'requirement' && i.topic?.state === 'confirmed') ?? modules[0] ?? all[0]
  const trail = (scope?: string) => {
    const path: Item[] = []
    for (let next = scope && items.get(scope); next && !path.includes(next); next = next.module && items.get(next.module)) path.unshift(next)
    return path
  }
  const materials = all.filter(i => i.kind === 'asset')
  return { ...snapshot, materials, items, links, all, modules, root, requirements, byPath, children, totals, first, trail }
}
export type Project = ReturnType<typeof project>
// Several citations (including verification reports) can point to one document.
export function assetReferences(links: Link[]) {
  const documents = new Map<string, Link>()
  for (const link of links) {
    if (!link.incoming) continue
    const prior = documents.get(link.ref)
    if (!prior) documents.set(link.ref, { ...link })
    else {
      prior.changed ||= link.changed
      if (link.note && link.note !== prior.note) prior.note = [prior.note, link.note].filter(Boolean).join(' · ')
    }
  }
  return [...documents.values()]
}
export function sameSelection(a: Selection, b: Selection) {
  return a.ref === b.ref && a.mode === b.mode && a.scope === b.scope && a.anchor === b.anchor &&
    a.branch === b.branch && a.assets?.module === b.assets?.module && a.assets?.extension === b.assets?.extension &&
    !!a.assets?.list === !!b.assets?.list && a.personal === b.personal && a.map?.module === b.map?.module && a.map?.query === b.map?.query &&
    a.check === b.check && !!a.related === !!b.related && a.filter?.module === b.filter?.module && a.filter?.lane === b.filter?.lane
}

export const extension = (item: Item) => item.title.includes('.') ? item.title.split('.').at(-1)!.toLowerCase() : ''
export function inLibrary(model: Project, item: Item, filter?: AssetFilter) {
  return item.kind === 'asset' && (!filter?.module || model.trail(item.module).some(m => m.ref === filter.module)) &&
    (filter?.extension === undefined || extension(item) === filter.extension)
}

export function onBoard(model: Project, item: Item, filter?: BoardFilter) {
  return item.kind === 'requirement' && item.status !== 'retired' && (!filter?.lane || item.stage === filter.lane) &&
    (!filter?.module || model.trail(item.module).some(m => m.ref === filter.module))
}

export function initialScope(model: Project, item?: Item) {
  if (item?.ref === model.root?.ref && model.root) return model.root.ref
  const root = model.modules.filter(m => !m.module)
  const parent = item?.parent ? model.items.get(item.parent) : item
  const module = isModule(parent) ? parent : model.items.get(parent?.module ?? '')
  if (module?.module) return module.module
  return root.length === 1 && root[0].ref === module?.ref ? module.ref : undefined
}
export function body(text: string, item: Item) {
  if (item.kind === 'asset') return text
  if (item.parent) return text.replace(/^##[^\n]*\n<!-- weave:[^\n]*-->\r?\n?/, '')
  if (item.topic?.sections.length) {
    const lines = text.split('\n')
    for (const { line, key, kind } of item.topic.sections) {
      // The marker follows the one-based heading line. Preserve literal examples inside code blocks.
      if (lines[line]?.trim() === '<!-- weave: ' + kind + ' id=' + key + ' -->') lines[line] = ''
    }
    text = lines.join('\n')
  }
  return text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n(?:[ \t]*\r?\n)*# [^\n]*(?:\n|$)/, '').trim()
}

// Resolve only relative links to indexed documents or assets. Never send arbitrary Markdown URLs to the host.
export function linkedItem(model: Project, from: Item, href: string) {
  let relative: string
  try { relative = decodeURIComponent(href.split(/[?#]/)[0]) } catch { return }
  if (!relative || relative.startsWith('/') || /[:\\\0]/.test(relative)) return
  const path = from.path.split('/').slice(0, -1)
  for (const part of relative.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (path.length <= 1) return
      path.pop()
    } else path.push(part)
  }
  return model.byPath.get(path.join('/'))
}
