import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendFile, mkdir, mkdtemp, rm, writeFile, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const context = vi.hoisted(() => ({ homeDir: '' }))
vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return { ...actual, homedir: () => context.homeDir, default: { ...actual.default, homedir: () => context.homeDir } }
})
const { getRuntimeTelemetrySnapshot } = await import('../../src/main/runtime-telemetry/history')
const { UsageLedger } = await import('../../src/main/runtime-telemetry/usage-ledger')
const { collectCodexEvents } = await import('../../src/main/runtime-telemetry/history-usage')
const openLedgers: InstanceType<typeof UsageLedger>[] = []
function createLedger(...args: ConstructorParameters<typeof UsageLedger>) {
  const value = new UsageLedger(...args)
  openLedgers.push(value)
  return value
}
beforeEach(async () => {
  for (const key of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'PI_CODING_AGENT_DIR', 'PI_CODING_AGENT_SESSION_DIR']) vi.stubEnv(key, undefined)
  context.homeDir = await mkdtemp(join(tmpdir(), 'janusx-usage-source-'))
})
afterEach(async () => { vi.unstubAllEnvs(); for (const value of openLedgers.splice(0)) value.close(); await rm(context.homeDir, { recursive: true, force: true }) })
const now = () => new Date().toISOString()
const claude = (id: string, input: number, extra: object = {}) => ({ timestamp: now(), sessionId: 's1', message: { id, role: 'assistant', stop_reason: 'end_turn', model: 'm', usage: { input_tokens: input, output_tokens: 0, cache_read_input_tokens: 0 } }, ...extra })

describe('native session source accounting', () => {
  it('respects served tier, promotion boundaries, missing settings and fork ownership', () => {
    const settings = (ordinal: number, service_tier?: string) => ({ type: 'event_msg', ordinal, payload: {
      type: 'thread_settings_applied', thread_settings: { model: 'gpt-6.3-astra', service_tier },
    } })
    const event = (ordinal: number, service_tier?: string) => ({
      type: 'event_msg', ordinal, timestamp: Date.UTC(2027, 0, 1, 8) + ordinal - 7,
      payload: { type: 'token_count', rate_limits: { plan_type: 'business' }, info: {
        service_tier, total_token_usage: { input_tokens: ordinal, cached_input_tokens: 0, output_tokens: 0, total_tokens: ordinal },
      } },
    })
    const events = collectCodexEvents('/native', 's', [
      { type: 'session_meta', payload: { subagent_history_start_ordinal: 3 } },
      settings(1, 'priority'), event(2), event(3), settings(4, 'fast'), event(5, 'default'), event(6), event(7), settings(8), event(9),
    ], Date.UTC(2027, 0, 2)).events!
    expect(events.map(e => e.serviceTier)).toEqual([undefined, 'default', 'fast', 'fast', undefined])
    expect(events.map(e => e.fastAtStandardRate)).toEqual([undefined, undefined, true, undefined, undefined])
  })
  it('attributes Codex requests to their preceding turn model, including switches and missing contexts', () => {
    const event = (ordinal: number) => ({ type: 'event_msg', ordinal, timestamp: '2026-10-14T06:00:00Z', payload: {
      type: 'token_count', info: { total_token_usage: { input_tokens: ordinal * 10, cached_input_tokens: 0, output_tokens: 0, total_tokens: ordinal * 10 } },
    } })
    const observation = collectCodexEvents('/native', 's1', [
      event(1), { type: 'turn_context', payload: { model: 'model-a' } }, event(2),
      { type: 'turn_context', payload: { model: 'model-b' } }, event(3),
      { type: 'turn_context', payload: {} }, event(4),
    ], Date.parse('2026-10-14T07:00:00Z'))
    expect(observation.issue).toBeUndefined()
    expect(observation.events?.map(event => event.model)).toEqual([undefined, 'model-a', 'model-b', undefined])
    expect(observation.events?.map(event => event.totalTokens)).toEqual([10, 10, 10, 10])
  })
  it('prices a live Fast interval immediately without marking historical migration complete', async () => {
    const home = join(context.homeDir, '.codex')
    const directory = join(home, 'sessions')
    await mkdir(directory, { recursive: true })
    const sessionId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const path = join(directory, `rollout-${sessionId}.jsonl`)
    const ledger = createLedger(() => join(context.homeDir, 'usage.sqlite'))
    const at = Date.now() - 3000
    const tokens = (n: number) => ({ input_tokens: n, output_tokens: 0, cached_input_tokens: 0, total_tokens: n })
    const count = (n: number) => ({ type: 'event_msg', timestamp: new Date(at + n * 1000).toISOString(),
      payload: { type: 'token_count', info: { last_token_usage: tokens(10), total_token_usage: tokens(10 * n) } } })
    const collect = async () => {
      const snapshot = await getRuntimeTelemetrySnapshot({ preset: 'codex', cwd: 'C:/repo', sessionId },
        (engine, namespace, id) => ledger.sourceCheckpoint(engine, namespace, id))
      return snapshot!.usageObservation!
    }
    await writeFile(path, [
      { type: 'session_meta', payload: { id: sessionId, cwd: 'C:/repo' } },
      { type: 'event_msg', payload: { type: 'thread_settings_applied', thread_settings: { model: 'gpt-6.3-astra', service_tier: 'priority' } } },
      count(1),
    ].map(row => JSON.stringify(row)).join('\n') + '\n')
    ledger.record({ ...await collect(), collectedAt: at + 1500 })
    await appendFile(path, JSON.stringify(count(2)) + '\n')
    const next = await collect()
    expect(next.pricingEvidence).toHaveLength(1)
    ledger.record(next)
    expect(ledger.list({ start: at, end: Date.now() }).records).toMatchObject([
      { totalTokens: 10, pricingRequests: [{ serviceTier: 'fast', totalTokens: 10 }] },
    ])
    expect(ledger.sessionState('codex', home, sessionId)?.sourceSize).toBeUndefined()
  })
  it('counts Codex growth with unchanged mtime and rejects rewritten prefixes', async () => {
    const directory = join(context.homeDir, '.codex', 'sessions', '2026', '10', '13')
    await mkdir(directory, { recursive: true })
    const sessionId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const file = join(directory, `rollout-${sessionId}.jsonl`)
    const tokenCount = (input: number) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { total_tokens: input }, total_token_usage: { input_tokens: input, output_tokens: 0, cached_input_tokens: 0, total_tokens: input } } } })
    const turn = (model: string, at: number) => JSON.stringify({ type: 'turn_context', timestamp: new Date(at).toISOString(), payload: { model } })
    const original = [JSON.stringify({ type: 'session_meta', payload: { id: sessionId, cwd: 'C:/repo', marker: 'old' } }), turn('m1', Date.now() - 5000), tokenCount(50), ''].join('\n')
    await writeFile(file, original)
    // APFS also backdates birthtime if mtime predates creation. Freeze the
    // same mtime for BOTH observations while preserving the file's identity.
    const frozen = new Date(Date.now() + 2000)
    await utimes(file, frozen, frozen)
    const ledger = createLedger(() => join(context.homeDir, 'usage.sqlite'))
    const collect = async () => {
      const snapshot = await getRuntimeTelemetrySnapshot({ preset: 'codex', cwd: 'C:/repo', sessionId }, (engine, namespace, id) => ledger.sourceCheckpoint(engine, namespace, id))
      ledger.record(snapshot!.usageObservation!)
    }
    await collect()
    await appendFile(file, turn('m1', Date.now()) + '\n' + tokenCount(60) + '\n')
    await utimes(file, frozen, frozen)
    await collect()
    let page = ledger.list({ start: Date.now() - 60_000, end: Date.now() })
    expect(page.records.map(record => record.totalTokens)).toEqual([10])
    expect(page.records[0].model).toBe('m1')
    const changedAt = Date.now() - 1000
    await appendFile(file, turn('m2', changedAt - 1) + '\n' + turn('m1', changedAt) + '\n')
    const switched = await getRuntimeTelemetrySnapshot({ preset: 'codex', cwd: 'C:/repo', sessionId })
    expect(switched?.usageObservation?.modelChangedAt).toBe(changedAt)
    await writeFile(file, original.replace('"old"', '"new"') + tokenCount(70) + '\n')
    await collect()
    page = ledger.list({ start: Date.now() - 60_000, end: Date.now() })
    expect(page.hasIssues).toBe(true)
    expect(page.sessions[0].issue).toBe('counter-source-changed')
    expect(page.records.map(record => record.totalTokens)).toEqual([10])
  })
  it('reads long Claude sessions completely and deduplicates repeated content blocks', async () => {
    const directory = join(context.homeDir, '.claude', 'projects', 'C--repo')
    await mkdir(directory, { recursive: true })
    const file = join(directory, 's1.jsonl')
    const padding = JSON.stringify({ text: 'x'.repeat(20_000) }) + '\n'
    await writeFile(file, padding + JSON.stringify(claude('msg1', 100)) + '\n' + padding.repeat(15) + JSON.stringify(claude('msg2', 10)) + '\n')
    const request = { preset: 'claude' as const, cwd: 'C:/repo', sessionId: 's1' }
    const ledger = createLedger(() => join(context.homeDir, 'usage.sqlite'))
    const first = await getRuntimeTelemetrySnapshot(request)
    expect(first?.totalTokens).toBe(110)
    ledger.record(first!.usageObservation!)
    await appendFile(file, padding.repeat(15) + JSON.stringify(claude('msg3', 5)) + '\n' + JSON.stringify(claude('msg3', 5)) + '\n')
    const second = await getRuntimeTelemetrySnapshot(request)
    expect(second?.totalTokens).toBe(115)
    ledger.record(second!.usageObservation!)
    const page = ledger.list({ start: Date.now() - 60_000, end: Date.now() })
    expect(page.records.reduce((sum, record) => sum + record.totalTokens, 0)).toBe(115)
    expect(page.records).toHaveLength(3)
  })
  it('retries a half-written Claude line and never uses row UUIDs as response identities', async () => {
    const directory = join(context.homeDir, '.claude', 'projects', 'C--repo')
    await mkdir(directory, { recursive: true })
    const file = join(directory, 's1.jsonl')
    const line = JSON.stringify(claude('msg2', 10))
    await writeFile(file, JSON.stringify(claude('msg1', 5)) + '\n' + line.slice(0, 50))
    const request = { preset: 'claude' as const, cwd: 'C:/repo', sessionId: 's1' }
    expect((await getRuntimeTelemetrySnapshot(request))?.usageObservation?.events).toHaveLength(1)
    await appendFile(file, line.slice(50) + '\n')
    expect((await getRuntimeTelemetrySnapshot(request))?.usageObservation?.events).toHaveLength(2)
    const value = claude('unused', 100)
    const { id: _id, ...message } = value.message
    await appendFile(file, JSON.stringify({ ...value, uuid: 'row-only', message }) + '\n')
    expect((await getRuntimeTelemetrySnapshot(request))?.usageObservation?.issue).toBe('missing-event-identity')
  })
  it('uses all consumed Pi branches for the ledger while current context follows the leaf', async () => {
    const directory = join(context.homeDir, '.pi', 'agent', 'sessions', '---C--repo--')
    await mkdir(directory, { recursive: true })
    const sessionId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const file = join(directory, `${sessionId}.jsonl`)
    const assistant = (id: string, input: number) => ({ type: 'message', id, parentId: 'root', timestamp: now(), message: { role: 'assistant', model: 'm', usage: { input, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: input } } })
    await writeFile(file, [JSON.stringify({ type: 'session', id: sessionId, cwd: 'C:/repo', timestamp: now() }), JSON.stringify({ type: 'message', id: 'root', parentId: null, message: { role: 'user' } }), JSON.stringify(assistant('a1', 100))].join('\n'))
    const request = { preset: 'pi' as const, cwd: 'C:/repo', sessionId }
    const first = await getRuntimeTelemetrySnapshot(request)
    const ledger = createLedger(() => join(context.homeDir, 'usage.sqlite'))
    ledger.record(first!.usageObservation!)
    await appendFile(file, '\n' + JSON.stringify(assistant('a2', 20)))
    const second = await getRuntimeTelemetrySnapshot(request)
    expect(second?.contextTokens).toBe(20)
    expect(second?.confidence).toBe('estimated')
    ledger.record(second!.usageObservation!)
    expect(ledger.list({ start: Date.now() - 60_000, end: Date.now() }).records.reduce((sum, record) => sum + record.totalTokens, 0)).toBe(120)
  })
})
