// weave:agent-superagent-decision-points
import type { SuperAgentWorkflowNodePlan, WorkflowDecision } from '../../../../shared/superagent-workflow'

export type GraphNode = { key: string; dependencies: string[]; step?: SuperAgentWorkflowNodePlan; gate?: WorkflowDecision }

/** Replace only the gated edges. The Worker DAG and progress counts remain unchanged. */
export function workflowGraph(steps: SuperAgentWorkflowNodePlan[], decisions: WorkflowDecision[] = []): GraphNode[] {
  const gates = decisions.map(gate => ({ key: gate.key, dependencies: [...new Set(gate.options.map(row => row.sourceKey))], gate }))
  const rows: GraphNode[] = steps.map(step => {
    const waiting = gates.filter(row => row.gate.targets.includes(step.key))
    const direct = step.dependencies.filter(key => !waiting.some(row => row.dependencies.includes(key)))
    return { key: step.key, dependencies: [...direct, ...waiting.map(row => row.key)], step }
  })
  const ordered: GraphNode[] = []
  const pending = new Set<GraphNode>([...rows, ...gates])
  while (pending.size) {
    const ready = [...pending].filter(row => row.dependencies.every(key => ordered.some(other => other.key === key)))
    // Incomplete forms still have a preview. Only a validated graph can be saved.
    if (!ready.length) return ordered.concat([...pending])
    for (const row of ready) { pending.delete(row); ordered.push(row) }
  }
  return ordered
}

export function proposalLayout(graph: GraphNode[]) {
  const gate = graph.find(node => node.gate)
  if (!gate || gate.dependencies.length > 2 || !gate.dependencies.length || graph.some(row => row !== gate && row.gate)) return
  const sources = gate.dependencies.map(key => graph.find(row => row.key === key))
  if (sources.some(node => !node || node.dependencies.length)) return
  const targets = graph.filter(row => row !== gate && !sources.includes(row))
  if (!targets.length || targets.length > 2 || !targets[0].dependencies.includes(gate.key)
    || targets[1] && !targets[1].dependencies.includes(targets[0].key)) return
  return { gate, sources: sources as GraphNode[], targets }
}

export function previewLayout(rows: GraphNode[]) {
  const proposal = proposalLayout(rows)
  const levels = new Map<string, number>()
  for (const row of rows) levels.set(row.key, Math.max(0, ...row.dependencies.map(key => (levels.get(key) ?? -1) + 1)))
  const columns = proposal ? [proposal.sources, [proposal.gate], proposal.targets]
    : Array.from({ length: 1 + Math.max(0, ...levels.values()) }, (_, i) => rows.filter(row => levels.get(row.key) === i))
  const height = Math.max(...columns.map(col => col.length)) * 78 + 12
  const width = columns.length * 177 - 44
  const points = columns.flatMap((col, c) => col.map((row, i) => ({
    ...row, x: 67 + 177 * c, y: height / 2 + (i - (col.length - 1) / 2) * 78,
    w: row.gate ? 102 : 112, h: row.gate ? 34 : 50,
  })))
  return { points, width, height }
}

/** Shared slots for the wide proposal fan-in and the vertically connected narrow board. */
export function decisionPositions(graph: GraphNode[]) {
  const proposal = proposalLayout(graph)
  const areas = new Map<string, React.CSSProperties>()
  const place = (key: string, wide: string, phone: string) => {
    areas.set(key, { '--gate-area': wide, '--phone-area': phone } as React.CSSProperties)
  }
  if (proposal) {
    const { sources, targets, gate } = proposal
    sources.forEach((row, index) => place(row.key,
      sources.length === 1 ? '1 / 1 / 3 / 2' : (index + 1) + ' / 1', sources.length === 1 ? '1 / 1 / 2 / 3' : '1 / ' + (index + 1)))
    place(gate.key, '1 / 2 / 3 / 3', '2 / 1 / 3 / 3')
    targets.forEach((row, i) => place(row.key,
      targets.length === 1 ? '1 / 3 / 3 / 4' : (i + 1) + ' / 3', (i + 3) + ' / 1 / ' + (i + 4) + ' / 3'))
  } else {
    graph.forEach((row, i) => place(row.key, (i + 1) + ' / 1', (i + 1) + ' / 1'))
  }
  return { proposal, areas }
}
