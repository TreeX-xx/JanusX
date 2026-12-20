import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import type { WorkView } from '../../src/renderer/src/components/janus/useSuperAgentWorkFeed'
import { indexWorkDetails } from '../../src/renderer/src/components/janus/workDetailSnapshot'
import { boardState, canSupplement, currentReport, groupsForConversation, needsDecision, orderedItems, visibleItems, type BoardItem } from '../../src/renderer/src/components/janus/workerBoard'
import { createWork, recordExecution, submission, superAgentFixture, workspace } from '../helpers/superagent-fixture'

it('projects six cards exactly as the persistent store does without fetching their original text', async () => {
  const f = await superAgentFixture()
  try {
    const id = workspace.workspaceId
    for (let i = 0; i < 6; i++) {
      const work = await createWork(f.store, 'Card ' + i)
      const execution = await recordExecution(f.store, work.id)
      const { input } = await f.store.receiveInput(workspace, submission('Additional context ' + i))
      await f.store.routeInput(id, input.id, work.id)
      await f.store.recordReport(id, { reportId: randomUUID(), executionId: execution.id,
        kind: 'ready', summary: 'Work finished', text: 'Original report body ' + i })
    }
    const snapshot = await f.store.snapshot(id)
    const project = indexWorkDetails(snapshot, id)!
    for (const work of snapshot.works) expect(project(work)).toEqual(await f.store.workDetail(id, work.id))
    expect(() => indexWorkDetails(snapshot, 'other')).toThrow()
    expect(() => project({ ...snapshot.works[0], workspaceId: 'other' })).toThrow()
    expect(indexWorkDetails({ works: [] } as never, id)).toBeUndefined()
    const [a, b] = snapshot.works
    const crossReference = { ...b, assignment: { inputId: b.sourceInputId, revision: 1, backgroundInputIds: [a.sourceInputId, b.sourceInputId], goal: b.goal, constraints: [] } }
    const linked = project(crossReference)
    expect(linked.inputs.filter(row => row.id === b.sourceInputId)).toHaveLength(1)
    expect(linked.inputs[0].id).toBe(a.sourceInputId)
    expect(JSON.stringify(linked)).not.toContain('Original report body')
    expect(groupsForConversation(new Set(['unrelated']), [{ detail: linked }], [])).toHaveLength(0)
  } finally { await f.dispose() }
})

const view = (workspaceId = 'studio', topic = 'alpine'): WorkView => ({
  detail: { work: { id: 'hero', workspaceId, title: 'Hero', sourceInputId: 'a', createdAt: 4, closedAt: null, latestReportId: 'result',
    latestExecutionId: 'new', assignment: { revision: 2, inputId: 'b' } },
    inputs: [{ id: 'a', conversationId: topic }, { id: 'b', conversationId: 'background' }], deliveries: [],
    reports: [{ id: 'result', kind: 'ready', executionId: 'new', assignmentRevision: 2, availableInputIds: ['a','b'] }] },
  worker: { phase: 'running', executionId: 'new', stopConfirmed: false, conversation: { approvals: [], questions: [] } },
} as unknown as WorkView)

it('groups by source and delivery without promoting background references, including colliding IDs in different projects', () => {
  const left = view(), right = view('archive', 'other')
  expect(groupsForConversation(new Set(['background']), [left, right], [])).toEqual([])
  expect(groupsForConversation(new Set(['alpine']), [left, right], [])[0].items.map(item => item.view)).toEqual([left])
  right.detail.deliveries.push({ inputId: 'b' } as never)
  expect(groupsForConversation(new Set(['background']), [left, right], [])[0].items.map(item => item.view)).toEqual([right])
  const group = groupsForConversation(new Set(['alpine','other']), [left, right], [])[0]
  expect(new Set(group.items.map(item => item.id)).size).toBe(2)
})

it('never credits an old execution, an earlier assignment or a withdrawn handoff', () => {
  const fresh = view()
  expect(boardState(fresh)).toBe('checking')
  expect(currentReport(fresh)?.id).toBe('result')
  fresh.worker!.executionId = 'old'
  expect(currentReport(fresh)).toBeUndefined()
  fresh.worker!.executionId = 'new'
  fresh.detail.work.assignment!.revision++
  expect(currentReport(fresh)).toBeUndefined()
  fresh.detail.work.assignment!.revision--
  fresh.detail.reports[0].availableInputIds = ['a']
  expect(currentReport(fresh)).toBeUndefined()
  fresh.node = { state: 'waiting' } as never
  fresh.worker!.phase = 'failed'
  expect(boardState(fresh)).toBe('waiting')
  fresh.workflow = { state: 'paused' } as never
  expect(boardState(fresh)).toBe('paused')
  fresh.node!.state = 'done'
  expect(canSupplement({ view: fresh, node: fresh.node } as BoardItem)).toBe(false)
  expect(boardState(fresh)).toBe('done')
})

it('keeps native questions visible through submission and uncertainty without replaying a restored process', () => {
  const work = view()
  for (const status of ['pending', 'submitting', 'unknown'] as const) {
    work.worker!.conversation.questions = [{ id: 3, version: 1, status, questions: [] }]
    expect(needsDecision(work)).toBe(true)
    expect(boardState(work)).toBe('decision')
  }
  work.worker!.restored = true
  work.worker!.stopConfirmed = true
  work.worker!.phase = 'interrupted'
  expect(needsDecision(work)).toBe(false)
  expect(boardState(work)).toBe('blocked')
})

it('keeps the selected step and an unfinished parent together in two-card mode', () => {
  const row = (id: string, state: BoardItem['state'], dependencies: string[] = []): BoardItem => ({ id, state, dependencies, title: id })
  const items = orderedItems([row('verify', 'waiting', ['a','b']), row('a','done'), row('c','decision'), row('b','running')])
  expect(items.at(-1)?.id).toBe('verify')
  expect(visibleItems(items,2).map(item => item.id)).toEqual(['c','b'])
  expect(visibleItems(items,2,'verify').map(item => item.id)).toEqual(['b','verify'])
})
