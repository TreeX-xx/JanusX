// weave:blueprint-scenarios
import { z } from 'zod'
import { fingerprint, resolveSource, source, type ViewIndex } from './personal-view'

// One CAS key per file. Leave room for personal views and other plugin preferences
// in the 1 MiB checkout store. Keys are stable across deletion and recreation.
export const scenarioKeys = Array.from({ length: 12 }, (_, i) => 'weave-scenario-v1-' + (i + 1))
const line = z.string().trim().min(1).max(100).regex(/^[^\r\n]+$/)
const sentence = z.string().trim().min(1).max(360)
const step = z.object({
  label: line, source, current: sentence, proposed: sentence, unknown: sentence.optional(),
  wholeTopic: z.boolean().optional(),
}).strict()
export const scenarioSpec = z.object({
  title: line, question: z.string().trim().min(1).max(1200), assumption: sentence,
  steps: z.array(step).min(1).max(12), conclusion: sentence,
}).strict()
const versionSchema = z.object({
  spec: scenarioSpec, basis: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(12),
  created: z.number().int().positive().max(8640000000000000), parent: z.number().int().positive().optional(),
  saved: z.boolean(), adopted: z.string().max(128).regex(/^[a-z][a-z0-9-]*$/).optional(),
}).strict()
const fileSchema = z.object({
  format: z.literal('blueprint-scenario/1'), title: line, archived: z.boolean(),
  versions: z.array(versionSchema).min(1).max(64),
}).strict().refine(f => f.versions.every((v, i) =>
  v.basis.length === v.spec.steps.length && (i === 0 ? !v.parent : !!v.parent && v.parent <= i)))
export type ScenarioFile = z.infer<typeof fileSchema>
export type ScenarioVersion = z.infer<typeof versionSchema>
export type ScenarioSpec = z.infer<typeof scenarioSpec>

export function scenarioFile(value: unknown): ScenarioFile {
  if (new TextEncoder().encode(JSON.stringify(value)).length > 60 * 1024) throw Error('SCENARIO_LIMIT')
  return fileSchema.parse(value)
}

export function importScenario(value: unknown) {
  const file = scenarioFile(value)
  // An imported file cannot certify local adoption. Keep original evidence
  // fingerprints so importing an outdated version cannot silently rebase it.
  return scenarioFile({ ...file, archived: false, versions: file.versions.map(({ spec, basis, created, parent }) =>
    ({ spec, basis, created, parent, saved: false })) })
}

export function scenarioBasis(index: ViewIndex, spec: ScenarioSpec) {
  return Promise.all(spec.steps.map(async (s, i) => {
    const origin = resolveSource(index, s.source)
    if (origin?.topic.state !== 'confirmed') return ''
    return fingerprint(index, { id: 'step-' + (i + 1), label: s.label, source: s.source, wholeTopic: s.wholeTopic }, true)
  }))
}

export async function appendScenario(index: ViewIndex, file: ScenarioFile | undefined, raw: unknown, parent?: number) {
  if (file?.archived || (file ? !parent || !file.versions[parent - 1] : parent !== undefined)) throw Error('Check the file and parent version')
  const spec = scenarioSpec.parse(raw)
  const basis = await scenarioBasis(index, spec)
  const missing = basis.findIndex(b => !b)
  if (missing >= 0) throw Error('Missing or unconfirmed evidence for step ' + (missing + 1))
  const version = { spec, basis, created: Date.now(), saved: false, parent }
  return scenarioFile({ format: 'blueprint-scenario/1', title: file?.title ?? spec.title,
    archived: false, versions: [...(file?.versions ?? []), version] })
}

export function reference(s: ScenarioSpec['steps'][number]) {
  return s.source.topic + (s.source.check ? '#' + s.source.check : s.source.section ? '#section/' + s.source.section : '')
}

export function scenarioNote(version: ScenarioVersion) {
  const { spec } = version
  return [spec.question, '## 方案假设', spec.assumption,
    ...spec.steps.flatMap(s => ['## ' + s.label, '当前约定　' + s.current, '提案　' + s.proposed,
      ...(s.unknown ? ['待确认　' + s.unknown] : []), '依据　' + reference(s)]),
    '## 推演结论', spec.conclusion, '推演仅为方案分析，实际结果以对应验收为准。'].join('\n\n')
}
