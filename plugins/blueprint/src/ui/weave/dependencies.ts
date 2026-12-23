// Note: .weave/blueprint/navigation/projection.md
import type { Group } from './Overview'

/** Only edges whose two ends belong to this browsing level can be drawn. */
export function dependencies(groups: Group[]) {
  const ids = new Set(groups.map(g => g.id))
  const nodes = new Map(groups.map(group => [group.id, {
    group, incoming: [] as string[],
    outgoing: (group.module?.topic?.dependsOn ?? []).filter(id => id !== group.id && ids.has(id)),
  }]))
  for (const [id, node] of nodes) for (const target of node.outgoing) nodes.get(target)!.incoming.push(id)
  return nodes
}

// Build from the leaves back towards their callers. Selection and hover never
// participate in placement. A cycle breaks only the ordering, never the arrows.
export function dependencyGrid(nodes: ReturnType<typeof dependencies>) {
  const remaining = new Map<string, number>(), isolated: string[] = []
  for (const [id, { incoming, outgoing }] of nodes) {
    if (incoming.length || outgoing.length) remaining.set(id, outgoing.length)
    else isolated.push(id)
  }
  const columns: string[][] = []
  let ready = [...remaining.keys()].filter(id => !remaining.get(id))
  while (remaining.size) {
    const column = ready.length ? ready : [remaining.keys().next().value!]
    columns.push(column)
    ready = []
    for (const id of column) {
      remaining.delete(id)
      for (const caller of nodes.get(id)!.incoming) {
        const count = remaining.get(caller)
        if (!count) continue
        remaining.set(caller, count - 1)
        if (count === 1) ready.push(caller)
      }
    }
  }
  const rows = Math.max(0, ...columns.map(c => c.length))
  const grid = new Map<string, { col: number; row: number; first: boolean }>()
  columns.forEach((column, index) => {
    // Put callers near their targets. In particular, sharing a dependency
    // should not reverse the order of two otherwise parallel connections.
    const order = new Map(column.map(id => {
      const targets = nodes.get(id)!.outgoing.flatMap(ref => grid.get(ref)?.row ?? [])
      return [id, targets.reduce((sum, row) => sum + row, 0) / (targets.length || 1)]
    }))
    column.sort((a, b) => order.get(a)! - order.get(b)!)
    column.forEach((id, i) => grid.set(id, { col: columns.length - index - 1, row: (rows - column.length) / 2 + i, first: !i }))
  })
  const width = Math.max(columns.length, Math.ceil(Math.sqrt(isolated.length)))
  isolated.forEach((id, i) => grid.set(id, { col: i % width, row: rows + Math.floor(i / width), first: false }))
  return grid
}
