// weave:blueprint-agi-interfaces
import { z } from 'zod'
import type { JsonValue } from '@janusx/plugin-sdk'

export const briefQuery = z.object({
  question: z.string().trim().min(1).max(1200),
  ref: z.string().max(272).regex(/^[a-z][a-z0-9-]*(?:#(?:section\/)?[a-z][a-z0-9-]*)?$/).optional(),
}).strict()

type Hit = { ref: string; at?: string; quote?: string }
type Topic = {
  id: string; title: string; path: string; role?: string; state: string; module?: string; hash: string
  inputs?: string[]; rules?: string[]; needs?: string[]; progress?: { stage: string; summary: string }
  sections: { key: string; kind: string; title: string }[]
  checks: { key: string; expect: string; status: string; rules?: string[]; inputs?: string[] }[]
}
type Index = { revision: string; topics: Topic[]; issues: { path?: string }[] }
type Read = (name: 'weave_list' | 'weave_get', args: Record<string, string>) =>
  Promise<{ items?: Hit[]; text?: string; next?: string; hash?: string }>

// Retrieval is bounded independently of project size. Use the index for live status,
// never a pass/fail embedded in an excerpt or a previous chat.
export async function queryWeave(index: Index, query: z.infer<typeof briefQuery>, read: Read): Promise<JsonValue> {
  const byId = new Map(index.topics.filter(t => t.state !== 'retired').map(t => [t.id, t]))
  const root = index.topics.find(t => t.path === '.weave/module.md')
  const gaps = new Set<string>()
  const topics = new Map<string, Hit>()
  function locate(ref: string) {
    const [id, part] = ref.split('#')
    const t = byId.get(id)
    if (!t || (part && !(part.startsWith('section/') ? t.sections.some(s => s.key === part.slice(8)) :
      t.checks.some(c => c.key === part)))) return
    return t
  }
  const add = (hit?: Hit) => {
    if (hit && locate(hit.ref) && !topics.has(hit.ref)) topics.set(hit.ref, hit)
  }
  const search = async (view: string, module?: string) => {
    const page = await read('weave_list', { query: query.question.slice(0, 200), view, ...(module ? { module } : {}) })
    if (page.next) gaps.add('more_matches')
    return page.items ?? []
  }
  if (query.question.length > 200) gaps.add('query_truncated')
  const selected = query.ref && locate(query.ref)
  if (query.ref && selected) add({ ref: query.ref })
  else if (query.ref) gaps.add('unknown_ref:' + query.ref)

  // The workbench already has the module tree, issues and live checks for this revision.
  const global = await search('topics')
  const anchor = selected || (global[0] && locate(global[0].ref))
  const scope = anchor?.role === 'module' ? anchor.id : anchor?.module
  if (anchor && index.issues.some(issue => issue.path === anchor.path)) gaps.add('anchor_issues')
  if (selected) add({ ref: selected.id })
  const inModule = (entry?: Topic) => {
    if (!scope || scope === root?.id) return true
    let topic = entry
    for (let depth = 0; topic && depth < 8; depth++) {
      if (topic.id === scope) return true
      topic = topic.module ? byId.get(topic.module) : undefined
    }
    return false
  }
  const inScope = (hit: Hit) => inModule(locate(hit.ref))
  const local = global.filter(inScope)
  if (local.length < global.length) gaps.add('outside_scope')
  add(local[0])
  if (scope) add({ ref: scope })
  // Topics include modules and all three roles. Only fill gaps, using one scoped
  // search per missing role. The decisions view also indexes inline sections.
  if (anchor) {
    const candidates = [...byId.values()].filter(inModule)
    for (const role of ['decision', 'requirement', 'idea']) {
      const hit = local.find(h => locate(h.ref)?.role === role)
      if (hit) add(hit)
      else if (candidates.some(t => t.role === role || role === 'decision' && t.sections.some(s => s.kind === role))) {
        const module = scope && scope !== root?.id && byId.get(scope)?.state === 'confirmed' ? scope : undefined
        const matches = await search(role + 's', module)
        if (matches.some(h => !inScope(h))) gaps.add('outside_scope')
        add(matches.find(inScope))
      }
    }
  }
  add(local[1])
  if (!topics.size) gaps.add('no_matches')
  const related = new Set<string>()
  for (const { ref } of topics.values()) {
    const topic = locate(ref)!
    for (const rule of [...(topic.rules ?? []), ...topic.checks.flatMap(c => c.rules ?? [])]) {
      related.add(rule)
      if (byId.get(rule)?.state !== 'confirmed') gaps.add('unconfirmed_rule:' + rule)
    }
  }
  for (const ref of related) add({ ref })
  if (root && !scope && topics.size) add({ ref: root.id })
  if (index.issues.length) gaps.add('index_issues')
  if (topics.size > 9) gaps.add('source_limit')

  const excerpts = []
  for (const hit of [...topics.values()].slice(0, 9)) {
    const t = locate(hit.ref)!
    const part = hit.ref.split('#')[1]
    const section = t.sections.find(s => part === 'section/' + s.key)
    const checks = t.checks.filter(c => !part || section || c.key === part)
    const selectedKey = hit.at?.split('#')[1]
    if (selectedKey) checks.sort((a, b) => Number(b.key === selectedKey) - Number(a.key === selectedKey))
    // The caller rechecks the index revision after retrieval. Reuse its exact
    // check text and secondary search quotes without fetching the same data again.
    let excerpt = part && !section ? checks[0].expect : undefined
    let partial = false
    if (!excerpt && hit.quote && !part && t !== anchor && t.id !== scope && !related.has(t.id)) {
      excerpt = hit.quote
      partial = true
    }
    if (!excerpt) {
      const original = await read('weave_get', { ref: hit.ref })
      if (!original.text || original.hash !== t.hash) throw Error('BRIEF_STALE')
      partial = !!original.next
      excerpt = original.text
      if (!part) excerpt = excerpt.replace(/^\uFEFF?---\r?\n[\s\S]*?(?:\n---\r?\n|$)/, '')
    }
    excerpt = excerpt.trim() || hit.quote || t.progress?.summary || t.title
    const rules = [...new Set([...(t.rules ?? []), ...checks.flatMap(c => c.rules ?? [])])]
    if (partial || excerpt.length > 480 || checks.length > 5 || checks.some(c => c.expect.length > 220) ||
        rules.length > 12 || (t.needs?.length ?? 0) > 12) gaps.add('partial:' + hit.ref)
    const inputs = [...new Set([...(t.inputs ?? []), ...checks.flatMap(c => c.inputs ?? [])])]
    if (inputs.length > 6) gaps.add('inputs:' + t.id)
    const verification = checks.slice(0, 5).map(c => ({
      ref: t.id + '#' + c.key, expect: c.expect.slice(0, 220), status: c.status,
    }))
    if (t.role === 'requirement' && !checks.length) gaps.add('no_checks:' + t.id)
    excerpts.push({
      ref: hit.ref, hash: t.hash, title: section?.title ?? t.title, kind: section?.kind ?? t.role ?? 'knowledge',
      state: t.state, module: t.module, excerpt: excerpt.slice(0, 480),
      progress: t.progress && { stage: t.progress.stage, summary: t.progress.summary.slice(0, 360) },
      rules: rules.slice(0, 12), needs: t.needs?.slice(0, 12), inputs: inputs.slice(0, 6), checks: verification,
    })
  }
  return JSON.parse(JSON.stringify({
    revision: index.revision, question: query.question, scope, excerpts,
    gaps: gaps.size > 40 ? [...[...gaps].slice(0, 39), 'gap_limit'] : [...gaps], omitted: [...topics.keys()].slice(9, 19),
  }))
}
