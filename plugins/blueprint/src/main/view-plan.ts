// weave:blueprint-knowledge-to-delivery
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { acceptPreview, inspectView, library, prepareView, viewSchema, type ViewTopic } from '../shared/personal-view'

const instructions = [
  'Use workflowx_note_list / workflowx_note_read for real IDs and facts. Return JSON as the spec string. Read the library revision before preview. Keep existing node IDs to preserve personal layout.',
  'Version 1: {version:1,id,title,kind:"ideas"|"dependencies",module?,query? (ideas only)} or {version:1,id,title,kind:"scene",nodes,edges?,steps?}. IDs are lower-case kebab-case. Max 60 nodes, 90 edges, 16 steps. Coordinates 0..100 in percent.',
  'Node {id,x,y,label?,source?,field?:"title"|"expect"|"status",variant?:"card"|"symbol"|"tag",icon?:"phone"|"desktop"|"module"|"file"|"idea"|"check"|"circle"|"diamond",line?:[[x,y],...],tone?,when?:stepIds,go?:stepId}. Provide a label or source. Source opens evidence, go switches step. Use field:expect only with check.',
  'To edit a single step read with id and step, then preview the JSON string {update:"view-id",step:{...complete step with same id}}. To replace one node use {update:"view-id",node:{...complete node}}. Refresh evidence before a revision.',
  'Edge {from,to,style?:"solid"|"flow"|"broken",bend?:-50..50,tone?,when?:stepIds}. Tones neutral, green, rose, violet. Step {id,label,source,note?,wholeTopic?:true}. Source {topic,check?} or {topic,section?}.',
  'Use live bindings for facts. Interpretations require a step and evidence. For absence claims set wholeTopic:true. No raw HTML, code, URLs, system commands or document copies. Only use save on an approved preview.',
].join('\n')

const request = z.object({
  book: z.unknown(), topics: z.array(z.custom<ViewTopic>(t => !!t && typeof t === 'object' && 'id' in t)),
  command: z.discriminatedUnion('op', [
    z.object({ op: z.literal('read'), id: z.string().max(128).optional(), step: z.string().max(128).optional() }).strict(),
    z.object({ op: z.literal('preview'), spec: z.string().max(24000) }).strict(),
    z.object({ op: z.literal('save'), token: z.string().uuid() }).strict(),
  ]),
}).strict()

// Pure plan. Only the host can supply the authenticated scope and commit a revision.
export async function planView(input: unknown) {
  const { command, book: raw, topics } = request.parse(input)
  const book = library(raw ?? undefined)
  const index = new Map(topics.map(t => [t.id, t]))
  if (command.op === 'read') {
    const view = [...(book.preview ? [book.preview.view] : []), ...book.saved].find(v => v.spec.id === command.id)
    const current = view && await inspectView(index, view.spec)
    return { result: { instructions: command.id ? undefined : instructions,
      saved: book.saved.map(({ spec }) => ({ id: spec.id, title: spec.title })),
      preview: book.preview && { id: book.preview.view.spec.id, token: book.preview.token },
      spec: command.step ? undefined : view?.spec, missing: current && [...current.missing],
      step: command.step && view?.spec.kind === 'scene' ? view.spec.steps.find(s => s.id === command.step) : undefined,
      reviewSteps: view?.spec.kind === 'scene' ? view.spec.steps.filter((s, i) => current?.basis[i] !== view.basis[i]).map(s => s.id) : undefined } }
  }
  if (command.op === 'save') {
    const next = await acceptPreview(index, book, command.token)
    return { next, result: { saved: next.saved[0].spec.id } }
  }
  let inputSpec = JSON.parse(command.spec)
  if (inputSpec?.update) {
    const patch = z.object({ update: z.string(), step: z.object({ id: z.string() }).passthrough().optional(),
      node: z.object({ id: z.string() }).passthrough().optional() }).strict().parse(inputSpec)
    const old = [...(book.preview ? [book.preview.view] : []), ...book.saved].find(v => v.spec.id === patch.update)
    if (!old || old.spec.kind !== 'scene' || !!patch.step === !!patch.node) throw Error('Invalid view edit')
    const key = patch.step ? 'steps' : 'nodes', item = patch.step ?? patch.node!
    const items = old.spec[key]
    if (!items.some(n => n.id === item.id)) throw Error('Unknown view element')
    const current = await inspectView(index, old.spec)
    if (old.spec.steps.some((s, i) => s.id !== patch.step?.id && current.basis[i] !== old.basis[i])) {
      throw Error('Review the other changed steps before applying a partial edit')
    }
    inputSpec = { ...old.spec, [key]: items.map(n => n.id === item.id ? item : n) }
  }
  const spec = viewSchema.parse(inputSpec)
  if (book.preview && book.preview.view.spec.id !== spec.id) throw Error('Finish or discard the existing preview first')
  const previous = book.saved.find(v => v.spec.id === spec.id)
  const view = await prepareView(index, spec, previous)
  const token = randomUUID()
  return { next: library({ ...book, preview: { token, view } }),
    result: { token, id: spec.id, title: spec.title, replaces: previous?.spec.title, preview: '蓝图 Plus → 专属 → 待保存' } }
}
