// Note: .agents/notes/agent/superagent/superagent-interface.md
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { WorkerInboxItem } from '../../../shared/ipc/superagent'
import type { SuperAgentSnapshot } from '../../../shared/superagent'
import type { SuperAgentScheduleEntry } from '../../../shared/superagent-scheduling'
import type { SuperAgentWorkerSnapshot } from '../../../shared/superagent-worker'
import { SerialQueue } from '../../lib/atomic-file'
import { SuperAgentLifecycleStore, type SuperAgentLifecycleEntry } from './lifecycle-store'
import { SuperAgentSchedulingStore } from './scheduling-store'
import { hashText, writeRecordAtomic } from './persistence'
import type { SuperAgentService } from './service'

type Result = Omit<WorkerInboxItem, 'deliver' | 'retryAt' | 'receivedAt' | 'readAt'>
type WorkerState = Pick<SuperAgentWorkerSnapshot, 'workspaceId' | 'workId' | 'executionId' | 'phase' | 'restored' | 'stopConfirmed' | 'diagnostic'>

/** Derive from durable facts. No time since last output can establish loss of ownership. */
export function workerResults(records: SuperAgentSnapshot, root: string, entries: SuperAgentScheduleEntry[],
  lifecycle: SuperAgentLifecycleEntry[], snapshots: WorkerState[]): Result[] {
  const { workspaceId } = records
  const byWork = <T extends { workspaceId: string; workId: string }>(rows: T[]) =>
    new Map(rows.filter(row => row.workspaceId === workspaceId).map(row => [row.workId, row]))
  const queue = byWork(entries), registry = byWork(lifecycle), workers = byWork(snapshots)
  const inputs = new Map(records.inputs.map(input => [input.id, input]))
  const reports = new Map(records.reports.map(report => [report.id, report]))
  const cancelled = new Set(records.deliveries.filter(row => row.status === 'cancelled').map(row => [row.workId, row.inputId].join('/')))
  const results: Result[] = []
  for (const work of records.works) {
    if (work.closedAt !== null || work.workspacePath !== root || work.workspaceId !== workspaceId) continue
    const workId = work.id, executionId = work.latestExecutionId
    const current = <T extends { executionId?: string }>(row?: T) => row?.executionId && row.executionId !== executionId ? undefined : row
    const entry = current(queue.get(workId)), saved = current(registry.get(workId)), native = current(workers.get(workId))
    const state = native ?? saved
    const status = entry?.status
    if (status && ['closed', 'stopped', 'stopping', 'cancelled', 'queued', 'paused'].includes(status)) continue
    const waiting = status === 'blocked' || status === 'awaiting-approval'
    const newAdmission = entry && !entry.executionId && entry.inputId !== work.sourceInputId
    // Process shutdown also records 'stopped' when the app quits. An explicit stop belongs to the queue.
    if (!entry && [native, saved].some(row => row?.phase === 'stopping' || row?.phase === 'stopped')) continue
    const input = inputs.get(entry?.inputId ?? work.assignment?.inputId ?? work.sourceInputId)
    if (!input || input.workspaceId !== workspaceId || cancelled.has([workId, input.id].join('/'))) continue
    const conversationId = input.conversationId
    const base = { workspaceId, workId, conversationId, title: work.title }
    const idFor = (...cause: unknown[]) => 'superagent-inbox:' + hashText(JSON.stringify([workspaceId, workId, conversationId, ...cause]))
    const report = work.latestReportId && reports.get(work.latestReportId)
    if (!waiting && report && report.workId === workId && report.workspaceId === workspaceId && report.executionId === executionId
      && (report.assignmentRevision === undefined || !work.assignment || report.assignmentRevision === work.assignment.revision)
      && (input.id === work.sourceInputId || report.availableInputIds?.includes(input.id)
        || (report.assignmentRevision !== undefined && work.assignment?.inputId === input.id))) {
      if (work.questionResponses?.some(answer => answer.reportId === report.id)) continue
      results.push({ ...base, id: idFor('report', report.id), kind: report.kind, summary: report.summary,
        resourceId: report.resourceId, createdAt: report.receivedAt })
      continue
    }

    // An in-process Worker outranks stale recovery records, even during a long, silent tool call.
    const live = native && !native.restored && !native.stopConfirmed
    if (!waiting && live && native.phase !== 'failed' && native.phase !== 'interrupted') continue
    const phase = newAdmission ? undefined : state?.phase
    const kind = waiting ? status : status === 'failed' || phase === 'failed' ? 'failure'
      : status === 'interrupted' || phase === 'interrupted' || (!entry && !native && saved && !saved.stopConfirmed && phase !== 'ready')
        ? 'interrupted' : undefined
    if (!kind) continue
    results.push({ ...base, id: idFor(kind, entry?.order, input.id, entry?.executionId ?? executionId),
      kind, summary: entry?.diagnostic ?? state?.diagnostic ?? '', createdAt: entry?.updatedAt ?? saved?.updatedAt ?? work.updatedAt })
  }
  return results.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
}

/** The engine normalizes even 'stopping' to 'interrupted' on startup. Only use the exact
 * published revision to veto a notification, never to grant execution or reconstruct a job. */
async function readQueue(ledger: SuperAgentSchedulingStore, workspaceId: string) {
  const { entries, revision } = await ledger.snapshot()
  const interrupted = entries.filter(row => row.workspaceId === workspaceId && row.status === 'interrupted')
  if (!interrupted.length) return entries
  const raw = JSON.parse(await readFile(ledger.path, 'utf8'))
  if (raw.revision !== revision) return entries
  for (const row of interrupted) {
    if (raw.entries.some((saved: SuperAgentScheduleEntry) => saved.workspaceId === workspaceId && saved.workId === row.workId
      && saved.executionId === row.executionId && saved.inputId === row.inputId && saved.status === 'stopping')) row.status = 'stopping'
  }
  return entries
}

const itemId = z.string().regex(/^superagent-inbox:[a-f0-9]{64}$/)
const time = z.number().int().nonnegative().safe()
const receipt = z.object({
  id: itemId, attempts: z.number().int().min(0).max(3), retryAt: time.optional(),
  receivedAt: time.optional(), readAt: time.optional(),
}).strict()
const document = z.object({ version: z.literal(1), receipts: z.array(receipt) }).strict()
const ackSchema = z.object({ received: z.array(itemId), read: z.array(itemId) }).strict()
type Receipt = z.infer<typeof receipt>

/** Only hashes and receipts live here. A crash before the first write is covered by the next projection. */
export class WorkerInbox {
  private readonly queue = new SerialQueue()
  constructor(private readonly directory: string, private readonly snapshot: (id: string) => Promise<SuperAgentSnapshot>,
    private readonly active: () => SuperAgentService | undefined, private readonly now = Date.now) {}

  private path(id: string) { return join(this.directory, 'inbox', hashText(id) + '.json') }

  private async receipts(id: string) {
    let data: string
    try { data = await readFile(this.path(id), 'utf8') }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map<string, Receipt>()
      throw error
    }
    const { receipts } = document.parse(JSON.parse(data))
    return new Map(receipts.map(row => [row.id, row]))
  }

  private save(id: string, receipts: Map<string, Receipt>) {
    return writeRecordAtomic(this.path(id), JSON.stringify({ version: 1, receipts: [...receipts.values()] }))
  }

  list(id: string, root: string): Promise<WorkerInboxItem[]> {
    return this.queue.run(async () => {
      const records = await this.snapshot(id)
      if (!records.works.length) return []
      // A fresh scheduling store interprets running entries as interrupted. Reuse the owner's ledger when live.
      const ledger = this.active()?.scheduler?.ledger ?? new SuperAgentSchedulingStore(this.directory)
      const [entries, lifecycle, receipts] = await Promise.all([
        readQueue(ledger, id), new SuperAgentLifecycleStore(this.directory).snapshot(), this.receipts(id),
      ])
      const results = workerResults(records, root, entries, lifecycle, this.active()?.workers?.snapshots(id) ?? [])
      const now = this.now()
      let changed = false
      const items = results.map(result => {
        const row: Receipt = receipts.get(result.id) ?? { id: result.id, attempts: 0 }
        const deliver = row.receivedAt === undefined && row.attempts < 3 && (row.retryAt ?? 0) <= now
        if (deliver) {
          row.attempts++
          row.retryAt = row.attempts === 1 ? now + 1000 : row.attempts === 2 ? now + 5000 : undefined
          receipts.set(row.id, row)
          changed = true
        }
        return { ...result, deliver, retryAt: row.retryAt, receivedAt: row.receivedAt, readAt: row.readAt }
      })
      if (changed) await this.save(id, receipts)
      return items
    })
  }

  acknowledge(id: string, value: unknown) {
    const ack = ackSchema.parse(value)
    return this.queue.run(async () => {
      const receipts = await this.receipts(id), now = this.now()
      const read = new Set(ack.read)
      let changed = false
      for (const key of new Set([...ack.received, ...read])) {
        const row = receipts.get(key)
        if (!row) continue
        if (row.receivedAt === undefined) { row.receivedAt = now; delete row.retryAt; changed = true }
        if (read.has(key) && row.readAt === undefined) { row.readAt = now; changed = true }
      }
      if (changed) await this.save(id, receipts)
      return changed
    })
  }
}
