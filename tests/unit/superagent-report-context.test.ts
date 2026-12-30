import { expect, it } from 'vitest'
import { hashText } from '../../src/main/janus/superagent/persistence'
import { projectReports } from '../../src/main/janus/superagent/report-context'
import type { SuperAgentSnapshot } from '../../src/shared/superagent'
import type { ChatMessage } from '../../src/shared/ipc/llm'

const body = '原始证据'.repeat(800)
const messages: ChatMessage[] = [
  { role: 'user', content: 'unrelated history' }, { role: 'assistant', content: 'old answer' },
  { role: 'user', content: '分析流程' }, { role: 'assistant', content: 'Worker 报告\n\n' + body },
  { role: 'assistant', content: 'review' }, { role: 'user', content: '查得如何？' },
]
const context = { entries: [{ index: 3, reportId: 'r' }], focus: 'r' }
function fixture() {
  return {
    works: [{ id: 'w', workspaceId: 'p', title: '工作', goal: '分析', sourceInputId: 'i',
      latestReportId: 'r', latestExecutionId: 'e', assignment: { revision: 1 } }],
    inputs: [{ id: 'i', workspaceId: 'p', conversationId: 'topic' }],
    reports: [{ id: 'r', kind: 'ready', workspaceId: 'p', workId: 'w', executionId: 'e', assignmentRevision: 1,
      summary: '耗时', resourceId: 'resource', availableInputIds: ['i'] }],
    resources: [{ id: 'resource', kind: 'report', workspaceId: 'p', sha256: hashText(body) }],
    deliveries: [{ workId: 'w', status: 'delivered', inputId: 'i' }],
  } as unknown as SuperAgentSnapshot
}
const project = (records: SuperAgentSnapshot, inspect = true) =>
  projectReports(messages, context, records, 'p', new Set(['topic']), inspect)

it('keeps verified source, review and follow-up for inspection, compacting only the model history otherwise', () => {
  const focused = project(fixture())
  expect(focused.focused).toBe(true)
  expect(focused.messages).toHaveLength(4)
  expect(focused.messages[0]).toBe(messages[2])
  expect(focused.messages[1].content).toContain(body)
  expect(focused.messages.slice(-2)).toEqual(messages.slice(-2))
  const normal = project(fixture(), false)
  expect(normal.focused).toBe(false)
  expect(normal.messages).toHaveLength(messages.length)
  expect(normal.messages[3].content).toContain(hashText(body))
  expect(normal.messages[3].content).toContain('耗时')
  expect(normal.messages[3].content).not.toContain(body)
  expect(messages[3].content).toContain(body)
})

it('does not focus stale reports or skip later, pending or uncertain input', () => {
  const revised: ChatMessage[] = [...messages.slice(0, -1), { role: 'user', content: '上次的条件有变化' }, messages.at(-1)!]
  expect(projectReports(revised, context, fixture(), 'p', new Set(['topic']), true).focused).toBe(false)
  for (const change of [
    (r: SuperAgentSnapshot) => { r.works[0].latestExecutionId = 'new' },
    (r: SuperAgentSnapshot) => { r.works[0].latestReportId = 'other' },
    (r: SuperAgentSnapshot) => { r.reports[0].assignmentRevision = 2 },
    (r: SuperAgentSnapshot) => { r.deliveries[0].status = 'unknown' },
    (r: SuperAgentSnapshot) => { r.deliveries[0].status = 'pending' },
    (r: SuperAgentSnapshot) => { r.deliveries[0].inputId = 'later' },
  ]) {
    const records = fixture()
    change(records)
    expect(project(records).focused).toBe(false)
  }
})

it('preserves the transcript when scope, original bytes or report kind do not match', () => {
  for (const change of [
    (r: SuperAgentSnapshot) => { r.inputs[0].conversationId = 'other' },
    (r: SuperAgentSnapshot) => { r.resources[0].workspaceId = 'other' },
    (r: SuperAgentSnapshot) => { r.resources[0].sha256 = 'changed' },
    (r: SuperAgentSnapshot) => { r.reports[0].kind = 'failure' },
    (r: SuperAgentSnapshot) => { r.reports[0].kind = 'question' },
  ]) {
    const records = fixture()
    change(records)
    expect(project(records)).toEqual({ messages, focused: false })
  }
})
