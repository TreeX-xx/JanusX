// weave:agent-superagent-continuity
import { z } from 'zod'
import { parseWorkerReport } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { identity } from './schema'
import { overlaps, sameLocation } from '../../git/controlled-worktree'
import { workRef } from './work-history'
import { recipeSelection } from './plugin-orchestration'
import { outputPath, pinVersion, registeredProject, versionSchema } from './work-versions'
import { isAnalysis } from './worker-access'
import type { DesktopSuperAgentService } from './desktop-service'
import type { WorkStep } from '../../../shared/work-continuity'

const uuid = z.string().uuid()
const version = z.number().int().nonnegative().safe()
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/)
const title = z.string().trim().min(1).max(160)
const goal = z.string().trim().min(1).max(6000)
const backend = z.enum(['codex', 'claude'])
const historical = z.enum(['continue', 'reopen', 'extend', 'fix', 'handoff'])
const action = z.enum(['new', ...historical.options, 'reference'])
const source = workRef.extend({ revision: version })
export const historyAction = source.extend({
  conversationId: identity, eventId: uuid, action: historical,
  target: z.enum(['original', 'current']), instruction: goal, workerBackend: backend.optional(), recipe: recipeSelection.optional(),
})
const step = z.object({
  accessMode: z.enum(['read-only', 'write']).optional().describe('Use read-only for analysis without edits or file outputs.'),
  key, workspaceId: identity, title, goal, action, workerBackend: backend.optional(),
  source: source.optional().describe('Exact work_history match and current revision. Only reference may point to another project.'),
  target: z.enum(['current', 'original']).default('current'),
  dependencies: z.array(key).max(7).default([]),
  outputs: z.array(outputPath).max(8).default([]).describe('Specific non-sensitive relative output files for downstream consumers. Omit if none.'),
}).strict()
export const groupPlan = z.object({
  title, parentId: uuid.optional(), steps: z.array(step).min(1).max(8),
}).strict()
export type GroupPlan = z.infer<typeof groupPlan>
export const groupControl = z.object({ id: uuid, revision: version, action: z.enum(['approve', 'refresh', 'restrict', 'cancel', 'resume', 'retry', 'verify']) }).strict()
const outcome = z.object({
  reportId: identity, assignmentRevision: version, executionId: uuid, reportVersion: z.string().length(64),
  summary: z.string(), version: versionSchema, limitations: z.array(z.string()), checks: z.array(z.string()),
  artifacts: z.array(z.object({ path: outputPath, sha256: z.string().length(64), bytes: version }).strict()).max(8),
}).strict()
const fragment = z.object({ id: identity, version: z.string().length(64), text: z.string(), excerpt: z.boolean() }).strict()
const list = z.array(z.string()).optional()
const material = workRef.extend({
  title: z.string(), historicalEvidenceOnly: z.literal(true), reportId: identity.optional(), lastReport: z.string().optional(),
  version: z.string().optional(), goal: z.string().optional(), constraints: list, instruction: fragment.optional(),
  recent: z.array(fragment).max(4).optional(), earlierInputsOmitted: z.boolean().optional(), completed: list,
  checks: z.array(z.tuple([z.string(), z.string()])).optional(), limitations: list, currentChanges: list,
})
const member = step.extend({
  target: versionSchema, source: source.extend({ title: z.string().min(1) }).optional(), background: material.optional(),
  state: z.enum(['waiting', 'dispatching', 'active', 'done', 'blocked', 'unknown', 'stale', 'cancelled']),
  previousInputs: z.array(uuid).optional(), failureRevision: version.optional(),
  stopReason: z.literal('closed').optional(),
  result: outcome.optional(), workId: uuid.optional(), inputId: uuid.optional(), diagnostic: z.string().optional(),
  root: z.string(), sourceRoot: z.string().optional(),
})
export const groupRecord = z.object({
  review: z.object({
    required: z.boolean(),
    changes: z.array(z.object({
      key, reason: z.enum(['files', 'head', 'branch', 'identity']),
      before: versionSchema, after: versionSchema, files: z.array(z.string()).max(100),
    })).max(8),
  }).optional(),
  id: uuid, title, revision: version, createdAt: version, updatedAt: version, parentId: uuid.optional(),
  conversationId: identity, eventId: identity, requestHash: z.string().length(64),
  state: z.enum(['proposed', 'running', 'cancelled', 'interrupted', 'blocked', 'completed', 'stale']),
  steps: z.array(member).min(1).max(8),
}).strict()
export type GroupRecord = z.infer<typeof groupRecord>
export type Member = GroupRecord['steps'][number]

// Preserve both ends of long instructions. Never nest earlier generated handoff envelopes.
function excerpt(text: string, limit: number) {
  return text.length <= limit ? text : text.slice(0, Math.floor(limit / 2)) + '\n[…]\n' + text.slice(-Math.ceil(limit / 2))
}

export function validateSteps(nodes: Array<Pick<GroupPlan['steps'][number], 'key' | 'action' | 'dependencies' | 'outputs' | 'source' | 'workspaceId'>>) {
  const keys = new Set(nodes.map(row => row.key))
  if (keys.size !== nodes.length) throw new Error('Duplicate work group step')
  const seen = new Set<string>()
  for (const row of nodes) {
    if (new Set(row.dependencies).size !== row.dependencies.length || row.dependencies.some(k => !keys.has(k)))
      throw new Error('Invalid work group prerequisite')
    if (new Set(row.outputs).size !== row.outputs.length) throw new Error('Duplicate output')
    if (row.action === 'new' ? row.source : !row.source) throw new Error('Specify the correct historical work')
    if (row.source && row.action !== 'reference' && row.source.workspaceId !== row.workspaceId)
      throw new Error('Only a reference may cross project boundaries')
    if (row.source && ['continue', 'reopen', 'handoff'].includes(row.action)) {
      const id = JSON.stringify([row.source.workspaceId, row.source.workId])
      if (seen.has(id)) throw new Error('A work can be continued only once per plan')
      seen.add(id)
    }
  }
  const ordered: string[] = []
  while (ordered.length < nodes.length) {
    const next = nodes.find(row => !ordered.includes(row.key) && row.dependencies.every(k => ordered.includes(k)))
    if (!next) throw new Error('Work group dependencies must be acyclic')
    ordered.push(next.key)
  }
  return ordered
}

export async function assertIdle(host: DesktopSuperAgentService, ref: NonNullable<WorkStep['source']>) {
  const { workspaceId, workId } = ref
  const detail = await host.workDetail(workspaceId, workId)
  if (await host.history.transferBusy(detail))
    throw new Error('Original work is still active or has an unresolved delivery. Resolve it before transferring.')
  return detail
}

export async function prepareGroupSteps(host: DesktopSuperAgentService, plan: GroupPlan, signal: AbortSignal) {
  const order = validateSteps(plan.steps)
  if (plan.steps.length === 1 && !plan.steps[0].source) throw new Error('Use normal dispatch for a single new work')
  const steps: Member[] = []
  for (const id of order) {
    signal.throwIfAborted()
    const node = { ...plan.steps.find(item => item.key === id)! }
    const { source, action, workspaceId } = node
    const project = await registeredProject(host, workspaceId)
    let path = project.path, backend = node.workerBackend
    let background: Member['background'], sourceRoot: string | undefined
    let history: Member['source']
    if (source) {
      const ref = { workspaceId: source.workspaceId, workId: source.workId }
      sourceRoot = (await registeredProject(host, ref.workspaceId)).path
      const review = await host.history.inspect(ref)
      const { work, inputs, reports, deliveries } = await host.workDetail(ref.workspaceId, ref.workId)
      if (source.revision !== work.revision || review.source.revision !== work.revision) throw new Error('Work changed. Refresh the history first.')
      history = { ...source, title: work.title }
      const prior = review.source.backend ?? 'codex'
      if (action === 'continue' || action === 'reopen') {
        const restricted = await isAnalysis(host.store.directory, workspaceId, source.workId)
        if (node.accessMode && (node.accessMode === 'read-only') !== restricted)
          throw new Error('Access mode cannot change on an existing work. Create separate work.')
        if (restricted) node.accessMode = 'read-only'
        if ((action === 'reopen') !== (work.closedAt !== null)) throw new Error('Closed work requires explicit reopening')
        if (backend && prior !== backend) throw new Error('Use a handoff to change engines')
        backend = prior
      }
      if (action === 'handoff' && (!backend || backend === prior)) throw new Error('Choose the other engine to take over')
      if (action === 'handoff' || action === 'continue' || action === 'reopen') await assertIdle(host, history)
      if (node.target === 'original') {
        if (source.workspaceId !== workspaceId || !review.originalAvailable || !review.original) throw new Error('Original checkout is unavailable')
        path = review.original.path
      }
      if (action !== 'reference' && review.original && review.current?.repositoryIdentity !== review.original.repositoryIdentity)
        throw new Error('The original repository identity changed')
      const report = reports.find(r => r.id === work.latestReportId)
      const common = { ...ref, title: excerpt(work.title, 320), lastReport: report && excerpt(report.summary, 1600),
        reportId: report?.id, version: review.original?.head, historicalEvidenceOnly: true as const }
      // Never export an entire user conversation, private answers, logs or old execution permissions.
      if (action === 'reference') background = common
      else {
        const original = inputs.find(row => row.id === work.sourceInputId)
        if (!original) throw new Error('The original instruction is missing')
        const body = report && (await host.readResource(ref.workspaceId, report.resourceId)).text
        const details = body ? parseWorkerReport(body)?.report : undefined
        const sent = new Set(deliveries.filter(row => ['incorporated', 'delivered'].includes(row.status)).map(row => row.inputId))
        const followups = inputs.filter(input => input.id !== original.id && sent.has(input.id) && !input.answerTo
          && !work.questionResponses?.some(answer => answer.inputId === input.id))
        const selection = await host.orchestration.select({
          action, supplements: followups.length, changes: review.changes.length,
          completed: details?.completed.length ?? 0, limitations: details?.limitations.length ?? 0,
          checks: details?.checks.slice(0, 1024).map(item => item.status) ?? [],
        }, signal)
        const limit = selection?.excerpt ?? 2200
        const read = async (input: typeof original) => {
          const value = await host.readResource(ref.workspaceId, input.resourceId)
          const text = input.eventId.startsWith('work-group:') ? host.groups.inputGoal(ref.workspaceId, input.id) : value.text
          if (!text) throw new Error('The source instruction cannot be recovered')
          return { id: input.id, version: value.resource.sha256, text: excerpt(text, limit), excerpt: text.length > limit }
        }
        const instruction = await read(original)
        const prompt = work.assignment?.goal ?? work.goal
        const constraints = work.assignment?.constraints ?? []
        const recent = await Promise.all(followups.slice(Math.max(0, followups.length - (selection?.recent ?? 4))).map(read))
        const checks = details && (selection ? selection.checks.map(i => details.checks[i]) : details.checks.slice(0, 10))
        background = { ...common, goal: excerpt(prompt, limit), constraints, instruction, recent,
          earlierInputsOmitted: followups.length > recent.length,
          completed: details?.completed.slice(0, selection?.completed ?? 8).map(row => excerpt(row, 300)),
          checks: checks?.map(check => [excerpt(check.method, 220), check.status]),
          limitations: details?.limitations.slice(0, selection?.limitations ?? 10).map(row => excerpt(row, 300)),
          currentChanges: review.changes.slice(0, selection?.changes ?? 20).map(path => excerpt(path, 200)) }
        if (JSON.stringify(background).length > 40000) throw new Error('The active constraints exceed the handoff budget. Review the source before continuing.')
      }
    } else if (node.target === 'original') throw new Error('A new project step must use the registered checkout')
    if (node.accessMode === 'read-only' && node.outputs.length)
      throw new Error('Read-only work cannot produce output files')
    const target = steps.find(item => sameLocation(item.target.path, path))?.target ?? await pinVersion(path, signal)
    const previous = steps.filter(item => overlaps(item.target.path, target.path))
    if (previous.some(item => workspaceId !== item.workspaceId || !sameLocation(item.target.path, target.path)))
      throw new Error('Registered projects must have independent checkout roots')
    const workerBackend = await host.parallelBackend(backend)
    steps.push({ ...node, workerBackend, source: history, root: project.path, sourceRoot, target, background, state: 'waiting' })
  }
  const layout = await host.orchestration.order('group', steps.map((node, i) => ({
    role: 'other', added: true, mutable: true,
    dependencies: node.dependencies.map(key => steps.findIndex(step => step.key === key)),
    conflicts: steps.flatMap((other, j) => i !== j && sameLocation(node.target.path, other.target.path) ? [j] : []),
  })), signal)
  if (layout) return layout.order.map(i => ({
    ...steps[i], dependencies: layout.dependencies[i].map(dep => steps[dep].key),
  }))
  // Pre-orchestration packages retain their original serial checkout rule.
  for (const [index, step] of steps.entries()) {
    const prior = steps.slice(0, index).reverse().find(row => sameLocation(row.target.path, step.target.path))
    if (prior && !step.dependencies.includes(prior.key)) step.dependencies = [...step.dependencies, prior.key]
  }
  return steps
}
