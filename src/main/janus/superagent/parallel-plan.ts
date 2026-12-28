// weave:agent-superagent-parallel-processing
import { z } from 'zod'
import { validateWorkflowGraph, workflowPlanSchema } from '@janus-agent/janus-agent/superagent/workflow-store'
import type { ParallelStep, ParallelRequest } from '../../../shared/parallel-work'
import type { SuperAgentWorkflow, SuperAgentWorkflowNodePlan } from '../../../shared/superagent-workflow'
import type { PluginOrchestration } from './plugin-orchestration'

const key = workflowPlanSchema.shape.key
const uuid = z.string().uuid()
export const parallelNode = workflowPlanSchema.shape.nodes.element.extend({
  writePaths: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(320)
        .refine((p) => !/^[\\/]|[:*?\x00-\x1f]|(^|[\\/])\.{1,2}([\\/]|$)/.test(p)),
    )
    .max(40)
    .optional()
    .describe(
      'Expected writable repo-relative files or directories. Omit for unknown, [] only for observation. Never a permission grant.',
    ),
})
export const proposal = z
  .object({
    kind: z.literal('plan'),
    title: workflowPlanSchema.shape.title,
    goal: workflowPlanSchema.shape.goal,
    reason: z.string().trim().min(1).max(1000),
    nodes: z.array(parallelNode).max(8),
    change: z
      .object({
        workflowId: uuid,
        expectedRevision: z.number().int().nonnegative().safe(),
        links: z.array(z.object({ target: key, requires: key }).strict()).max(32),
      })
      .strict()
      .optional(),
  })
  .strict()
export const requestSchema = z.discriminatedUnion('kind', [
  proposal,
  z.object({ kind: z.literal('scan'), filter: z.string().trim().max(128) }).strict(),
  z.object({ kind: z.literal('join'), workIds: z.array(uuid).min(1).max(8) }).strict(),
])

type Proposal = Extract<ParallelRequest, { kind: 'plan' }>
const normalized = (path: string) =>
  path
    .normalize('NFC')
    .replace(/[\\/]+/g, '/')
    .replace(/\/$/, '')
    .toLowerCase()
export function overlapsWrites(a: ParallelStep, b: ParallelStep) {
  if (!a.writePaths?.length || !b.writePaths?.length) return a.writePaths?.length !== 0 && b.writePaths?.length !== 0
  return a.writePaths
    .map(normalized)
    .some((x) => b.writePaths!.map(normalized).some((y) => x === y || x.startsWith(y + '/') || y.startsWith(x + '/')))
}

/** Preserve explicit dependencies, then order potentially conflicting writers topologically.
 * Treat steps without a declared scope as writers. Only unstarted steps can gain prerequisites. */
export async function prepareProposal(value: Proposal, flow?: SuperAgentWorkflow, plugin?: PluginOrchestration, signal?: AbortSignal) {
  const plan = structuredClone(value)
  if (plan.change) {
    if (
      !flow ||
      flow.id !== plan.change.workflowId ||
      flow.revision !== plan.change.expectedRevision ||
      !['running', 'paused'].includes(flow.state) ||
      flow.repairRound ||
      flow.unsupportedDecision
    )
      throw new Error('Workflow changed. Inspect the active version again.')
    if (!plan.nodes.length && !plan.change.links.length) throw new Error('Empty workflow change')
  } else if (flow || plan.nodes.length < 2) throw new Error('A parallel plan needs at least two steps')
  const existing = structuredClone(flow?.nodes ?? [])
  const all: ParallelStep[] = [...existing, ...plan.nodes]
  if (all.length > 8) throw new Error('A workflow supports up to eight steps')
  for (const link of plan.change?.links ?? []) {
    const target = existing.find((n) => n.key === link.target && n.state === 'waiting' && !n.inputId)
    if (!target) throw new Error('Only waiting steps can receive additional prerequisites')
    target.dependencies.push(link.requires)
  }
  validateWorkflowGraph(all, flow)
  const layout = await plugin?.order('parallel', all.map((node, i) => ({
    dependencies: node.dependencies.map(key => all.findIndex(item => item.key === key)),
    conflicts: all.flatMap((other, j) => i !== j && overlapsWrites(node, other) ? [j] : []),
    role: node.role, added: i >= existing.length,
    mutable: i >= existing.length || (existing[i].state === 'waiting' && !existing[i].inputId),
  })), signal)
  if (layout) {
    for (const [index, node] of all.entries()) {
      for (const dep of layout.dependencies[index].slice(node.dependencies.length)) {
        const requires = all[dep].key
        if (index < existing.length) plan.change!.links.push({ target: node.key, requires })
        node.dependencies.push(requires)
      }
    }
  } else orderLegacyPlan(plan, existing, all)
  validateWorkflowGraph(all, flow)
  const result = proposal.parse(plan)
  executableNodes(result.nodes).forEach((n) => workflowPlanSchema.shape.nodes.element.parse(n))
  return result
}

// Compatibility with 0.1.4 and earlier packages without the orchestration protocol.
function orderLegacyPlan(plan: Proposal, existing: SuperAgentWorkflow['nodes'], all: ParallelStep[]) {
  const ordered: ParallelStep[] = []
  const has = (n: ParallelStep, key: string): boolean =>
    n.dependencies.some((k) => k === key || has(all.find((i) => i.key === k)!, key))
  // A final test needs the combined result. Do not silently validate the previous version.
  for (const test of all.filter((n) => n.role === 'test')) {
    for (const dev of all.filter((n) => n.role === 'develop')) {
      if ((!plan.nodes.includes(dev) && !plan.nodes.includes(test)) || has(test, dev.key) || has(dev, test.key)) continue
      if (!plan.nodes.includes(test)) {
        const current = existing.find((n) => n.key === test.key)!
        if (current.state !== 'waiting' || current.inputId) continue
        plan.change!.links.push({ target: test.key, requires: dev.key })
      }
      test.dependencies.push(dev.key)
    }
  }
  while (ordered.length < all.length) {
    const next = all.find((n) => !ordered.includes(n) && n.dependencies.every((k) => ordered.some((i) => i.key === k)))
    if (!next) throw new Error('Cyclic prerequisites')
    for (const prior of ordered) {
      if (!overlapsWrites(prior, next) || has(next, prior.key)) continue
      if (plan.nodes.includes(next)) next.dependencies.push(prior.key)
      else if (plan.nodes.includes(prior)) {
        const current = existing.find((n) => n.key === next.key)!
        if (current.state !== 'waiting') throw new Error('Conflicting live step')
        next.dependencies.push(prior.key)
        plan.change!.links.push({ target: next.key, requires: prior.key })
      }
    }
    ordered.push(next)
  }
}

export function executableNodes(nodes: ParallelStep[]): SuperAgentWorkflowNodePlan[] {
  return nodes.map(({ writePaths, ...step }) => ({
    ...step,
    goal: [
      step.goal,
      writePaths &&
        (writePaths.length
          ? 'Limit changes to these paths and preserve all peer edits: ' + JSON.stringify(writePaths)
          : 'Read only. Report findings without writing files or running mutating commands.'),
    ]
      .filter(Boolean)
      .join('\n'),
  }))
}

// Preserve existing named workflows and legacy unscoped plans. New inline plans can also
// declare scopes and keep their per-step model settings when dependencies are inserted.
export async function scopedAssignments<T extends ParallelStep>(steps: T[], plugin?: PluginOrchestration, signal?: AbortSignal) {
  if (!steps.some((step) => step.writePaths)) return steps
  const nodes = steps.map((step) => parallelNode.strip().parse(step))
  const ordered = await prepareProposal({ kind: 'plan', reason: 'Inline', title: 'Inline', goal: 'Inline', nodes }, undefined, plugin, signal)
  return executableNodes(ordered.nodes).map((step, index) => {
    const { writePaths: _paths, ...original } = steps[index]
    return { ...original, ...step }
  })
}
