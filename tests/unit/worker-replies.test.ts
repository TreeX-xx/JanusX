// weave:agent-superagent-worker-results
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { WorkerReplies } from '../../src/main/janus/superagent/worker-replies'
import { internalWorkerEvent, publicWorkerReply } from '../../src/shared/worker-reply'
import type { SuperAgentWorkerSnapshot } from '../../src/shared/superagent-worker'
import { createWork, recordExecution, superAgentFixture, workspace } from '../helpers/superagent-fixture'

const event = (turnId: string, type: string, text: string) => ({ id: randomUUID(), turnId, type, text, status: 'completed' })

it('persists only completed public replies for a verified execution and native turn, beyond retirement and restart', async () => {
  const f = await superAgentFixture()
  try {
    const { workspaceId } = workspace
    const work = await createWork(f.store)
    const run = await recordExecution(f.store, work.id)
    const report = await f.store.recordReport(workspaceId, { reportId: randomUUID(), executionId: run.id,
      kind: 'ready', summary: 'Work finished', text: 'INTERNAL_ONLY' })
    const detail = await f.store.workDetail(workspaceId, work.id)
    const turnId = run.nativeTurnId!
    const worker = { workspaceId, workId: work.id, executionId: run.id, phase: 'ready', report,
      conversation: { threadId: run.providerSessionId, turnId: null, items: [
        event('prior', 'agentMessage', 'STALE'), event(turnId, 'userMessage', 'DISPATCH'),
        { ...event(turnId, 'agentMessage', 'Checking files'), phase: 'commentary' },
        event(turnId, 'reasoning', 'REASONING'), event(turnId, 'commandExecution', 'PRIVATE_TOOL_INPUT'),
        event(turnId, 'mcpToolCall', 'report_work INTERNAL_ONLY'),
        { ...event(turnId, 'agentMessage', '**Done** [result](result.html)'), phase: 'final_answer' },
      ] } } as unknown as SuperAgentWorkerSnapshot
    const writer = new WorkerReplies(f.root)
    writer.observe({ ...worker, phase: 'running' })
    expect(await writer.read(detail, report.id)).toBeUndefined()
    writer.observe(worker)
    writer.observe({ ...worker, retiredAt: 100 })
    await writer.flush()
    const reader = new WorkerReplies(f.root)
    expect(await reader.read(detail, report.id)).toMatchObject({ text: '**Done** [result](result.html)', progress: ['Checking files'],
      operations: [{ action: 'run', status: 'completed' }] })
    expect(await readFile(join(f.root, 'worker-replies', run.id + '.json'), 'utf8')).not.toMatch(/STALE|DISPATCH|REASONING|INTERNAL_ONLY|PRIVATE_TOOL_INPUT/)
    expect(await reader.read(detail, randomUUID())).toBeUndefined()
    for (const key of ['providerSessionId', 'nativeTurnId'] as const) {
      expect(await reader.read({ ...detail, executions: [{ ...run, [key]: 'wrong' }] }, report.id)).toBeUndefined()
    }
    expect(await reader.read({ ...detail, work: { ...work, workspaceId: 'another' } }, report.id)).toBeUndefined()
    const legacy = new WorkerReplies(join(f.root, 'legacy'))
    const line = (turn: string, text: string) => JSON.stringify({ method: 'item/completed', params: {
      threadId: run.providerSessionId, turnId: turn, item: { type: 'agentMessage', phase: 'final_answer', text },
    } })
    expect(await legacy.read(detail, report.id, async () => ({ text: ['partial', line('old','stale'),line(turnId,'old answer')].join('\n') })))
      .toMatchObject({ text: 'old answer' })
  } finally { await f.dispose() }
})

it('separates trailing Claude messages from progress and filters report tools and payloads', () => {
  const entries = [event('t','agentMessage','Starting'), event('t','mcpToolCall','mcp__janus_worker__report_work')]
  expect(internalWorkerEvent(entries[1])).toBe(true)
  expect(publicWorkerReply(entries, 't')).toBeUndefined()
  entries.push(event('t','agentMessage','{"schema":"janus-worker-report/1","report":{}}'))
  expect(publicWorkerReply(entries, 't')).toBeUndefined()
  entries.push(event('t','agentMessage','Summary'), event('t','agentMessage','![view](view.png)'))
  expect(publicWorkerReply(entries, 't')).toMatchObject({ text: 'Summary\n\n![view](view.png)', progress: ['Starting'] })
})
