// weave:agent-superagent-parallel-processing
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { canonicalDirectory, controlledGit, sameLocation } from '../../git/controlled-worktree'
import { SerialQueue } from '../../lib/atomic-file'
import { hashText, writeRecordAtomic } from './persistence'
import { identity } from './schema'
import { executableNodes, prepareProposal, requestSchema } from './parallel-plan'
import type { DesktopSuperAgentService } from './desktop-service'
import type { ParallelActivity, ParallelControl, ParallelRequest } from '../../../shared/parallel-work'
import type { SuperAgentScheduleSnapshot } from '../../../shared/superagent-scheduling'
import type { SuperAgentSnapshot } from '../../../shared/superagent'
import { superAgentSignal } from './host'

const uuid = z.string().uuid()
const record = z
  .object({
    id: uuid,
    inputId: uuid,
    workspaceId: identity,
    conversationId: identity,
    createdAt: z.number(),
    revision: z.number().int().nonnegative(),
    request: requestSchema,
    workflowId: uuid.optional(),
    status: z.enum(['proposed', 'queued', 'running', 'waiting', 'cancelling', 'cancelled', 'done', 'failed', 'unknown']),
    reports: z
      .array(z.object({ workId: uuid, reportId: uuid, executionId: uuid, revision: z.number().int() }).strict())
      .max(8)
      .optional(),
    targetTitle: z.string().optional(),
    output: z.string().optional(),
    dismissed: z.boolean().optional(),
  })
  .strict()
type Row = z.infer<typeof record>
const controls = record
  .pick({ id: true, workspaceId: true, revision: true })
  .extend({ action: z.enum(['cancel', 'approve', 'dismiss']) })
  .strict()
const terminal = new Set(['done', 'failed', 'cancelled', 'unknown'])

export function joinReports(ids: string[], data: SuperAgentSnapshot, schedule: SuperAgentScheduleSnapshot) {
  const rows: string[] = []
  const reports: NonNullable<ParallelActivity['reports']> = []
  let failed = false
  let closed = false
  for (const id of ids) {
    const work = data.works.find((item) => item.id === id)
    if (!work) throw new Error('Unknown work in this project')
    const state = schedule.entries.find((entry) => entry.workId === id)
    const report = data.reports.find((item) => item.id === work.latestReportId && item.workId === id)
    if (state?.occupiesSlot && (work.closedAt !== null || ['stopped', 'closed', 'cancelled'].includes(state.status))) return
    if (work.closedAt !== null || state?.status === 'closed') {
      closed = true
      rows.push(work.title + ' · closed')
      continue
    }
    if (state && ['failed', 'cancelled', 'interrupted', 'stopped', 'blocked'].includes(state.status)) {
      failed = true
      rows.push(work.title + ' · ' + state.status + ' ' + (state.diagnostic ?? ''))
      continue
    }
    if (
      !state ||
      !report ||
      report.kind === 'question' ||
      report.executionId !== work.latestExecutionId ||
      report.executionId !== state.executionId ||
      !work.assignment ||
      report.assignmentRevision !== work.assignment.revision ||
      !report.availableInputIds?.includes(work.assignment.inputId) ||
      !report.availableInputIds.includes(state.inputId) ||
      data.deliveries.some(
        (item) =>
          item.workId === id &&
          (['pending', 'unknown'].includes(item.status) ||
            (item.executionId === report.executionId &&
              item.status !== 'cancelled' &&
              !report.availableInputIds!.includes(item.inputId))),
      )
    )
      return
    const failure = report.kind === 'failure'
    if (!(failure && state.status === 'idle') && (state.status !== 'ready' || state.occupiesSlot)) return
    failed ||= failure
    rows.push(work.title + ' · ' + report.kind + ' · v' + report.assignmentRevision + ' · ' + report.summary)
    reports.push({ workId: id, reportId: report.id, executionId: report.executionId, revision: work.assignment.revision })
  }
  const status = failed ? 'failed' : closed ? 'cancelled' : 'done'
  return { status, output: rows.join('\n\n'), reports } as const
}

/** Read-only project inventory. No shell, source contents, ignored files, or user-provided command. */
export async function scanTracked(root: string, filter: string, signal: AbortSignal) {
  const cwd = await canonicalDirectory(root)
  signal.throwIfAborted()
  const files = await controlledGit(cwd, ['ls-files', '--cached', '-z', '--', '.'], { signal, timeout: 120000 })
  const needle = filter.toLowerCase()
  const paths: string[] = []
  let count = 0,
    characters = 0
  // Keep the JSON intact even for deeply nested paths. Never return file contents.
  for (const file of files.split('\0')) {
    if (!file || !file.toLowerCase().includes(needle)) continue
    count++
    if (paths.length >= 100 || characters > 30000) continue
    characters += JSON.stringify(file).length + 6
    if (characters <= 30000) paths.push(file)
  }
  signal.throwIfAborted()
  return JSON.stringify({ count, truncated: count > paths.length, paths }, null, 2)
}

export class ParallelActivities {
  private queue = new SerialQueue()
  private data = new Map<string, Row[]>()
  private listeners = new Set<(workspaceId: string) => void>()
  private active = new Map<string, AbortController>()
  private tasks = new Set<Promise<void>>()
  private checking = new Set<string>()
  private dirty = new Set<string>()
  private shutdown = new AbortController()
  private unsubscribe: (() => void)[] = []
  constructor(
    private host: DesktopSuperAgentService,
    private scan = scanTracked,
  ) {}

  subscribe(listener: (workspaceId: string) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private path(scope: string) {
    return join(this.host.store.directory, 'parallel', hashText(identity.parse(scope)) + '.json')
  }
  private async load(scope: string) {
    const cached = this.data.get(scope)
    if (cached) return cached
    let rows: Row[] = []
    try {
      rows = z.array(record).parse(JSON.parse(await readFile(this.path(scope), 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    for (const row of rows) {
      if (row.workspaceId !== scope) throw new Error('Parallel activity workspace mismatch')
      if (!terminal.has(row.status) && row.status !== 'proposed') {
        row.status = 'unknown'
        row.revision++
      }
    }
    this.data.set(scope, rows)
    return rows
  }
  private async commit(scope: string, row: Row) {
    const rows = await this.load(scope)
    const next = [...rows.filter((item) => item.id !== row.id), record.parse(row)]
    await writeRecordAtomic(this.path(scope), JSON.stringify(next))
    this.data.set(scope, next)
    for (const fn of this.listeners) fn(scope)
    return structuredClone(row)
  }
  list(scope: string): Promise<ParallelActivity[]> {
    return this.queue.run(async () => structuredClone((await this.load(scope)).filter((item) => !item.dismissed)))
  }
  private signal(scope: string) {
    return AbortSignal.any([
      this.shutdown.signal,
      ...[superAgentSignal(scope), this.host.activation?.signal, this.host.removal?.admission.signal].filter(
        (s): s is AbortSignal => !!s,
      ),
    ])
  }
  private async origin(scope: string, inputId: string, forPlan = false) {
    const records = await this.host.snapshot(scope)
    const input = records.inputs.find((row) => row.id === inputId)
    if (
      !input ||
      !sameLocation(
        await canonicalDirectory(input.workspacePath),
        await canonicalDirectory(await this.host.projectRoot(scope)),
      )
    )
      throw new Error('Workspace or originating input changed')
    if (
      forPlan &&
      (input.status === 'routed' ||
        records.works.some((work) => work.sourceInputId === input.id) ||
        records.deliveries.some((row) => row.inputId === input.id) ||
        records.inputs.some((other) => other.conversationId === input.conversationId && other.sequence > input.sequence))
    )
      throw new Error('This request was assigned or superseded. Review the current request.')
    return input
  }
  async assertCanDispatch(scope: string, inputId: string) {
    const claimed = await this.queue.run(async () =>
      (await this.load(scope)).some((row) => row.inputId === inputId && row.request.kind === 'plan'),
    )
    if (claimed) throw new Error('A plan already exists for this request. Wait for a new user instruction.')
  }
  private async targetFlow(scope: string, workflowId: string) {
    const flow = (await this.host.workflowSnapshot(scope)).workflows.find((item) => item.id === workflowId)
    if (!flow) throw new Error('Workflow unavailable')
    // Workflows predate scope declarations. Reuse only previously approved assignments
    // whose actual goal still matches the one the desktop submitted, including dismissed cards.
    const accepted = await this.queue.run(async () =>
      (await this.load(scope)).flatMap((row) =>
        row.status === 'done' && row.workflowId === flow.id && row.request.kind === 'plan' ? row.request.nodes : [],
      ),
    )
    const nodes = flow.nodes.map((node) => {
      const assigned = accepted.find((item) => item.key === node.key)
      if (!assigned?.writePaths || executableNodes([assigned])[0].goal !== node.goal) return node
      return { ...node, writePaths: assigned.writePaths }
    })
    return { ...flow, nodes }
  }
  async submit(scope: string, inputId: string, value: ParallelRequest, signal: AbortSignal) {
    this.host.removal?.assertAccepting()
    const input = await this.origin(scope, inputId, value.kind === 'plan')
    let request = requestSchema.parse(value)
    let targetTitle: string | undefined
    if (request.kind === 'plan') {
      const change = request.change
      const flow = change && (await this.targetFlow(scope, change.workflowId))
      request = await prepareProposal(request, flow, this.host.orchestration, signal)
      targetTitle = flow?.title
    }
    if (request.kind === 'join') {
      const records = await this.host.snapshot(scope)
      if (
        new Set(request.workIds).size !== request.workIds.length ||
        !request.workIds.every((id) => records.works.some((w) => w.id === id))
      )
        throw new Error('Invalid report targets')
    }
    const row = await this.queue.run(async () => {
      const rows = await this.load(scope)
      const previous = rows.find(
        (item) => item.inputId === inputId && JSON.stringify(item.request) === JSON.stringify(request),
      )
      if (previous) return structuredClone(previous)
      signal.throwIfAborted()
      this.signal(scope).throwIfAborted()
      if (request.kind === 'plan') {
        if (rows.some((item) => item.inputId === inputId && item.request.kind === 'plan'))
          throw new Error('Only one proposal per request is allowed')
        for (const old of rows.filter(
          (item) => item.conversationId === input.conversationId && item.status === 'proposed',
        )) {
          await this.commit(scope, { ...old, revision: old.revision + 1, status: 'cancelled' })
        }
      }
      if ((await this.load(scope)).filter((item) => !terminal.has(item.status)).length >= 32)
        throw new Error('Too many pending activities')
      return this.commit(scope, {
        id: randomUUID(),
        conversationId: input.conversationId,
        workspaceId: scope,
        inputId,
        request,
        targetTitle,
        revision: 1,
        createdAt: Date.now(),
        status: request.kind === 'plan' ? 'proposed' : request.kind === 'join' ? 'waiting' : 'queued',
      })
    })
    if (row.status === 'queued') this.pump()
    if (row.status === 'waiting') {
      if (!this.unsubscribe.length) {
        this.unsubscribe.push(this.host.store.subscribe((event) => this.check(event.workspaceId)))
        if (this.host.scheduler) this.unsubscribe.push(this.host.scheduler.subscribe((id) => this.check(id)))
      }
      this.check(scope)
    }
    return row
  }
  private track(task: Promise<void>) {
    this.tasks.add(task)
    void task.catch((error) => console.error('SuperAgent activity failed', error)).finally(() => this.tasks.delete(task))
  }
  private check(scope: string) {
    if (this.shutdown.signal.aborted || !this.data.get(scope)?.some((row) => row.status === 'waiting')) return
    if (this.checking.has(scope)) {
      this.dirty.add(scope)
      return
    }
    this.checking.add(scope)
    this.track(
      this.refresh(scope).finally(() => {
        this.checking.delete(scope)
        if (this.dirty.delete(scope)) this.check(scope)
      }),
    )
  }
  private async refresh(scope: string) {
    const selected = this.data.get(scope)?.filter((row) => row.status === 'waiting') ?? []
    let snapshot: [SuperAgentSnapshot, SuperAgentScheduleSnapshot]
    try {
      snapshot = await Promise.all([this.host.snapshot(scope), this.host.scheduleSnapshot(scope)])
      this.signal(scope).throwIfAborted()
    } catch (error) {
      for (const row of selected) await this.finish(row, 'failed', String(error))
      return
    }
    // A missing target in one join must not invalidate an unrelated wait.
    for (const row of selected) {
      if (row.request.kind !== 'join') continue
      let result
      try {
        result = joinReports(row.request.workIds, ...snapshot)
      } catch (error) {
        await this.finish(row, 'failed', String(error))
        continue
      }
      if (result) await this.finish(row, result.status, result.output, undefined, result.reports)
    }
  }
  private finish(row: Row, status: Row['status'], output?: string, workflowId?: string, reports?: Row['reports']) {
    return this.queue.run(async () => {
      const current = (await this.load(row.workspaceId)).find((item) => item.id === row.id)
      if (!current || terminal.has(current.status) || current.dismissed) return
      // A new delivery or schedule update arrived during the two reads. Recompute on the next check.
      if (current.status === 'waiting' && this.dirty.has(row.workspaceId)) return
      const cancelled = current.status === 'cancelling'
      return this.commit(row.workspaceId, {
        ...current,
        revision: current.revision + 1,
        status: cancelled ? 'cancelled' : status,
        output: cancelled ? undefined : output?.slice(0, 32000),
        workflowId,
        reports,
      })
    })
  }
  private pump() {
    if (this.shutdown.signal.aborted) return
    const queued = [...this.data.values()]
      .flat()
      .filter((item) => item.status === 'queued' && !this.active.has(item.id))
      .sort((a, b) => a.createdAt - b.createdAt)
    for (const row of queued) {
      if (this.active.size >= 2) break
      const controller = new AbortController()
      this.active.set(row.id, controller)
      this.track(
        this.run(row, controller.signal).finally(() => {
          this.active.delete(row.id)
          // Do not spin when even the transition out of queued cannot be persisted.
          if (!this.data.get(row.workspaceId)?.includes(row)) this.pump()
        }),
      )
    }
  }
  private async run(row: Row, abort: AbortSignal) {
    const scope = row.workspaceId
    const signal = AbortSignal.any([abort, this.signal(scope)])
    try {
      const started = await this.queue.run(async () => {
        if (!this.data.get(scope)?.includes(row)) return
        signal.throwIfAborted()
        return this.commit(scope, { ...row, status: 'running', revision: row.revision + 1 })
      })
      if (!started || row.request.kind !== 'scan') return
      const input = await this.origin(scope, row.inputId)
      const output = await this.scan(input.workspacePath, row.request.filter, signal)
      signal.throwIfAborted()
      await this.finish(row, 'done', output)
    } catch (error) {
      await this.finish(row, signal.aborted ? 'cancelled' : 'failed', String(error))
    }
  }
  control(value: ParallelControl) {
    const task = this.applyControl(value)
    this.tasks.add(task)
    const remove = () => this.tasks.delete(task)
    void task.then(remove, remove)
    return task
  }
  private async applyControl(value: ParallelControl) {
    const { workspaceId: scope, id, revision, action } = controls.parse(value)
    if (action === 'approve') this.host.removal?.assertAccepting()
    const signal = this.signal(scope)
    const row = await this.queue.run(async () => {
      const current = (await this.load(scope)).find((item) => item.id === id)
      if (!current || current.revision !== revision || current.dismissed)
        throw new Error('Activity changed. Review its current state.')
      signal.throwIfAborted()
      const next = { ...current, revision: revision + 1 }
      if (action === 'dismiss' && terminal.has(current.status)) return this.commit(scope, { ...next, dismissed: true })
      if (action === 'approve' && current.status === 'proposed') return this.commit(scope, { ...next, status: 'running' })
      if (action === 'cancel' && ['proposed', 'queued', 'waiting', 'running'].includes(current.status)) {
        if (current.status === 'running' && current.request.kind !== 'scan') throw new Error('Plan already submitted')
        const saved = await this.commit(scope, {
          ...next,
          status: current.status === 'running' ? 'cancelling' : 'cancelled',
        })
        this.active.get(id)?.abort()
        return saved
      }
      throw new Error('Invalid activity control')
    })
    if (action !== 'approve' || row.request.kind !== 'plan') return
    const plan = row.request
    let submitted = false
    try {
      await this.origin(scope, row.inputId, true)
      const nodes = executableNodes(plan.nodes)
      signal.throwIfAborted()
      const change = plan.change
      let flow
      if (change) {
        const original = await this.targetFlow(scope, change.workflowId)
        if (!this.host.workflows) throw new Error('Workflow unavailable')
        if (JSON.stringify(await prepareProposal(plan, original, this.host.orchestration, signal)) !== JSON.stringify(plan))
          throw new Error('Review changed dependencies')
        for (const node of nodes) node.workerBackend = await this.host.parallelBackend(node.workerBackend)
        signal.throwIfAborted()
        const { input } = await this.host.submitInput({
          workspaceId: scope,
          conversationId: original.conversationId,
          eventId: id,
          text: JSON.stringify({ approvedChange: plan, source: row.inputId }),
        })
        submitted = true
        flow = await this.host.workflows.amend(
          { ...change, workspaceId: scope, inputId: input.id, eventId: id, reason: plan.reason, add: nodes },
          signal,
        )
      } else {
        submitted = true
        flow = await this.host.createWorkflow(
          scope,
          { inputId: row.inputId, key: 'parallel-' + id, title: plan.title, goal: plan.goal, nodes, maxRepairRounds: 0 },
          signal,
        )
      }
      await this.finish(row, flow.state === 'blocked' ? 'failed' : 'done', flow.diagnostic, flow.id)
    } catch (error) {
      await this.finish(row, submitted ? 'unknown' : 'failed', String(error))
      throw error
    }
  }
  async close() {
    this.shutdown.abort()
    for (const fn of this.unsubscribe) fn()
    await Promise.allSettled(this.tasks)
    await this.queue.run(async () => {})
    this.listeners.clear()
  }
}
