// weave:agent-superagent-long-context
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, afterEach, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { ChatHistory } from '../../src/main/janus/chat-history'
import { attachConversationRecall, recentHistory } from '../../src/main/janus/superagent/conversation-recall'
import { ChatPersistence } from '../../src/renderer/src/components/janus/chatPersistence'
import type {
  JanusChatAPI,
  JanusChatMessage as Message,
  JanusChatStorageSnapshot as Snapshot,
} from '../../src/shared/ipc/janus-chat'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'

function data(count = 500): Snapshot {
  const common = { title: 'chat', createdAt: 1, updatedAt: 1, attachedWorkspaceIds: [], toolTraces: [] }
  const messages = Array.from(
    { length: count * 2 },
    (_, i): Message => ({
      role: i % 2 ? 'assistant' : 'user',
      id: 'i' + i,
      timestamp: i + 2,
      content:
        i === 0
          ? '纸鸢计划的试点是成都'
          : i === 2
            ? '轮次要有上限吗？'
            : i === 4
              ? '不对，改为按视口加载'
              : i === 520
                ? '纸鸢改为苏州。'
                : i === 521
                  ? '仅提议改为杭州。'
                  : '季度会议安排'.repeat(10) + i,
    }),
  )
  return {
    version: 1,
    activeConversationId: 'root',
    conversations: [
      { ...common, id: 'root', messages: [] },
      {
        ...common,
        id: 'topic',
        messages,
        topic: { rootId: 'root', workspaceId: 'p', state: 'ready', inputs: [], base: [] },
      },
    ],
  }
}
let root: string, db: ChatHistory
async function open(snapshot: Snapshot | null = data()) {
  if (!root) root = mkdtempSync(join(tmpdir(), 'jx-timeline-'))
  db = new ChatHistory(
    () => join(root, 'history.sqlite'),
    async () => snapshot,
  )
  return db.open()
}
afterEach(() => {
  db.close()
  rmSync(root, { recursive: true, force: true })
  root = ''
})
const scope = { root: 'root', topics: ['topic'] }
const api = { openHistory: () => db.open(), commitHistory: async (change) => db.commit(change) } as JanusChatAPI
function search(input: string, allowed = () => true) {
  const source = db.scope('topic', 'p', input, allowed)!
  const ports = { localTools: [] } as unknown as ChatTurnPorts
  const reads: string[] = []
  source.onRead = (k) => reads.push(k)
  attachConversationRecall(ports, [{ role: 'user', content: 'current' }], 'test', () => 8192, undefined, source)
  const call = async (name: string, args: unknown) => {
    const r = await ports
      .localTools!.find((t) => t.name === name)!
      .execute({ arguments: args } as never, new AbortController().signal)
    if (r.isError) throw Error(r.content as string)
    return JSON.parse(r.content as string)
  }
  return {
    source,
    reads,
    find: (query: string) => call('context_search', { query, order: 'newest', role: 'user' }),
    read: (ref: string, offset = 0) => call('context_read', { ref, offset }),
  }
}

it.each([100, 500, 5000])(
  'migrates %i rounds, appends only the suffix, recovers a cold reference',
  async (n) => {
    const begin = performance.now()
    const { snapshot } = await open(data(n))
    const migrated = performance.now()
    expect(snapshot!.conversations[1].messages.filter((m) => m.content)).toHaveLength(60)
    const receipt = search('i' + (n * 2 - 2))
    expect(recentHistory(receipt.source).filter((m) => m.role === 'user')).toHaveLength(15)
    const original = (await receipt.find('纸鸢')).hits.at(-1)
    expect(original.excerpt).toContain('成都')
    const store = new ChatPersistence()
    const s = (await store.load(api))!
    const prev = s.conversations[1]
    const appended = {
      ...prev,
      messages: [...prev.messages, { role: 'user' as const, id: 'new', content: '最后的结论？', timestamp: 99999 }],
    }
    let bytes = 0
    const t = performance.now()
    await store.save(
      {
        ...api,
        commitHistory: async (c) => {
          bytes = Buffer.byteLength(JSON.stringify(c))
          return db.commit(c)
        },
      },
      { ...s, conversations: [s.conversations[0], appended] },
    )
    const saved = performance.now()
    expect(bytes).toBeLessThan(1500)
    db.close()
    await open(null)
    const restored = performance.now()
    const r = search('new')
    const matches = await r.find('纸鸢')
    const usageBefore = db.query({ ...scope, kind: 'usage' }, () => true).usage!
    const cold = performance.now()
    const page = db.query({ ...scope, kind: 'read', keys: r.source.rows.slice(0, 40).map((m) => m.key!) }, () => true)
    const pageMs = performance.now() - cold
    expect(page.items).toHaveLength(40)
    expect(usageBefore.cache).toBeLessThanOrEqual(2097152)
    console.log({
      rounds: n,
      storage: usageBefore,
      pageMs,
      pageBytes: Buffer.byteLength(JSON.stringify(page)),
      migrateMs: migrated - begin,
      appendBytes: bytes,
      appendMs: saved - t,
      reopenMs: restored - saved,
      scopeAndSearchMs: performance.now() - restored,
    })
    if (n >= 500) expect(matches.hits[0].excerpt).toContain('苏州')
    expect((await r.read(original.ref)).text).toContain('成都')
    expect(r.reads).toHaveLength(1)
    expect((await r.find('最后的结论')).total).toBe(0)
    expect((await r.find('30轮')).total).toBe(0)
    expect((await r.find('777轮')).total).toBe(0)
    const question = (await r.find('轮次')).hits[0]
    expect(question.category).toBe('question')
    expect((await r.read(question.followUp)).text).toContain('改为')
    const hit = db.query({ ...scope, kind: 'search', query: '纸鸢', userOnly: true }, () => true).items.at(-1)!
    expect(hit.id).toBe('i0')
    const usage = db.query({ ...scope, kind: 'clear' }, () => true).usage!
    expect(usage.cache).toBe(0)
    expect(usage.index).toBeGreaterThan(0)
    expect(db.query({ ...scope, kind: 'read', keys: [hit.archived!] }, () => true).items[0].content).toContain('成都')
  },
  30000,
)

it('rejects revoked and rewritten references, wrong workspace and an uncommitted input', async () => {
  const { snapshot } = await open()
  let allowed = true
  const r = search('i998', () => allowed)
  const key = (await r.find('纸鸢')).hits[0].ref
  expect(db.scope('topic', 'other', 'i998', () => true)).toBeUndefined()
  expect(db.scope('topic', 'p', 'guess', () => true)).toBeUndefined()
  expect(db.query({ ...scope, kind: 'search', query: '纸鸢' }, (ws) => !ws).items).toHaveLength(0)
  allowed = false
  await expect(r.read(key)).rejects.toThrow(/Stale/)
  allowed = true
  await db.replace(data(10))
  await expect(r.read(key)).rejects.toThrow(/Stale/)
  expect(snapshot?.conversations[1].messages[0].archived).toBeTruthy()
})
it('separates suggestions from corrections, pins reference scope and checks filenames and numbers', async () => {
  const s = data(20)
  const t = s.conversations[1]
  t.messages[0].content = '历史原文是否按会话管理？'
  t.messages[1].content = '建议按会话管理，首屏 30 轮。'
  t.messages[2].content = '不对，SuperAgent 没有会话这个单位'
  t.messages[4].content = '希望可以快速查到对话并据此回答'
  t.messages[6].content = '文件是 Main.tsx、OtherMain.ts、Main.ts.bak，130轮'
  await open(s)
  const r = search('i38')
  const hit = (await r.find('历史原文')).hits[0]
  expect(hit.category).toBe('question')
  const fix = await r.read(hit.followUp)
  expect(fix.text).toContain('没有会话')
  expect((await r.find('Main.ts')).total).toBe(0)
  expect((await r.find('Main.tsx')).total).toBe(1)
  expect((await r.find('30轮')).total).toBe(0)
  const result = db.query({ ...scope, kind: 'search', query: '会话', userOnly: true }, () => true)
  expect(result.items.map((m) => m.id)).toEqual(['i2', 'i0'])
  const keys = result.items.map((m) => m.archived!)
  expect(db.query({ ...scope, kind: 'read', preview: true, keys }, (ws) => !ws).items).toEqual([])
  t.contextEpoch = 1
  await db.replace(s)
  await expect(r.read(hit.ref)).rejects.toThrow(/Stale/)
  await expect(search('i38').read(hit.ref)).rejects.toThrow(/Stale/)
})

it('rolls back a failed migration and rejects stale writes without losing approvals', async () => {
  const old = data(3)
  old.conversations[1].pendingActions = [{ id: 'ask', createdAt: 1, kind: 'permission' }]
  const bad = structuredClone(old)
  bad.conversations[1].messages[1].role = 'invalid' as never
  await expect(open(bad)).rejects.toThrow()
  const { revision } = await open(old)
  const next = db.commit({ revision, active: 'root', rows: ['root', 'topic'] })
  expect(() => db.commit({ revision, active: 'root', rows: ['root'] })).toThrow()
  expect((await db.open()).revision).toBe(next.revision)
  expect((await db.open()).snapshot?.conversations[1].pendingActions).toEqual(old.conversations[1].pendingActions)
})
it('keeps a frozen branch and pages large messages without exposing neighboring topics', async () => {
  const s = data(60),
    t = s.conversations[1]
  const large = { ...t.messages[0], content: '测试'.repeat(40000) }
  t.messages[0] = large
  t.topic!.base = [{ ...large, id: 'base', content: '冻结的原话' }]
  t.topic!.fork = { id: 'branch', start: 0 }
  await open(s)
  const reader = search('i118')
  expect((await reader.find('冻结的原话')).total).toBe(1)
  const q = {
    ...scope,
    kind: 'read' as const,
    keys: [(await db.open()).snapshot!.conversations[1].messages[0].archived!],
  }
  let offset = 0,
    result = ''
  for (;;) {
    const part = db.query({ ...q, offset }, () => true)
    result += part.items[0].content
    if (!part.next) break
    offset = Number(part.next)
  }
  expect(result).toEqual(large.content)
  expect(db.query({ ...q, topics: [] }, () => true).items).toEqual([])
})

it('completes an interrupted index and local summary without depending on a model', async () => {
  vi.useFakeTimers()
  try {
    await open(data(100))
    expect(search('i198').source.hints).toEqual([])
    db.close()
    const disk = new DatabaseSync(join(root, 'history.sqlite'))
    disk.exec('DELETE FROM words')
    disk.close()
    await open(null)
    // The exact same answer is available during the rebuild.
    expect((await search('i198').find('纸鸢')).total).toEqual(1)
    await vi.advanceTimersByTimeAsync(3000)
    expect(search('i198').source.hints).toContain('不对，改为按视口加载')
    expect((await search('i198').find('纸鸢')).total).toEqual(1)
    await db.replace(data(1))
    await vi.advanceTimersByTimeAsync(3000)
    const check = new DatabaseSync(join(root, 'history.sqlite'))
    expect(check.prepare('SELECT count(*) AS n FROM words').get()?.n).toEqual(2)
    expect(check.prepare('SELECT count(*) AS n FROM extracts').get()?.n).toEqual(0)
    check.close()
  } finally {
    vi.useRealTimers()
  }
})

it('keeps sent observations read-only, does not leak a sibling and only cites a complete read', async () => {
  const s = data(100),
    t = s.conversations[1]
  t.messages[0].content = '长原文' + '🐱'.repeat(2400)
  t.messages[2].workspaceId = 'other'
  s.conversations.push({ ...t, id: 'peer', messages: [{ ...t.messages[4], id: 'p1', content: '隔壁内容' }] })
  await open(s)
  const r = search('i198')
  expect((await r.find('隔壁内容')).total).toBe(0)
  expect((await r.find('轮次')).total).toBe(0)
  const hit = (await r.find('长原文')).hits[0]
  const first = await r.read(hit.ref)
  expect(first.nextOffset).toBeTruthy()
  expect(r.reads).toHaveLength(0)
  let page = first,
    full = first.text
  while (page.nextOffset !== null) {
    page = await r.read(hit.ref, page.nextOffset)
    full += page.text
  }
  expect(full).toBe(t.messages[0].content)
  expect(r.reads).toHaveLength(1)
  const view = db.query({ ...scope, kind: 'search', query: '长原文' }, () => true)
  expect(view.items).toHaveLength(1)
  const [source] = view.items
  const answer = { ...t.messages.at(-1)!, sources: [source.archived!], content: '查证后的答复' }
  t.messages[t.messages.length - 1] = answer
  await db.replace(s)
  db.close()
  const loaded = await open(null)
  expect(loaded.snapshot?.conversations[1].messages.at(-1)?.sources).toEqual(answer.sources)
  expect(db.query({ ...scope, kind: 'read', keys: answer.sources }, () => true).items[0].id).toBe('i0')
})

it('cools old messages after acknowledgement, independently retrieves their exact versions and preserves receipts', async () => {
  await open(null)
  const s = data(130),
    t = s.conversations[1]
  const store = new ChatPersistence()
  await store.load(api)
  await store.save(api, s)
  const cooled = store.cool(s.conversations)
  expect(cooled[1].messages.filter((m) => m.role === 'user' && !m.archived)).toHaveLength(100)
  expect(cooled[1].messages[0].content).toBe('')
  expect(store.sameBody(cooled[1].messages[0], t.messages[0])).toBe(true)
  expect(store.sameBody(cooled[1].messages[0], { ...t.messages[0], content: 'changed' })).toBe(false)
  await store.save(api, { ...s, conversations: cooled })
  const original = (await db.open(true)).snapshot!.conversations[1]
  expect(original.messages).toEqual(t.messages)
  const next = {
    ...t,
    id: 'continuation',
    topic: { ...t.topic!, base: cooled[1].messages },
    messages: [{ id: 'current', role: 'user' as const, timestamp: 400, content: '回忆' }],
  }
  await store.save(api, { ...s, conversations: [...cooled, next] })
  expect(db.scope(next.id, 'p', 'current', () => true)?.rows[0].content).toBe(t.messages[0].content)
  const check = new DatabaseSync(join(root, 'history.sqlite'))
  expect(check.prepare('SELECT COUNT(*) AS n FROM bodies').get()?.n).toBe(261)
  expect(check.prepare('SELECT max(segment) AS n FROM links').get()?.n).toBe(1)
  check.close()
})
