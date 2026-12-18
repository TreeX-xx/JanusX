// weave:blueprint-navigation-projection
import { isModule, type Item, type Project } from './model'

export function groupIdeas(model: Project, module?: string, query = '') {
  const groups = new Map<string, Item[]>()
  const term = query.trim().toLowerCase()
  for (const item of model.all) {
    if (item.kind !== 'idea' || item.status === 'retired') continue
    if (module && !model.trail(item.module).some(i => i.ref === module)) continue
    const key = item.module ?? ''
    if (term && !(item.title + ' ' + (model.items.get(key)?.title ?? '')).toLowerCase().includes(term)) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(item)
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length)
}

// Only declared module edges. Keep unresolved targets visible and never treat
// document references, parentage or requirement prerequisites as dependencies.
export function moduleGraph(model: Project) {
  const modules = model.modules.filter(isModule)
  const graph = new Map(modules.map(m => [m.ref, {
    module: m, callers: [] as string[], uses: [...new Set(m.topic!.dependsOn ?? [])],
  }]))
  for (const [from, node] of graph) for (const to of node.uses) graph.get(to)?.callers.push(from)
  return graph
}

export function impact(graph: ReturnType<typeof moduleGraph>, target: string) {
  const queue = [target], next = new Map<string, string | undefined>([[target, undefined]])
  // Store one shortest route per caller. Reconstruct only the paths being shown.
  const pathTo = (from: string) => {
    const path: string[] = []
    for (let key: string | undefined = from; key; key = next.get(key)) path.push(key)
    return path
  }
  let cycle: string[] | undefined
  for (let i = 0; i < queue.length; i++) {
    const key = queue[i]
    for (const from of graph.get(key)?.callers ?? []) {
      if (from === target && !cycle) cycle = [target, ...pathTo(key)]
      if (next.has(from)) continue
      next.set(from, key)
      queue.push(from)
    }
  }
  return { indirect: queue.slice(1).filter(k => next.get(k) !== target), pathTo, cycle }
}
