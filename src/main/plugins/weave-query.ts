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
type Index = { revision: string; topics: Topic[]; issues: unknown[] }
type Read = (name: 'weave_list' | 'weave_get' | 'weave_context', args: Record<string, string>) =>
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

  const [global, modules, decisions, requirements, ideas] =
    await Promise.all(['topics', 'modules', 'decisions', 'requirements', 'ideas'].map(v => search(v)))
  const anchor = selected || (global[0] && locate(global[0].ref)) || (modules[0] && locate(modules[0].ref))
  let scope = anchor?.role === 'module' ? anchor.id : anchor?.module
  if (anchor) {
    const context = await read('weave_context', { ref: anchor.id })
    if (context.next) gaps.add('partial_context')
    if (context.text && !context.next) {
      const detail = JSON.parse(context.text) as { module?: string; issues?: unknown[] }
      if (!scope) scope = detail.module
      if (detail.issues?.length) gaps.add('anchor_issues')
    }
    if (query.ref && selected) add({ ref: selected.id })
  }
  const [nearDecisions, nearRequirements] = scope && scope !== root?.id
    ? await Promise.all([search('decisions', scope), search('requirements', scope)]) : [[], []]
  const inScope = (hit: Hit) => {
    if (!scope || scope === root?.id) return true
    let topic = locate(hit.ref)
    for (let depth = 0; topic && depth < 8; depth++) {
      if (topic.id === scope) return true
      topic = topic.module ? byId.get(topic.module) : undefined
    }
    return false
  }
  add(global.find(inScope))
  if (scope) add({ ref: scope })
  add(nearDecisions.find(inScope) ?? decisions.find(inScope))
  add(nearRequirements.find(inScope) ?? requirements.find(inScope))
  add(ideas.find(inScope))
  add(global.filter(inScope)[1])
  if ([...decisions, ...requirements, ...ideas].some(hit => !inScope(hit))) gaps.add('outside_scope')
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
  if (root) add({ ref: root.id })
  if (index.issues.length) gaps.add('index_issues')
  if (topics.size > 9) gaps.add('source_limit')

  const excerpts = await Promise.all([...topics.values()].slice(0, 9).map(async hit => {
    const t = locate(hit.ref)!
    const part = hit.ref.split('#')[1]
    const section = t.sections.find(s => part === 'section/' + s.key)
    const checks = t.checks.filter(c => !part || section || c.key === part)
    const selectedKey = hit.at?.split('#')[1]
    if (selectedKey) checks.sort((a, b) => Number(b.key === selectedKey) - Number(a.key === selectedKey))
    const original = await read('weave_get', { ref: hit.ref })
    if (!original.text || original.hash !== t.hash) throw Error('BRIEF_STALE')
    let excerpt = original.text
    if (!part && excerpt.startsWith('---')) {
      // A long front matter block can fill the entire first page.
      for (let n = 0, cursor = original.next; cursor && n < 2 && !/\n---\r?\n/.test(excerpt); n++) {
        const more = await read('weave_get', { ref: hit.ref, cursor })
        if (more.hash && more.hash !== t.hash) throw Error('BRIEF_STALE')
        excerpt += more.text ?? ''
        cursor = more.next
      }
      excerpt = excerpt.replace(/^---\r?\n[\s\S]*?(?:\n---\r?\n|$)/, '')
    }
    if (part && !section) excerpt = checks[0].expect
    excerpt = excerpt.trim() || hit.quote || t.progress?.summary || t.title
    const rules = [...new Set([...(t.rules ?? []), ...checks.flatMap(c => c.rules ?? [])])]
    if (original.next || excerpt.length > 480 || checks.length > 5 || checks.some(c => c.expect.length > 220) ||
        rules.length > 12 || (t.needs?.length ?? 0) > 12) gaps.add('partial:' + hit.ref)
    const inputs = [...new Set([...(t.inputs ?? []), ...checks.flatMap(c => c.inputs ?? [])])]
    if (inputs.length > 6) gaps.add('inputs:' + t.id)
    const verification = checks.slice(0, 5).map(c => ({
      ref: t.id + '#' + c.key, expect: c.expect.slice(0, 220), status: c.status,
    }))
    if (t.role === 'requirement' && !checks.length) gaps.add('no_checks:' + t.id)
    return {
      ref: hit.ref, hash: t.hash, title: section?.title ?? t.title, kind: section?.kind ?? t.role ?? 'knowledge',
      state: t.state, module: t.module, excerpt: excerpt.slice(0, 480),
      progress: t.progress && { stage: t.progress.stage, summary: t.progress.summary.slice(0, 360) },
      rules: rules.slice(0, 12), needs: t.needs?.slice(0, 12), inputs: inputs.slice(0, 6), checks: verification,
    }
  }))
  return JSON.parse(JSON.stringify({
    revision: index.revision, question: query.question, scope, excerpts,
    gaps: gaps.size > 40 ? [...[...gaps].slice(0, 39), 'gap_limit'] : [...gaps], omitted: [...topics.keys()].slice(9, 19),
  }))
}
