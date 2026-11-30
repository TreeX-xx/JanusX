// Note: .agents/notes/workbench/island-hifi-optimized-alignment.md
export type CompanionPose = 'idle' | 'listen' | 'read' | 'receive' | 'attention' | 'done'

export function JanusCompanion({ pose, direction, label }: { pose: CompanionPose; direction: 1 | -1; label?: string }) {
  return <span className="janus-companion janus-eye-group" data-pose={pose} data-direction={direction} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <span className="janus-companion-gesture">
      <svg className="janus-companion-mark" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
        <path d="M4.5 6.8 H10 Q11 6.8 11.7 7.6 L16.1 12.2 Q17 13.2 18.5 13.4
          L22.2 13.9 Q25 14.3 25.7 17 L26.4 19.4 Q26.8 20.7 27.6 21.9
          L32 28.2 Q32.8 29.5 31.4 29.5 H26.2 Q25.3 29.5 24.6 28.8
          L20.1 24.3 Q19.2 23.4 17.9 23.2 L13.7 22.6 Q10.3 22.1 9.7 19.5
          L9 16.7 Q8.8 15.6 8 14.4 L3.8 8.1 Q3 6.8 4.5 6.8 Z" />
        <path className="janus-companion-accent" d="M4.5 30 Q3.1 30 3.8 28.8 L8.3 22 Q9 21 9.1 19.5
          L9.3 17.6 Q9.6 14.3 12.9 13.5 L17.3 12.5 Q18.7 12.2 19.8 11.1
          L24.9 6.1 Q25.5 5.5 26.3 5.5 H31.8 Q33.2 5.5 32.4 6.7
          L28.2 13.3 Q27.5 14.4 27.3 16 L27.1 18.6 Q26.7 22 23.3 22.7
          L19 23.5 Q17.5 23.8 16.5 24.8 L11.7 29.4 Q11 30 10.1 30 Z" />
      </svg>
      <span className="janus-companion-gaze">
        <span className="janus-companion-lids"><i /><i /></span>
      </span>
    </span>
  </span>
}
