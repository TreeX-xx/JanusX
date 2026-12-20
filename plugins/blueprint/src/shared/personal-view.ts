// weave:blueprint-knowledge-to-delivery
import { z } from 'zod'

const id = z.string().max(128).regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/).refine(v => !['constructor', 'prototype'].includes(v))
const label = z.string().trim().min(1).max(100)
const coordinate = z.number().finite().min(0).max(100)
const position = z.object({ id, x: coordinate, y: coordinate }).strict()
export type Position = z.infer<typeof position>
export const source = z.object({ topic: id, check: id.optional(), section: id.optional() }).strict()
  .refine(r => !r.check || !r.section, 'Choose check or section')
export type SourceRef = z.infer<typeof source>
const tone = z.enum(['neutral', 'green', 'rose', 'violet']).optional()
const when = z.array(id).max(16).optional()
const node = position.extend({
  label: label.optional(), source: source.optional(), field: z.enum(['title', 'expect', 'status']).optional(),
  icon: z.enum(['phone', 'desktop', 'file', 'module', 'idea', 'check', 'circle', 'diamond']).optional(),
  variant: z.enum(['card', 'symbol', 'tag']).optional(),
  line: z.array(z.tuple([coordinate, coordinate])).min(2).max(48).optional(),
  go: id.optional(), tone, when,
}).strict().refine(n => (n.label || n.source) && (!n.field || !!n.source) &&
  (n.field !== 'expect' || n.source?.check) && !(n.go && n.source), 'Invalid label, source, field or action')
const edge = z.object({ from: id, to: id, tone, when,
  style: z.enum(['solid', 'flow', 'broken']).optional(), bend: z.number().min(-50).max(50).optional(),
}).strict()
const step = z.object({ id, label, source, note: z.string().trim().max(300).optional(), wholeTopic: z.boolean().optional() }).strict()
const header = { version: z.literal(1), id, title: label }
const scene = z.object({ ...header, kind: z.literal('scene'), nodes: z.array(node).min(1).max(60),
  edges: z.array(edge).max(90).default([]), steps: z.array(step).max(16).default([]) }).strict()
export type Scene = z.infer<typeof scene>
export const viewSchema = z.discriminatedUnion('kind', [
  scene,
  z.object({ ...header, kind: z.literal('ideas'), module: id.optional(), query: label.optional() }).strict(),
  z.object({ ...header, kind: z.literal('dependencies'), module: id.optional() }).strict(),
]).superRefine((s, ctx) => {
  if (s.kind !== 'scene') return
  const steps = new Set(s.steps.map(t => t.id)), nodes = new Set(s.nodes.map(n => n.id))
  if (steps.size !== s.steps.length || nodes.size !== s.nodes.length ||
      s.edges.some(e => e.from === e.to || !nodes.has(e.from) || !nodes.has(e.to)) ||
      s.nodes.some(n => n.go && !steps.has(n.go)) ||
      [...s.nodes, ...s.edges].some(item => item.when && (!item.when.length || item.when.some(k => !steps.has(k)))) ||
      s.steps.some(t => !s.nodes.some(n => !n.when || n.when.includes(t.id)))) {
    ctx.addIssue({ code: 'custom', message: 'Duplicate IDs, empty step or unknown node/step reference' })
  }
})
export type ViewSpec = z.infer<typeof viewSchema>
const savedSchema = z.object({ spec: viewSchema, positions: z.array(position).max(60),
  basis: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(16) }).strict()
export type SavedView = z.infer<typeof savedSchema>
const librarySchema = z.object({ saved: z.array(savedSchema).max(32),
  preview: z.object({ token: z.string().uuid(), view: savedSchema }).strict().optional(),
  previous: savedSchema.optional() }).strict()
export type Library = z.infer<typeof librarySchema>
export const libraryKey = 'weave-views-v1'

export function library(value: unknown): Library {
  if (value === undefined) return { saved: [] }
  if (new TextEncoder().encode(JSON.stringify(value)).length > 60 * 1024) throw Error('VIEW_LIMIT')
  const result = librarySchema.parse(value)
  if (new Set(result.saved.map(v => v.spec.id)).size !== result.saved.length) throw Error('VIEW_DUPLICATE')
  return result
}

// Use the same index on both sides. Labels and proof status are read live. Only
// interpretations need a fingerprint, never the source text in personal storage.
export type ViewTopic = {
  id: string; hash: string; title: string; state: string; role?: string; rules?: string[]; inputs?: string[]
  checks: { key: string; expect: string; status: string; rules?: string[]; inputs?: string[]; proof?: { basis: string } }[]
  sections: { key: string; title: string }[]
}
export type ViewIndex = Map<string, ViewTopic>
export function resolveSource(index: ViewIndex, ref: SourceRef) {
  const topic = index.get(ref.topic)
  if (!topic || topic.state === 'retired') return
  const check = ref.check ? topic.checks.find(c => c.key === ref.check) : undefined
  const section = ref.section ? topic.sections.find(s => s.key === ref.section) : undefined
  if ((ref.check && !check) || (ref.section && !section)) return
  return { topic, check, title: section?.title ?? topic.title,
    ref: section ? topic.id + '#section/' + section.key : topic.id }
}

export async function fingerprint(index: ViewIndex, s: Scene['steps'][number], trackEvidence = false) {
  const match = resolveSource(index, s.source)
  if (!match) return ''
  const { topic, check } = match
  const checks = check && !s.wholeTopic ? [check] : topic.checks
  const rules = new Set([...(topic.rules ?? []), ...checks.flatMap(c => c.rules ?? [])])
  const evidence = [...rules].sort().map(key => index.get(key))
  if (evidence.some(t => !t || t.state !== 'confirmed')) return ''
  const payload: unknown[] = [s.source, topic.state, check ? checks.map(c => [c.key, c.expect]).sort() : topic.hash,
    evidence.map(t => [t!.id, t!.hash])]
  // A scenario may rely on a particular verification. Ordinary views show
  // proof live and keep their existing fingerprints when only the status changes.
  if (trackEvidence) {
    if (check && s.wholeTopic) payload.push(topic.hash)
    payload.push(topic.inputs, checks.map(c => [c.key, c.status, c.proof?.basis, c.inputs]).sort())
  }
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)))
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('')
}

export async function inspectView(index: ViewIndex, spec: ViewSpec) {
  const missing = new Set<string>()
  if (spec.kind !== 'scene') {
    if (spec.module) {
      const target = index.get(spec.module)
      if (target?.role !== 'module' || target.state !== 'confirmed') missing.add(spec.module)
    }
    return { missing, basis: [] as string[] }
  }
  for (const n of spec.nodes) if (n.source && !resolveSource(index, n.source)) missing.add(n.source.topic)
  const basis = await Promise.all(spec.steps.map(s => fingerprint(index, s)))
  spec.steps.forEach((s, i) => { if (!basis[i]) missing.add(s.source.topic) })
  return { missing, basis }
}

export async function prepareView(index: ViewIndex, raw: unknown, prior?: SavedView): Promise<SavedView> {
  const spec = viewSchema.parse(raw)
  const { missing, basis } = await inspectView(index, spec)
  if (missing.size) throw Error('Missing source: ' + [...missing].join(', '))
  const positions = prior && spec.kind === 'scene' ? prior.positions.filter(p => spec.nodes.some(n => n.id === p.id)) : []
  return { spec, positions, basis }
}

export function replaceView(book: Library, view: SavedView): Library {
  const previous = book.saved.find(v => v.spec.id === view.spec.id)
  return library({ saved: [view, ...book.saved.filter(v => v !== previous)], previous: previous ?? book.previous,
    preview: book.preview?.view.spec.id === view.spec.id ? undefined : book.preview })
}

export async function acceptPreview(index: ViewIndex, book: Library, token: string) {
  if (!book.preview || book.preview.token !== token) throw Error('VIEW_CONFLICT')
  const { view } = book.preview
  const { missing, basis } = await inspectView(index, view.spec)
  if (missing.size || JSON.stringify(basis) !== JSON.stringify(view.basis)) throw Error('VIEW_STALE')
  return replaceView(book, view)
}
