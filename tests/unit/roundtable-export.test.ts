import { describe, expect, it } from 'vitest'
import { EMPTY_ROUNDTABLE_STATE } from '../../src/shared/roundtable/state'
import { synthesizeHostDraft } from '../../src/shared/roundtable/host-synthesis'
import { minutesForDelivery, minutesMarkdown, projectRoundtableMinutes } from '../../src/shared/roundtable/minutes'
import { exportRoundtableMarkdown } from '../../src/shared/roundtable/export'
import type { RoundtableFact } from '../../src/shared/roundtable/events'
import { buildRoundtableFilename, formatExportTimestamp, sanitizeTopicSegment, withDraftWatermark } from '../../src/renderer/src/components/janus/roundtableExport'

const stamp = new Date(2026, 8, 4, 9, 5)

describe('roundtable export naming', () => {
  it('marks non-ended phases as DRAFT', () => {
    expect(buildRoundtableFilename({ userInput: '优化登录流程', roundNumber: 2, phase: 'awaiting-user' }, stamp))
      .toBe('roundtable-优化登录流程-r2-DRAFT-20260904-0905.md')
  })

  it('marks the ended phase as FINAL', () => {
    expect(buildRoundtableFilename({ userInput: '优化登录流程', roundNumber: 3, phase: 'ended' }, stamp))
      .toBe('roundtable-优化登录流程-r3-FINAL-20260904-0905.md')
  })

  it('strips filesystem-illegal characters and caps the topic segment', () => {
    expect(sanitizeTopicSegment('a/b\\c:d*e?f"g<h>i|j long tail')).toBe('a-b-c-d-e-f-')
    expect(sanitizeTopicSegment('   ')).toBe('roundtable')
    expect(sanitizeTopicSegment(undefined)).toBe('roundtable')
  })

  it('formats the filename timestamp as yyyyMMdd-HHmm', () => {
    expect(formatExportTimestamp(stamp)).toBe('20260904-0905')
  })
})

describe('roundtable draft watermark', () => {
  it('prefixes the round, time and final-record disclaimer', () => {
    const out = withDraftWatermark('# Topic\n\nbody', 2, stamp)
    expect(out).toContain('第 2 轮')
    expect(out).toContain('终稿以结束会议为准')
    expect(out.endsWith('# Topic\n\nbody')).toBe(true)
  })
})

describe('minutes from earlier meetings', () => {
  it('puts the saved workspace names once in the delivered body and preserves the original edition for revision', () => {
    const initial = { ...EMPTY_ROUNDTABLE_STATE, roundNumber: 1 }
    const document = { title: 'Rollout', body: 'Start with the public site.' }
    const draft = { ...synthesizeHostDraft(initial, { final: true }), document }
    const state = { ...initial, hostDrafts: [draft], workspaceResources: [
      { workspaceId: 'one', workspaceName: 'Web [beta]', workspacePath: '/private/work/web' },
      { workspaceId: 'two', workspaceName: '', workspacePath: 'C:\\private\\SDK' },
    ] }
    expect(minutesForDelivery(state, 'zh-CN')?.body).toBe('工作区 · Web \\[beta\\]、SDK\n\n' + document.body)
    expect(exportRoundtableMarkdown(state, 'minutes', 'en')).toBe('# Rollout\n\nWorkspaces · Web \\[beta\\], SDK\n\n' + document.body + '\n')
    expect(projectRoundtableMinutes(state)?.body).toBe(document.body)
    const one = { ...state, workspaceResources: [state.workspaceResources[0]] }
    const body = minutesForDelivery(one, 'en')!.body
    expect(body).toMatch(/^Workspace · /)
    expect(minutesForDelivery({ ...one, hostDrafts: [{ ...draft, document: { ...document, body } }] }, 'en')?.body).toBe(body)
    expect(minutesForDelivery({ ...state, workspaceResources: [] }, 'en')?.body).toBe(document.body)
  })
  it('uses the original topic and confirmed material, keeping journal identifiers out of the copy', () => {
    const decision: RoundtableFact = { id: 'd1', kind: 'decision', status: 'confirmed', title: 'Decision',
      content: 'Use the staged rollout [event-1]. Keep [the handbook](https://example.org/guide) available.', sourceEventIds: ['event-1'], updatedAt: '' }
    const state = { ...EMPTY_ROUNDTABLE_STATE, roundNumber: 2, userInput: 'Later supplement', eventIds: ['event-1'],
      userMessages: [{ id: 'initial', roundNumber: 1, text: 'Rollout plan', createdAt: '' }],
      facts: [decision, { ...decision, id: 'd2', status: 'rejected' as const, content: 'Roll out to everyone today.' }] }
    expect(minutesMarkdown(projectRoundtableMinutes(state)!)).toBe('# Rollout plan\n\nUse the staged rollout. Keep [the handbook](https://example.org/guide) available.\n')
  })
  it('keeps unsynthesized statements out of an empty document', () => {
    expect(projectRoundtableMinutes({ ...EMPTY_ROUNDTABLE_STATE, userInput: 'An unanswered question' })).toBeNull()
  })
  it('shows the newest round if a meeting continued after recovering an unsealed final edition', () => {
    const initial = { ...EMPTY_ROUNDTABLE_STATE, roundNumber: 1 }
    const draft = { ...synthesizeHostDraft(initial, { final: true }), document: { title: 'Opening', body: 'Friday.' } }
    const state = { ...initial, roundNumber: 2, hostDrafts: [draft], cards: [{
      id: 'host-2', sessionId: 'meeting', roundId: 'meeting-round-2', agentId: 'editor', role: 'host',
      title: 'Opening', summary: 'Saturday.', status: 'completed' as const, createdAt: '', updatedAt: '',
      sourceEventIds: [], minutes: { roundNumber: 2, adoptedFactIds: [] },
    }] }
    expect(projectRoundtableMinutes(state)).toEqual({ title: 'Opening', body: 'Saturday.', roundNumber: 2 })
  })
})
