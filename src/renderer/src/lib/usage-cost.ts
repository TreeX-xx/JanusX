import { matchAiModel } from '@janusx/llm-core/model-registry'
import type { AiModelRegistryEntry } from '@janusx/llm-core'
import type { UsageRecord, UsageTokens } from '../../../shared/usage'
import { asRecord, readModelPricing } from '../components/modelCatalogPanelLogic'

export interface UsageCost {
  usd: number
  inputUsd: number
  outputUsd: number
  cacheReadUsd: number
  cacheWriteUsd: number
  inputUnpriced: number
  outputUnpriced: number
  cacheReadUnpriced: number
  cacheWriteUnpriced: number
  pricedTokens: number
  totalTokens: number
}
export interface UsageModelCost extends UsageCost { engine: string; model: string }
const emptyCost = (): UsageCost => ({ usd: 0, inputUsd: 0, outputUsd: 0, cacheReadUsd: 0, cacheWriteUsd: 0, inputUnpriced: 0, outputUnpriced: 0, cacheReadUnpriced: 0, cacheWriteUnpriced: 0, pricedTokens: 0, totalTokens: 0 })

function rate(value: unknown): number | undefined {
  if ((typeof value !== 'string' && typeof value !== 'number') || value === '') return undefined
  if (typeof value === 'string' && !value.trim()) return undefined
  const amount = Number(value)
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined
}

// OpenAI documents the long tier for these models as *over* 272K inputs.
// Other models and thresholds retain the catalog's inclusive minimum.
const exclusive272kModels = new Set([
  'openai/gpt-6.2-astra', 'openai/gpt-6.2-astra:batch',
  'openai/gpt-6.2-sol', 'openai/gpt-6.2-sol:batch',
])

/** Current catalog reference quote. See .agents/notes/terminal/usage/requirements/usage-telemetry-single-source.md */
export function estimateUsageCost(record: UsageTokens & Pick<UsageRecord, 'timeBasis'>, model?: AiModelRegistryEntry): UsageCost {
  const result = { ...emptyCost(), totalTokens: record.totalTokens, inputUnpriced: record.inputTokens, outputUnpriced: record.outputTokens, cacheReadUnpriced: record.cacheReadTokens ?? 0, cacheWriteUnpriced: record.cacheWriteTokens ?? 0 }
  if (!model) return result
  let pricing = readModelPricing(model)
  if (pricing.overrides !== undefined) {
    if (!Array.isArray(pricing.overrides)) return result
    const prompt = record.inputTokens + (record.cacheReadTokens ?? 0) + (record.cacheWriteTokens ?? 0)
    const rules = pricing.overrides.map(asRecord)
    // Unknown conditions cannot be interpreted as a flat rate.
    if (rules.some(rule => typeof rule.min_prompt_tokens !== 'number' || !Number.isSafeInteger(rule.min_prompt_tokens)
      || rule.min_prompt_tokens < 0 || Object.keys(rule).some(key => !['min_prompt_tokens', 'prompt', 'completion', 'input_cache_read', 'input_cache_write', 'input_cache_write_1h', 'internal_reasoning'].includes(key)))) return result
    for (const rule of rules.sort((a, b) => Number(a.min_prompt_tokens) - Number(b.min_prompt_tokens))) {
      const minimum = Number(rule.min_prompt_tokens)
      const firstEligible = minimum === 272_000 && exclusive272kModels.has(model.id) ? minimum + 1 : minimum
      if (prompt < firstEligible) continue
      // Aggregate input bounds each request's prompt. Once a positive
      // threshold is reachable, the sample cannot identify which tier applied.
      if (record.timeBasis === 'sample' && firstEligible > 0) return result
      pricing = { ...pricing, ...rule }
    }
  }
  const add = (tokens: number, value: unknown, field: 'inputUsd' | 'outputUsd' | 'cacheReadUsd' | 'cacheWriteUsd', unpriced: 'inputUnpriced' | 'outputUnpriced' | 'cacheReadUnpriced' | 'cacheWriteUnpriced') => {
    const price = rate(value)
    if (price === undefined || !Number.isFinite(tokens * price)) return
    result[field] += tokens * price
    result[unpriced] -= tokens
    result.pricedTokens += tokens
  }
  add(record.inputTokens, pricing.prompt, 'inputUsd', 'inputUnpriced')
  // No source-wide reasoning split exists. Distinct reasoning pricing cannot
  // be applied to a combined output count without inventing a breakdown.
  if (pricing.internal_reasoning === undefined || rate(pricing.internal_reasoning) === rate(pricing.completion)) {
    add(record.outputTokens, pricing.completion, 'outputUsd', 'outputUnpriced')
  }
  add(record.cacheReadTokens ?? 0, pricing.input_cache_read, 'cacheReadUsd', 'cacheReadUnpriced')
  const longWrites = record.cacheWrite1hTokens
  if (longWrites !== undefined && Number.isSafeInteger(longWrites) && longWrites >= 0 && longWrites <= (record.cacheWriteTokens ?? 0)) {
    add((record.cacheWriteTokens ?? 0) - longWrites, pricing.input_cache_write, 'cacheWriteUsd', 'cacheWriteUnpriced')
    add(longWrites, pricing.input_cache_write_1h, 'cacheWriteUsd', 'cacheWriteUnpriced')
  } else if (pricing.input_cache_write_1h === undefined || rate(pricing.input_cache_write_1h) === rate(pricing.input_cache_write)) {
    add(record.cacheWriteTokens ?? 0, pricing.input_cache_write, 'cacheWriteUsd', 'cacheWriteUnpriced')
  }
  result.usd = result.inputUsd + result.outputUsd + result.cacheReadUsd + result.cacheWriteUsd
  return result
}

export function aggregateUsageCosts(records: readonly UsageRecord[], models: AiModelRegistryEntry[], start: number, end: number, engine?: string) {
  const total = emptyCost()
  const rows = new Map<string, UsageModelCost>()
  const matches = new Map<string, AiModelRegistryEntry | undefined>()
  const seen = new Set<string>()
  let excludedTokens = 0
  function add(tokens: UsageTokens, name: string, engine: string, timeBasis: UsageRecord['timeBasis']) {
    if (name === 'codex-auto-review') {
      excludedTokens += tokens.totalTokens
      return
    }
    if (!matches.has(name)) {
      const match = name ? matchAiModel(name, models) : undefined
      matches.set(name, match && (match.confidence === 'exact' || match.confidence === 'high') ? match.match ?? undefined : undefined)
    }
    const cost = estimateUsageCost({ ...tokens, timeBasis }, matches.get(name))
    const key = JSON.stringify([engine, name])
    const row = rows.get(key) ?? { ...emptyCost(), engine, model: name }
    for (const field of Object.keys(total) as Array<keyof UsageCost>) {
      total[field] += cost[field]
      row[field] += cost[field]
    }
    rows.set(key, row)
  }
  for (const record of records) {
    if (seen.has(record.id) || record.at < start || record.at > end || (engine && record.engine !== engine)) continue
    seen.add(record.id)
    if (record.pricingRequests?.length) {
      for (const request of record.pricingRequests) add(request, request.model, record.engine, 'event')
    } else add(record, record.model ?? '', record.engine, record.eventId ? 'event' : record.timeBasis)
  }
  return { ...total, excludedTokens, rows: [...rows.values()].sort((a, b) => b.usd - a.usd || b.totalTokens - a.totalTokens) }
}
