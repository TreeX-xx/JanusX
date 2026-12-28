// weave:agent-superagent-advice
import { sanitizePolicyText } from '@janus-agent/agent-core'
import { parseWorkerReport } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { capabilityPromptParts } from '../../../shared/conversation-capabilities'
import { adviceEvents, type AdviceEvent, type AdviceSource, type AdviceState, type WorkerAdvice } from '../../../shared/worker-advice'
import type { SuperAgentInput } from '../../../shared/superagent'
import type { AdviceModel } from './advice-model'
import type { DesktopSuperAgentService } from './desktop-service'

type Candidate = AdviceState & { event: AdviceEvent; inputs: SuperAgentInput[]; model: AdviceModel }
type Job = { scope: string; root: string; knowledge: boolean; row: WorkerAdvice; controller: AbortController }
const binding = (scope: string | undefined, conversation: string) => JSON.stringify([scope, conversation])
const excerpt = (text: string, length = 1200) => text.length > length ? text.slice(0, length) + '…' : text

// Release a slot even if a provider ignores cancellation while opening its stream.
function untilAborted<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    read().then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** Observe only. A work can have several simultaneous native questions, each with its own version. */
export class WorkerAdviceService {
  private models = new Map<string, { model: AdviceModel; since: number }>()
  private jobs = new Map<string, Job>()
  private native = new Map<string, { signature: string; at: number }>()
  private seen = new Set<string>()
  private active = 0
  private queued: Job[] = []
  private subscriptions: Array<() => void> = []
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private scanning = new Set<string>()
  private dirty = new Set<string>()
  private enabled = false
  private closed = false
  private since = Date.now()
  private policyVersion = 0
  private allowed = (_scope: string) => false
  private notify = (_scope: string) => {}

  constructor(private host: DesktopSuperAgentService) {}

  attach(allowed: (scope: string) => boolean, notify: (scope: string) => void) {
    this.allowed = allowed
    this.notify = notify
    const version = this.policyVersion
    void this.host.workerPolicy?.policy().then(policy => {
      if (version === this.policyVersion) this.configure(policy.proactive === true)
    }).catch(() => { /* Invalid preferences must not opt a user in. */ })
    this.subscriptions.push(this.host.store.subscribe(change => {
      if (change.kind !== 'input') this.wake(change.workspaceId)
    }))
    if (this.host.scheduler) this.subscriptions.push(this.host.scheduler.subscribe(id => this.wake(id)))
    if (this.host.environments) this.subscriptions.push(this.host.environments.store.subscribe(change => this.wake(change.workspaceId)))
    if (this.host.workflows) this.subscriptions.push(this.host.workflows.subscribe(id => this.wake(id)))
    if (this.host.workers) this.subscriptions.push(this.host.workers.subscribe(worker => {
      if (!this.enabled) return
      // A Worker can continue streaming while a question is visible. Only react to
      // changes of the request, execution or controls, never the transcript.
      const { workspaceId, workId, conversation, phase } = worker
      const key = binding(workspaceId, workId)
      const relevant = conversation.questions?.length || conversation.approvals.length || conversation.startup ||
        worker.commitRequest?.status === 'pending' || ['failed', 'interrupted', 'stopping', 'stopped'].includes(phase)
      const signature = relevant && worker.retiredAt === undefined ? JSON.stringify([
        worker.executionId, phase, worker.stopConfirmed, conversation.threadId, conversation.turnId,
        conversation.approvals.length, !!conversation.startup, worker.commitRequest?.status,
        conversation.questions?.map(q => [q.id, q.version, q.turnId, q.status, q.questions.some(item => item.secret)]),
      ]) : undefined
      if (this.native.get(key)?.signature === signature) return
      if (signature) this.native.set(key, { signature, at: Date.now() })
      else this.native.delete(key)
      this.wake(workspaceId)
    }))
  }

  configure(enabled: boolean) {
    this.policyVersion++
    if (this.closed || enabled === this.enabled) return
    this.enabled = enabled
    if (enabled) {
      this.since = Date.now()
      return
    }
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.native.clear()
    this.queued = []
    const scopes = new Set([...this.jobs.values()].map(job => job.scope))
    for (const job of this.jobs.values()) job.controller.abort()
    this.jobs.clear()
    for (const scope of scopes) this.notify(scope)
  }

  register(scope: string | undefined, conversation: string, model: AdviceModel) {
    if (this.closed) return
    const key = binding(scope, conversation)
    const since = this.models.get(key)?.since ?? Date.now()
    this.models.delete(key)
    if (this.models.size >= 64) this.models.delete(this.models.keys().next().value!)
    this.models.set(key, { model, since })
  }

  // Only a confirmed group may bind the initiating conversation's model to a member.
  registerMember(origin: string, scope: string, conversation: string) {
    const originModel = this.models.get(binding(undefined, origin))
    if (originModel) this.register(scope, conversation, originModel.model)
  }

  private wake(scope: string) {
    if (!this.enabled || !this.models.size || this.timers.has(scope)) return
    if (this.scanning.has(scope)) { this.dirty.add(scope); return }
    this.timers.set(scope, setTimeout(() => {
      this.timers.delete(scope)
      this.scanning.add(scope)
      void this.candidates(scope).then(items => this.sync(scope, items), () => this.sync(scope, new Map()))
        .finally(() => {
          this.scanning.delete(scope)
          if (this.dirty.delete(scope)) this.wake(scope)
        })
    }, 60))
  }

  private async candidates(scope: string) {
    const items = new Map<string, Candidate>()
    if (!this.enabled || !this.allowed(scope)) return items
    const [root, records, ledger, flows, environments] = await Promise.all([this.host.projectRoot(scope), this.host.store.snapshot(scope),
      this.host.scheduler?.ledger.snapshot(), this.host.workflows?.snapshot(scope), this.host.environments?.store.snapshot(scope)])
    if (!this.enabled || !this.allowed(scope) || flows?.diagnostic) return items
    const approvals = new Set(environments?.operations.filter(row => row.status === 'pending').map(row => row.workId))
    const workers = new Map(this.host.workers?.snapshots(scope).map(row => [row.workId, row]))
    const entries = new Map(ledger?.entries.filter(row => row.workspaceId === scope).map(row => [row.workId, row]))
    const reports = new Map(records.reports.map(row => [row.id, row]))
    const inputs = new Map(records.inputs.map(row => [row.id, row]))
    const workflowFor = new Map(flows?.workflows.flatMap(flow =>
      flow.nodes.map(node => [node.workId, flow] as const)))
    const recent = new Map<string, string[]>()
    for (const delivery of records.deliveries) {
      if (delivery.status === 'cancelled') continue
      const ids = recent.get(delivery.workId) ?? []
      ids.push(delivery.inputId)
      recent.set(delivery.workId, ids)
    }
    for (const work of records.works) {
      if (work.closedAt !== null || work.workspaceId !== scope || work.workspacePath !== root || approvals.has(work.id)) continue
      const worker = workers.get(work.id), schedule = entries.get(work.id)
      const report = work.latestReportId ? reports.get(work.latestReportId) : undefined
      if (!worker && Math.max(report?.receivedAt ?? 0, schedule?.updatedAt ?? 0, work.review?.updatedAt ?? 0) < this.since) continue
      const source = inputs.get(work.assignment?.inputId ?? work.sourceInputId)
      if (!source || source.workspaceId !== scope || source.workspacePath !== root) continue
      const provider = this.models.get(binding(scope, source.conversationId))
      if (!provider) continue
      const workflow = workflowFor.get(work.id)
      const ids = recent.get(work.id) ?? []
      const state = { work, report, worker, schedule, workflow, inputId: ids.at(-1) }
      for (const event of adviceEvents(state)) {
        // Registering a model or opening a panel must not replay historical events.
        const nativeAt = this.native.get(binding(scope, work.id))?.at
        const at = event.requestId !== undefined ? nativeAt
          : event.kind === 'gap' ? work.review?.updatedAt : event.reportId ? report?.receivedAt
          : schedule?.updatedAt ?? nativeAt ?? work.updatedAt
        if (!at || at < Math.max(this.since, provider.since)) continue
        // A workflow dispatch contains upstream reports and Weave snapshots.
        // Keep the original request and later user supplements, never that dispatch.
        const dispatch = workflow?.nodes.find(node => node.workId === work.id)?.inputId
        const index = dispatch ? ids.lastIndexOf(dispatch) : -1
        const requests = workflow
          ? [workflow.sourceInputId, work.sourceInputId, ...(index < 0 ? [] : ids.slice(index + 1).slice(-3))]
          : [work.sourceInputId, source.id, ...ids.slice(-3)]
        const selected = [...new Set(requests)].map(id => inputs.get(id))
          .filter((input): input is SuperAgentInput => !!input && input.workspaceId === scope &&
            input.workspacePath === root && !input.answerTo)
        items.set(event.key, { ...state, event, inputs: selected, model: provider.model })
      }
    }
    return items
  }

  private sync(scope: string, items: Map<string, Candidate>) {
    if (!this.enabled) return
    let changed = false
    for (const [key, job] of this.jobs) {
      if (job.scope !== scope || items.has(key)) continue
      job.controller.abort()
      this.jobs.delete(key)
      changed = true
    }
    for (const [key, candidate] of items) {
      if (this.jobs.has(key) || this.seen.has(key)) continue
      const job: Job = { scope, root: candidate.work.workspacePath, knowledge: !!candidate.workflow?.knowledge?.length,
        row: { ...candidate.event, status: 'thinking' }, controller: new AbortController() }
      this.jobs.set(key, job)
      this.queued.push(job)
      changed = true
    }
    if (changed) this.notify(scope)
    this.pump()
  }

  private pump() {
    while (this.enabled && this.active < 2 && this.queued.length) {
      const job = this.queued.shift()!
      if (job.controller.signal.aborted) continue
      this.active++
      void this.run(job).finally(() => { this.active--; this.pump() })
    }
  }

  private async sources(item: Candidate) {
    const { work, inputs, worker, schedule, report, event, workflow } = item
    const scope = work.workspaceId
    const rows: AdviceSource[] = []
    const add = (kind: AdviceSource['kind'], text?: string) => {
      if (text?.trim()) rows.push({ kind, text: excerpt(sanitizePolicyText(text.trim())) })
    }
    for (const input of inputs) {
      const body = await this.host.store.readResource(scope, input.resourceId)
      add('request', capabilityPromptParts(body.text).text)
    }
    add('goal', [work.assignment?.goal ?? work.goal, ...(work.assignment?.constraints ?? []),
      ...(work.assignment?.outcome?.acceptance ?? [])].join('\n'))
    if (event.requestId !== undefined) {
      const request = worker?.conversation.questions?.find(q => q.id === event.requestId)
      if (!request || request.questions.some(q => q.secret)) throw Error('Private or outdated question')
      add('question', request.questions.map(q => [q.text, ...q.options.map(o =>
        o.description ? o.label + ' — ' + o.description : o.label)].join('\n')).join('\n'))
    } else if (report && report.id === event.reportId) {
      const body = await this.host.store.readResource(scope, report.resourceId)
      const doc = parseWorkerReport(body.text)
      const sections = doc?.kind === report.kind ? doc.report : undefined
      add(event.kind === 'question' ? 'question' : 'report',
        [...(sections?.questions ?? []), report.summary, ...(sections?.limitations ?? []),
          ...(sections?.checks ?? []).filter(check => check.status === 'failed' || check.status === 'not_run')
            .map(check => check.method + ' — ' + check.result), ...(sections?.completed ?? [])].join('\n'))
    }
    if (event.kind === 'failure') add('diagnostic', schedule?.diagnostic || worker?.diagnostic || schedule?.status || worker?.phase)
    if (event.kind === 'gap') add('review', [work.review?.summary, ...(work.review?.findings ?? []),
      ...(work.review?.criteria ?? []).filter(row => row.status !== 'verified')
        .map(row => row.status + ' — ' + row.criterion)].join('\n'))
    if (workflow?.knowledge?.length) {
      if (!this.host.projectKnowledge) throw Error('Missing project access')
      await this.host.projectKnowledge.authorize(scope, work.workspacePath)
      for (const source of workflow.knowledge.slice(0, 2)) {
        if (source.workspacePath === work.workspacePath) add('knowledge', source.ref + '\n' + source.text)
      }
    }
    return rows
  }

  private async run(job: Job) {
    const { scope, root, controller, row } = job
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)])
    const current = async () => {
      const item = (await this.candidates(scope)).get(row.key)
      return item?.work.workspacePath === root && !controller.signal.aborted ? item : undefined
    }
    try {
      const candidate = await current()
      if (!candidate) return
      const sources = await this.sources(candidate)
      if (!await current()) return
      signal.throwIfAborted()
      this.seen.add(row.key)
      const result = await untilAborted(signal, () => candidate.model(row.kind, sources, signal))
      if (job.knowledge) await this.host.projectKnowledge!.authorize(scope, root)
      if (await current()) job.row = { ...candidate.event, status: 'ready', result }
    } catch {
      // No raw provider errors, retries, scheduler transitions or substitute answers.
      if (!controller.signal.aborted && await current().catch(() => undefined)) job.row = { ...row, status: 'unavailable' }
    } finally {
      if (this.jobs.get(row.key) === job) {
        if (job.row.status === 'thinking') this.jobs.delete(row.key)
        this.notify(scope)
      }
    }
  }

  async list(scope: string) {
    if (!this.enabled || !this.jobs.size || !this.allowed(scope)) return []
    const rows: WorkerAdvice[] = []
    const root = await this.host.projectRoot(scope)
    const items = [...this.jobs.values()].filter(job => job.scope === scope && job.root === root)
    if (!items.length) return rows
    const live = await this.candidates(scope)
    for (const job of items) {
      if (job.knowledge) {
        try { await this.host.projectKnowledge!.authorize(scope, root) } catch { continue }
      }
      if (live.has(job.row.key) && !job.controller.signal.aborted) rows.push(job.row)
    }
    return this.enabled && this.allowed(scope) ? rows : []
  }

  close() {
    this.configure(false)
    this.closed = true
    for (const unsubscribe of this.subscriptions) unsubscribe()
    this.subscriptions = []
    this.models.clear()
    this.seen.clear()
  }
}
