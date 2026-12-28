// weave:agent-superagent-independence
import { z } from 'zod'
import type { JsonValue } from '@janusx/plugin-sdk'
import type { NativePluginService } from '../../plugins/native-service'
import { hashText } from './persistence'

export type SuperAgentActivation = Pick<NativePluginService, 'active' | 'signal' | 'call'>
  & Partial<Pick<NativePluginService, 'declares'>>

const method = 'orchestration.decide'
const index = z.number().int().min(0).max(7)
const positions = z.array(index).max(8).refine(values => new Set(values).size === values.length)
const text = z.string().trim().min(1).max(6000)
const count = (max: number) => z.number().int().min(0).max(max)
const literal = z.string().min(1).max(10_000).refine(value => !!value.trim())
const search = z.object({
  variants: z.array(literal).max(12), tokens: z.array(literal).max(500),
  minimum: z.number().int().min(1).max(500), titleBonus: count(100),
  variantScore: count(99), partialScore: count(99), contentLimit: count(100),
}).strict()
export type HistorySearch = z.infer<typeof search>

const material = z.object({
  recent: count(4), changes: count(20), completed: count(8), limitations: count(10),
  checks: z.array(count(1023)).max(10), excerpt: z.number().int().min(128).max(2200),
}).strict()
const graph = z.object({ order: positions, dependencies: z.array(positions).min(1).max(8) }).strict()
const release = z.object({ ready: positions, blocked: positions }).strict()
const guidance = z.object({ dispatch: text, parallel: text, continuity: text }).strict()
const pair = (size: number) => {
  const label = z.string().trim().min(1).max(size).regex(/^[^\x00-\x1f\u202a-\u202e\u2066-\u2069]+$/u)
  return z.object({ en: label, 'zh-CN': label }).strict()
}
const recipeId = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/)
export const recipeSelection = z.object({
  id: recipeId, version: z.string().regex(/^[0-9a-f]{64}$/), language: z.enum(['en', 'zh-CN']),
}).strict()
const catalog = z.array(z.object({
  id: recipeId, action: z.enum(['fix', 'extend']), label: pair(56), description: pair(256),
  followups: z.array(z.object({ title: pair(120), goal: pair(960) }).strict()).min(1).max(3),
}).strict()).max(4).refine(rows => new Set(rows.map(r => r.id)).size === rows.length)
export type PlanNode = {
  dependencies: number[]; conflicts: number[]; role: 'develop' | 'other' | 'test'; added: boolean; mutable: boolean
}

/** A native decision can only select from candidates supplied by this host.
 * Absence of the declared method selects the old contract. An invalid response,
 * timeout, cancellation or a replaced activation must never be treated as absence. */
export class PluginOrchestration {
  constructor(private current: () => SuperAgentActivation | undefined) {}

  private async request<T>(operation: string, fields: Record<string, JsonValue>, result: z.ZodType<T>, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const activation = this.current()
    if (!activation) return
    activation.signal.throwIfAborted()
    if (!activation.active) throw new Error('SuperAgent plugin is inactive')
    if (!activation.declares?.(method)) return
    const active = signal ? AbortSignal.any([activation.signal, signal]) : activation.signal
    const value = await activation.call(method, { version: 1, input: { operation, ...fields } }, active, 5000)
    active.throwIfAborted()
    if (activation !== this.current() || !activation.active) throw new Error('SuperAgent plugin changed during a decision')
    const reply = z.object({ version: z.literal(1), operation: z.literal(operation), result }).strict().safeParse(value)
    if (!reply.success) throw new Error('Invalid SuperAgent plugin decision for ' + operation)
    return reply.data.result
  }

  instructions(signal: AbortSignal) {
    return this.request('instructions', {}, guidance, signal)
  }

  history(query: string, signal?: AbortSignal) {
    return this.request('history.search', { query }, search, signal)
  }

  async recipes(signal?: AbortSignal) {
    const rows = await this.request('history.recipes', {}, catalog, signal)
    return (rows ?? []).map(row => ({ ...row, version: hashText(JSON.stringify(row)) }))
  }

  async select(input: {
    action: string; supplements: number; completed: number; changes: number; limitations: number; checks: string[]
  }, signal: AbortSignal) {
    const selection = await this.request('history.material', input, material, signal)
    if (selection && (selection.recent > input.supplements || selection.completed > input.completed ||
        selection.changes > input.changes || selection.limitations > input.limitations ||
        new Set(selection.checks).size !== selection.checks.length || selection.checks.some(i => i >= input.checks.length)))
      throw new Error('Invalid SuperAgent history selection')
    return selection
  }

  async order(kind: 'parallel' | 'group', nodes: PlanNode[], signal?: AbortSignal) {
    const plan = await this.request('plan.order', { kind, nodes }, graph, signal)
    if (!plan) return
    const { order, dependencies } = plan
    const invalid = () => new Error('Invalid SuperAgent dependency plan')
    if (order.length !== nodes.length || dependencies.length !== nodes.length || order.some(i => !nodes[i])) throw invalid()
    const ancestors = new Map<number, Set<number>>()
    const required = new Map<number, Set<number>>()
    for (const id of order) {
      const task = nodes[id], prior = new Set<number>(), prerequisites = new Set<number>()
      if (task.dependencies.some((d, index) => dependencies[id][index] !== d)) throw invalid()
      for (const dep of dependencies[id]) {
        const upstream = ancestors.get(dep)
        if (!upstream) throw invalid()
        const verification = kind === 'parallel' && task.role === 'test' && nodes[dep].role === 'develop'
        if (!task.dependencies.includes(dep)) {
          if (!task.mutable || !(task.added || nodes[dep].added) || !(task.conflicts.includes(dep) || verification)) throw invalid()
        }
        // A newly invented write barrier cannot turn final verification into a test-first plan.
        if (verification || task.dependencies.includes(dep)) {
          prerequisites.add(dep)
          for (const ancestor of required.get(dep)!) prerequisites.add(ancestor)
        }
        prior.add(dep)
        for (const ancestor of upstream) prior.add(ancestor)
      }
      ancestors.set(id, prior)
      required.set(id, prerequisites)
    }
    // Never accept missing write barriers, or a verification step independent
    // of newly introduced development. Explicit test-first graphs remain valid.
    for (const [i, task] of nodes.entries()) for (const [j, other] of nodes.entries()) {
      if (i === j || !(task.added || other.added)) continue
      if (ancestors.get(i)!.has(j)) continue
      const verify = kind === 'parallel' && task.role === 'test' && task.mutable && other.role === 'develop'
      if (verify && !required.get(j)!.has(i)) throw invalid()
      if (task.conflicts.includes(j) && !ancestors.get(j)!.has(i)) throw invalid()
    }
    return plan
  }

  async advance(nodes: Array<{ state: string; dependencies: number[] }>, signal: AbortSignal) {
    signal.throwIfAborted()
    const eligible: number[] = [], blocked: number[] = []
    for (const [i, task] of nodes.entries()) {
      if (task.state !== 'waiting') continue
      if (task.dependencies.every(dep => nodes[dep]?.state === 'done')) eligible.push(i)
      if (task.dependencies.some(dep => blocked.includes(dep)
        || ['blocked', 'stale', 'unknown', 'cancelled'].includes(nodes[dep]?.state))) blocked.push(i)
    }
    if (!eligible.length && !blocked.length) return { ready: [], blocked }
    const next = await this.request('group.advance', { nodes }, release, signal)
    if (!next) return { ready: eligible, blocked }
    // A plugin can choose a smaller batch. It cannot manufacture progress,
    // suppress a blocked dependency or strand runnable work with no way to wake.
    if (next.ready.some(i => !eligible.includes(i)) || next.blocked.length !== blocked.length ||
        next.blocked.some(i => !blocked.includes(i)) ||
        (eligible.length && !next.ready.length && !nodes.some(node => node.state === 'active')))
      throw new Error('Invalid SuperAgent group decision')
    return next
  }
}
