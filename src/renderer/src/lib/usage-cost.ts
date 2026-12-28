import { matchAiModel } from '@janusx/llm-core/model-registry'
import type { AiModelRegistryEntry } from '@janusx/llm-core'
import type { UsagePricing, UsageRecord, UsageTokens } from '../../../shared/usage'
import { asRecord, readModelPricing } from '../components/modelCatalogPanelLogic'

export interface UsageCost {
  usd: number
  fastTokens: number
  fastPricedTokens: number
  fastExtraUsd: number
  gptTokens: number
  unknownTierTokens: number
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
const emptyCost = (): UsageCost => ({ usd: 0, fastTokens: 0, fastPricedTokens: 0, fastExtraUsd: 0, gptTokens: 0, unknownTierTokens: 0, inputUsd: 0, outputUsd: 0, cacheReadUsd: 0, cacheWriteUsd: 0, inputUnpriced: 0, outputUnpriced: 0, cacheReadUnpriced: 0, cacheWriteUnpriced: 0, pricedTokens: 0, totalTokens: 0 })

function rate(value: unknown): number | undefined {
  if ((typeof value !== 'string' && typeof value !== 'number') || value === '') return undefined
  if (typeof value === 'string' && !value.trim()) return undefined
  const amount = Number(value)
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined
}

// OpenAI documents the long tier for these models as *over* 272K inputs.
// Other models and thresholds retain the catalog's inclusive minimum.
const exclusive272kModels = new Set([
  'openai/gpt-6.3-astra', 'openai/gpt-6.3-astra:batch',
  'openai/gpt-6.2-astra', 'openai/gpt-6.2-astra:batch',
  'openai/gpt-6.2-sol', 'openai/gpt-6.2-sol:batch',
])

type PricedTokens = UsageTokens & UsagePricing

function priceBand(pricing: Record<string, unknown>, minimum: number) {
  const output = rate(pricing.completion)
  const write = rate(pricing.input_cache_write)
  const longWrite = rate(pricing.input_cache_write_1h)
  return {
    minimum, input: rate(pricing.prompt), read: rate(pricing.input_cache_read), write, longWrite,
    // A combined count cannot be split across different reasoning or cache rates.
    output: pricing.internal_reasoning === undefined || rate(pricing.internal_reasoning) === output ? output : undefined,
    unsplitWrite: pricing.input_cache_write_1h === undefined || longWrite === write ? write : undefined,
  }
}

/** Validate, sort and parse the catalog once per model, outside the request loop. */
function preparePrices(model?: AiModelRegistryEntry) {
  if (!model) return []
  let pricing = readModelPricing(model)
  const bands = [priceBand(pricing, 0)]
  if (pricing.overrides === undefined) return bands
  if (!Array.isArray(pricing.overrides)) return []
  const rules = pricing.overrides.map(asRecord)
  if (rules.some(rule => typeof rule.min_prompt_tokens !== 'number' || !Number.isSafeInteger(rule.min_prompt_tokens)
    || rule.min_prompt_tokens < 0 || Object.keys(rule).some(key => !['min_prompt_tokens', 'prompt', 'completion', 'input_cache_read', 'input_cache_write', 'input_cache_write_1h', 'internal_reasoning'].includes(key)))) return []
  for (const rule of rules.sort((a, b) => Number(a.min_prompt_tokens) - Number(b.min_prompt_tokens))) {
    const minimum = Number(rule.min_prompt_tokens)
    pricing = { ...pricing, ...rule }
    bands.push(priceBand(pricing, minimum === 272_000 && exclusive272kModels.has(model.id) ? minimum + 1 : minimum))
  }
  return bands
}

function addRequest(result: UsageCost, record: PricedTokens, basis: UsageRecord['timeBasis'], bands: ReturnType<typeof preparePrices>, gpt: boolean) {
  const fast = gpt && record.serviceTier === 'fast'
  if (gpt) {
    result.gptTokens += record.totalTokens
    if (fast) result.fastTokens += record.totalTokens
    else if (!record.serviceTier) result.unknownTierTokens += record.totalTokens
  }
  result.totalTokens += record.totalTokens
  result.inputUnpriced += record.inputTokens
  result.outputUnpriced += record.outputTokens
  result.cacheReadUnpriced += record.cacheReadTokens ?? 0
  result.cacheWriteUnpriced += record.cacheWriteTokens ?? 0
  if (!bands.length) return
  let pricing = bands[0]
  if (bands.length > 1) {
    const prompt = record.inputTokens + (record.cacheReadTokens ?? 0) + (record.cacheWriteTokens ?? 0)
    for (let i = 1; i < bands.length && bands[i].minimum <= prompt; i++) {
      // A cumulative interval may span multiple requests on either side of the boundary.
      if (basis === 'sample' && bands[i].minimum > 0) return
      pricing = bands[i]
    }
  }
  // Reference estimate, not a subscription balance. https://developers.openai.com/api/docs/pricing
  const multiplier = fast && !record.fastAtStandardRate ? 2 : 1
  const add = (tokens: number, price: number | undefined, field: 'inputUsd' | 'outputUsd' | 'cacheReadUsd' | 'cacheWriteUsd', unpriced: 'inputUnpriced' | 'outputUnpriced' | 'cacheReadUnpriced' | 'cacheWriteUnpriced') => {
    if (!tokens || price === undefined) return
    const base = tokens * price
    const amount = base * multiplier
    if (!Number.isFinite(amount)) return
    result[field] += amount
    result.usd += amount
    result[unpriced] -= tokens
    result.pricedTokens += tokens
    if (fast) {
      result.fastPricedTokens += tokens
      result.fastExtraUsd += amount - base
    }
  }
  add(record.inputTokens, pricing.input, 'inputUsd', 'inputUnpriced')
  add(record.outputTokens, pricing.output, 'outputUsd', 'outputUnpriced')
  add(record.cacheReadTokens ?? 0, pricing.read, 'cacheReadUsd', 'cacheReadUnpriced')
  const longWrites = record.cacheWrite1hTokens
  if (longWrites !== undefined && Number.isSafeInteger(longWrites) && longWrites >= 0 && longWrites <= (record.cacheWriteTokens ?? 0)) {
    add((record.cacheWriteTokens ?? 0) - longWrites, pricing.write, 'cacheWriteUsd', 'cacheWriteUnpriced')
    add(longWrites, pricing.longWrite, 'cacheWriteUsd', 'cacheWriteUnpriced')
  } else add(record.cacheWriteTokens ?? 0, pricing.unsplitWrite, 'cacheWriteUsd', 'cacheWriteUnpriced')
}

function isCodexGpt(engine: string | undefined, name: string) {
  return engine === 'codex' && /^(?:openai\/)?gpt-[\w.-]+$/i.test(name)
}

/** Current catalog reference quote. See weave:terminal-usage-single-source */
export function estimateUsageCost(record: PricedTokens & Pick<UsageRecord, 'timeBasis'> & Partial<Pick<UsageRecord, 'engine' | 'model'>>, model?: AiModelRegistryEntry): UsageCost {
  const cost = emptyCost()
  addRequest(cost, record, record.timeBasis, preparePrices(model), isCodexGpt(record.engine, record.model ?? model?.id ?? ''))
  return cost
}

export function aggregateUsageCosts(records: readonly UsageRecord[], models: AiModelRegistryEntry[], start: number, end: number, engine?: string) {
  const total = emptyCost()
  const rows = new Map<string, { row: UsageModelCost; bands: ReturnType<typeof preparePrices>; gpt: boolean }>()
  const seen = new Set<string>()
  let excludedTokens = 0
  function add(tokens: PricedTokens, name: string, engine: string, timeBasis: UsageRecord['timeBasis']) {
    if (name === 'codex-auto-review') {
      excludedTokens += tokens.totalTokens
      return
    }
    const key = engine + '/' + name
    let group = rows.get(key)
    if (!group) {
      const match = name && models.length ? matchAiModel(name, models) : undefined
      const model = match && (match.confidence === 'exact' || match.confidence === 'high') ? match.match ?? undefined : undefined
      group = { row: { ...emptyCost(), engine, model: name }, bands: preparePrices(model), gpt: isCodexGpt(engine, name) }
      rows.set(key, group)
    }
    addRequest(group.row, tokens, timeBasis, group.bands, group.gpt)
  }
  for (const record of records) {
    if (seen.has(record.id) || record.at < start || record.at > end || (engine && record.engine !== engine)) continue
    seen.add(record.id)
    if (record.pricingRequests?.length) {
      for (const request of record.pricingRequests) add(request, request.model, record.engine, 'event')
    } else add(record, record.model ?? '', record.engine, record.eventId ? 'event' : record.timeBasis)
  }
  const results = Array.from(rows.values(), group => group.row)
  for (const field of Object.keys(total) as Array<keyof UsageCost>) {
    for (const row of results) total[field] += row[field]
  }
  return { ...total, excludedTokens, rows: results.sort((a, b) => b.usd - a.usd || b.totalTokens - a.totalTokens) }
}
