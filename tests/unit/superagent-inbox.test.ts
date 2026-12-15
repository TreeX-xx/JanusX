import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hashText } from '../../src/main/janus/superagent/persistence'
import { SuperAgentSchedulingStore } from '../../src/main/janus/superagent/scheduling-store'
import { SuperAgentLifecycleStore } from '../../src/main/janus/superagent/lifecycle-store'
import { WorkerInbox, workerResults } from '../../src/main/janus/superagent/worker-inbox'
import type { SuperAgentScheduleEntry } from '../../src/shared/superagent-scheduling'
import { createWork, recordExecution, superAgentFixture, workspace } from '../helpers/superagent-fixture'

describe('Worker inbox recovery', () => {
  const { workspaceId: scope, workspacePath: root } = workspace
  let fixture: Awaited<ReturnType<typeof superAgentFixture>>
  let now: number
  beforeEach(async () => { fixture = await superAgentFixture(); now = 10_000 })
  afterEach(async () => { await fixture.dispose() })
  const restart = () => new WorkerInbox(fixture.root, id => fixture.createStore().store.snapshot(id), () => undefined, () => now)
  const list = () => restart().list(scope, root)
  const inboxPath = () => join(fixture.root, 'inbox', hashText(scope) + '.json')
  async function produce(kind: 'ready' | 'failure' | 'question' = 'ready') {
    const work = await createWork(fixture.store), execution = await recordExecution(fixture.store, work.id)
    const report = await fixture.store.recordReport(scope, { reportId: randomUUID(), executionId: execution.id,
      kind, summary: 'Private summary', text: 'Original report' })
    return { work, execution, report }
  }

  it('rebuilds simultaneous reports after a crash, then persists distinct, monotonic receipts across restarts', async () => {
    const all = await Promise.all([produce(), produce('question'), produce('failure')])
    const before = await fixture.store.snapshot(scope)
    const rows = await list()
    expect(rows).toHaveLength(3)
    expect(rows.every(row => row.deliver && !row.receivedAt && !row.readAt)).toBe(true)
    expect(new Set(rows.map(row => row.resourceId))).toEqual(new Set(all.map(row => row.report.resourceId)))
    const inbox = restart()
    const ids = rows.map(row => row.id)
    await Promise.all(ids.map(id => inbox.acknowledge(scope, { received: [id], read: [] })))
    expect((await list()).every(row => row.receivedAt === now && !row.readAt && !row.deliver)).toBe(true)
    now++
    await Promise.all([inbox.acknowledge(scope, { received: [], read: [ids[0]] }),
      inbox.acknowledge(scope, { received: ids, read: [ids[1]] })])
    now++
    expect(await restart().acknowledge(scope, { received: ids, read: [ids[0]] })).toBe(false)
    expect((await list()).map(row => row.readAt)).toEqual([10001, 10001, undefined])
    expect(await readFile(inboxPath(), 'utf8')).not.toMatch(/Private|Original|conversation-a/)
    expect(await fixture.createStore().store.snapshot(scope)).toEqual(before)
  })

  it('persists the backoff budget, keeps the item accessible after exhaustion, and accepts an explicit read', async () => {
    await produce()
    const [first] = await list()
    expect(first.retryAt).toBe(now + 1000)
    expect((await list())[0].deliver).toBe(false)
    now += 1000
    expect((await list())[0]).toMatchObject({ deliver: true, retryAt: now + 5000 })
    now += 5000
    expect((await list())[0].deliver).toBe(true)
    now += 1000000
    expect((await list())[0]).toMatchObject({ deliver: false, retryAt: undefined, readAt: undefined })
    await restart().acknowledge(scope, { received: [], read: [first.id] })
    expect((await list())[0]).toMatchObject({ receivedAt: now, readAt: now })
  })

  it('does not revive superseded results, answered questions, closed work or a reassigned path', async () => {
    const { work, execution } = await produce()
    const [old] = await list()
    const next = await recordExecution(fixture.store, work.id)
    await fixture.store.recordReport(scope, { reportId: randomUUID(), executionId: execution.id, kind: 'ready', summary: 'Late', text: 'Late' })
    expect(await list()).toEqual([])
    const question = await fixture.store.recordReport(scope, { reportId: randomUUID(), executionId: next.id, kind: 'question', summary: 'Choose', text: 'Which?' })
    await restart().acknowledge(scope, { received: [], read: [old.id] })
    expect((await list())[0]).toMatchObject({ resourceId: question.resourceId, readAt: undefined })
    expect(await restart().list(scope, 'another-root')).toEqual([])
    const records = await fixture.store.snapshot(scope)
    records.works[0].questionResponses = [{ reportId: question.id, inputId: work.sourceInputId }]
    expect(workerResults(records, root, [], [], [])).toEqual([])
    await fixture.store.controlWork(scope, work.id, records.works[0].revision, 'close')
    expect(await list()).toEqual([])
  })

  it('reconciles queue and ownership, ignores silence, and suppresses stopped or cancelled results', async () => {
    const work = await createWork(fixture.store), execution = await recordExecution(fixture.store, work.id)
    const executionId = execution.id, workId = work.id
    const entry: SuperAgentScheduleEntry = { workspaceId: scope, workId, inputId: work.sourceInputId,
      conversationId: 'conversation-a', order: 1, expectedRevision: 1, executionId, status: 'running', updatedAt: 1 }
    const scheduler = new SuperAgentSchedulingStore(fixture.root)
    await scheduler.change(data => { data.nextOrder = 2; data.entries.push(entry) })
    const owner = { workspaceId: scope, workId, executionId, phase: 'running' as const, stopConfirmed: false }
    const registry = new SuperAgentLifecycleStore(fixture.root)
    await registry.begin({ ...owner, cwd: root, instanceId: execution.instanceId,
      conversationId: 'conversation-a', updatedAt: 1 })
    now += 100_000_000
    const before = await readFile(scheduler.path, 'utf8')
    expect((await list()).map(row => row.kind)).toEqual(['interrupted'])
    expect(await readFile(scheduler.path, 'utf8')).toBe(before)
    const records = await fixture.store.snapshot(scope)
    expect(workerResults(records, root, [{ ...entry, status: 'interrupted' }], [], [owner])).toEqual([])
    expect(workerResults(records, root, [{ ...entry, status: 'blocked' }], [], [])[0].kind).toBe('blocked')
    expect(workerResults(records, root, [{ ...entry, status: 'failed' }], [], [])[0].kind).toBe('failure')
    await fixture.store.recordReport(scope, { reportId: randomUUID(), executionId, kind: 'ready', summary: 'New result', text: 'Evidence' })
    expect((await list()).map(row => row.kind)).toEqual(['ready'])
    // App shutdown confirms process exit even when the user never stopped the queued work.
    await registry.update(workId, executionId, { phase: 'stopped', stopConfirmed: true })
    expect((await list()).map(row => row.kind)).toEqual(['ready'])
    for (const status of ['stopped', 'stopping', 'cancelled', 'closed'] as const) {
      await scheduler.change(data => { data.entries[0].status = status })
      expect(await list()).toEqual([])
    }
  })

  it('preserves damaged receipts and the underlying report instead of silently resetting reads', async () => {
    const { report } = await produce()
    await list()
    await writeFile(inboxPath(), 'invalid')
    await expect(list()).rejects.toThrow()
    expect(await readFile(inboxPath(), 'utf8')).toBe('invalid')
    expect((await fixture.store.readResource(scope, report.resourceId)).text).toBe('Original report')
  })
})
