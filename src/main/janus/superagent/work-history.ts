// weave:agent-superagent-continuity
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { inspectCheckout, sameLocation } from '../../git/controlled-worktree'
import { hashText, writeRecordAtomic } from './persistence'
import { identity } from './schema'
import { changedFiles, pinCheckout, pinVersion, registeredProject, sameCheckout, sameVersion, versionOf, versionSchema } from './work-versions'
import type { DesktopSuperAgentService } from './desktop-service'
import type { HistorySearch } from './plugin-orchestration'
import type { WorkCheckpoint, WorkHit, WorkPage, WorkQuery, WorkRef, WorkReview } from '../../../shared/work-continuity'
import { inHistoryList } from '../../../shared/work-continuity'
import type { SuperAgentExecution, SuperAgentReport, SuperAgentWork, SuperAgentWorkDetail } from '../../../shared/superagent'

export const workRef = z.object({ workspaceId: identity, workId: z.string().uuid() }).strict()
export const workQuery = z.object({
  workspaceId: identity.optional(), query: z.string().max(500).optional(),
  offset: z.number().int().nonnegative().safe().optional(), since: z.number().nonnegative().optional(),
  before: z.number().nonnegative().optional(), backend: z.enum(['codex', 'claude']).optional(),
  status: z.enum(['open', 'closed', 'active', 'ready', 'attention']).optional(),
}).strict()
// Renderer preferences are not part of the coordinator's work_history tool.
const desktopQuery = workQuery.extend({
  list: z.object({
    archived: z.record(z.string(), z.number().int().nonnegative()),
    archivedOnly: z.boolean().optional(), unread: z.array(z.string()).optional(),
  }).strict().optional(),
}).strict()
const capture = workRef.extend({
  reportId: identity, executionId: z.string().uuid(), assignmentRevision: z.number().optional(),
  kind: z.enum(['ready', 'question', 'failure']), capturedAt: z.number(),
  version: versionSchema.optional(), changedFiles: z.array(z.string()).max(100).optional(),
})
const normalize = (text: string) => text.normalize('NFKC').toLowerCase()
const active = new Set(['running', 'queued', 'starting', 'stopping'])
const attention = new Set(['waiting', 'awaiting-approval', 'blocked', 'failed', 'interrupted', 'paused', 'idle'])

// Full phrase wins. Shorter matches are retrieval hints only, never execution authority.
export function historyMatch(query: string, fields: string[], plan?: HistorySearch) {
  if (!query) return 1
  const term = normalize(query.trim())
  const values = fields.map(normalize)
  const exact = values.findIndex(field => field.includes(term))
  if (exact >= 0) return 100 + (exact === 0 ? plan?.titleBonus ?? 50 : 0)
  if (plan?.variants.some(phrase => values.some(field => field.includes(phrase)))) return plan.variantScore
  const tokens = new Set(plan?.tokens ?? term.match(/[\p{L}\p{N}_]+/gu)?.flatMap(word => {
    if (!/^\p{Script=Han}{3,}$/u.test(word)) return [word]
    return [...word].slice(1).map((ch, i) => word[i] + ch)
  }))
  if (tokens.size < 2) return 0
  const found = [...tokens].filter(token => values.some(field => field.includes(token))).length
  return found >= (plan?.minimum ?? tokens.size / 2) ? Math.round((plan?.partialScore ?? 80) * found / tokens.size) : 0
}

export function workHit(work: SuperAgentWork, project: string, latest?: SuperAgentReport, execution?: SuperAgentExecution): WorkHit {
  return {
    project, workspaceId: work.workspaceId, workId: work.id, title: work.title,
    goal: (work.assignment?.goal ?? work.goal).slice(0, 600), revision: work.revision,
    closed: work.closedAt !== null, updatedAt: work.updatedAt, backend: execution ? execution.backend ?? 'codex' : work.workerBackend,
    summary: latest?.summary.slice(0, 320),
  }
}

/** Search and inspect published records only. In particular, browsing never initializes a scheduler. */
export class WorkHistory {
  private cache = new Map<string, string>()
  private versionTerms = new Map<string, string[]>()
  private bytes = 0
  private pending = new Map<string, Promise<void>>()
  private closing = new AbortController()
  constructor(private host: DesktopSuperAgentService) {}

  published(report: SuperAgentReport) {
    if (this.closing.signal.aborted || !this.host.workspaceDirectory) return
    const key = this.file(report.workspaceId, report.workId, report.id)
    if (this.pending.has(key)) return
    const task = this.captureReport(report).catch(error =>
      console.warn('[superagent] Could not record report version', error))
    this.pending.set(key, task)
    void task.finally(() => this.pending.delete(key))
  }
  async close() {
    this.closing.abort()
    await Promise.all(this.pending.values())
    this.cache.clear()
    this.versionTerms.clear()
  }

  private file(workspaceId: string, workId: string, reportId: string) {
    return join(this.host.store.directory, 'work-versions', hashText(JSON.stringify([workspaceId, workId, reportId])) + '.json')
  }
  async checkpoint(report: SuperAgentReport): Promise<WorkCheckpoint | undefined> {
    const { workspaceId, workId, id } = report
    try {
      const record = capture.parse(JSON.parse(await readFile(this.file(workspaceId, workId, id), 'utf8')))
      if (record.workspaceId !== workspaceId || record.workId !== workId || record.reportId !== id || record.executionId !== report.executionId)
        throw new Error('History checkpoint identity changed')
      return record
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  private async captureReport(report: SuperAgentReport) {
    const { workspaceId, workId, executionId, id, assignmentRevision, kind } = report
    if (!this.host.environments || await this.checkpoint(report)) return
    const project = await registeredProject(this.host, workspaceId)
    const record = await this.host.workDetail(workspaceId, workId)
    const binding = (await this.host.environmentSnapshot(workspaceId)).environments.find(row =>
      row.workId === workId && row.removedAt === null && !row.releasedAt)
    if (!binding || !sameLocation(binding.workspacePath, project.path) || executionId !== record.work.latestExecutionId
      || record.work.latestReportId !== id || !record.executions.some(e => e.id === executionId && sameLocation(e.cwd, binding.checkout.path))) return
    const checkout = await inspectCheckout(binding.checkout.path, 'source')
    if (!sameCheckout(checkout, binding.checkout)) return
    // A clean commit identifies its contents. Two dirty checkouts at the same commit
    // can differ. If the scan fails, keep the report and require review on resumption.
    const version = kind === 'ready' && checkout.dirty
      ? await pinCheckout(checkout, AbortSignal.any([this.closing.signal, AbortSignal.timeout(15_000)])).catch(() => versionOf(checkout))
      : versionOf(checkout)
    const changed = await changedFiles(checkout.path, binding.baseCommit).catch(() => undefined)
    await registeredProject(this.host, workspaceId)
    const entry = capture.parse({ workspaceId, workId, reportId: id, assignmentRevision, executionId, kind,
      capturedAt: Date.now(), version, changedFiles: changed })
    const file = this.file(workspaceId, workId, id)
    await writeRecordAtomic(file, JSON.stringify(entry))
    this.versionTerms.delete(file)
  }

  private async searchableVersion(report: SuperAgentReport) {
    const file = this.file(report.workspaceId, report.workId, report.id)
    const cached = this.versionTerms.get(file)
    if (cached) return cached
    await this.pending.get(file)
    const point = await this.checkpoint(report)
    const terms = point ? [point.version?.head ?? '', point.version?.branch ?? '', ...(point.changedFiles ?? [])] : []
    if (this.versionTerms.size >= 2048) this.versionTerms.delete(this.versionTerms.keys().next().value!)
    this.versionTerms.set(file, terms)
    return terms
  }

  private async original(scope: string, id: string, hash: string) {
    const key = JSON.stringify([scope, id, hash])
    const saved = this.cache.get(key)
    if (saved !== undefined) {
      this.cache.delete(key)
      this.cache.set(key, saved)
      return saved
    }
    const { text } = await this.host.readResource(scope, id)
    // The cache is ephemeral, scoped and bounded. Large originals remain searchable on disk.
    if (text.length <= 256_000) {
      while (this.bytes + text.length > 4_000_000 || this.cache.size >= 2048) {
        const first = this.cache.keys().next().value!
        this.bytes -= this.cache.get(first)!.length
        this.cache.delete(first)
      }
      if (!this.cache.has(key)) { this.cache.set(key, text); this.bytes += text.length }
    }
    return text
  }

  /** The coordinator can page through the chosen work only. A background input,
   * question answer or a resource ID from a different work is never a read permit. */
  async materials(value: WorkRef, resourceId?: string, offset = 0, signal?: AbortSignal) {
    const { workspaceId, workId } = workRef.parse(value)
    const project = await registeredProject(this.host, workspaceId)
    const { work, deliveries, inputs, reports, resources } = await this.host.workDetail(workspaceId, workId)
    if (!sameLocation(work.workspacePath, project.path)) throw new Error('Project changed')
    const linked = new Set([work.sourceInputId, ...deliveries.filter(d => d.status !== 'cancelled').map(d => d.inputId)])
    const readable = new Set(reports.map(r => r.resourceId))
    for (const input of inputs) if (linked.has(input.id) && !input.answerTo && !work.questionResponses?.some(a => a.inputId === input.id))
      readable.add(input.resourceId)
    signal?.throwIfAborted()
    let result
    if (resourceId) {
      if (!readable.has(resourceId)) throw new Error('Resource does not belong to this work or is private')
      const { resource, text } = await this.host.readResource(workspaceId, resourceId)
      const end = Math.min(offset + 3500, text.length)
      result = { resource, text: text.slice(offset, end), nextOffset: end < text.length ? end : null }
    } else {
      const items = resources.filter(resource => readable.has(resource.id)).reverse()
      result = { resources: items.slice(offset, offset + 20), nextOffset: offset + 20 < items.length ? offset + 20 : null }
    }
    if (!sameLocation(project.path, (await registeredProject(this.host, workspaceId)).path)) throw new Error('Project changed')
    signal?.throwIfAborted()
    return result
  }

  async search(value: WorkQuery, signal?: AbortSignal, size = 20): Promise<WorkPage> {
    const { workspaceId, query = '', status, backend, since, before, offset = 0, list } = desktopQuery.parse(value)
    const projects = (await this.host.workspaceDirectory?.() ?? []).filter(p => !workspaceId || p.id === workspaceId)
    if (workspaceId && !projects.length) throw new Error('Project is not accessible')
    const plan = query.trim() ? await this.host.orchestration.history(query, signal) : undefined
    const scored: Array<{ rank: number; row: WorkHit }> = []
    const unavailable = new Set<string>()
    const schedule = (await this.host.scheduler?.ledger.snapshot())?.entries ?? []
    const semantic = query ? await this.host.context.interpretations.snapshot().catch(() => {
      for (const project of projects) unavailable.add(project.id)
      return []
    }) : []
    for (const project of projects) {
      const scope = project.id
      signal?.throwIfAborted()
      try {
        const [data, env] = await Promise.all([this.host.snapshot(scope), query && this.host.environments
          ? this.host.environmentSnapshot(scope).catch(() => { unavailable.add(scope); return undefined }) : undefined])
        const reports = new Map(data.reports.map(row => [row.id, row]))
        const executions = new Map(data.executions.map(row => [row.id, row]))
        const states = new Map(schedule.filter(row => row.workspaceId === scope).map(row => [row.workId, row.status]))
        const resources = new Map(data.resources.map(row => [row.id, row]))
        const inputs = new Map(data.inputs.map(row => [row.id, row]))
        const related = new Map<string, Set<string>>()
        const byWork = new Map<string, SuperAgentReport[]>()
        const inputRuns = new Map<string, string>()
        for (const report of data.reports) {
          const items = byWork.get(report.workId) ?? []
          items.push(report)
          byWork.set(report.workId, items)
        }
        const metadata = new Map<string, string[]>()
        const link = (work: string, id?: string) => {
          if (id) { const ids = related.get(work) ?? new Set(); ids.add(id); related.set(work, ids) }
        }
        if (query) {
          const add = (id: string, values: string[]) => {
            const fields = metadata.get(id) ?? []
            fields.push(...values)
            metadata.set(id, fields)
          }
          for (const row of semantic) if (row.workspaceId === scope) add(row.workId, [...row.aliases, ...row.files])
          for (const row of data.executions) add(row.workId, [row.id, row.providerSessionId ?? '', row.cwd])
          for (const row of env?.environments ?? []) add(row.workId, [row.checkout.branch, row.checkout.head, row.baseCommit])
          const answers = new Set(data.works.flatMap(w => w.questionResponses?.map(a => a.inputId) ?? []))
          for (const report of data.reports.slice().reverse()) link(report.workId, report.resourceId)
          for (const delivery of data.deliveries) {
            const input = inputs.get(delivery.inputId)
            if (!input || input.answerTo || answers.has(input.id) || delivery.status === 'cancelled') continue
            link(delivery.workId, input.resourceId)
            if (delivery.executionId) inputRuns.set(JSON.stringify([delivery.workId, input.resourceId]), delivery.executionId)
          }
        }
        for (const work of data.works) {
          if (!sameLocation(work.workspacePath, project.path)) continue
          const latest = reports.get(work.latestReportId ?? '')
          const row = workHit(work, project.name, latest, executions.get(work.latestExecutionId ?? ''))
          const rounds = byWork.get(work.id) ?? []
          row.rounds = rounds.length
          if (latest && latest.executionId === work.latestExecutionId) row.result = latest.kind
          row.state = states.get(work.id)
          if (!inHistoryList(row, list)) continue
          if ((since && row.updatedAt < since) || (before && row.updatedAt >= before) || (backend && row.backend !== backend)
            || (status === 'closed' && !row.closed) || (status && status !== 'closed' && row.closed)
            || (status === 'active' && !active.has(row.state ?? '')) || (status === 'ready' && row.state !== 'ready')
            || (status === 'attention' && !attention.has(row.state ?? '') && !['needs_supplement', 'changes_requested', 'unverified'].includes(work.review?.state ?? ''))) continue
          if (!query) { scored.push({ rank: 1, row }); continue }
          signal?.throwIfAborted()
          const fields = [row.title, row.workId, project.name, work.goal, work.assignment?.goal ?? '', ...(work.assignment?.constraints ?? []),
            ...(metadata.get(work.id) ?? []), row.summary ?? '']
          let rank = historyMatch(query, fields, plan)
          if (!rank) {
            for (const report of rounds.slice().reverse()) {
              signal?.throwIfAborted()
              const fields = await this.searchableVersion(report).catch(() => { unavailable.add(scope); return [] })
              rank = historyMatch(query, fields, plan)
              if (rank) { row.matched = 'version'; row.matchedReportId = report.id; break }
              // Only the desktop reader searches public answers. Do not scan
              // diagnostic logs or forward their text through search results.
              const run = executions.get(report.executionId)
              if (!list || !run) continue
              const reply = await this.host.replies.read({ work, reports: [report], executions: [run] }, report.id)
                .catch(() => { unavailable.add(scope); return undefined })
              if (!reply) continue
              rank = historyMatch(query, [reply.text], plan)
              if (rank) {
                row.matched = 'reply'
                row.matchedReportId = report.id
                rank = Math.min(rank, plan?.contentLimit ?? 90)
                break
              }
            }
          }
          if (!rank) {
            link(work.id, inputs.get(work.sourceInputId)?.resourceId)
            for (const resourceId of related.get(work.id) ?? []) {
              signal?.throwIfAborted()
              const resource = resources.get(resourceId)
              if (!resource) continue
              const text = await this.original(scope, resourceId, resource.sha256).catch(() => { unavailable.add(scope); return '' })
              rank = historyMatch(query, [text], plan)
              if (rank) {
                row.matched = resource.kind
                row.matchedReportId = resource.kind === 'report' ? rounds.find(r => r.resourceId === resourceId)?.id
                  : rounds.find(r => r.executionId === inputRuns.get(JSON.stringify([work.id, resourceId])))?.id
                rank = Math.min(rank, plan?.contentLimit ?? 90)
                break
              }
            }
          }
          if (rank) scored.push({ rank, row })
        }
      } catch { signal?.throwIfAborted(); unavailable.add(scope) }
    }
    const allowed = await this.host.workspaceDirectory?.() ?? []
    signal?.throwIfAborted()
    const visible = projects.filter(p => allowed.some(a => p.id === a.id && sameLocation(a.path, p.path))).map(p => p.id)
    const matches = scored.filter(x => visible.includes(x.row.workspaceId))
      .sort((a, b) => b.rank - a.rank || b.row.updatedAt - a.row.updatedAt || a.row.workId.localeCompare(b.row.workId))
    return { total: matches.length, works: matches.slice(offset, offset + size).map(item => item.row),
      unavailable: [...unavailable].filter(id => visible.includes(id)), nextOffset: offset + size < matches.length ? offset + size : null }
  }

  async transferBusy(detail: SuperAgentWorkDetail) {
    const { workspaceId, id } = detail.work
    if (detail.deliveries.some(d => d.status === 'pending' || d.status === 'unknown')) return true
    const entry = (await this.host.scheduler?.ledger.snapshot())?.entries.find(e => e.workspaceId === workspaceId && e.workId === id)
    return Boolean(this.host.workers?.snapshots(workspaceId).some(row => row.workId === id && !row.stopConfirmed)
      || this.host.scheduler?.isSettling(id) || entry && ['running', 'starting', 'waiting', 'awaiting-approval', 'queued', 'stopping', 'paused'].includes(entry.status))
  }

  /** A model's ordinary work_route must not skip version review by addressing a saved ID.
   * Keep in-flight supplements and question replies on the existing fast path. */
  async checkDirectContinuation(workspaceId: string, workId: string, signal?: AbortSignal) {
    if (!this.host.environments || this.host.workers?.snapshots(workspaceId).some(r => r.workId === workId && !r.stopConfirmed)) return
    const detail = await this.host.workDetail(workspaceId, workId)
    const { work } = detail
    const last = detail.reports.find(r => r.id === work.latestReportId && r.executionId === work.latestExecutionId)
    if (!last || last.kind !== 'ready' || await this.transferBusy(detail)) return
    const binding = (await this.host.environmentSnapshot(workspaceId)).environments.find(e =>
      e.workId === workId && e.removedAt === null && !e.releasedAt)
    await this.pending.get(this.file(workspaceId, workId, last.id))
    const point = (await this.checkpoint(last))?.version
    const original = point ?? (binding && versionOf(binding.checkout))
    const actual = original && binding && sameCheckout(original, binding.checkout)
      ? await pinVersion(original.path, signal).catch(() => undefined) : undefined
    signal?.throwIfAborted()
    if (!actual || !original || !sameVersion(original, actual))
      throw new Error('Historical checkout changed or disappeared. Inspect work_history detail and use work_group to review the target.')
  }

  async inspect(value: WorkRef, includeRecipes = false): Promise<WorkReview> {
    const { workspaceId, workId } = workRef.parse(value)
    const project = await registeredProject(this.host, workspaceId)
    const detail = await this.host.workDetail(workspaceId, workId)
    const { work, reports, executions } = detail
    if (!sameLocation(work.workspacePath, project.path)) throw new Error('Work belongs to another checkout')
    const checkpoints: WorkCheckpoint[] = []
    for (let page = 0; page < reports.length; page += 16) {
      const history = await Promise.all(reports.slice(page, page + 16).map(async report => {
        await this.pending.get(this.file(workspaceId, workId, report.id))
        return this.checkpoint(report)
      }))
      checkpoints.push(...history.filter((v): v is WorkCheckpoint => !!v))
    }
    const binding = this.host.environments && (await this.host.environmentSnapshot(workspaceId)).environments.filter(e => e.workId === workId).at(-1)
    const reported = checkpoints.find(point => point.reportId === work.latestReportId)?.version
    const original = reported ?? (binding && versionOf(binding.checkout))
    const review: WorkReview = { source: workHit(work, project.name, reports.find(r => r.id === work.latestReportId), executions.at(-1)),
      original, originalAvailable: false, transferBusy: this.host.groups.hasActiveHandoff(workspaceId, workId) || await this.transferBusy(detail),
      versionSource: reported ? 'report' : binding ? 'environment' : undefined, checkpoints, changes: [] }
    try {
      const checkout = await inspectCheckout(project.path, 'source')
      review.current = versionOf(checkout)
      if (original && original.repositoryIdentity !== checkout.repositoryIdentity) throw new Error('Repository identity changed')
      if (original && binding && !binding.removedAt && !binding.releasedAt) {
        const actual = sameLocation(original.path, checkout.path) ? checkout : await inspectCheckout(original.path, 'source').catch(() => undefined)
        review.originalAvailable = !!actual && sameCheckout(original, actual)
      }
      if (original) review.changes = await changedFiles(checkout.path, original.head)
    } catch (error) { review.diagnostic = String(error) }
    if (includeRecipes) {
      // An unavailable catalog must not hide the source evidence or allow a stale action.
      try {
        review.recipes = (await this.host.orchestration.recipes(this.closing.signal)).map(({ followups: _steps, ...row }) => row)
      } catch (error) {
        this.closing.signal.throwIfAborted()
        review.recipes = []
        review.diagnostic = [review.diagnostic, String(error).slice(0, 500)].filter(Boolean).join('\n')
      }
    }
    if (!sameLocation((await registeredProject(this.host, workspaceId)).path, project.path)) throw new Error('Project changed')
    return review
  }
}
