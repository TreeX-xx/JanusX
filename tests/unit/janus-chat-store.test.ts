import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JanusChatStorageSnapshot } from '../../src/shared/ipc/janus-chat'
import { ChatPersistence } from '../../src/renderer/src/components/janus/chatPersistence'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))

function snapshot(id: string): JanusChatStorageSnapshot {
  return {
    version: 1,
    activeConversationId: id,
    conversations: [{
      id,
      title: id,
      createdAt: 1,
      updatedAt: 1,
      messages: [],
      attachedWorkspaceIds: [],
      toolTraces: [],
      contextEpoch: 0,
    }],
  }
}

function revision(id: string, parentId: string | null, state = snapshot(id)): string {
  return JSON.stringify({ type: 'snapshot', version: 1, id, parentId, createdAt: 1, snapshot: state })
}

describe('JanusChatStore', () => {
  let root = ''
  let journalPath = ''
  let legacyPath = ''

  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'janusx-chat-store-'))
    journalPath = join(root, 'chat-conversations.jsonl')
    legacyPath = join(root, 'chat-conversations.json')
  })

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  it('refuses lossy migration but can recover the last complete revision after a torn append', async () => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const store = new JanusChatStore({ journalPath, legacyPath })
    const bad = snapshot('root')
    bad.conversations[0].messages.push({ id: '1', role: 'invalid' as never, content: 'retain me', timestamp: 3 })
    const partial = revision('a', null, bad)
    await fs.writeFile(journalPath, partial)
    await expect(store.load(true)).rejects.toThrow(/Migration stopped/)
    expect(await fs.readFile(journalPath, 'utf8')).toBe(partial)
    await fs.writeFile(journalPath, revision('b', null) + '\n{"type":"snap')
    expect(await store.load(true)).toEqual(snapshot('b'))
  })

  it('indexes only sibling topics of this project and refreshes membership on restart and deletion', async () => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const store = new JanusChatStore({ journalPath, legacyPath })
    const state = snapshot('root')
    state.conversations.push(...snapshot('other').conversations)
    for (const [id, rootId, workspaceId] of [['a','root','one'], ['b','root','one'], ['c','root','two'], ['d','other','one']]) {
      state.conversations.push({ ...snapshot(id).conversations[0], topic: { rootId, workspaceId, inputs: [], base: [], state: 'ready' } })
    }
    await store.save(state)
    expect(store.relatedTopics('one', 'a')).toEqual(new Set(['a', 'b', 'root']))
    const reopened = new JanusChatStore({ journalPath, legacyPath })
    await reopened.load()
    expect(reopened.relatedTopics('one', 'b')).toEqual(new Set(['a', 'b', 'root']))
    await reopened.save(snapshot('root'))
    expect(reopened.relatedTopics('one', 'b')).toEqual(new Set(['b']))
  })

  it('shares scheduler and React writes, replaces only changed rows, and recovers complete revisions', async () => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const store = new JanusChatStore({ journalPath, legacyPath })
    const persistence = new ChatPersistence()
    const saveChanges = vi.fn(store.saveChanges.bind(store))
    const api = { saveChanges, load: vi.fn(), routeTopic: vi.fn(), save: vi.fn() }
    const state = snapshot('root')
    const branch = { ...snapshot('branch').conversations[0], topic: { rootId: 'root', workspaceId: 'one',
      inputs: [], state: 'ready' as const, base: [] } }
    const next = { ...state, conversations: [...state.conversations, branch] }
    const saved = persistence.save(api, state)
    expect(persistence.save(api, { ...state, conversations: state.conversations.slice() })).toBe(saved)
    await Promise.all([saved, persistence.save(api, next)])
    expect(saveChanges).toHaveBeenCalledTimes(2)
    const baseId = await saveChanges.mock.results[0].value
    expect(saveChanges.mock.calls[1][0]).toEqual({ baseId, activeConversationId: 'root', conversations: ['root', branch] })
    expect(store.relatedTopics('one', 'branch')).toEqual(new Set(['root','branch']))
    await expect(store.saveChanges({ baseId, activeConversationId: 'root', conversations: ['root'] })).rejects.toThrow('revision changed')
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(next)
    saveChanges.mockRejectedValueOnce(Error('disk full'))
    await expect(persistence.save(api, state)).rejects.toThrow('disk full')
    await persistence.save(api, state)
    expect(saveChanges.mock.calls.at(-1)?.[0].conversations).toEqual(['root'])
    expect(store.relatedTopics('one', 'branch')).toEqual(new Set(['branch']))
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(state)
    expect((await fs.readFile(journalPath, 'utf8')).trim().split('\n')).toHaveLength(3)
  })

  it('reads the legacy snapshot when no journal exists', async () => {
    await fs.writeFile(legacyPath, JSON.stringify(snapshot('legacy')))
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const store = new JanusChatStore({ journalPath, legacyPath })

    expect(await store.load()).toMatchObject({ activeConversationId: 'legacy' })
  })

  it('restores project-local report IDs alongside older report messages', async () => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const saved = snapshot('shared')
    saved.conversations[0].messages = [
      { id: 'worker-report:R1', workspaceId: 'alpha', role: 'assistant', timestamp: 1, content: 'First result' },
      { id: 'worker-report:message-2', workerReportId: 'R1', workspaceId: 'beta', role: 'assistant', timestamp: 2, content: 'Second result' },
    ]
    await new JanusChatStore({ journalPath, legacyPath }).save(saved)
    const restored = await new JanusChatStore({ journalPath, legacyPath }).load()
    expect(restored?.conversations[0].messages).toEqual(saved.conversations[0].messages)
  })

  it.each(['00000000-0000-4000-8000-000000000123', '../outside', '', null])('round-trips valid memo bindings and discards invalid identities: %s', async memoId => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const state = snapshot('memo-chat')
    Object.assign(state.conversations[0], { memoId })
    await new JanusChatStore({ journalPath, legacyPath }).save(state)
    const loaded = await new JanusChatStore({ journalPath, legacyPath }).load()
    expect(loaded!.conversations[0].memoId).toBe(typeof memoId === 'string' && memoId.startsWith('0000') ? memoId : undefined)
  })

  it('appends linked snapshot revisions and loads the current head', async () => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const store = new JanusChatStore({ journalPath, legacyPath })
    await store.save(snapshot('first'))
    await store.save(snapshot('second'))

    const entries = (await fs.readFile(journalPath, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    expect(entries).toHaveLength(2)
    expect(entries[0].parentId).toBeNull()
    expect(entries[1].parentId).toBe(entries[0].id)

    const reloaded = new JanusChatStore({ journalPath, legacyPath })
    expect(await reloaded.load()).toMatchObject({ activeConversationId: 'second' })
  })

  it('ignores malformed and disconnected journal tails', async () => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const store = new JanusChatStore({ journalPath, legacyPath })
    await store.save(snapshot('valid'))
    await fs.appendFile(journalPath, '{partial\n')
    await fs.appendFile(journalPath, `${JSON.stringify({
      type: 'snapshot', version: 1, id: 'orphan', parentId: 'missing', createdAt: 2, snapshot: snapshot('orphan'),
    })}\n`)

    const reloaded = new JanusChatStore({ journalPath, legacyPath })
    expect(await reloaded.load()).toMatchObject({ activeConversationId: 'valid' })
  })

  it.each(['', '\n{"partial":'])('separates the next save from an unterminated tail %s and suppresses duplicate writes', async tail => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    await fs.writeFile(journalPath, revision('root', null) + tail)
    const store = new JanusChatStore({ journalPath, legacyPath })
    await Promise.all([store.save(snapshot('root')), store.save(snapshot('next')), store.save(snapshot('next'))])
    const journal = await fs.readFile(journalPath, 'utf8')
    expect(journal.match(/"type":"snapshot"/g)).toHaveLength(2)
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(snapshot('next'))
  })

  it('compacts redundant revisions atomically, preserving a complete history and a fallback', async () => {
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const previous = snapshot('previous')
    for (let i = 0; i < 140; i++) previous.conversations.push(snapshot('history-' + i).conversations[0])
    await fs.writeFile(journalPath, [revision('old', null), revision('prev', 'old', previous),
      ' '.repeat(8 * 1024 * 1024), '{"torn":'].join('\n'))
    const store = new JanusChatStore({ journalPath, legacyPath })
    const next = (await store.load())!
    next.conversations.push(snapshot('latest').conversations[0])
    next.activeConversationId = 'latest'
    await store.save(next)
    const rows = (await fs.readFile(journalPath, 'utf8')).trim().split('\n')
    expect(rows).toHaveLength(2)
    expect(JSON.parse(rows[0])).toMatchObject({ id: 'prev', parentId: null })
    expect(JSON.parse(rows[1]).parentId).toBe('prev')
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(next)
    await fs.writeFile(journalPath, rows[0] + '\n' + rows[1].slice(0, -10))
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(previous)
  })

  it('does not advance the journal head if the atomic replacement fails', async () => {
    const atomic = await import('../../src/main/lib/atomic-file')
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const before = revision('root', null) + '\n' + ' '.repeat(8 * 1024 * 1024) + '\n'
    await fs.writeFile(journalPath, before)
    const store = new JanusChatStore({ journalPath, legacyPath })
    const write = vi.spyOn(atomic, 'writeFileAtomic').mockRejectedValueOnce(new Error('disk full'))
    try {
      await expect(store.save(snapshot('retry'))).rejects.toThrow('disk full')
      expect(await fs.readFile(journalPath, 'utf8')).toBe(before)
    } finally { write.mockRestore() }
    await store.save(snapshot('retry'))
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(snapshot('retry'))
  })

  it('keeps duplicate, branch and orphan validation while only returning the last accepted revision', async () => {
    await fs.writeFile(journalPath, [
      revision('root', null),
      revision('a', 'root'),
      revision('root', null, snapshot('duplicate')),
      revision('orphan', 'missing'),
      revision('orphan-child', 'orphan'),
      revision('b', 'root'),
      revision('a-child', 'a'),
      '{bad json}',
      JSON.stringify({ type: 'snapshot', version: 1, id: 'invalid', parentId: null, createdAt: 1, snapshot: {} }),
      revision('invalid-child', 'invalid'),
      '{"torn":',
    ].join('\n'))
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(snapshot('a-child'))
  })

  it('decodes UTF-8 and CRLF across chunks and accepts a complete final revision without a newline', async () => {
    const large = snapshot('large')
    large.conversations[0].messages = Array.from({ length: 12 }, (_, index) => ({
      id: `message-${index}`, role: 'user', timestamp: index, content: '中文🙂'.repeat(12_000),
    }))
    const first = revision('large', null, large)
    // Put a multi-byte character over the 256 KiB stream boundary.
    const prefix = ' '.repeat(256 * 1024 - Buffer.byteLength(first.slice(0, first.indexOf('中文'))) - 1)
    await fs.writeFile(journalPath, `${prefix}${first}\r\n \r\n${revision('final', 'large', large)}`)
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toEqual(large)
  })

  it('falls back to legacy when the journal is empty, invalid or unreadable', async () => {
    await fs.writeFile(legacyPath, JSON.stringify(snapshot('legacy')))
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    for (const text of ['', '  \r\n{partial', revision('orphan', 'absent')]) {
      await fs.writeFile(journalPath, text)
      expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toMatchObject({ activeConversationId: 'legacy' })
    }
    await fs.unlink(journalPath)
    await fs.mkdir(journalPath)
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toMatchObject({ activeConversationId: 'legacy' })
  })

  it('recovers the valid head before saving without load and serializes concurrent revisions', async () => {
    await fs.writeFile(journalPath, `${revision('root', null)}\n${revision('orphan', 'missing')}\n`)
    const { JanusChatStore } = await import('../../src/main/janus/chat-store')
    const store = new JanusChatStore({ journalPath, legacyPath })
    await Promise.all([store.save(snapshot('next')), store.save(snapshot('last'))])
    const lines = (await fs.readFile(journalPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
    expect(lines[2].parentId).toBe('root')
    expect(lines[3].parentId).toBe(lines[2].id)
    expect(await new JanusChatStore({ journalPath, legacyPath }).load()).toMatchObject({ activeConversationId: 'last' })
  })
})
