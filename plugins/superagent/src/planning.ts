// weave:agent-superagent-independence
import { z } from 'zod'
import { NativeServiceError } from '@janusx/plugin-sdk'

const index = z.number().int().min(0).max(7)
const edges = z.array(index).max(7)
const task = z.object({
  dependencies: edges, conflicts: edges, role: z.enum(['develop', 'test', 'other']),
  added: z.boolean(), mutable: z.boolean(),
}).strict()
export const plan = z.object({
  operation: z.literal('plan.order'), kind: z.enum(['parallel', 'group']), nodes: z.array(task).min(1).max(8),
}).strict()

// Nodes are opaque positions. The service does not receive permission to name
// projects, change instructions, select a different engine or run an operation.
export function orderPlan({ nodes, kind }: z.infer<typeof plan>) {
  const ids = nodes.map((_, i) => i)
  const dependencies = nodes.map(node => [...node.dependencies])
  const has = (target: number, required: number, seen = new Set<number>()): boolean => {
    if (seen.has(target)) return false
    seen.add(target)
    return dependencies[target].some(index => index === required || has(index, required, seen))
  }
  for (const [i, node] of nodes.entries()) {
    if ([...node.dependencies, ...node.conflicts].some(n => n === i || n >= nodes.length))
      throw new NativeServiceError('INVALID_GRAPH')
  }
  if (kind === 'parallel') for (const [test, node] of nodes.entries()) {
    if (node.role !== 'test' || !node.mutable) continue
    for (const [dev, other] of nodes.entries()) {
      if (other.role === 'develop' && (other.added || node.added) && !has(test, dev) && !has(dev, test))
        dependencies[test].push(dev)
    }
  }
  const order: number[] = []
  while (order.length !== nodes.length) {
    const next = ids.find(i => !order.includes(i) && dependencies[i].every(d => order.includes(d)))
    if (next === undefined) throw new NativeServiceError('CYCLIC_PREREQUISITES')
    for (const previous of order) {
      if (!(nodes[previous].added || nodes[next].added) || !nodes[next].conflicts.includes(previous) || has(next, previous)) continue
      if (!nodes[next].mutable) throw new NativeServiceError('CONFLICTING_LIVE_STEP')
      dependencies[next].push(previous)
    }
    order.push(next)
  }
  return { order, dependencies }
}

export const advance = z.object({
  operation: z.literal('group.advance'),
  nodes: z.array(z.object({
    state: z.enum(['waiting', 'dispatching', 'active', 'done', 'blocked', 'unknown', 'stale', 'cancelled']),
    dependencies: edges,
  }).strict()).min(1).max(8),
}).strict()

export function readySteps({ nodes }: z.infer<typeof advance>) {
  const ready: number[] = [], blocked: number[] = []
  for (const [index, node] of nodes.entries()) {
    if (node.dependencies.some(d => d >= index)) throw new NativeServiceError('INVALID_GRAPH')
    if (node.state !== 'waiting') continue
    if (node.dependencies.some(d => blocked.includes(d) || ['blocked', 'unknown', 'stale', 'cancelled'].includes(nodes[d].state)))
      blocked.push(index)
    else if (node.dependencies.every(d => nodes[d].state === 'done')) ready.push(index)
  }
  // At limited global capacity, start the longest dependency chain first.
  // Keep the proposal order for tasks with the same downstream depth.
  const depth = nodes.map(() => 0)
  for (let i = nodes.length - 1; i >= 0; i--) {
    if (nodes[i].state !== 'waiting' || blocked.includes(i)) continue
    for (const dep of nodes[i].dependencies) depth[dep] = Math.max(depth[dep], depth[i] + 1)
  }
  return { ready: ready.sort((a, b) => depth[b] - depth[a]), blocked }
}
