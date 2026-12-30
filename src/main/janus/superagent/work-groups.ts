// weave:agent-superagent-continuity
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { orderedQueue } from '@janus-agent/janus-agent/superagent/queue-policy'
import { SerialQueue } from '../../lib/atomic-file'
import { sameLocation } from '../../git/controlled-worktree'
import { hashText, writeRecordAtomic } from './persistence'
import { identity } from './schema'
import { superAgentSignal } from './host'
import { changedFiles, sameVersion, pinVersion } from './work-versions'
import { analysisRoute, isAnalysis } from './worker-access'
import { assertIdle, groupControl, groupPlan, groupRecord, historyAction, prepareGroupSteps, validateSteps,
  type GroupRecord, type Member } from './work-group-plan'
import { ancestors, checkAccess, collectResult, dependencies, followsLocalFiles, instruction, previousWriter, StaleResult, verifyHandoff, verifyResults } from './work-group-results'
import type { ReportReviewer } from '@janus-agent/janus-agent/superagent/reviews'
import type { DesktopSuperAgentService } from './desktop-service'
import type { SuperAgentWork } from '../../../shared/superagent'
import { canRestrictGroup, type WorkGroup } from '../../../shared/work-continuity'

const disk = z.object({ version: z.literal(1), groups: z.array(groupRecord) }).strict()
const eventKey = (group: GroupRecord, step: Member) => 'work-group:' + group.id + ':' + step.key + (step.previousInputs?.length ? ':' + step.previousInputs.length : '')
type Origin = { conversationId: string; eventId: string; text: string; workspaceId?: string; inputId?: string }
const dependencyBlocked = 'Required work did not produce a current result.'

function closeStep(step: Member) {
  step.state = 'cancelled'
  step.stopReason = 'closed'
  delete step.diagnostic
}

// Steps are in dependency order. Only skip unstarted descendants of a close.
// An independent failure must still reach the user.
function skipClosedBranches(group: GroupRecord) {
  if (!group.steps.some(step => step.stopReason === 'closed')) return
  for (const step of group.steps) {
    const unstarted = step.state === 'waiting' || (step.state === 'blocked' && step.diagnostic === dependencyBlocked)
    if (!unstarted || step.workId || step.inputId) continue
    const prior = dependencies(group, step)
    if (prior.some(n => n.state === 'cancelled') && !prior.some(n => ['blocked', 'unknown', 'stale'].includes(n.state))) {
      step.state = 'cancelled'
      delete step.diagnostic
    }
  }
  if (group.steps.every(n => n.state === 'done' || n.state === 'cancelled')) group.state = 'cancelled'
}

function legacyClose(step: Member) {
  return step.state === 'blocked' && step.workId && step.failureRevision === undefined &&
    step.diagnostic?.trimEnd().endsWith(' · closed')
}

// Only an explicitly failed launch and its unstarted dependents may be retried.
// Missing receipts, superseded evidence and other blocked branches need review.
function failedStep(group: GroupRecord) {
  if (group.state !== 'blocked' || group.steps.some(step => !['done','blocked'].includes(step.state))) return
  const blocked = group.steps.filter(step => step.state === 'blocked')
  const failed = blocked.find(step => step.failureRevision !== undefined)
  if (!failed?.workId || !failed.inputId || !['new','reference'].includes(failed.action)) return
  if (blocked.some(step => step !== failed &&
    (step.inputId || step.workId || !ancestors(group, step).includes(failed)))) return
  return failed
}

function view(record: GroupRecord): WorkGroup {
  const { id, title, revision, conversationId, updatedAt, createdAt, state, parentId } = record
  return { id, title, revision, conversationId, updatedAt, createdAt, state, parentId, review: structuredClone(record.review),
    ...(failedStep(record) && { retryable: true }),
    steps: record.steps.map(({ inputId: _id, root: _root, sourceRoot: _source, previousInputs: _previous, failureRevision: _failure, ...step }) => structuredClone(step)) }
}

function markStale(group: GroupRecord, error: StaleResult) {
  for (const step of group.steps) {
    if (step.state === 'done' && (step.key === error.key || dependencies(group, step).some(dep => dep.state === 'stale'))) {
      step.state = 'stale'
      step.diagnostic = error.message.slice(0, 1000)
    }
  }
}

/** An approved group coordinates independent, project-owned dispatches. Only this process's
 * confirmed runs are live. Persist the intent before each effect; never guess a lost receipt. */
export class WorkGroups {
  private queue = new SerialQueue()
  private rows?: GroupRecord[]
  private fault?: Error
  private closing = new AbortController()
  private wakePending = false
  private reviewers = new Map<string, ReportReviewer>()
  private listeners = new Set<() => void>()
  private subscriptions: (() => void)[] = []
  private readonly file: string
  constructor(private host: DesktopSuperAgentService) {
    this.file = join(host.store.directory, 'work-groups.json')
    this.subscriptions.push(host.store.subscribe(change => {
      this.wake(change.workspaceId)
      if (['execution', 'delivery', 'report'].includes(change.kind) && this.rows?.some(group =>
        group.state === 'completed' && group.steps.some(node => node.workspaceId === change.workspaceId))) {
        for (const notify of this.listeners) notify()
      }
    }))
    if (host.scheduler) this.subscriptions.push(host.scheduler.subscribe(scope => this.wake(scope)))
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  registerReviewer(conversationId: string, reviewer: ReportReviewer) {
    this.reviewers.delete(conversationId)
    if (this.reviewers.size >= 24) this.reviewers.delete(this.reviewers.keys().next().value!)
    this.reviewers.set(conversationId, reviewer)
  }
  private signal(group?: GroupRecord, signal?: AbortSignal) {
    return AbortSignal.any([this.closing.signal, signal, this.host.activation?.signal, this.host.removal?.admission.signal,
      ...(group?.steps.flatMap(node => [superAgentSignal(node.workspaceId), node.source && superAgentSignal(node.source.workspaceId)]) ?? []),
    ].filter((s): s is AbortSignal => !!s))
  }
  private async load() {
    if (this.fault) throw this.fault
    if (this.rows) return this.rows
    let rows: GroupRecord[] = []
    try {
      rows = disk.parse(JSON.parse(await readFile(this.file, 'utf8'))).groups
      if (new Set(rows.map(r => r.id)).size !== rows.length) throw new Error('Duplicate work group identity')
      for (const row of rows) {
        const order = validateSteps(row.steps)
        if (row.steps.some((member, index) => member.key !== order[index])) throw new Error('Invalid saved dependency order')
        if (row.state !== 'running') continue
        row.state = 'interrupted'
        row.revision++
        for (const node of row.steps) if (node.state === 'dispatching') node.state = 'unknown'
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    this.rows = rows
    return rows
  }
  private async save(group: GroupRecord) {
    const rows = await this.load()
    group.revision++
    group.updatedAt = Date.now()
    const next = rows.filter(item => item.id !== group.id)
    next.push(groupRecord.parse(group))
    try { await writeRecordAtomic(this.file, JSON.stringify({ version: 1, groups: next })) }
    catch (error) {
      this.fault = new Error('Group storage outcome unknown. Reopen to inspect records. ' + String(error))
      throw this.fault
    }
    this.rows = next
    for (const notify of this.listeners) notify()
  }
  async list(): Promise<WorkGroup[]> {
    const rows = await this.queue.run(() => this.load())
    const allowed = await this.host.workspaceDirectory?.() ?? []
    const visible = (id: string, root?: string) => !!root && allowed.some(p => p.id === id && sameLocation(p.path, root))
    const groups = rows.filter(group => group.steps.every(n => visible(n.workspaceId, n.root)
      && (!n.source || visible(n.source.workspaceId, n.sourceRoot))))
    // A later supplement supersedes a delivered result without erasing its original
    // evidence. This read-only projection survives restart and never starts a scheduler.
    const scopes = new Set(groups.flatMap(row => row.steps.filter(step => row.state === 'completed' || legacyClose(step))
      .map(n => n.workspaceId)))
    const latest = new Map<string, SuperAgentWork>()
    for (const scope of scopes) {
      for (const work of (await this.host.store.snapshot(scope)).works)
        latest.set(JSON.stringify([scope, work.id]), work)
    }
    const result = groups.map(value => {
      // Older hosts saved the join output as an Error. Match its exact format
      // against the original work, which may have a different title from the step.
      if (value.state === 'blocked' && value.steps.some(legacyClose)) {
        const group = structuredClone(value)
        for (const step of group.steps) {
          if (!legacyClose(step)) continue
          const work = latest.get(JSON.stringify([step.workspaceId, step.workId]))
          if (work && step.diagnostic?.trimEnd() === 'Error: ' + work.title + ' · closed') closeStep(step)
        }
        skipClosedBranches(group)
        return view(group)
      }
      if (value.state !== 'completed') return view(value)
      const group = structuredClone(value)
      for (const n of group.steps) {
        if (!n.result) continue
        const work = latest.get(JSON.stringify([n.workspaceId, n.workId]))
        if (work?.latestExecutionId === n.result.executionId && work.latestReportId === n.result.reportId &&
            work.assignment?.revision === n.result.assignmentRevision) continue
        markStale(group, new StaleResult(n.key, 'This work has a newer assignment or report.'))
        group.state = 'stale'
      }
      return view(group)
    })
    if (this.host.scheduler && result.some(group => group.state === 'running')) {
      const { entries } = await this.host.scheduler.ledger.snapshot()
      const queue = new Map(orderedQueue(entries).map((entry, index) => [entry.workId, index + 1]))
      const schedule = new Map(entries.map(entry => [entry.workId, entry]))
      for (const group of result) if (group.state === 'running') {
        for (const step of group.steps) if (step.state === 'active' && step.workId) {
          const entry = schedule.get(step.workId)
          if (entry?.workspaceId === step.workspaceId) {
            step.schedule = entry.status
            step.queuePosition = queue.get(step.workId)
          }
        }
      }
    }
    const stillAllowed = await this.host.workspaceDirectory?.() ?? []
    return result.filter(g => g.steps.every(step => [step.workspaceId, step.source?.workspaceId].every(id => !id ||
      stillAllowed.some(p => p.id === id && visible(id, p.path))))).sort((a, b) => b.updatedAt - a.updatedAt)
  }
  async forHistory(value: unknown) {
    const { workspaceId, workId, action, revision, instruction, eventId, conversationId, target, workerBackend, recipe } = historyAction.parse(value)
    const { work } = await this.host.workDetail(workspaceId, workId)
    let title = work.title.slice(0, 160)
    const extra = []
    if (recipe) {
      // The renderer can only echo a displayed id/revision. Read the definition
      // from the live service. It cannot inject paths, backends or a second scope.
      const definition = (await this.host.orchestration.recipes(this.signal())).find(item => item.id === recipe.id)
      if (!definition || definition.version !== recipe.version || definition.action !== action ||
          target !== 'current' || workerBackend || instruction.length > 5000)
        throw new Error('Historical action changed. Refresh before preparing a new plan.')
      title = (definition.label[recipe.language] + ' · ' + work.title).slice(0, 160)
      for (const [i, next] of definition.followups.entries()) {
        extra.push({ key: 'step-' + (i + 1), workspaceId, action: 'new', title: next.title[recipe.language],
          goal: next.goal[recipe.language] + '\n\n' + instruction, dependencies: [i ? 'step-' + i : 'followup'] })
      }
    }
    const previous = (await this.queue.run(() => this.load())).find(g => g.conversationId === conversationId && g.eventId === eventId)
    const parentId = previous ? previous.parentId
      : (await this.list()).find(g => g.steps.some(n => n.workspaceId === workspaceId && n.workId === workId))?.id
    return this.propose({ eventId, conversationId, text: instruction }, {
      title, parentId, steps: [{ workspaceId, key: 'followup', action, source: { workspaceId, workId, revision },
        title: instruction.slice(0, 120), goal: instruction, workerBackend, target }, ...extra],
    })
  }
  async propose(origin: Origin, value: unknown, signal?: AbortSignal) {
    const plan = groupPlan.parse(value)
    const eventId = identity.parse(origin.eventId), conversationId = identity.parse(origin.conversationId)
    const requestHash = hashText(JSON.stringify([origin.workspaceId, origin.inputId, origin.text, plan]))
    const active = this.signal(undefined, signal)
    this.host.removal?.assertAccepting()
    const existing = async () => {
      const row = (await this.load()).find(r => r.eventId === eventId && r.conversationId === conversationId)
      if (!row) return
      if (row.requestHash !== requestHash) throw new Error('This input already has a proposal. Revise it with a new request.')
      for (const member of row.steps) await checkAccess(this.host, member)
      return view(row)
    }
    const old = await this.queue.run(existing)
    if (old) return old
    if (plan.parentId && !(await this.list()).some(g => g.id === plan.parentId)) throw new Error('Unknown previous work group')
    const steps = await prepareGroupSteps(this.host, plan, active)
    return this.queue.run(async () => {
      const duplicate = await existing()
      if (duplicate) return duplicate
      if (origin.workspaceId && origin.inputId) {
        const snap = await this.host.snapshot(origin.workspaceId)
        const source = snap.inputs.find(i => i.id === origin.inputId && i.eventId === eventId && i.conversationId === conversationId)
        if (!source || source.status === 'routed' || snap.works.some(w => w.sourceInputId === source.id)
            || snap.deliveries.some(d => d.inputId === source.id)
            || (await this.host.scheduler?.ledger.snapshot())?.actions.some(row => row.inputId === source.id))
          throw new Error('This request was already assigned or has changed')
        await this.host.parallel.assertCanDispatch(origin.workspaceId, origin.inputId)
      }
      for (const member of steps) await checkAccess(this.host, member)
      active.throwIfAborted()
      const now = Date.now()
      const group: GroupRecord = { id: randomUUID(), conversationId, eventId, title: plan.title,
        parentId: plan.parentId, requestHash, revision: 0, createdAt: now, updatedAt: now, state: 'proposed', steps }
      await this.save(group)
      return view(group)
    })
  }
  async assertUnclaimed(conversationId: string, eventId: string) {
    if ((await this.queue.run(() => this.load())).some(r => r.eventId === eventId && r.conversationId === conversationId))
      throw new Error('Already proposed as a work group. Wait for explicit review.')
  }
  hasActiveHandoff(scope: string, workId: string, except?: string) {
    return !!this.rows?.some(g => g.id !== except && g.steps.some(step => {
      if (step.action !== 'handoff' || step.source?.workspaceId !== scope || step.source.workId !== workId) return false
      if (g.state === 'running' && ['dispatching', 'active'].includes(step.state)) return true
      // Cancelling further scheduling does not stop a Worker already writing the checkout.
      return !!step.workId && step.state !== 'done' && step.state !== 'stale'
        && this.host.workers?.snapshots(scope).some(row => row.workId === step.workId && !row.stopConfirmed)
    }))
  }
  assertTransferFree(scope: string, workId: string, except?: string) {
    if (this.hasActiveHandoff(scope, workId, except)) throw new Error('An engine handoff is still active for this work')
  }
  private async reconcile(group: GroupRecord) {
    const ledger = await this.host.scheduler?.ledger.snapshot()
    for (const step of group.steps) {
      if (step.state !== 'unknown' || !step.inputId) continue
      const receipt = ledger?.actions.find(row => row.workspaceId === step.workspaceId && row.inputId === step.inputId
        && row.status === 'applied' && row.kind === (['continue', 'reopen'].includes(step.action) ? step.action : 'new'))
      if (!receipt?.workId || step.workId && step.workId !== receipt.workId) continue
      const detail = await this.host.workDetail(step.workspaceId, receipt.workId)
      if (!detail.inputs.some(i => i.id === step.inputId && i.eventId === eventKey(group, step))) continue
      step.workId = receipt.workId
      step.state = 'active'
      step.diagnostic = undefined
    }
  }
  private async cancel(group: GroupRecord) {
    delete group.review
    group.state = 'cancelled'
    for (const step of group.steps) if (step.state === 'waiting') step.state = 'cancelled'
    await this.save(group)
    for (const step of group.steps) {
      if (step.state !== 'active' || !step.workId || !step.inputId) continue
      const { workspaceId, workId } = step
      const entry = (await this.host.scheduler?.ledger.snapshot())?.entries.find(n =>
        n.workspaceId === workspaceId && n.workId === workId && n.inputId === step.inputId)
      if (!entry || !['queued', 'paused'].includes(entry.status)) continue
      try {
        await this.host.controlQueue({ workspaceId, workId, action: 'cancel', expectedVersion: entry.queueVersion ?? 0 })
        step.state = 'cancelled'
      } catch (error) {
        // A concurrent launch or supplement can win the queue CAS. Never kill that execution.
        step.diagnostic = String(error).slice(0, 1000)
      }
      await this.save(group)
    }
  }
  private async recheck(node: Member) {
    await checkAccess(this.host, node)
    if (node.source) {
      const detail = ['continue', 'reopen', 'handoff'].includes(node.action)
        ? await assertIdle(this.host, node.source) : await this.host.workDetail(node.source.workspaceId, node.source.workId)
      if (detail.work.revision !== node.source.revision) throw new Error('Historical work changed. Prepare another proposal.')
    }
  }
  // Review a proposed group as a unit. No routing, scheduler startup or new
  // authority is allowed here. Refresh only changes the preview revision.
  private async reviewProposal(group: GroupRecord, refresh: boolean, signal: AbortSignal) {
    if (refresh !== !!group.review?.required) throw new Error('Work group changed. Refresh before acting.')
    const changes: NonNullable<GroupRecord['review']>['changes'] = []
    for (const node of group.steps) {
      if (node.state !== 'waiting' || node.inputId || node.workId) throw new Error('Work group has already started')
      if (node.source) this.assertTransferFree(node.source.workspaceId, node.source.workId, group.id)
      await this.recheck(node)
      await this.host.parallelBackend(node.workerBackend)
      if (previousWriter(group, node)) continue
      const before = node.target
      const after = await pinVersion(before.path, signal)
      if (sameVersion(before, after)) continue
      const reason = !sameLocation(before.path, after.path) || before.directoryIdentity !== after.directoryIdentity ||
        before.repositoryIdentity !== after.repositoryIdentity ? 'identity'
        : before.branch !== after.branch ? 'branch' : before.head !== after.head ? 'head' : 'files'
      if (reason === 'files' && followsLocalFiles(group, node)) {
        for (const step of group.steps) if (sameLocation(step.target.path, before.path)) step.target = after
        continue
      }
      // The original checkpoint is a digest, not a file snapshot. Explicitly
      // show differences relative to the commit, never claim an exact time delta.
      const files = reason === 'identity' ? [] : await changedFiles(after.path, before.head).catch(() => [])
      changes.push({ key: node.key, reason, before, after, files })
    }
    const required = !refresh || changes.some(change => change.reason === 'identity')
    if (!required) for (const { before, after } of changes) {
      for (const step of group.steps) if (sameLocation(step.target.path, before.path)) {
        step.target = after
        if (step.background?.currentChanges) {
          const base = step.background.version
          step.background.currentChanges = base ? (await changedFiles(after.path, base)).slice(0, 20) : []
        }
      }
    }
    for (const node of group.steps) await checkAccess(this.host, node)
    signal.throwIfAborted()
    if (!refresh && !changes.length) {
      delete group.review
      return true
    }
    group.review = { required, changes }
    await this.save(group)
    return false
  }
  async control(value: unknown) {
    const request = groupControl.parse(value)
    return this.queue.run(async () => {
      const row = (await this.load()).find(g => g.id === request.id)
      if (!row || row.revision !== request.revision) throw new Error('Work group changed. Refresh before acting.')
      const group = structuredClone(row)
      for (const node of group.steps) await checkAccess(this.host, node)
      if (request.action === 'verify') {
        if (group.state !== 'completed') throw new Error('Only a completed group can be checked')
        try { await verifyResults(this.host, group.steps, this.signal(group)) }
        catch (error) {
          if (!(error instanceof StaleResult)) throw error
          markStale(group, error)
          group.state = 'stale'
          await this.save(group)
          throw error
        }
        return
      }
      if (request.action === 'cancel') {
        if (!['proposed','running','interrupted','blocked'].includes(group.state)) throw new Error('Work group has ended')
        return this.cancel(group)
      }
      const retry = request.action === 'retry' ? failedStep(group) : undefined
      const canStart = request.action === 'retry' ? !!retry : request.action === 'resume' ? group.state === 'interrupted' : group.state === 'proposed'
      if (!canStart)
        throw new Error('Work group cannot be started in this state')
      const signal = this.signal(group)
      this.host.removal?.assertAccepting()
      if (request.action === 'restrict') {
        if (!canRestrictGroup(group) || group.steps.some(step => step.inputId))
          throw new Error('Cannot change access on this plan')
        for (const step of group.steps) step.accessMode = 'read-only'
        signal.throwIfAborted()
        return this.save(group)
      }
      if (request.action === 'resume' || retry) {
        await this.host.scheduler?.initialize()
        if (retry) {
          const detail = await this.host.workDetail(retry.workspaceId, retry.workId!)
          if (detail.work.revision !== retry.failureRevision ||
              !detail.inputs.some(input => input.id === retry.inputId && input.eventId === eventKey(group, retry)))
            throw new Error('The failed work changed. Review it before retrying.')
          await this.host.checkWorkerIdle(detail)
          await verifyHandoff(this.host, group, retry, signal, true)
          // Retain the goal lookup for earlier attempts without allowing those inputs to launch again.
          retry.previousInputs = [...retry.previousInputs ?? [], retry.inputId!]
          delete retry.inputId
          delete retry.workId
          delete retry.failureRevision
          for (const step of group.steps) if (step.state === 'blocked') {
            step.state = 'waiting'
            delete step.diagnostic
          }
        } else await this.reconcile(group)
        for (const node of group.steps.filter(n => n.state === 'waiting')) {
          if (node.source) this.assertTransferFree(node.source.workspaceId, node.source.workId, group.id)
          await this.recheck(node)
          await this.host.parallelBackend(node.workerBackend)
          if (!previousWriter(group, node) && !sameVersion(node.target, await pinVersion(node.target.path, signal)))
            throw new Error('Checkout changed. Prepare a new plan for the current version.')
        }
        if (retry) {
          const original = row.steps.find(step => step.key === retry.key)!
          const latest = await this.host.workDetail(original.workspaceId, original.workId!)
          if (latest.work.revision !== original.failureRevision) throw new Error('The failed work changed.')
          signal.throwIfAborted()
          await this.host.checkWorkerIdle(latest, true)
        }
      } else {
        if (!await this.reviewProposal(group, request.action === 'refresh', signal)) return
        await this.host.scheduler?.initialize()
      }
      signal.throwIfAborted()
      group.state = 'running'
      await this.save(group)
      await this.advance(group)
    })
  }
  async stopScope(cutoff: number, scope?: string) {
    return this.queue.run(async () => {
      for (const row of await this.load()) {
        if (row.createdAt > cutoff || !['running', 'proposed', 'interrupted'].includes(row.state)
          || scope && !row.steps.some(n => n.workspaceId === scope)) continue
        const group = structuredClone(row)
        if (!scope || group.state === 'proposed' || group.steps.every(step => step.workspaceId === scope)) {
          await this.cancel(group)
          continue
        }
        // A project stop must not withdraw another project's independent queue entry.
        for (const step of group.steps) if (step.workspaceId === scope && ['waiting', 'active'].includes(step.state))
          step.state = 'cancelled'
        await this.save(group)
        if (group.state === 'running') await this.advance(group)
      }
    })
  }
  private wake(scope: string) {
    if (this.wakePending || this.closing.signal.aborted || this.fault ||
      !this.rows?.some(g => g.state === 'running' && g.steps.some(n => n.workspaceId === scope))) return
    this.wakePending = true
    void this.queue.run(async () => {
      this.wakePending = false
      for (const row of await this.load()) if (row.state === 'running' && !this.closing.signal.aborted) await this.advance(structuredClone(row))
    }).catch(error => console.error('[superagent] Cannot update work groups', error))
  }

  private async dispatch(group: GroupRecord, node: Member, signal: AbortSignal) {
    this.host.removal?.assertAccepting()
    if (node.source) this.assertTransferFree(node.source.workspaceId, node.source.workId, group.id)
    await this.recheck(node)
    await verifyHandoff(this.host, group, node, signal, true)
    const text = instruction(group, node)
    node.state = 'dispatching'
    await this.save(group)
    signal.throwIfAborted()
    const { workspaceId, workerBackend, target, source } = node
    const continuing = node.action === 'continue' || node.action === 'reopen'
    const prior = continuing && source ? await this.host.workDetail(workspaceId, source.workId) : undefined
    const conversationId = prior?.inputs.find(row => row.id === prior.work.sourceInputId)?.conversationId ?? group.conversationId
    const reviewer = this.reviewers.get(group.conversationId)
    if (reviewer) this.host.reviews?.register(workspaceId, conversationId, reviewer)
    this.host.advice.registerMember(group.conversationId, workspaceId, conversationId)
    const receipt = await this.host.submitInput({ workspaceId, conversationId, text, eventId: eventKey(group, node) })
    node.inputId = receipt.input.id
    await this.save(group)
    const expected = previousWriter(group, node)?.result?.version ?? target
    const readOnly = node.accessMode === 'read-only'
    // The desktop host grants access to live files only after resolving the
    // persisted read-only restriction. Never store write consent for analysis.
    const environmentSelection = { mode: 'reuse' as const, path: target.path, branch: target.branch, includeChanges: !readOnly && expected.dirty }
    const context = { goal: prior?.work.assignment?.goal ?? prior?.work.goal ?? node.goal, constraints: [], backgroundInputIds: [],
      outcome: { target: node.title, acceptance: [node.goal], assumptions: [], maxRepairRounds: 0 as const } }
    const bind = continuing
      ? { action: node.action as 'continue' | 'reopen', workId: source!.workId, expectedRevision: source!.revision }
      : { action: 'new' as const, key: node.key, title: node.title, goal: node.goal, workerBackend }
    await this.recheck(node)
    signal.throwIfAborted()
    const inputId = node.inputId
    const route = () => this.host.routeDecision(workspaceId, { ...bind, inputId, context, environmentSelection }, signal)
    const result = await (readOnly ? analysisRoute.run({ workspaceId, inputId }, route) : route())
    if (!('workId' in result) || !result.workId) throw new Error('Work identity missing from dispatch')
    node.workId = result.workId
    node.state = 'active'
    await this.save(group)
  }

  inputGoal(scope: string, id: string) {
    for (const group of this.rows ?? []) {
      const step = group.steps.find(n => n.workspaceId === scope && (n.inputId === id || n.previousInputs?.includes(id)))
      if (step) return step.goal
    }
  }

  /** A queued job can sit behind unrelated work. Recheck at the native launch boundary,
   * without waiting for the group writer (the scheduler can call us during dispatch). */
  async beforeLaunch(scope: string, id: string, cwd: string, backend?: string) {
    this.assertTransferFree(scope, id)
    const detail = await this.host.store.workDetail(scope, id)
    const sent = detail.inputs.find(input => input.eventId.startsWith('work-group:')
      && detail.deliveries.some(d => d.inputId === input.id && d.status === 'pending'))
    if (!sent) return
    const group = this.rows?.find(row => row.steps.some(n => n.inputId === sent.id && n.workspaceId === scope))
    const node = group?.steps.find(n => n.inputId === sent.id && n.workspaceId === scope)
    if (!group || !node || group.state !== 'running' || !['dispatching','active'].includes(node.state) ||
      (node.workId && id !== node.workId) || eventKey(group, node) !== sent.eventId) throw new Error('Work group dispatch is no longer authorized')
    if (!sameLocation(node.target.path, cwd) || node.workerBackend && node.workerBackend !== backend)
      throw new Error('The actual Worker environment differs from the approved plan')
    if (node.accessMode === 'read-only' && !await isAnalysis(this.host.store.directory, scope, id))
      throw new Error('Read-only execution was not established')
    if (node.source && !['continue', 'reopen'].includes(node.action)) await this.recheck(node)
    const signal = this.signal(group)
    await verifyHandoff(this.host, group, node, signal, true)
    const latest = this.rows?.find(row => row.id === group.id)
    if (latest?.state !== 'running' || !latest.steps.some(n => n.key === node.key && ['dispatching', 'active'].includes(n.state)))
      throw new Error('Work group stopped')
  }

  private async advance(group: GroupRecord) {
    const signal = this.signal(group)
    if (signal.aborted) return
    const initial = JSON.stringify(group)
    const fail = (member: Member, error: unknown) => {
      if (this.fault) throw this.fault
      if (error instanceof StaleResult) markStale(group, error)
      member.state = member.state === 'dispatching' ? 'unknown' : 'blocked'
      member.diagnostic = String(error).slice(0, 1000)
    }
    // Settle receipts before asking the plugin for a batch. An unverified or
    // partial delivery can never appear as a completed dependency on the wire.
    for (const member of group.steps) {
      if (signal.aborted || this.fault) return
      if (member.state !== 'active') continue
      try {
        await checkAccess(this.host, member)
        const result = await collectResult(this.host, member, signal)
        if (!result) continue
        if (result === 'closed') {
          closeStep(member)
          continue
        }
        await verifyHandoff(this.host, group, member, signal)
        member.result = result
        member.state = 'done'
      } catch (error) { fail(member, error) }
    }
    skipClosedBranches(group)
    // Each retry consumes at least one newly blocked step. A successful batch
    // always waits for a scheduler notification before requesting more work.
    while (group.steps.some(member => member.state === 'waiting')) {
      if (signal.aborted || this.fault) return
      let decision
      try {
        decision = await this.host.orchestration.advance(group.steps.map(step => ({
          state: step.state, dependencies: step.dependencies.map(key => group.steps.findIndex(n => n.key === key)),
        })), signal)
      } catch (error) {
        if (signal.aborted) return
        group.state = 'interrupted'
        for (const member of group.steps) if (member.state === 'waiting') member.diagnostic = String(error).slice(0, 1000)
        return this.save(group)
      }
      for (const member of group.steps) if (member.state === 'waiting') member.diagnostic = undefined
      for (const index of decision.blocked) {
        const member = group.steps[index]
        member.state = 'blocked'
        member.diagnostic = dependencyBlocked
      }
      let failed = false
      for (const index of decision.ready) {
        if (signal.aborted || this.fault) return
        const member = group.steps[index]
        try { await this.dispatch(group, member, signal) }
        catch (error) { fail(member, error); failed = true }
      }
      if (!failed) break
    }
    if (group.steps.every(node => node.state === 'done')) group.state = 'completed'
    else if (group.state !== 'cancelled' && !group.steps.some(n => n.state === 'active')) group.state = 'blocked'
    if (initial !== JSON.stringify(group)) await this.save(group)
  }
  async close() {
    this.closing.abort()
    this.reviewers.clear()
    for (const unsubscribe of this.subscriptions) unsubscribe()
    this.listeners.clear()
    await this.queue.run(async () => {})
  }
}
