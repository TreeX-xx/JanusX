import { mkdtemp, mkdir, writeFile, rm, appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it } from 'vitest'
import { listAgySessions, agyTranscript } from '../../src/main/sessions/agy-sessions'
import { readAgyHistory } from '../../src/main/terminal/agy-history'
import { readTranscriptDetail } from '../../src/main/sessions/transcript-reader'
import { prepareSessionRecovery } from '../../src/main/sessions/session-recovery'
import { scanExternalSessions } from '../../src/main/sessions/external-session-scanner'
import { scanNativeSessionCorpus } from '../../src/main/runtime-telemetry/corpus-scan'
import { UsageLedger } from '../../src/main/runtime-telemetry/usage-ledger'
import { AgyParser } from '../../src/main/janus-runner/parsers/agy-parser'

const id = 'abcdef01-1234-4567-8000-0123456789ab'
const fork = 'abcdef02-1234-4567-8000-0123456789ab'
const files: string[] = []
afterEach(async () => { for (const path of files.splice(0)) await rm(path, { recursive: true, force: true }) })
it('imports one transcript, preserves native identity, and accounts two cached turns exactly once', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agy-test-')); files.push(home)
  const root = join(home, '.gemini', 'antigravity-cli'), path = agyTranscript(root, id), directory = dirname(path)
  await mkdir(directory, { recursive: true })
  const db = new DatabaseSync(join(root, 'conversation_summaries.db'))
  db.exec('CREATE TABLE conversation_summaries (conversation_id, title, workspace_uris, parent_conversation_id, last_modified_time)')
  const uris = JSON.stringify([pathToFileURL(join(home, 'janusx/conversations/agy-launch-hooks-v1')).href, pathToFileURL(home).href])
  for (const [session, parent] of [[id, ''], [fork, id]]) db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?)').run(session, 'Two turns', uris, parent, '2025-04-02 00:00:00+00:00')
  db.close()
  expect(listAgySessions(root)[0].cwd).toBe(home)
  const turns = Array.from({ length: 2 }, (_, n) => [
    { type: 'USER_INPUT', status: 'DONE', source: 'USER_EXPLICIT', step_index: n * 2, content: '<USER_REQUEST>\n问题 ' + n + '\n</USER_REQUEST>\n<ADDITIONAL_METADATA>private metadata' },
    { type: 'PLANNER_RESPONSE', status: 'DONE', step_index: n * 2 + 1, input_tokens: 60, cache_read_tokens: 40, output_tokens: 12, model: 'fixture', content: '回答 ' + n, created_at: '2025-04-0' + (n + 1) + 'T12:00:00Z' },
  ]).flat().map(row => JSON.stringify(row)).join('\n') + '\n'
  await writeFile(path, turns); await writeFile(join(directory, 'transcript_full.jsonl'), turns)
  await mkdir(dirname(agyTranscript(root, fork)), { recursive: true }); await writeFile(agyTranscript(root, fork), turns)
  const sources = [{ engine: 'agy' as const, path: root, namespace: root, automatic: true, enabled: true }]
  const imported: any[] = []
  await scanExternalSessions({ listSessions: () => [], beginBatch() {}, endBatch() {}, importExternalSession(input) { imported.push(input) } }, { sources })
  expect(imported.find(row => row.providerSessionId === id)).toMatchObject({ cwd: home, turnCount: 2, firstPrompt: '问题 0', lastExcerpt: '回答 1' })
  expect((await readTranscriptDetail(path, 'agy', id))?.turns).toHaveLength(2)
  expect(await readAgyHistory(path, { type: 'text', threadId: id, itemId: 'step:3', turnId: 'step:2', offset: 0 })).toMatchObject({ text: '回答 1' })
  const visible = [{ id: 'user:live', turnId: 'live', type: 'userMessage' as const, text: '问题 1' },
    { id: 'agentMessage:live', turnId: 'live', type: 'agentMessage' as const, text: '回答 ', truncated: true }]
  expect(await readAgyHistory(path, { type: 'text', threadId: id, itemId: 'agentMessage:live', turnId: 'live', offset: 0 }, visible))
    .toMatchObject({ itemId: 'agentMessage:live', text: '回答 1' })
  const ledger = new UsageLedger(() => join(home, 'ledger.db'))
  try {
    const end = Date.parse('2025-04-03T00:00:00Z')
    const scan = () => scanNativeSessionCorpus({ ledger, sources, now: end })
    await scan(); await scan()
    const query = () => ledger.list({ engine: 'agy', start: Date.parse('2025-04-01T00:00:00Z'), end })
    expect(query().records.map(row => row.totalTokens)).toEqual([112, 112])
    expect(query().sessions.some(row => row.issue)).toBe(false)
    await appendFile(agyTranscript(root, fork), JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', step_index: 4,
      created_at: '2025-04-02T12:01:00Z', input_tokens: 1, output_tokens: 2, content: 'branch only' }) + '\n')
    await scan(); await scan()
    expect(query().records.reduce((sum, row) => sum + row.totalTokens, 0)).toBe(227)
    await appendFile(path, '{"unfinished":')
    await scan()
    expect(query().records.reduce((sum, row) => sum + row.totalTokens, 0)).toBe(227)
    expect(query().hasIssues).toBe(true)
    await mkdir(join(root, 'conversations'))
    const native = new DatabaseSync(join(root, 'conversations', id + '.db'))
    native.exec('CREATE TABLE trajectory_meta (cascade_id)'); native.prepare('INSERT INTO trajectory_meta VALUES (?)').run(id); native.close()
    await expect(prepareSessionRecovery({ engine: 'agy', cwd: home, providerSessionId: id, transcriptPath: path }, { home })).resolves.toMatchObject({ transcriptPath: path })
    await expect(prepareSessionRecovery({ engine: 'agy', cwd: home, providerSessionId: id, transcriptPath: agyTranscript(root, fork) }, { home })).rejects.toThrow('active native store')
  } finally { ledger.close() }
})
it('retains tool errors even when the headless result reports success, and never echoes the result twice', () => {
  const parser = new AgyParser()
  parser.parseLine({ event: 'init', conversation_id: id })
  expect(parser.parseLine({ event: 'step_update', step_update: { step_index: 1, step_type: 'agent_response', text_delta: '你好' } })[0]).toMatchObject({ type: 'text-delta', delta: '你好' })
  expect(parser.parseLine({ event: 'step_update', step_update: { step_index: 2, state: 'DONE', tool_info: { name: 'tool', error: { message: 'permission denied' } } } }).map(row => row.type)).toEqual(['tool-start', 'tool-end'])
  expect(parser.parseLine({ event: 'result', result: { status: 'SUCCESS', response: '你好' } })).toEqual([])
  expect(parser.detail).toContain('permission denied')
})
