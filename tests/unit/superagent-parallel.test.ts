import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { createCoordinator } from '../../plugins/superagent/src/coordinator'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { createSuperAgentChatTurn } from '../../src/main/janus/superagent/desktop-chat-turn'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { ParallelActivities, joinReports } from '../../src/main/janus/superagent/parallel-activities'
import { prepareProposal, scopedAssignments, requestSchema } from '../../src/main/janus/superagent/parallel-plan'
import { environmentFixture } from '../helpers/superagent-environment-fixture'
import type { SuperAgentSnapshot } from '../../src/shared/superagent'
import type { SuperAgentScheduleSnapshot } from '../../src/shared/superagent-scheduling'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close()
})
async function setup() {
  const f = await environmentFixture()
  cleanups.push(f.dispose)
  const host = new DesktopSuperAgentService(f.store, async () => f.repo)
  cleanups.push(() => host.close())
  const scope = f.workspace.workspaceId
  const signal = new AbortController().signal
  const coordinator = createCoordinator()
  host.activation = { signal, active: true, declares: method => method === 'orchestration.decide',
    call: (method, value, s) => coordinator.call(method, value, s ?? signal) }
  const { input } = await host.submitInput({
    workspaceId: scope,
    conversationId: 'topic',
    text: 'Analyze',
    eventId: randomUUID(),
  })
  return { f, host, scope, signal, input }
}
const step = (key: string, writePaths?: string[]) => ({
  key,
  label: key,
  title: key,
  goal: key,
  role: 'develop' as const,
  dependencies: [],
  writePaths,
})
const plan = {
  kind: 'plan' as const,
  goal: 'Combined feature',
  reason: 'Separate UI and backend',
  title: 'Feature',
  nodes: [step('ui', ['src/ui']), step('api', ['src/api']), step('widget', ['src/UI/Button.tsx']), step('unknown')],
}
it('orders colliding paths and uncertain writers without coupling disjoint steps', async () => {
  const safe = await prepareProposal(plan)
  expect(safe.nodes[1].dependencies).toEqual([])
  expect(safe.nodes[2].dependencies).toEqual(['ui'])
  expect(safe.nodes[3].dependencies).toContain('api')
  expect(safe.nodes[3].dependencies).toContain('widget')
  expect(plan.nodes.every((n) => n.dependencies.length === 0)).toBe(true)
})
it('preserves inline model choices while ordering writers and rejects non-relative paths', async () => {
  const scoped = await scopedAssignments([
    { ...step('page', ['src/Page']), workerSettings: { model: 'chosen' } },
    step('page2', ['src/PAGE/child.ts']),
    step('docs', ['docs']),
    { ...step('verify', []), role: 'test' as const },
  ])
  expect(scoped[0]).toMatchObject({ workerSettings: { model: 'chosen' } })
  expect(scoped[0].goal).toContain('src/Page')
  expect(scoped[1].dependencies).toEqual(['page'])
  expect(scoped[2].dependencies).toEqual([])
  expect(scoped[3].dependencies).toEqual(expect.arrayContaining(['page2', 'docs']))
  for (const path of ['/secret', '../outside', 'C:/data', 'src/../other', 'src/*']) {
    expect(requestSchema.safeParse({ ...plan, nodes: [step('bad', [path]), step('other')] }).success).toBe(false)
  }
})

it('persists a single scoped proposal without executing, and rejects races at approval', async () => {
  const { host, scope, input, signal } = await setup()
  const submit = () => host.parallel.submit(scope, input.id, plan, signal)
  const [a, b] = await Promise.all([submit(), submit()])
  expect(a.id).toBe(b.id)
  const restored = new ParallelActivities(host)
  expect(await restored.list(scope)).toEqual([a])
  await restored.close()
  expect((await host.snapshot(scope)).works).toHaveLength(0)
  const create = vi.spyOn(host, 'createWorkflow').mockResolvedValue({ id: randomUUID(), state: 'running' } as never)
  const approval = { id: a.id, workspaceId: scope, revision: a.revision, action: 'approve' as const }
  await expect(host.parallel.control({ ...approval, workspaceId: 'other' })).rejects.toThrow()
  const outcomes = await Promise.allSettled([host.parallel.control(approval), host.parallel.control(approval)])
  expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(create).toHaveBeenCalledTimes(1)
  expect(create.mock.calls[0][1].nodes[2].dependencies).toEqual(['ui'])
  expect((await host.parallel.list(scope))[0].status).toBe('done')
})
it('runs and reports a scan after the model turn ends, with no file content or shell evaluation', async () => {
  const { host, scope, signal } = await setup()
  const turn = await createSuperAgentChatTurn({
    service: host,
    workspaceId: scope,
    conversationId: 'files',
    eventId: randomUUID(),
    text: 'Scan tracked file names in the background',
    signal,
  })
  const ports = { localTools: [] } as unknown as ChatTurnPorts
  const context = await turn.attach(ports)
  turn.observeModelMessages([
    { role: 'system', content: context },
    { role: 'user', content: 'Scan tracked file names in the background' },
  ])
  const inputId = JSON.parse(
    context
      .split('\n')
      .find((line) => line.startsWith('Current host input: '))!
      .split('Current host input: ')[1],
  ).inputId
  const tool = ports.localTools!.find((row) => row.name === 'work_parallel')!
  const result = await tool.execute(
    { id: randomUUID(), name: tool.name, arguments: { inputId, request: { kind: 'scan', filter: '.txt' } } } as never,
    signal,
  )
  await turn.close()
  expect(result.isError, result.content).toBeFalsy()
  expect(JSON.parse(result.content)).toMatchObject({ status: 'queued' })
  await expect.poll(async () => (await host.parallel.list(scope))[0].status).toBe('done')
  const [entry] = await host.parallel.list(scope)
  expect(entry.conversationId).toBe('files')
  expect(JSON.parse(entry.output!)).toMatchObject({ count: 1, paths: ['feature.txt'] })
})
it('bounds background slots, cancels one scan and never replays after recovery', async () => {
  const { host, scope, signal, input } = await setup()
  const finish: (() => void)[] = []
  const scan = vi.fn(
    (_root: string, _filter: string, abort: AbortSignal) =>
      new Promise<string>((resolve, reject) => {
        finish.push(() => resolve('finished'))
        abort.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      }),
  )
  const jobs = new ParallelActivities(host, scan)
  cleanups.push(() => jobs.close())
  for (const filter of ['a', 'b', 'c']) await jobs.submit(scope, input.id, { kind: 'scan', filter }, signal)
  await expect.poll(() => scan.mock.calls.length).toBe(2)
  const restored = new ParallelActivities(host, scan)
  expect((await restored.list(scope)).every((r) => r.status === 'unknown')).toBe(true)
  await restored.close()
  const item = (await jobs.list(scope)).find((r) => r.status === 'running')!
  await jobs.control({ id: item.id, revision: item.revision, workspaceId: scope, action: 'cancel' })
  await expect.poll(() => scan.mock.calls.length).toBe(3)
  for (const done of finish) done()
  await expect.poll(async () => (await jobs.list(scope)).map((r) => r.status).sort()).toEqual(['cancelled', 'done', 'done'])
})
it('joins selected current reports only after confirmed settlement and exposes terminal failures', () => {
  const data = {
    works: ['a', 'b', 'c'].map((id) => ({
      id,
      title: id,
      closedAt: null,
      latestExecutionId: id,
      latestReportId: id,
      assignment: { inputId: id, revision: 2 },
    })),
    deliveries: [],
    reports: ['a', 'b'].map((id) => ({
      id,
      workId: id,
      executionId: id,
      summary: id + ' report',
      kind: 'ready',
      assignmentRevision: 2,
      availableInputIds: [id],
    })),
  } as unknown as SuperAgentSnapshot
  const schedule = {
    entries: ['a', 'b'].map((workId) => ({
      workId,
      inputId: workId,
      status: 'ready',
      executionId: workId,
      occupiesSlot: false,
    })),
  } as SuperAgentScheduleSnapshot
  const read = () => joinReports(['a', 'b'], data, schedule)
  expect(read()).toMatchObject({ status: 'done', output: expect.stringContaining('b report') })
  schedule.entries[1].occupiesSlot = true
  expect(read()).toBeUndefined()
  schedule.entries[1].occupiesSlot = false
  data.deliveries.push({ workId: 'b', executionId: 'b', inputId: 'late', status: 'delivered' } as never)
  expect(read()).toBeUndefined()
  data.reports[1].availableInputIds!.push('late')
  expect(read()?.reports[1]).toMatchObject({ workId: 'b', reportId: 'b', revision: 2 })
  data.reports[1].kind = 'failure'
  schedule.entries[1].status = 'idle'
  expect(read()?.status).toBe('failed')
  schedule.entries[1].status = 'ready'
  data.reports[1].assignmentRevision = 1
  expect(read()).toBeUndefined()
  schedule.entries[1].status = 'interrupted'
  expect(read()?.status).toBe('failed')
  schedule.entries[1].status = 'closed'
  schedule.entries[1].occupiesSlot = true
  expect(read()).toBeUndefined()
  schedule.entries[1].occupiesSlot = false
  expect(read()?.status).toBe('cancelled')
  schedule.entries[0].status = 'failed'
  expect(read()?.status).toBe('failed')
})
