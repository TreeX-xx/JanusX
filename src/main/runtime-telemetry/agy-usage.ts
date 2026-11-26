// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import { stat } from 'node:fs/promises'
import type { UsageObservation } from '../../shared/usage'
import { agyTranscript, isAgyId, type AgySummary } from '../sessions/agy-sessions'
import { readProjectedJsonl } from './projected-jsonl'
import { sourceVersion } from './source-version'

const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export async function readAgyUsage(root: string, namespace: string, session: AgySummary, collectedAt: number, signal?: AbortSignal): Promise<UsageObservation> {
  const base: UsageObservation = { engine: 'agy', namespace, sessionId: session.id, collectedAt, mode: 'events', events: [] }
  const path = agyTranscript(root, session.id)
  const before = await stat(path)
  const select = (row: Record<string, unknown>) => row.status === 'DONE' && (row.type === 'PLANNER_RESPONSE' || Boolean(session.parent) && row.type === 'USER_INPUT')
  const rows = await readProjectedJsonl(path, select, signal)
  if (!rows.completeBytes || rows.completeBytes !== rows.size || sourceVersion(await stat(path)) !== sourceVersion(before))
    return { ...base, issue: 'Incomplete Antigravity transcript.' }
  let first = 0
  if (session.parent) {
    const unknown = { ...base, issue: 'Antigravity branch usage cannot be separated from inherited steps.' }
    if (!isAgyId(session.parent) || session.parent === session.id) return unknown
    const parent = await readProjectedJsonl(agyTranscript(root, session.parent), select, signal)
    if (!parent.completeBytes || parent.completeBytes !== parent.size) return unknown
    const key = (row: Record<string, unknown>) => JSON.stringify([row.step_index, row.type, row.source, row.created_at, row.model, row.content,
      row.input_tokens, row.output_tokens, row.cache_read_tokens, row.cache_write_tokens])
    const parentKeys = new Set(parent.values.map(key))
    let sharedModel = false
    while (first < parent.values.length && first < rows.values.length && key(parent.values[first]) === key(rows.values[first])) {
      sharedModel ||= rows.values[first].type === 'PLANNER_RESPONSE'; first++
    }
    // Only a verified prefix proves inheritance. Later overlapping rows or a
    // child without an attributable fork point stay visible as a coverage gap.
    if (!sharedModel || rows.values.slice(first).some(row => parentKeys.has(key(row)))) return unknown
  }
  for (const row of rows.values.slice(first)) {
    if (row.type !== 'PLANNER_RESPONSE') continue
    const { step_index: step, input_tokens: input, output_tokens: output } = row
    const read = row.cache_read_tokens ?? 0
    const write = row.cache_write_tokens ?? 0
    const at = Date.parse(String(row.created_at))
    if (!count(step) || !count(input) || !count(output) || !count(read) || !count(write) || !Number.isFinite(at))
      return { ...base, issue: 'Incomplete Antigravity model usage.' }
    const model = typeof row.model === 'string' ? row.model : undefined
    base.events!.push({ id: session.id + ':' + step, at, model, inputTokens: input, outputTokens: output,
      cacheReadTokens: read, cacheWriteTokens: write, totalTokens: input + read + write + output })
    base.model = model ?? base.model
  }
  return { ...base, sourceSize: rows.completeBytes, sourceIdentity: sourceVersion(before) }
}
