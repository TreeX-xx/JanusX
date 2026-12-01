import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RoundtableStore } from '../../src/main/roundtable/store'
import { EMPTY_ROUNDTABLE_STATE, reduceRoundtableEvent, replayRoundtableEvents } from '../../src/shared/roundtable/state'
import type { RoundtableEvent, RoundtableEventEnvelope } from '../../src/shared/roundtable/events'

describe('RoundtableStore', () => {
  it('persists snapshots and ignores corrupt journal lines', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'janusx-roundtable-'))
    const store = new RoundtableStore({ journalPath: join(dir, 'events.jsonl') })
    const state: any = { phase: 'awaiting-user', sessionId: 's1', roundNumber: 1, participants: [], cards: [], errors: [], facts: [], eventIds: ['e1'], version: 1 }
    const event: any = { type: 'round:awaiting-user', sessionId: 's1', roundId: 'r1', roundNumber: 1, eventId: 'e1', occurredAt: new Date().toISOString() }
    await store.append('s1', event, state)
    const loaded = await store.load('s1')
    expect(loaded?.state.sessionId).toBe('s1')
    expect(loaded?.events).toHaveLength(1)
    await rm(dir, { recursive: true, force: true })
  })

  it('moves workspaceContext to a sidecar and reattaches on load', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'janusx-roundtable-'))
    try {
      const store = new RoundtableStore({ journalPath: join(dir, 'events.jsonl') })
      const context = 'evidence context\n'.repeat(500)
      const state: any = { phase: 'awaiting-user', sessionId: 's2', roundNumber: 1, participants: [], cards: [], errors: [], facts: [], eventIds: ['e1'], version: 1, workspaceResources: [], workspaceContext: context }
      const event: any = { type: 'round:awaiting-user', sessionId: 's2', roundId: 'r1', roundNumber: 1, eventId: 'e1', occurredAt: new Date().toISOString() }
      await store.append('s2', event, state)
      await store.append('s2', { ...event, eventId: 'e2' }, { ...state, version: 2 })

      const journal = await readFile(join(dir, 'roundtable-sessions', 's2', 'events.jsonl'), 'utf8')
      expect(journal).not.toContain('evidence context')
      expect(journal.length).toBeLessThan(context.length)
      expect(await readFile(join(dir, 'roundtable-sessions', 's2', 'context.txt'), 'utf8')).toBe(context)

      const loaded = await store.load('s2')
      expect(loaded?.events).toHaveLength(2)
      expect(loaded?.state.workspaceContext).toBe(context)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('keeps loading journal lines that still embed a full context', async () => {    const dir = await mkdtemp(join(tmpdir(), 'janusx-roundtable-'))
    try {
      const journalPath = join(dir, 'events.jsonl')
      const { appendFile } = await import('node:fs/promises')
      const state: any = { phase: 'awaiting-user', sessionId: 's3', roundNumber: 1, participants: [], cards: [], errors: [], facts: [], eventIds: ['e1'], version: 1, workspaceContext: 'legacy context' }
      const event: any = { type: 'round:awaiting-user', sessionId: 's3', roundId: 'r1', roundNumber: 1, eventId: 'e1', occurredAt: new Date().toISOString() }
      // Pre-sidecar journal format: full state embedded in the line, no sidecar.
      await appendFile(journalPath, `${JSON.stringify({ id: 'legacy', sessionId: 's3', event, state })}\n`, 'utf8')
      const store = new RoundtableStore({ journalPath })
      const loaded = await store.load('s3')
      expect(loaded?.state.workspaceContext).toBe('legacy context')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('returns events in append order with the latest state', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'janusx-roundtable-'))
    try {
      const store = new RoundtableStore({ journalPath: join(dir, 'events.jsonl') })
      const base: any = { phase: 'running', sessionId: 's4', roundNumber: 1, participants: [], cards: [], errors: [], facts: [], eventIds: [], version: 0, userMessages: [] }
      await store.append('s4', { type: 'session:created', sessionId: 's4', workflowId: 'w', workflowVersion: '1', eventId: 'e1', occurredAt: '2026-01-01T00:00:00.000Z' } as any, { ...base, version: 1, eventIds: ['e1'] })
      await store.append('s4', { type: 'user:message', sessionId: 's4', message: { id: 'u1', text: 'hi', roundNumber: 1, createdAt: '2026-01-01T00:00:00.000Z' }, eventId: 'e2', occurredAt: '2026-01-01T00:00:01.000Z' } as any, { ...base, version: 2, eventIds: ['e1', 'e2'], userMessages: [{ id: 'u1', text: 'hi', roundNumber: 1, createdAt: '2026-01-01T00:00:00.000Z', sourceEventId: 'e2' }] })

      const loaded = await store.load('s4')
      expect(loaded?.events.map((item) => item.eventId)).toEqual(['e1', 'e2'])
      expect(loaded?.state.version).toBe(2)
      expect(loaded?.state.userMessages).toHaveLength(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('persists concurrent appends without losing lines', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'janusx-roundtable-'))
    try {
      const store = new RoundtableStore({ journalPath: join(dir, 'events.jsonl') })
      const base: any = { phase: 'running', sessionId: 's5', roundNumber: 1, participants: [], cards: [], errors: [], facts: [], eventIds: [], version: 0, userMessages: [] }
      await Promise.all([1, 2, 3].map((n) => store.append('s5', { type: 'round:awaiting-user', sessionId: 's5', roundId: `r${n}`, roundNumber: n, eventId: `e${n}`, occurredAt: '2026-01-01T00:00:00.000Z' } as any, { ...base, version: n })))

      const loaded = await store.load('s5')
      expect(loaded?.events).toHaveLength(3)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

it('discovers current and legacy meetings by activity and rebuilds damaged descriptors after restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'roundtable-history-'))
  const journalPath = join(dir, 'legacy.jsonl')
  const store = new RoundtableStore({ journalPath })
  try {
    const timestamp = '2026-10-01T12:00:00Z'
    const create = (sessionId: string): RoundtableEventEnvelope => ({
      type: 'session:created', sessionId, workflowId: 'default', workflowVersion: '1', eventId: sessionId + '-1', occurredAt: timestamp,
      initialMessage: { id: 'm1', text: sessionId + ' topic', roundNumber: 1, createdAt: timestamp },
      workspaceResources: [{ workspaceId: 'w1', workspacePath: '/project', workspaceName: 'Example' }],
    })
    const rows = ['legacy', 'first'].map(id => {
      const event = create(id)
      return JSON.stringify({ sessionId: id, event, state: reduceRoundtableEvent(EMPTY_ROUNDTABLE_STATE, event) })
    })
    await writeFile(journalPath, ['not a record', ...rows].join('\n'))
    for (const [index, id] of ['first', 'second'].entries()) {
      const event = create(id)
      await store.append(id, event, reduceRoundtableEvent(EMPTY_ROUNDTABLE_STATE, event))
      const date = new Date(Date.parse(timestamp) + (index + 1) * 60_000)
      await utimes(join(dir, 'roundtable-sessions', id, 'events.jsonl'), date, date)
    }
    const descriptor = join(dir, 'roundtable-sessions', 'second', 'meeting.json')
    await writeFile(descriptor, '{partial')
    await rm(join(dir, 'roundtable-sessions', 'first', 'meeting.json'))
    const reopened = new RoundtableStore({ journalPath })
    expect((await reopened.listMeetings()).map(({ updatedAt: _, ...entry }) => entry))
      .toEqual(['second', 'first', 'legacy'].map(id => ({ sessionId: id, topic: id + ' topic', workspaceIds: ['w1'] })))
    expect(JSON.parse(await readFile(descriptor, 'utf8'))).toEqual({ sessionId: 'second', topic: 'second topic', workspaceIds: ['w1'] })
    expect((await reopened.load('legacy', true))?.state.userMessages[0].text).toBe('legacy topic')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

it('imports an out-of-order legacy session once, preserving its newest state and event history', async () => {
  const { writeFile, appendFile } = await import('node:fs/promises')
  const { EMPTY_ROUNDTABLE_STATE } = await import('../../src/shared/roundtable/state')
  const dir = await mkdtemp(join(tmpdir(), 'roundtable-legacy-'))
  try {
    const journalPath = join(dir, 'legacy.jsonl')
    const id = 'legacy-session'
    const event = { type: 'round:awaiting-user' as const, sessionId: id, roundId: 'r1', roundNumber: 1, occurredAt: new Date().toISOString(), eventId: 'e1' }
    const newest = { ...EMPTY_ROUNDTABLE_STATE, sessionId: id, phase: 'awaiting-user' as const, roundNumber: 1, version: 2, eventIds: ['e1', 'e2'] }
    const rows = [
      { sessionId: id, state: newest, event: { ...event, eventId: 'e2' } },
      { sessionId: id, state: { ...newest, version: 1, phase: 'running' }, event },
    ].map(row => JSON.stringify(row)).join('\n')
    await writeFile(journalPath, rows)
    const store = new RoundtableStore({ journalPath })
    expect((await store.load(id, true))?.state.version).toBe(2)
    expect((await store.eventsSince(id, 0, newest)).map(event => [event.seq, event.eventId])).toEqual([[1, 'e1'], [2, 'e2']])
    const ended = { ...newest, phase: 'ended' as const, version: 3, eventIds: [...newest.eventIds, 'e3'] }
    await store.append(id, { type: 'session:ended', eventId: 'e3', sessionId: id, occurredAt: event.occurredAt }, ended)
    expect(await readFile(journalPath, 'utf8')).toBe(rows)
    await rm(journalPath)
    await appendFile(join(dir, 'roundtable-sessions', id, 'events.jsonl'), '{"partial":')
    const reopened = new RoundtableStore({ journalPath })
    expect((await reopened.load(id))?.events.map(entry => entry.eventId).sort()).toEqual(['e1', 'e2', 'e3'])
    expect((await reopened.load(id, true))?.state).toMatchObject(ended)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

it('pages a meeting in sequence across a checkpoint and restores its workspace context on replay', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'roundtable-pages-'))
  const id = 'cursor-test'
  try {
    const store = new RoundtableStore({ journalPath: join(dir, 'events.jsonl') })
    let state = EMPTY_ROUNDTABLE_STATE
    async function append(value: RoundtableEvent) {
      const seq = state.version + 1
      const event: RoundtableEventEnvelope = { ...value, seq, occurredAt: '2026-11-30', eventId: 'e-' + seq }
      state = reduceRoundtableEvent(state, event)
      await store.append(id, event, state)
    }
    await append({ type: 'session:created', sessionId: id, workflowId: 'w', workflowVersion: '1', workspaceContext: 'workspace excerpt' })
    for (let i = 0; i < 105; i++) await append({ type: 'user:message', sessionId: id,
      message: { id: 'm-' + i, text: String(i), roundNumber: 1, createdAt: '2026-11-30' } })
    await append({ type: 'stage:completed', sessionId: id, roundId: 'r1', stageId: 's1', seatIds: [] })
    await append({ type: 'round:awaiting-user', sessionId: id, roundId: 'r1', roundNumber: 1 })
    const first = await store.eventsSince(id, 0, state)
    const second = await store.eventsSince(id, first.at(-1)!.seq!, state)
    expect(first).toHaveLength(100)
    expect(second).toHaveLength(8)
    expect((await store.eventsSince(id, 107, state)).map(event => event.seq)).toEqual([108])
    expect(replayRoundtableEvents([...first, ...second])).toEqual(state)
    expect((await store.load(id, true))!.state).toEqual(state)
    await writeFile(join(dir, 'roundtable-sessions', id, 'checkpoint.json'), '{"schemaVersion":99,"state":{}}')
    expect((await store.load(id, true))!.state).toEqual(state)
    expect(replayRoundtableEvents((await store.load(id))!.events)).toEqual(state)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
