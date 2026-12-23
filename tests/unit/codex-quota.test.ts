import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CodexQuotaSession, quotaLaunchRoute } from '../../src/main/terminal/codex-quota'
import { DesktopCodexConversation } from '../../src/main/terminal/codex-conversation'
import { readReportedQuota } from '../../src/main/terminal/codex-reported-quota'
import type { CodexRpc } from '../../src/main/terminal/codex-managed-transport'
import type { CodexQuota } from '../../src/shared/codex-quota'

const start = Date.UTC(2026, 10, 25)
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(start) })
afterEach(() => vi.useRealTimers())
const win = (usedPercent: number, windowDurationMins: number, reset?: number) => ({ usedPercent, windowDurationMins, resetsAt: reset })
const snapshot = () => ({ accountId: 'workspace', rateLimits: { limitId: 'codex', primary: win(28, 300), secondary: win(62, 10080) } })

function fixture(id = 'a') {
  const settings: CodexRpc = { config: { model_provider: 'openai' } }
  const identity: CodexRpc = { account: { type: 'chatgpt', email: 'fixture@example.invalid' }, userId: 'user',
    workspaceRouting: { chatgptAccountId: 'workspace', backendOrigin: 'https://chatgpt.com' } }
  const getQuota = vi.fn<() => Promise<CodexRpc>>(async () => snapshot())
  const status = { authMethod: 'chatgpt' }
  const rpc = vi.fn(async (method: string) => {
    if (method === 'config/read') return settings
    if (method === 'account/read') return identity
    if (method === 'getAuthStatus') return status
    if (method === 'account/rateLimits/read') return getQuota()
    throw new Error('Unsupported')
  })
  const emit = vi.fn<(quota: CodexQuota | null) => void>()
  const session = new CodexQuotaSession(id, rpc, emit)
  onTestFinished(() => session.invalidate())
  return { session, rpc, settings, identity, status, getQuota, emit, latest: () => emit.mock.lastCall?.[0] }
}

it.each(['apikey', 'signed out', 'external tokens', 'custom provider', 'custom endpoint', 'custom profile', 'custom backend'])(
  'hides %s and makes zero quota calls', async mode => {
    const f = fixture()
    if (mode === 'apikey') f.identity.account.type = 'apiKey'
    if (mode === 'signed out') f.identity.account = null
    if (mode === 'external tokens') f.status.authMethod = 'chatgptAuthTokens'
    if (mode === 'custom provider') f.settings.config.model_provider = 'janusx_managed'
    if (mode === 'custom endpoint') f.settings.config.openai_base_url = 'https://relay.example/v1'
    if (mode === 'custom profile') Object.assign(f.settings.config, { profile: 'relay', profiles: { relay: { model_provider: 'custom' } } })
    if (mode === 'custom backend') f.identity.workspaceRouting.backendOrigin = 'https://chatgpt.com.example'
    await f.session.read('/tmp', 'visible')
    expect(f.latest()).toBeNull()
    expect(f.getQuota).not.toHaveBeenCalled()
  })

it('shares account requests, tracks freshness per window and throttles manual refresh', async () => {
  const a = fixture(), b = fixture('b')
  await Promise.all([a.session.read('/', 'visible'), b.session.read('/', 'visible')])
  expect(a.getQuota.mock.calls.length + b.getQuota.mock.calls.length).toBe(1)
  expect(b.latest()?.secondary?.used).toBe(62)
  vi.setSystemTime(start + 59_999)
  await b.session.read('/', 'visible')
  expect(b.getQuota).not.toHaveBeenCalled()
  a.session.push({ limitId: 'special-model', primary: win(99, 300) })
  expect(b.latest()?.primary?.used).toBe(28)
  a.session.push({ primary: win(55, 300) })
  expect(b.latest()).toMatchObject({ primary: { updatedAt: start + 59_999 }, secondary: { updatedAt: start } })
  vi.setSystemTime(start + 60_000)
  await b.session.read('/', 'visible')
  expect(b.getQuota).toHaveBeenCalledTimes(1)
  vi.setSystemTime(start + 69_999)
  await a.session.read('/', 'manual')
  expect(a.getQuota).toHaveBeenCalledTimes(1)
  vi.setSystemTime(start + 70_000)
  await a.session.read('/', 'manual')
  expect(a.getQuota).toHaveBeenCalledTimes(2)
  vi.setSystemTime(start + 369_999)
  await b.session.read('/', 'details')
  expect(b.getQuota).toHaveBeenCalledTimes(1)
  vi.setSystemTime(start + 370_000)
  await b.session.read('/', 'details')
  expect(b.getQuota).toHaveBeenCalledTimes(2)
})

it('reuses verified bindings on rapid focus changes and rechecks on invalidation', async () => {
  const a = fixture(), b = fixture('b')
  for (let i = 0; i < 6; i++) {
    await a.session.read('/', 'visible')
    await b.session.read('/', 'visible')
  }
  for (const f of [a, b]) {
    expect(f.rpc.mock.calls.filter(([method]) => method === 'account/read')).toHaveLength(1)
    expect(f.rpc.mock.calls.filter(([method]) => method === 'config/read')).toHaveLength(1)
  }
  expect(a.getQuota).toHaveBeenCalledTimes(1)
  expect(b.getQuota).not.toHaveBeenCalled()

  b.session.invalidate()
  b.identity.workspaceRouting.chatgptAccountId = 'other'
  b.getQuota.mockResolvedValueOnce({ accountId: 'other', rateLimits: { primary: win(8, 300) } })
  await b.session.read('/', 'visible')
  a.session.push({ primary: win(77, 300) })
  expect(b.latest()?.primary?.used).toBe(8)
  expect(a.latest()?.primary?.used).toBe(77)
  vi.setSystemTime(start + 60_000)
  b.identity.account = null
  await b.session.read('/', 'visible')
  expect(b.latest()).toBeNull()
})

it('keeps terminals separate when only the email and workspace name match', async () => {
  const a = fixture(), b = fixture('b')
  for (const f of [a, b]) {
    delete f.identity.workspaceRouting
    delete f.identity.userId
    f.identity.account.workspaceName = 'Personal'
  }
  await Promise.all([a.session.read('/', 'visible'), b.session.read('/', 'visible')])
  expect(a.getQuota).toHaveBeenCalledTimes(1)
  expect(b.getQuota).toHaveBeenCalledTimes(1)
  await a.session.push({ primary: win(75, 300) })
  expect(b.latest()?.primary?.used).toBe(28)
})

it('shares native pushes from an unselected thread without starting a background quota read', async () => {
  const active = fixture(), background = fixture('inactive')
  await active.session.read('/', 'visible')
  const adapter = new DesktopCodexConversation('background', () => adapter.syncQuotaThread())
  onTestFinished(() => adapter.dispose())
  const wire = adapter as any
  wire.quotaCwd = '/tmp'
  wire.call = background.rpc
  wire.attach({ id: 'background-thread', modelProvider: 'openai', turns: [] })
  const notify = (used: number) => wire.receive({ method: 'account/rateLimits/updated', params: { rateLimits: { primary: win(used, 300) } } })
  notify(40)
  notify(43)
  await vi.waitFor(() => expect(active.latest()?.primary?.used).toBe(43))
  expect(active.latest()?.secondary?.used).toBe(62)
  await adapter.readQuota('visible')
  expect(background.rpc.mock.calls.filter(([method]) => method === 'account/read')).toHaveLength(1)
  expect(background.getQuota).not.toHaveBeenCalled()
  expect(active.getQuota).toHaveBeenCalledTimes(1)

  wire.receive({ method: 'account/updated', params: {} })
  background.identity.userId = 'another-user'
  notify(99)
  await adapter.readQuota('visible')
  expect(active.latest()?.primary?.used).toBe(43)
})

it('does not broadcast unchanged pushes to every tab, but still tracks their freshness', async () => {
  const a = fixture(), b = fixture('b')
  await a.session.read('/', 'visible')
  await b.session.read('/', 'visible')
  b.emit.mockClear()
  for (let i = 1; i <= 5; i++) {
    vi.setSystemTime(start + i * 10_000)
    await a.session.push(snapshot().rateLimits)
  }
  expect(b.emit).not.toHaveBeenCalled()
  vi.setSystemTime(start + 65_000)
  await b.session.read('/', 'visible')
  expect(b.getQuota).not.toHaveBeenCalled()
  await a.session.push({ primary: win(28, 300, start / 1000 + 300) })
  expect(b.latest()?.primary?.resetsAt).toBe(start + 300_000)
})

it('merges a slow first push only into windows that have not advanced during verification', async () => {
  const a = fixture(), b = fixture('b')
  await a.session.read('/', 'visible')
  const delayed = b.session.push({ primary: win(35, 300), secondary: win(65, 10080) }, '/')
  await a.session.push({ primary: win(42, 300) })
  await delayed
  expect(a.latest()).toMatchObject({ primary: { used: 42 }, secondary: { used: 65 } })
  b.session.invalidate()
  const cancelled = b.session.push({ secondary: win(99, 10080) }, '/')
  b.session.invalidate()
  await cancelled
  expect(a.latest()?.secondary?.used).toBe(65)
})

it('fills in the other window on first visibility after a lone background push', async () => {
  const a = fixture()
  await a.session.push({ primary: win(28, 300) }, '/')
  expect(a.getQuota).not.toHaveBeenCalled()
  await a.session.read('/', 'visible')
  expect(a.latest()?.secondary?.used).toBe(62)
})

it('confirms the reset once, retains old data on failure and respects Retry-After even for manual reads', async () => {
  const f = fixture()
  f.getQuota.mockResolvedValueOnce({ rateLimits: { primary: win(100, 300, start / 1000 + 4) } })
  await f.session.read('/', 'visible')
  expect(f.latest()?.blocked).toBe(false)
  vi.setSystemTime(start + 4000)
  f.getQuota.mockRejectedValueOnce(Object.assign(new Error('HTTP 429'), { data: { headers: { 'Retry-After': '120' } } }))
  await f.session.read('/', 'reset')
  expect(f.latest()).toMatchObject({ unavailable: true, primary: { used: 100 } })
  vi.setSystemTime(start + 100_000)
  await f.session.read('/', 'manual')
  expect(f.getQuota).toHaveBeenCalledTimes(2)
  vi.setSystemTime(start + 124_000)
  f.getQuota.mockResolvedValueOnce({ ordinaryUsageAllowed: false, rateLimits: { primary: win(100, 300, start / 1000 + 4) } })
  await f.session.read('/', 'manual')
  expect(f.latest()?.blocked).toBe(true)
  await f.session.read('/', 'visible')
  expect(f.getQuota).toHaveBeenCalledTimes(3)
})

it('rejects late replies after logout and snapshots from another workspace', async () => {
  const f = fixture()
  let complete!: (value: CodexRpc) => void
  f.getQuota.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
  const read = f.session.read('/', 'visible')
  await vi.waitFor(() => expect(complete).toBeTypeOf('function'))
  f.identity.account = null
  f.session.invalidate()
  complete(snapshot()); await read
  f.session.push({ primary: win(71, 300) })
  expect(f.latest()).toBeNull()
  f.identity.account = { type: 'chatgpt' }
  f.getQuota.mockResolvedValueOnce({ ...snapshot(), accountId: 'other' })
  await f.session.read('/', 'visible')
  expect(f.latest()).toBeNull()
})

it('does not let an older full read overwrite a newer push', async () => {
  const f = fixture()
  let complete!: (value: CodexRpc) => void
  f.getQuota.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
  const read = f.session.read('/', 'visible')
  await vi.waitFor(() => expect(complete).toBeTypeOf('function'))
  f.session.push({ primary: win(77, 300) })
  complete(snapshot()); await read
  expect(f.latest()).toMatchObject({ primary: { used: 77 }, secondary: { used: 62 } })
})

it('uses the waiting terminal when the owner of a shared request signs out', async () => {
  const a = fixture(), b = fixture('b')
  let finish!: (value: CodexRpc) => void
  a.getQuota.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const first = a.session.read('/', 'visible')
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  const second = b.session.read('/', 'manual')
  await vi.waitFor(() => expect(b.latest()).toBeTruthy())
  a.session.invalidate()
  finish(snapshot())
  await Promise.all([first, second])
  expect(a.latest()).toBeNull()
  expect(b.getQuota).toHaveBeenCalledTimes(1)
  expect(b.latest()?.primary?.used).toBe(28)
})

it('preserves explicit restrictions and credits across sparse updates until the backend confirms recovery', async () => {
  const f = fixture()
  await f.session.read('/', 'visible')
  expect(f.rpc).toHaveBeenCalledWith('getAuthStatus', { includeToken: false, refreshToken: false })
  f.session.push({ credits: { hasCredits: true } })
  f.session.push({ rateLimitReachedType: 'rate_limit_reached', primary: win(100, 300) })
  expect(f.latest()?.blocked).toBe(false)
  f.session.push({ credits: { hasCredits: false, unlimited: false } })
  expect(f.latest()?.blocked).toBe(true)
  vi.setSystemTime(start + 61_000)
  await f.session.read('/', 'visible')
  expect(f.latest()?.blocked).toBe(true)
  vi.setSystemTime(start + 122_000)
  f.getQuota.mockResolvedValueOnce({ ...snapshot(), ordinaryUsageAllowed: true })
  await f.session.read('/', 'visible')
  expect(f.latest()?.blocked).toBe(false)
})

it('uses the selected thread provider and drops its quota on a live provider change', async () => {
  expect(quotaLaunchRoute({ OPENAI_BASE_URL: 'http://127.0.0.1:9876/v1' })).toBe('local')
  const f = fixture()
  const adapter = new DesktopCodexConversation('desktop', () => adapter.syncQuotaThread())
  const wire = adapter as any
  adapter.onQuota = vi.fn()
  wire.quotaCwd = '/tmp'
  wire.call = f.rpc
  wire.attach({ id: 'main', modelProvider: 'openai', turns: [] })
  await adapter.readQuota('visible')
  expect(adapter.onQuota).toHaveBeenLastCalledWith(expect.objectContaining({ quota: expect.objectContaining({ primary: expect.objectContaining({ used: 28 }) }) }))
  wire.receive({ method: 'thread/settings/updated', params: { threadId: 'main', threadSettings: { modelProvider: 'janusx_managed' } } })
  await adapter.readQuota('visible')
  expect(adapter.onQuota).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'desktop', quota: null }))
  expect(f.getQuota).toHaveBeenCalledTimes(1)
  await adapter.dispose()
})

it.each(['config', 'environment', 'named provider'])('reads only the active rollout for a local proxy via %s', async mode => {
  const f = fixture()
  const directory = await mkdtemp(join(tmpdir(), 'janusx-quota-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'rollout-main.jsonl')
  const provider = mode === 'named provider' ? 'magpie' : 'openai'
  const base = 'http://127.0.0.1:3425/backend-api/codex'
  if (mode === 'config') f.settings.config.openai_base_url = base
  if (mode === 'named provider') f.settings.config = { model_provider: 'magpie', model_providers: { magpie: { base_url: 'http://[::1]:3425/v1' } } }
  const adapter = new DesktopCodexConversation('proxy', () => adapter.syncQuotaThread())
  onTestFinished(() => adapter.dispose())
  const wire = adapter as any
  const emit = adapter.onQuota = vi.fn()
  wire.quotaCwd = directory
  if (mode === 'environment') wire.quotaLaunch = quotaLaunchRoute({ OPENAI_BASE_URL: base })
  wire.call = async (method: string) => method === 'thread/read' ? { thread: { id: 'main', path } } : f.rpc(method)
  const sample = (used: number, limitId = 'codex') => JSON.stringify({ type: 'event_msg', timestamp: new Date().toISOString(), payload: {
    type: 'token_count', rate_limits: { limit_id: limitId, primary: { used_percent: used, window_minutes: 10080, resets_at: start / 1000 + 86400 },
      secondary: { used_percent: 100, window_minutes: 0, resets_at: 0 } },
  } }) + '\n'
  // The most recent sample can precede a long tool result and a partial final write.
  await writeFile(path, sample(23) + sample(98, 'other') + JSON.stringify({ type: 'response_item', output: 'x'.repeat(400_000) }) + '\n{"pending":')
  wire.attach({ id: 'main', modelProvider: provider, path, turns: [] })
  await adapter.readQuota('visible')
  const latest = () => emit.mock.lastCall?.[0].quota
  expect(latest()).toMatchObject({ source: 'session', primary: { used: 23, minutes: 10080, updatedAt: start }, secondary: null, blocked: false, unavailable: false })
  expect(await readReportedQuota(path, 'unrelated', 0)).toBeNull()
  wire.receive({ method: 'account/rateLimits/updated', params: { rateLimits: { primary: win(99, 300) } } })
  expect(latest()?.primary?.used).toBe(23)
  vi.setSystemTime(start + 1000)
  wire.receive({ method: 'account/updated', params: {} })
  await adapter.readQuota('visible')
  expect(latest()).toBeNull()
  await appendFile(path, 'true}\n' + sample(31))
  wire.receive({ method: 'thread/tokenUsage/updated', params: { threadId: 'main' } })
  await vi.advanceTimersByTimeAsync(500)
  expect(emit.mock.lastCall?.[0].recheck).toBe(true)
  await adapter.readQuota('visible')
  expect(latest()?.primary?.used).toBe(31)
  vi.setSystemTime(start + 86400_000)
  await adapter.readQuota('reset')
  expect(latest()).toBeNull()
  expect(f.rpc.mock.calls.map(([method]) => method)).not.toContain('account/read')
  expect(f.getQuota).not.toHaveBeenCalled()
})

async function paginatedQuota() {
  const f = fixture()
  f.settings.config.openai_base_url = 'http://127.0.0.1:3425/v1'
  const cwd = await mkdtemp(join(tmpdir(), 'janusx-quota-pages-'))
  onTestFinished(() => rm(cwd, { recursive: true, force: true }))
  const id = '11111111-1111-4111-8111-111111111111'
  const page = '22222222-2222-4222-8222-222222222222'
  const root = join(cwd, `rollout-date-${id}.jsonl`)
  const head = join(cwd, `rollout-date-${id}_${page}.jsonl`)
  const header = (owner: string) => JSON.stringify({ type: 'session_meta', payload: {
    id: owner, session_id: owner, history_mode: 'paginated', cwd,
  } }) + '\n'
  const sample = (used: number, time: number) => JSON.stringify({
    type: 'event_msg', timestamp: new Date(time).toISOString(), payload: { type: 'token_count',
      rate_limits: { limit_id: 'codex', primary: { used_percent: used, window_minutes: 10080 } } },
  }) + '\n'
  await writeFile(root, header(id) + sample(54, start))
  await writeFile(head, header(id) + sample(56, start + 1000))
  const adapter = new DesktopCodexConversation('proxy', () => adapter.syncQuotaThread())
  onTestFinished(() => adapter.dispose())
  const wire = adapter as any
  const emit = adapter.onQuota = vi.fn()
  const readThread = vi.fn<(params: CodexRpc) => Promise<CodexRpc>>(async () => ({ thread: { id, path: root } }))
  wire.quotaCwd = cwd
  wire.call = (method: string, params: CodexRpc) => method === 'thread/read' ? readThread(params) : f.rpc(method)
  wire.attach({ id, modelProvider: 'openai', path: root, turns: [] })
  const latest = () => emit.mock.lastCall?.[0].quota
  return { adapter, wire, emit, latest, readThread, id, page, root, head, header, sample, f }
}

it.each(['manual', 'visible'] as const)('follows a new page of the same live thread on %s refresh', async reason => {
  const { adapter, wire, emit, latest, readThread, id, head, f } = await paginatedQuota()
  await adapter.readQuota('visible')
  expect(latest()?.primary.used).toBe(54)
  readThread.mockResolvedValue({ thread: { id, path: head } })
  vi.setSystemTime(start + 1000)
  if (reason === 'visible') {
    wire.receive({ method: 'thread/tokenUsage/updated', params: { threadId: id } })
    await vi.advanceTimersByTimeAsync(500)
    expect(emit.mock.lastCall?.[0].recheck).toBe(true)
  }
  await adapter.readQuota(reason)
  expect(latest()).toMatchObject({ source: 'session', primary: { used: 56 }, updatedAt: start + 1000, unavailable: false })
  expect(readThread).toHaveBeenLastCalledWith({ threadId: id, includeTurns: false })
  expect(f.getQuota).not.toHaveBeenCalled()
})

it('checks the thread and native header of a reported page before reading its quota', async () => {
  const { id, page, head, header, sample } = await paginatedQuota()
  expect((await readReportedQuota(head, id, 0))?.primary?.used).toBe(56)
  expect(await readReportedQuota(head, page, 0)).toBeNull()
  expect(await readReportedQuota(head, id, start + 2000)).toBeNull()
  await writeFile(head, header(page) + sample(99, start))
  expect(await readReportedQuota(head, id, 0)).toBeNull()
})

it('keeps the latest verified page when reads finish out of order and a later lookup fails', async () => {
  const { adapter, latest, readThread, id, head, root } = await paginatedQuota()
  let finish!: () => void
  readThread.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ thread: { id, path: root } })
  }))
  const delayed = adapter.readQuota('visible')
  await vi.waitFor(() => expect(readThread).toHaveBeenCalled())
  readThread.mockResolvedValueOnce({ thread: { id, path: head } })
  await adapter.readQuota('manual')
  finish()
  await delayed
  expect(latest()?.primary.used).toBe(56)
  readThread.mockRejectedValueOnce(new Error('temporarily offline'))
  await adapter.readQuota('manual')
  expect(latest()).toMatchObject({ primary: { used: 56 }, unavailable: true })
  readThread.mockResolvedValueOnce({ thread: { id: 'other', path: root } })
  await adapter.readQuota('manual')
  expect(latest()).toBeNull()
})

it('discards a pending local report after a route change and never treats a remote relay as loopback', async () => {
  const f = fixture()
  const config = f.settings.config
  config.openai_base_url = 'https://localhost:3425'
  let finish!: (quota: CodexQuota) => void
  const report = vi.fn(() => new Promise<CodexQuota>(resolve => { finish = resolve }))
  const first = f.session.read('/', 'visible', 'openai', 'official', report)
  await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(1))
  f.session.invalidate()
  config.openai_base_url = 'https://localhost.example:3425'
  await f.session.read('/', 'visible', 'openai', 'official', report)
  finish({ source: 'session', primary: { used: 23, minutes: 10080, resetsAt: null, updatedAt: start },
    secondary: null, updatedAt: start, unavailable: false, blocked: false })
  await first
  expect(f.latest()).toBeNull()
  expect(report).toHaveBeenCalledTimes(1)
  expect(f.getQuota).not.toHaveBeenCalled()
})
