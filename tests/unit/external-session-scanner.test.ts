import { appendFile, mkdir, mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentSessionRegistry } from '../../src/main/sessions/session-registry'
import { scanExternalSessions } from '../../src/main/sessions/external-session-scanner'
import { prepareSessionRecovery } from '../../src/main/sessions/session-recovery'
import { readTranscriptDetail } from '../../src/main/sessions/transcript-reader'
import * as snapshots from '../../src/main/sessions/transcript-snapshot'

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/janusx-test-userdata' },
}))

const roots: string[] = []
const registries: AgentSessionRegistry[] = []
afterEach(async () => {
  for (const registry of registries.splice(0)) await registry.flush()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function tempDir(prefix: string): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), prefix))
  roots.push(path)
  return path
}

async function writeJsonl(path: string, lines: Array<Record<string, unknown> | string>): Promise<void> {
  const { dirname } = await import('node:path')
  await mkdir(dirname(path), { recursive: true })
  const raw = lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')
  await writeFile(path, `${raw}\n`, 'utf-8')
}

function claudeUser(text: string, sessionId: string, cwd: string, timestamp: string) {
  return { type: 'user', message: { role: 'user', content: text }, sessionId, cwd, timestamp }
}

function claudeAssistant(text: string, sessionId: string, cwd: string, timestamp: string) {
  return {
    type: 'assistant',
    message: { role: 'assistant', content: [{ type: 'text', text }] },
    sessionId,
    cwd,
    timestamp,
  }
}

describe('external session scanner', () => {
  it('repairs a title lost to Codex sampling only with native terminal and rollout evidence', async () => {
    const home = await tempDir('codex-sidebar-')
    const store = join(home, '.codex', 'sessions')
    const original = new AgentSessionRegistry(home)
    await original.load()
    const bindings: Record<string, unknown> = {}
    const ids = ['native', 'correlated', 'other-cwd', 'stale', 'switched', 'other-store', 'ambiguous-a', 'ambiguous-b']
    const rows = ids.map((terminalId, i) => {
      const sessionId = `11111111-1111-4111-8111-11111111111${i}`
      const row = original.createSession({ workspaceId: 'ws', engine: 'codex', terminalId, cwd: home,
        providerStorePath: terminalId === 'other-store' ? join(home, 'elsewhere') : store, providerSessionId: sessionId })
      original.noteProviderTitle(terminalId, sessionId, 'Original')
      original.recordTurnEnd(terminalId, 'done', undefined, 'Reply')
      original.noteProviderSession(terminalId, 'sample-' + terminalId)
      original.recordTurnEnd(terminalId, 'interrupted')
      bindings[terminalId] = { engine: 'codex', sessionId, source: terminalId === 'correlated' ? 'correlated' : 'native',
        updatedAt: terminalId === 'stale' ? 1 : Date.parse(row.createdAt) }
      return { row, sessionId, terminalId }
    })
    bindings['ambiguous-b'] = { engine: 'codex', sessionId: rows.at(-2)!.sessionId, source: 'native',
      updatedAt: Date.parse(rows.at(-1)!.row.createdAt) }
    await original.flush()
    await writeFile(join(home, 'janusx', 'terminal-context-ledger.json'), JSON.stringify({ version: 1, terminals: bindings }))
    for (const { sessionId, terminalId } of rows) {
      const cwd = terminalId === 'other-cwd' ? join(home, 'other') : home
      const rollout = join(store, `rollout-date-${sessionId}.jsonl`)
      await writeJsonl(rollout, [
        { type: 'session_meta', payload: { id: sessionId, cwd } },
        { type: 'event_msg', payload: { type: 'user_message', message: 'Real question ' + terminalId } },
        { type: 'event_msg', payload: { type: 'agent_message', message: 'Real reply' } },
      ])
      // Sampling interrupts after the real transcript has stopped changing.
      await utimes(rollout, 1, 1)
    }
    await writeJsonl(join(home, '.codex', 'session_index.jsonl'), rows.map(({ sessionId, terminalId }) =>
      ({ id: sessionId, thread_name: 'Title ' + terminalId })))
    const registry = new AgentSessionRegistry(home)
    registries.push(registry)
    await registry.load()
    expect(registry.recordForTerminal('native')?.title).toBeUndefined()
    const savedTurns = structuredClone(registry.recordForTerminal('native')?.turns)
    registry.noteProviderSession('switched', 'manually-selected')
    await scanExternalSessions(registry, { env: {}, home })
    const { row, sessionId } = rows[0]
    expect(registry.recordForTerminal('native')).toMatchObject({ id: row.id, providerSessionId: sessionId,
      title: 'Title native', firstPrompt: 'Real question native', turns: savedTurns,
      transcriptPath: join(store, `rollout-date-${sessionId}.jsonl`) })
    for (const id of ids.slice(1)) {
      expect(registry.providerSessionIdForTerminal(id)).toBe(id === 'switched' ? 'manually-selected' : 'sample-' + id)
    }
    await registry.flush()
    const reopened = new AgentSessionRegistry(home)
    await reopened.load()
    expect(reopened.listSessions().filter(s => s.providerSessionId === sessionId).map(s => s.id)).toEqual([row.id])
    expect(reopened.recordForTerminal('native')?.title).toBe('Title native')
    expect(reopened.listSessions().find(s => s.id === row.id)?.conversationPreview).toContain('Real reply')
  })

  it('repairs persisted Codex page conflicts and resumes the linked head with the original thread ID', async () => {
    const home = await tempDir('codex-pages-')
    const store = join(home, '.codex', 'sessions')
    const id = '11111111-1111-4111-8111-111111111111'
    const second = '22222222-2222-4222-8222-222222222222'
    const third = '33333333-3333-4333-8333-333333333333'
    const base = join(store, `rollout-date-${id}.jsonl`)
    const middle = join(store, `rollout-date-${id}_${second}.jsonl`)
    const head = join(store, `rollout-date-${id}_${third}.jsonl`)
    const message = (text: string) => ({ type: 'event_msg', payload: { type: 'user_message', message: text } })
    const page = (parent?: string, offset?: number) => ({ type: 'session_meta', payload: {
      id, session_id: id, cwd: home, history_mode: 'paginated',
      ...(parent ? { history_base: { thread_id: parent, end_byte_offset: offset } } : {}),
    } })
    await writeJsonl(base, [page(), message('first')])
    const baseBytes = (await stat(base)).size
    await appendFile(base, JSON.stringify(message('discarded after the cut')) + '\n')
    await writeJsonl(middle, [page(id, baseBytes), message('second')])
    const middleBytes = (await stat(middle)).size
    await writeJsonl(head, [page(second, middleBytes), message('third')])
    await utimes(base, new Date('2099-01-01'), new Date('2099-01-01'))

    const profile = await tempDir('codex-registry-')
    const before = new AgentSessionRegistry(profile)
    await before.load()
    const owner = before.createSession({ engine: 'codex', cwd: home, providerSessionId: id,
      terminalId: 'terminal', workspaceId: 'workspace', transcriptPath: head })
    before.recordTurnEnd('terminal', 'done', 'checkpoint', 'hook answer')
    before.noteCheckpoint('terminal', 'checkpoint')
    const oldPage = before.importExternalSession({ cwd: home, engine: 'codex', providerSessionId: id,
      transcriptPath: base, firstPrompt: 'first', turnCount: 1 })
    expect(owner.identityConflict).toBe(true)
    await before.flush()
    const registry = new AgentSessionRegistry(profile)
    registries.push(registry)
    await registry.load()
    const options = { env: {}, home }
    await scanExternalSessions(registry, options)
    expect(registry.listSessions()).toHaveLength(1)
    const healed = registry.getSession(owner.id)!
    expect(healed.identityConflict).toBeUndefined()
    expect(healed).toMatchObject({ id: owner.id, transcriptPath: head, transcriptTurnCount: 3,
      terminalIds: ['terminal'], turns: owner.turns, checkpointIds: owner.checkpointIds })
    expect(registry.getSession(oldPage.id)?.id).toBe(owner.id)
    expect(await readTranscriptDetail(head, 'codex', id, healed.codexHistoryPrefix)).toMatchObject({
      turns: [{ prompt: 'first' }, { prompt: 'second' }, { prompt: 'third' }], totalTurns: 3,
    })
    expect((await prepareSessionRecovery(healed, options)).transcriptPath).toBe(head)
    expect((await prepareSessionRecovery({ engine: 'codex', cwd: home, providerSessionId: id }, options)).transcriptPath).toBe(head)
    registry.noteProviderSession('terminal', id, base)
    const listener = vi.fn()
    registry.setChangeListener(listener)
    await scanExternalSessions(registry, options)
    expect(listener).not.toHaveBeenCalled()
    await registry.flush()
    const reloaded = new AgentSessionRegistry(profile)
    await reloaded.load()
    expect(reloaded.getSession(oldPage.id)).toMatchObject({ id: owner.id, transcriptPath: head })

    const late = registry.createSession({ engine: 'codex', cwd: home, transcriptPath: middle,
      terminalId: 'late-hook', workspaceId: 'workspace', continuedFrom: owner.id })
    await scanExternalSessions(registry, options)
    expect(registry.getSession(late.id)).toMatchObject({ providerSessionId: id, transcriptPath: head, continuedFrom: owner.id })
    expect(registry.listSessions()).toHaveLength(2)

    // A cached proof cannot authorize a file whose base was rewritten between scan and click.
    await writeJsonl(head, [page(second, 0), message('third')])
    await expect(prepareSessionRecovery(healed, options)).rejects.toThrow('identity')
    await writeJsonl(head, [page(second, middleBytes), message('third')])

    // A second child of the same base is ambiguous, even with matching headers and cwd.
    const fork = join(store, `rollout-date-${id}_44444444-4444-4444-8444-444444444444.jsonl`)
    await writeJsonl(fork, [page(id, baseBytes), message('other branch')])
    await scanExternalSessions(registry, options)
    expect(registry.listSessions().every(row => row.identityConflict)).toBe(true)
    await expect(prepareSessionRecovery({ engine: 'codex', cwd: home, providerSessionId: id }, options)).rejects.toThrow('unambiguous')
  })

  it.each(['different profile', 'different cwd', 'unknown parent', 'partial record'])(
    'keeps paginated-looking files separate for a %s', async error => {
      const home = await tempDir('codex-page-conflict-')
      const store = join(home, '.codex', 'sessions')
      const other = join(home, 'other', 'sessions')
      const id = '11111111-1111-4111-8111-111111111111'
      const pageId = '22222222-2222-4222-8222-222222222222'
      const base = join(store, `rollout-first-${id}.jsonl`)
      const head = join(error === 'different profile' ? other : store, `rollout-next-${id}_${pageId}.jsonl`)
      const meta = { id, cwd: home, history_mode: 'paginated' }
      const message = { type: 'event_msg', payload: { type: 'user_message', message: 'Question' } }
      await writeJsonl(base, [{ type: 'session_meta', payload: meta }, message])
      await writeJsonl(head, [{ type: 'session_meta', payload: {
        ...meta, cwd: error === 'different cwd' ? join(home, 'worktree') : home,
        history_base: { thread_id: error === 'unknown parent' ? pageId : id,
          end_byte_offset: error === 'partial record' ? 1 : (await stat(base)).size },
      } }, message])
      const registry = new AgentSessionRegistry(await tempDir('codex-registry-'))
      registries.push(registry)
      await scanExternalSessions(registry, { home, env: {}, additionalStores: { codex: [other] } })
      const records = registry.listSessions()
      expect(records).toHaveLength(2)
      expect(records.every(row => row.identityConflict)).toBe(true)
    })
  it('reuses unchanged parses without notifications and invalidates them on growth', async () => {
    const home = await tempDir('scan-cache-')
    const registry = new AgentSessionRegistry(await tempDir('scan-data-'))
    registries.push(registry)
    const path = join(home, '.claude', 'projects', 'proj', 'cache.jsonl')
    const question = claudeUser('question', 'cache', '/repo', '2026-09-22T10:00:00Z')
    await writeJsonl(path, [question])
    const read = vi.spyOn(snapshots, 'readTranscriptSnapshot')
    const listener = vi.fn()
    registry.setChangeListener(listener)
    await scanExternalSessions(registry, { env: {}, home })
    listener.mockClear()
    await scanExternalSessions(registry, { env: {}, home })
    expect(read).toHaveBeenCalledTimes(1)
    expect(listener).not.toHaveBeenCalled()
    await writeJsonl(path, [question, claudeAssistant('new answer', 'cache', '/repo', '2026-09-22T10:01:00Z')])
    await scanExternalSessions(registry, { env: {}, home })
    expect(read).toHaveBeenCalledTimes(2)
    expect(registry.getSession(registry.listSessions()[0].id)?.transcriptPreview?.[0].excerpt).toBe('new answer')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('imports Codex with oversized metadata and tool records without losing the conversation', async () => {
    const home = await tempDir('scan-codex-large-')
    const registry = new AgentSessionRegistry(await tempDir('scan-data-'))
    registries.push(registry)
    await writeJsonl(join(home, '.codex', 'sessions', 'rollout-large.jsonl'), [
      { type: 'session_meta', payload: { id: 'large', cwd: 'C:/repo', instructions: '规'.repeat(24000) } },
      { type: 'response_item', payload: { role: 'user', content: [{ type: 'input_text', text: 'real question' }] } },
      { type: 'response_item', payload: { role: 'assistant', content: [{ type: 'output_text', text: 'real answer' }] } },
      { type: 'response_item', payload: { type: 'custom_tool_call_output', output: 'x'.repeat(3 * 1024 * 1024) } },
    ])
    expect(await scanExternalSessions(registry, { env: {}, home })).toMatchObject({ imported: 1, skipped: 0 })
    expect(registry.listSessions()[0]).toMatchObject({ firstPrompt: 'real question', turnCount: 1, cwd: 'C:/repo' })
  })

  it('imports claude and codex transcripts as external sessions', async () => {
    const home = await tempDir('scan-home-')
    const data = await tempDir('scan-data-')
    const registry = new AgentSessionRegistry(data)
    registries.push(registry)

    await writeJsonl(join(home, '.claude', 'projects', 'proj', 'sess-claude-1.jsonl'), [
      claudeUser('fix the login retry', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:00:00.000Z'),
      claudeAssistant('login retry fixed', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:01:00.000Z'),
      { type: 'ai-title', aiTitle: 'Repair login retries', sessionId: 'sess-claude-1' },
      { type: 'custom-title', customTitle: 'Authentication reliability', sessionId: 'sess-claude-1' },
      { type: 'ai-title', aiTitle: 'Later automatic title', sessionId: 'sess-claude-1' },
    ])
    await writeJsonl(join(home, '.codex', 'sessions', 'rollout-20260922-thread-abc123.jsonl'), [
      { type: 'session_meta', payload: { id: 'thread-abc123', cwd: 'C:/repo/proj' } },
      // AGENTS.md environment context arrives as an unmarked user record; it
      // must never become the first prompt.
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions\n\n<INSTRUCTIONS>\nnoise\n</INSTRUCTIONS>' }] } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions for C:\\repo\\proj\n\n<INSTRUCTIONS>\nnoise\n</INSTRUCTIONS>' }] }, metadata: {} },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'add ship merge' }] }, metadata: { user_input_order: 0, retained_source: { revision: 'retained_1' } } },
      { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ship merge added' }] }, metadata: { user_input_order: 0 } },
    ])
    const indexPath = join(home, '.codex', 'session_index.jsonl')
    await writeJsonl(indexPath, [
      '{broken',
      { id: 'other-thread', thread_name: 'Unrelated conversation' },
      { id: 'thread-abc123', thread_name: 'Ship merge workflow' },
    ])
    // Missing cwd stays invisible; corrupt lines never fail the scan.
    await writeJsonl(join(home, '.claude', 'projects', 'proj', 'no-cwd.jsonl'), [
      '{not-json',
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'nowhere' }, sessionId: 'no-cwd' }),
    ])

    const summary = await scanExternalSessions(registry, { env: {}, home })
    expect(summary.scanned).toBe(3)
    expect(summary.imported).toBe(2)
    expect(summary.skipped).toBe(1)

    const sessions = registry.listSessions()
    expect(sessions).toHaveLength(2)
    for (const session of sessions) {
      expect(session.external).toBe(true)
      expect(session.archived).toBe(false)
      expect(session.transcriptPath).toBeTruthy()
      expect(session.providerSessionId).toBeTruthy()
    }
    const claude = sessions.find((session) => session.engine === 'claude')
    expect(claude).toMatchObject({ cwd: 'C:/repo/proj', firstPrompt: 'fix the login retry', turnCount: 1 })
    expect(claude?.title).toBe('Authentication reliability')
    const claudeDetail = registry.getSession(claude!.id)
    // Seed turns keep the question and the tail answer apart.
    expect(claudeDetail?.turns).toHaveLength(2)
    expect(claudeDetail?.turns[0]).toMatchObject({ prompt: 'fix the login retry' })
    expect(claudeDetail?.turns[1]).toMatchObject({ excerpt: 'login retry fixed' })

    const codex = sessions.find((session) => session.engine === 'codex')
    expect(codex).toMatchObject({ firstPrompt: 'add ship merge', turnCount: 1 })
    expect(codex?.title).toBe('Ship merge workflow')
    expect(codex?.conversationPreview).toContain('ship merge added')
    const codexDetail = registry.getSession(codex!.id)
    expect(codexDetail?.turns[0]).toMatchObject({ prompt: 'add ship merge' })
    expect(codexDetail?.turns[1]).toMatchObject({ excerpt: 'ship merge added' })

    // Parent workspace scope still surfaces child-path imports.
    expect(registry.listSessions({ cwd: 'C:/repo' })).toHaveLength(2)
    // Index-only changes must bypass the unchanged-rollout cache.
    await writeJsonl(indexPath, [{ id: 'thread-abc123', thread_name: 'Renamed merge discussion' }])
    await scanExternalSessions(registry, { env: {}, home })
    expect(registry.listSessions().find(row => row.engine === 'codex')?.title).toBe('Renamed merge discussion')
  })

  it('keeps Codex titles scoped to each profile when both retain the same thread id', async () => {
    const home = await tempDir('scan-home-')
    const registry = new AgentSessionRegistry(await tempDir('scan-data-'))
    registries.push(registry)
    for (const profile of ['.codex', 'second']) {
      await writeJsonl(join(home, profile, 'session_index.jsonl'), [{ id: 'shared', thread_name: profile }])
      await writeJsonl(join(home, profile, 'sessions', 'shared.jsonl'), [
        { type: 'session_meta', payload: { id: 'shared', cwd: '/repo' } },
        { type: 'event_msg', payload: { type: 'user_message', message: 'Question' } },
      ])
    }
    await scanExternalSessions(registry, { env: {}, home, additionalStores: { codex: [join(home, 'second', 'sessions')] } })
    const rows = registry.listSessions()
    expect(rows).toHaveLength(2)
    for (const profile of ['.codex', 'second']) {
      expect(rows.find(row => row.transcriptPath === join(home, profile, 'sessions', 'shared.jsonl'))?.title).toBe(profile)
    }
    expect(rows.every(row => row.identityConflict)).toBe(true)
  })

  it('never duplicates repeat scans and refreshes excerpts on growth', async () => {
    const home = await tempDir('scan-home-')
    const data = await tempDir('scan-data-')
    const registry = new AgentSessionRegistry(data)
    registries.push(registry)
    const path = join(home, '.claude', 'projects', 'proj', 'sess-claude-1.jsonl')
    await writeJsonl(path, [
      claudeUser('fix the login retry', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:00:00.000Z'),
      claudeAssistant('login retry fixed', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:01:00.000Z'),
    ])

    const first = await scanExternalSessions(registry, { env: {}, home })
    expect(first.imported).toBe(1)
    const second = await scanExternalSessions(registry, { env: {}, home })
    expect(second.imported).toBe(0)
    expect(second.updated).toBe(1)
    expect(registry.listSessions()).toHaveLength(1)

    await writeJsonl(path, [
      claudeUser('fix the login retry', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:00:00.000Z'),
      claudeAssistant('login retry fixed', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:01:00.000Z'),
      claudeUser('also cover edge cases', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:02:00.000Z'),
      claudeAssistant('edge cases covered', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:03:00.000Z'),
    ])
    const third = await scanExternalSessions(registry, { env: {}, home })
    expect(registry.listSessions()).toHaveLength(1)
    expect(third.updated).toBe(1)
    const [session] = registry.listSessions()
    expect(session.turnCount).toBe(2)
    expect(session.firstPrompt).toBe('fix the login retry')
    const seeds = registry.getSession(session.id)?.turns ?? []
    expect(seeds.find((turn) => turn.excerpt)?.excerpt).toBe('edge cases covered')
  })

  it('leaves hook-owned sessions in place and backfills their transcript path', async () => {
    const home = await tempDir('scan-home-')
    const data = await tempDir('scan-data-')
    const registry = new AgentSessionRegistry(data)
    registries.push(registry)
    const owned = registry.createSession({
      terminalId: 'term-1',
      workspaceId: 'ws-1',
      engine: 'claude',
      cwd: 'C:/repo/proj',
    })
    registry.notePrompt('term-1', 'live question')
    registry.noteProviderSession('term-1', 'sess-claude-1')
    registry.recordTurnEnd('term-1', 'done', undefined, 'live answer')

    await writeJsonl(join(home, '.claude', 'projects', 'proj', 'sess-claude-1.jsonl'), [
      claudeUser('fix the login retry', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:00:00.000Z'),
      claudeAssistant('login retry fixed', 'sess-claude-1', 'C:/repo/proj', '2026-09-22T10:01:00.000Z'),
    ])
    await scanExternalSessions(registry, { env: {}, home })

    expect(registry.listSessions()).toHaveLength(1)
    const detail = registry.getSession(owned.id)
    expect(detail?.external).toBeUndefined()
    expect(detail?.transcriptPath).toContain('sess-claude-1.jsonl')
    expect(detail?.turns[0]).toMatchObject({ prompt: 'live question', excerpt: 'live answer' })
  })

  it('streams large transcripts without splitting a real turn across byte windows', async () => {
    const home = await tempDir('scan-home-')
    const data = await tempDir('scan-data-')
    const registry = new AgentSessionRegistry(data)
    registries.push(registry)
    const filler = { type: 'summary', message: { role: 'assistant', content: 'x'.repeat(4000) } }
    const lines: Array<Record<string, unknown>> = [
      claudeUser('head question', 'sess-big', 'C:/repo/proj', '2026-09-22T10:00:00.000Z'),
      ...Array.from({ length: 200 }, () => filler),
      claudeAssistant('tail answer', 'sess-big', 'C:/repo/proj', '2026-09-22T11:00:00.000Z'),
    ]
    await writeJsonl(join(home, '.claude', 'projects', 'proj', 'sess-big.jsonl'), lines)
    const summary = await scanExternalSessions(registry, { env: {}, home })
    expect(summary.imported).toBe(1)
    const [session] = registry.listSessions()
    expect(session.firstPrompt).toBe('head question')
    expect(session.turnCount).toBe(1)
    const seeds = registry.getSession(session.id)?.turns ?? []
    expect(seeds.find((turn) => turn.prompt)?.prompt).toBe('head question')
    expect(seeds.find((turn) => turn.excerpt)?.excerpt).toBe('tail answer')
  })

  it('skips engines without a readable store and empty homes without errors', async () => {
    const home = await tempDir('scan-home-')
    const data = await tempDir('scan-data-')
    const registry = new AgentSessionRegistry(data)
    registries.push(registry)
    const summary = await scanExternalSessions(registry, { env: {}, home })
    expect(summary).toMatchObject({ scanned: 0, imported: 0, updated: 0, skipped: 0 })
    expect(summary.issues.every(issue => issue.reason === 'missing')).toBe(true)
    expect(registry.listSessions()).toEqual([])
  })

  it('imports opencode sqlite sessions with cwd, prompts, and counts', async () => {
    const home = await tempDir('scan-home-')
    const data = await tempDir('scan-data-')
    const registry = new AgentSessionRegistry(data)
    registries.push(registry)
    const dbPath = join(home, '.local', 'share', 'opencode', 'opencode.db')
    await mkdir(join(home, '.local', 'share', 'opencode'), { recursive: true })
    const database = new DatabaseSync(dbPath)
    database.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
      INSERT INTO session VALUES ('ses-1', 'C:/repo/proj', 't', 1000, 2000);
      INSERT INTO message VALUES ('m-1', 'ses-1', 1100, '{"role":"user"}');
      INSERT INTO part VALUES ('p-1', 'm-1', 'ses-1', 1100, '{"type":"text","text":"opencode question"}');
      INSERT INTO message VALUES ('m-2', 'ses-1', 1200, '{"role":"assistant"}');
      INSERT INTO part VALUES ('p-2', 'm-2', 'ses-1', 1200, '{"type":"text","text":"opencode answer"}');
    `)
    database.close()

    const summary = await scanExternalSessions(registry, { env: {}, home })
    expect(summary.scanned).toBe(1)
    expect(summary.imported).toBe(1)
    const [session] = registry.listSessions()
    expect(session).toMatchObject({
      engine: 'opencode',
      cwd: 'C:/repo/proj',
      firstPrompt: 'opencode question',
      title: 't',
      turnCount: 1,
      external: true,
    })
    expect(session.transcriptPath).toBe(dbPath)
    expect(session.providerSessionId).toBe('ses-1')
    const seeds = registry.getSession(session.id)?.turns ?? []
    expect(seeds[0]).toMatchObject({ prompt: 'opencode question' })
    expect(seeds[1]).toMatchObject({ excerpt: 'opencode answer' })
    // Repeat scans converge without duplicating.
    const second = await scanExternalSessions(registry, { env: {}, home })
    expect(second.imported).toBe(0)
    expect(registry.listSessions()).toHaveLength(1)
  })

  it('imports pi session files with slug fallback and file-based resume', async () => {
    const home = await tempDir('scan-home-')
    const data = await tempDir('scan-data-')
    const registry = new AgentSessionRegistry(data)
    registries.push(registry)
    await writeJsonl(
      join(home, '.pi', 'agent', 'sessions', '--C--repo-proj--', '2026-09-22T10-00-00-000Z_pi-1.jsonl'),
      [
        { type: 'session', version: 3, id: 'pi-1', timestamp: '2026-09-22T10:00:00.000Z', cwd: 'C:/repo/proj' },
        { type: 'session_info', id: 'name-1', name: 'Pi conversation overview' },
        { type: 'message', id: 'm-1', timestamp: '2026-09-22T10:01:00.000Z', message: { role: 'user', content: [{ type: 'text', text: 'pi question' }] } },
        { type: 'message', id: 'm-2', timestamp: '2026-09-22T10:02:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'pi answer' }] } },
      ],
    )
    // No session record: the slug directory still attributes the cwd.
    await writeJsonl(
      join(home, '.pi', 'agent', 'sessions', '--C--repo-other--', '2026-09-22T11-00-00-000Z_pi-2.jsonl'),
      [
        { type: 'message', id: 'm-1', timestamp: '2026-09-22T11:01:00.000Z', message: { role: 'user', content: [{ type: 'text', text: 'slug question' }] } },
      ],
    )

    const summary = await scanExternalSessions(registry, { env: {}, home })
    expect(summary.scanned).toBe(2)
    expect(summary.imported).toBe(2)
    const sessions = registry.listSessions()
    expect(sessions).toHaveLength(2)
    const first = sessions.find((session) => session.providerSessionId === 'pi-1')
    expect(first).toMatchObject({ engine: 'pi', cwd: 'C:/repo/proj', firstPrompt: 'pi question', turnCount: 1, external: true })
    expect(first?.transcriptPath).toContain('pi-1.jsonl')
    expect(first?.title).toBe('Pi conversation overview')
    const piSeeds = registry.getSession(first!.id)?.turns ?? []
    expect(piSeeds[0]).toMatchObject({ prompt: 'pi question' })
    expect(piSeeds[1]).toMatchObject({ excerpt: 'pi answer' })
    const slug = sessions.find((session) => (session.transcriptPath ?? '').includes('pi-2.jsonl'))
    expect(slug?.providerSessionId).toBeTruthy()
    expect(slug?.cwd).toBe('C:/repo/other')
  })
})
