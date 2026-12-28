import { describe, expect, it } from 'vitest'
import type { AiModelRegistryEntry } from '@janusx/llm-core'
import type { UsageRecord } from '../../src/shared/usage'
import { aggregateUsageCosts, estimateUsageCost } from '../../src/renderer/src/lib/usage-cost'
import { collectUsageEvents } from '../../src/main/runtime-telemetry/history-usage'

const model: AiModelRegistryEntry = { id: 'example/pro', name: 'Pro', source: 'openrouter', aliases: [], normalizedKeys: ['example/pro', 'pro'], pricing: { prompt: '0.000002', completion: '0.00001', input_cache_read: '0.0000002', input_cache_write: '0.0000025' } }
const record: UsageRecord = { id: '1', engine: 'opencode', sessionId: 's', at: 1000, timeBasis: 'event', model: model.id, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 3000, cacheWriteTokens: 400, totalTokens: 4600 }

describe('reference usage costs', () => {
  it('prices exclusive input, output, cache read and cache write without counting cache twice', () => {
    const cost = estimateUsageCost(record, model)
    expect(cost.usd).toBeCloseTo(0.0056)
    expect(cost).toMatchObject({ inputUsd: 0.002, outputUsd: 0.002, cacheWriteUsd: 0.001, pricedTokens: 4600 })
  })
  it('keeps missing models, invalid rates and true free rates distinct', () => {
    expect(estimateUsageCost(record).pricedTokens).toBe(0)
    const cost = estimateUsageCost(record, { ...model, pricing: { prompt: '0', completion: '-1', input_cache_read: ' ', input_cache_write: null } })
    expect(cost).toMatchObject({ usd: 0, pricedTokens: 1000, outputUnpriced: 200, cacheReadUnpriced: 3000 })
  })
  it('applies prompt tiers per event using input including cache and inherits untouched rates', () => {
    const tiered = { ...model, pricing: { ...model.pricing, overrides: [{ min_prompt_tokens: 4000, prompt: '0.000004' }] } }
    expect(estimateUsageCost(record, tiered).usd).toBeCloseTo(0.0076)
    expect(estimateUsageCost({ ...record, timeBasis: 'sample' }, tiered).pricedTokens).toBe(0)
    expect(estimateUsageCost(record, { ...model, pricing: { ...model.pricing, overrides: [{ mystery: true }] } }).pricedTokens).toBe(0)
  })
  it('does not invent a TTL or reasoning split and excludes non-token surcharges', () => {
    const cost = estimateUsageCost(record, { ...model, pricing: { ...model.pricing, input_cache_write_1h: '0.000004', internal_reasoning: '0.00002', web_search: '1' } })
    expect(cost.usd).toBeCloseTo(0.0026)
    expect(cost.pricedTokens).toBe(4000)
    expect(cost).toMatchObject({ cacheWriteUnpriced: 400, outputUnpriced: 200 })
  })
  it('weights only Fast GPT requests in the same booked interval and preserves actual coverage', () => {
    const gpt = { ...model, id: 'openai/gpt-6.3-astra' }
    const standard = { ...record, model: gpt.id, engine: 'codex' as const, serviceTier: 'default' as const }
    const fast = { ...standard, serviceTier: 'fast' as const }
    const booked = { ...standard, timeBasis: 'sample' as const, pricingRequests: [standard, fast, { ...fast, model: 'codex-auto-review' }] }
    const cost = aggregateUsageCosts([booked, booked], [gpt], 0, 2000)
    expect(cost).toMatchObject({ totalTokens: 9200, pricedTokens: 9200, gptTokens: 9200, fastTokens: 4600, fastPricedTokens: 4600, excludedTokens: 4600 })
    expect(cost.usd).toBeCloseTo(0.0168, 8)
    expect(cost.fastExtraUsd).toBeCloseTo(0.0056, 8)
    expect(cost.rows[0].cacheWriteUsd).toBeCloseTo(0.003, 8)
    expect(estimateUsageCost({ ...fast, fastAtStandardRate: true }, gpt).usd).toBeCloseTo(0.0056, 8)
    expect(estimateUsageCost({ ...fast, engine: 'janus' }, gpt).usd).toBeCloseTo(0.0056, 8)
    expect(estimateUsageCost({ ...fast, model: model.id }, model).usd).toBeCloseTo(0.0056, 8)
    expect(estimateUsageCost({ ...fast, serviceTier: undefined }, gpt)).toMatchObject({ unknownTierTokens: 4600, fastTokens: 0 })
    expect(estimateUsageCost(fast)).toMatchObject({ pricedTokens: 0, fastTokens: 4600, fastPricedTokens: 0, fastExtraUsd: 0 })
  })
  it('applies the Fast premium after the context tier and never fills missing prices', () => {
    const gpt = { ...model, id: 'openai/gpt-6.3-astra', pricing: { ...model.pricing, input_cache_read: undefined, overrides: [{ min_prompt_tokens: 4000, completion: '0.00002' }] } }
    const fast = { ...record, model: gpt.id, engine: 'codex' as const, serviceTier: 'fast' as const }
    const cost = aggregateUsageCosts([fast], [gpt], 0, 2000)
    expect(cost).toMatchObject({ fastPricedTokens: 1600, cacheReadUnpriced: 3000 })
    expect(cost.usd).toBeCloseTo(0.014, 8)
    expect(cost.fastExtraUsd).toBeCloseTo(0.007, 8)
    expect(aggregateUsageCosts([{ ...fast, timeBasis: 'sample' }], [gpt], 0, 2000).pricedTokens).toBe(0)
  })
  it.each(['openai/gpt-6.3-astra', 'openai/gpt-6.2-astra', 'openai/gpt-6.2-sol'])('prices %s at the short rate through exactly 272K inputs', id => {
    const tiered = { ...model, id, pricing: { ...model.pricing, overrides: [{ min_prompt_tokens: 272000, completion: '0.000015' }] } }
    const boundary = { ...record, inputTokens: 268600, totalTokens: 272200 }
    const above = { ...boundary, cacheReadTokens: 3001, totalTokens: 272201 }
    for (const timeBasis of ['event', 'sample'] as const) {
      expect(estimateUsageCost({ ...boundary, timeBasis }, tiered)).toMatchObject({ pricedTokens: 272200, outputUsd: 0.002 })
    }
    expect(estimateUsageCost(above, tiered).outputUsd).toBeCloseTo(0.003)
    expect(estimateUsageCost({ ...above, timeBasis: 'sample' }, tiered).pricedTokens).toBe(0)
  })
  it('keeps catalog minima inclusive for other models and prices samples strictly below them', () => {
    const tiered = { ...model, pricing: { ...model.pricing, overrides: [{ min_prompt_tokens: 4400, completion: '0.000015' }] } }
    const below = { ...record, timeBasis: 'sample' as const, cacheWriteTokens: 399, totalTokens: 4599 }
    expect(estimateUsageCost(below, tiered)).toEqual(estimateUsageCost(below, model))
    expect(estimateUsageCost(record, tiered).outputUsd).toBeCloseTo(0.003)
    expect(estimateUsageCost({ ...record, timeBasis: 'sample' }, tiered).pricedTokens).toBe(0)
  })
  it('aggregates matched models with date and engine filters, duplicate ids and partial coverage', () => {
    const rows = [record, record, { ...record, id: '2', model: 'unknown' }, { ...record, id: '3', engine: 'claude' as const }]
    const cost = aggregateUsageCosts(rows, [model], 0, 2000, 'opencode')
    expect(cost.usd).toBeCloseTo(0.0056)
    expect(cost.pricedTokens).toBe(4600)
    expect(cost.totalTokens).toBe(9200)
    expect(cost.rows).toHaveLength(2)
    expect(aggregateUsageCosts(rows, [model], 2000, 3000).totalTokens).toBe(0)
  })
  it('prices reconciled requests individually and excludes automatic reviews from the eligible total', () => {
    const tiered = { ...model, pricing: { ...model.pricing, overrides: [{ min_prompt_tokens: 4000, completion: '0.00002' }] } }
    const request = { ...record, inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 110 }
    const review = { ...request, model: 'codex-auto-review', engine: 'codex' as const }
    const booked = { ...record, engine: 'codex' as const, timeBasis: 'sample' as const, inputTokens: 1200, outputTokens: 220, totalTokens: 4820,
      pricingRequests: [record, request, review] }
    // The excluded model remains excluded even if the catalog publishes a price.
    const catalog = [tiered, { ...model, id: review.model }]
    const cost = aggregateUsageCosts([booked, booked, { ...review, id: '2' }], catalog, 0, 2000)
    expect(cost).toMatchObject({ pricedTokens: 4710, totalTokens: 4710, excludedTokens: 220 })
    expect(cost.usd).toBeCloseTo(0.0076 + 0.0003, 8)
    expect(cost.rows.map(row => row.model)).toEqual([model.id])
  })
  it('prices only verified Claude cache-write durations and preserves missing rates', () => {
    const usage = { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 400,
      cache_creation: { ephemeral_5m_input_tokens: 300, ephemeral_1h_input_tokens: 100 } }
    const getRecord = (short: number) => {
      const message = { role: 'assistant', id: 'a', stop_reason: 'end_turn', model: model.id,
        usage: { ...usage, cache_creation: { ...usage.cache_creation, ephemeral_5m_input_tokens: short } } }
      const observation = collectUsageEvents('claude', 'ns', 's', [{ message }], 1000)
      return { ...observation.events![0], timeBasis: 'event' as const }
    }
    const tiered = { ...model, pricing: { ...model.pricing, input_cache_write_1h: '0.000004' } }
    expect(estimateUsageCost(getRecord(300), tiered).cacheWriteUsd).toBeCloseTo(0.00115, 8)
    expect(estimateUsageCost(getRecord(300), model).cacheWriteUnpriced).toBe(100)
    expect(estimateUsageCost(getRecord(299), tiered).cacheWriteUnpriced).toBe(400)
  })
  it('prices an identified native request even when its booking uses the collection timestamp', () => {
    const tiered = { ...model, pricing: { ...model.pricing, overrides: [{ min_prompt_tokens: 4000, prompt: '0.000004' }] } }
    const sampled = { ...record, timeBasis: 'sample' as const }
    expect(aggregateUsageCosts([{ ...sampled, eventId: 'request' }], [tiered], 0, 2000).usd).toBeCloseTo(0.0076)
    expect(aggregateUsageCosts([sampled], [tiered], 0, 2000).pricedTokens).toBe(0)
  })
})
