// Note: .agents/notes/workbench/island-hifi-optimized-alignment.md
export type CompanionPose = 'idle' | 'listen' | 'read' | 'receive' | 'attention' | 'done'

export function JanusCompanion({ pose, direction, label }: { pose: CompanionPose; direction: 1 | -1; label?: string }) {
  return <span className="janus-companion janus-eye-group" data-pose={pose} data-direction={direction} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <span className="janus-companion-gesture">
      <span className="janus-companion-band ivory" /><span className="janus-companion-band orange" />
      <span className="janus-companion-visor"><span className="janus-companion-gaze">
        <span className="janus-companion-lids"><i /><i /></span>
      </span></span>
    </span>
  </span>
}
