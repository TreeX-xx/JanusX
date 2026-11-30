import { useEffect, useRef, useState } from 'react'
import { Folder } from 'lucide-react'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import type { Workspace } from '@/types'

// Note: .agents/notes/workbench/island-hifi-optimized-alignment.md — the backplate stays in the titlebar when the front pane enters chat.
export type CompanionPose = 'idle' | 'listen' | 'read' | 'receive' | 'attention' | 'done'

// A clipped corner distinguishes the two stacked panes at title-bar scale.
const pane = 'M8 8.5h13.2q1.7 0 2.9 1.2l4.2 4.2q1.2 1.2 1.2 2.9V24a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V12.5a4 4 0 0 1 4-4Z'

export function JanusCompanion({ pose, direction, label }: { pose: CompanionPose; direction: 1 | -1; label?: string }) {
  return <span className="janus-companion janus-eye-group" data-pose={pose} data-direction={direction} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <span className="janus-companion-gesture">
      <svg className="janus-companion-mark" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
        <path className="janus-companion-accent" d={pane} />
        <path className="janus-companion-pane" d={pane} />
      </svg>
      <span className="janus-companion-gaze">
        <span className="janus-companion-lids"><i /><i /></span>
      </span>
    </span>
  </span>
}

export function JanusWorkspaceHint({ workspace }: { workspace: Workspace }) {
  const previousId = useRef(workspace.id)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (workspace.id === previousId.current) return
    previousId.current = workspace.id
    setVisible(true)
    const timer = window.setTimeout(() => setVisible(false), 1200)
    return () => window.clearTimeout(timer)
  }, [workspace.id])

  return <div className="janus-workspace-hint" role="status" aria-hidden={!visible}>
    <Folder size={13} strokeWidth={1.6} aria-hidden="true" />
    <span dir="auto">{workspace.name}</span>
  </div>
}

export function JanusDockBackplate({ expanded, label, onCollapse }: { expanded: boolean; label: string; onCollapse: () => void }) {
  return (
    <ThemedTooltip label={label} placement="bottom" disabled={!expanded} dismissOnScroll={false}>
      <button
        type="button"
        className="janus-dock-backplate"
        data-island-companion
        aria-label={label}
        aria-controls="janus-expanded-panel"
        aria-expanded={expanded}
        aria-hidden={!expanded}
        disabled={!expanded}
        onClick={onCollapse}
      >
        <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true" focusable="false">
          <path className="janus-dock-pane" d={pane} />
          <path d="m12.5 20 4.5-4 4.5 4" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </ThemedTooltip>
  )
}
