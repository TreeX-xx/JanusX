import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished, vi } from 'vitest'
import { AgentSessionRegistry } from '../../src/main/sessions/session-registry'
import { LiveSessionTitles } from '../../src/main/sessions/live-session-titles'
import * as codexIndex from '../../src/main/sessions/codex-thread-titles'
import * as transcript from '../../src/main/sessions/transcript-snapshot'

vi.mock('electron', () => ({ app: {} }))

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'live-titles-'))
  const registry = new AgentSessionRegistry(root)
  await registry.load()
  const reader = new LiveSessionTitles(registry)
  const refresh = (...ids: string[]) => reader.refresh(ids, { disabledAutomatic: [], locations: [] })
  onTestFinished(async () => {
    vi.restoreAllMocks()
    await registry.flush()
    await rm(root, { recursive: true, force: true })
  })
  return { root, registry, reader, refresh }
}

it('publishes a live Codex title and index-only rename, without navigating, changing the visit timestamp or touching a rollout', async () => {
  const { root, registry, reader, refresh } = await fixture()
  const store = join(root, 'alternate-home', 'sessions')
  await mkdir(store, { recursive: true })
  const path = codexIndex.codexTitleIndexPath(store)
  const query = { workspaceIds: ['ws'], terminalIds: ['a', 'b'], historicalTerminalIds: [], hiddenSessionIds: [], sessionIds: [] }
  const create = (id: string) => registry.createSession({ terminalId: id, workspaceId: 'ws', engine: 'codex', cwd: root, providerStorePath: store })
  const a = create('a'), b = create('b')
  registry.noteProviderSession('a', 'first')
  registry.noteProviderSession('b', 'second')
  const listener = vi.fn()
  registry.setChangeListener(listener)
  await refresh('a', 'b')
  expect(listener).not.toHaveBeenCalled()
  const indexReads = vi.spyOn(codexIndex, 'readCodexThreadTitles')
  await writeFile(path, '{"id":"first","thread_name":"First title"}\n{"id":"second","thread_name":"Independent"}\n')
  await reader.refresh(['a', 'b'], { disabledAutomatic: [], locations: [{ engine: 'codex', path: store, enabled: false }] })
  expect(indexReads).not.toHaveBeenCalled()
  const originalTimestamp = a.updatedAt
  registry.beginBatch() // boot history discovery in progress
  await refresh('a', 'b')
  expect(registry.recentSessions(query).sessions.map(row => row.title)).toEqual(['First title', 'Independent'])
  expect(listener.mock.calls).toEqual([[a.id], [b.id]])
  await refresh('a', 'b')
  expect(indexReads).toHaveBeenCalledTimes(1)
  expect(listener).toHaveBeenCalledTimes(2)
  await appendFile(path, '{"id":"first","thread_name":"Renamed while idle"}\n')
  await refresh('a', 'b')
  expect(listener.mock.calls.at(-1)).toEqual([a.id])
  expect(a).toMatchObject({ title: 'Renamed while idle', status: 'active', updatedAt: originalTimestamp, turns: [] })
  expect(b.title).toBe('Independent')
  registry.endBatch()
  await registry.flush()
  const reopened = new AgentSessionRegistry(root)
  await reopened.load()
  expect(reopened.recentSessions(query).sessions[0].title).toBe('Renamed while idle')
})

it('rotates through expanded branches four at a time without rereading unchanged transcripts', async () => {
  const { root, registry, refresh } = await fixture()
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  for (const id of ids) {
    const path = join(root, id + '.jsonl')
    registry.createSession({ terminalId: id, workspaceId: 'ws', engine: 'claude', cwd: root,
      providerSessionId: id, providerStorePath: root, transcriptPath: path })
    await writeFile(path, JSON.stringify({ type: 'custom-title', customTitle: id }) + '\n')
  }
  const read = vi.spyOn(transcript, 'readTranscriptLines')
  await refresh('unknown', 'a', ...ids)
  expect(read).toHaveBeenCalledTimes(4)
  await refresh(...ids)
  expect(ids.map(id => registry.recordForTerminal(id)?.title)).toEqual(ids)
  expect(read).toHaveBeenCalledTimes(6)
})

it('discards a pending title after a terminal switches native threads', async () => {
  const { root, registry, refresh } = await fixture()
  const store = join(root, 'sessions')
  await writeFile(codexIndex.codexTitleIndexPath(store), '{}\n')
  const row = registry.createSession({ terminalId: 'live', workspaceId: 'ws', engine: 'codex', cwd: root,
    providerStorePath: store, providerSessionId: 'old', transcriptPath: join(store, 'old.jsonl') })
  registry.noteProviderTitle('live', 'old', 'Before switch')
  const read = vi.spyOn(codexIndex, 'readCodexThreadTitles').mockImplementationOnce(async () => {
    registry.noteProviderSession('live', 'new')
    return new Map([['old', 'Late rename'], ['new', 'New thread']])
  })
  await refresh('live')
  expect(read).toHaveBeenCalledOnce()
  expect(row.title).toBeUndefined()
  expect(row.transcriptPath).toBeUndefined()
  await refresh('live')
  expect(row.title).toBe('New thread')
})

it.each(['claude', 'pi'] as const)('reads appended %s title metadata, including a split UTF-8 record and file replacement', async engine => {
  const { root, registry, refresh } = await fixture()
  const path = join(root, engine + '.jsonl')
  const title = (text: string) => JSON.stringify(engine === 'pi' ? { type: 'session_info', name: text } : { type: 'custom-title', customTitle: text })
  const row = registry.createSession({ terminalId: 'term', workspaceId: 'ws', cwd: root, engine,
    providerSessionId: 'thread', providerStorePath: root, transcriptPath: path })
  const prefix = '{}\n' + JSON.stringify({ type: 'user', message: { content: 'custom-title' } }) + '\n'
  const bytes = Buffer.from(title('显示标题'))
  const split = bytes.indexOf(Buffer.from('显')) + 1
  await writeFile(path, Buffer.concat([Buffer.from(prefix), bytes.subarray(0, split)]))
  const read = vi.spyOn(transcript, 'readTranscriptLines')
  await refresh('term')
  expect(row.title).toBeUndefined()
  await appendFile(path, Buffer.concat([bytes.subarray(split), Buffer.from('\n{"type":"ai-title","aiTitle":"Less specific"}\n')]))
  await refresh('term')
  expect(read.mock.calls[1][1]).toBe(Buffer.byteLength(prefix))
  expect(row.title).toBe('显示标题')
  await writeFile(path + '.new', title('Renamed'))
  await rename(path + '.new', path)
  await refresh('term')
  expect(row.title).toBe('Renamed')
})

it.each([
  ['opencode', 'opencode.db', 'session', 'id'],
  ['agy', 'conversation_summaries.db', 'conversation_summaries', 'conversation_id'],
] as const)('refreshes only the bound %s database title while its writer is open', async (engine, name, table, key) => {
  const { root, registry, refresh } = await fixture()
  const path = join(root, name)
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA journal_mode=WAL')
    db.exec('CREATE TABLE ' + table + ' (' + key + ' TEXT PRIMARY KEY, title TEXT)')
    db.prepare('INSERT INTO ' + table + ' VALUES (?, ?)').run('thread', 'Native title')
    const row = registry.createSession({ terminalId: 'term', workspaceId: 'ws', cwd: root, engine,
      providerSessionId: 'thread', providerStorePath: engine === 'agy' ? root : path })
    await refresh('term')
    expect(row.title).toBe('Native title')
    db.prepare('UPDATE ' + table + ' SET title = ? WHERE ' + key + ' = ?').run('Updated', 'thread')
    await refresh('term')
    expect(row.title).toBe('Updated')
  } finally { db.close() }
})
