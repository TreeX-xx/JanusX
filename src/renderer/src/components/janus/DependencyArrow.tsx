// weave:agent-superagent-parallel-view
export function WireMarker({ id, compact }: { id: string; compact?: boolean }) {
  const size = compact ? 11 : 14
  return <defs>
    <marker id={id} markerWidth={size} markerHeight={size} viewBox="-7 -7 14 14"
      markerUnits="userSpaceOnUse" orient="auto" refX="0" refY="0">
      <path d="M-5 -4 0 0 -5 4" stroke="currentColor" fill="none" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </marker>
  </defs>
}

export function WireSource({ x, y }: { x: number; y: number }) {
  return <circle cx={x} cy={y} r={2.35} stroke="currentColor" strokeWidth={1.4} fill="var(--pane-surface, var(--shell-canvas))" />
}
