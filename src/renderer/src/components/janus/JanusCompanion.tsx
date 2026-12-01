import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Folder } from 'lucide-react'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import type { Workspace } from '@/types'
import type { JanusOutfit } from '../../../../shared/ipc/theme'
import headset from '@/assets/janus-outfits/headset.svg?raw'
import bowtie from '@/assets/janus-outfits/bowtie.svg?raw'
import satchel from '@/assets/janus-outfits/satchel.svg?raw'
import record from '@/assets/janus-outfits/record.svg?raw'
import watchmaker from '@/assets/janus-outfits/watchmaker.svg?raw'
import './JanusCompanionMark.css'

// Note: .agents/notes/workbench/island-hifi-optimized-alignment.md — the backplate stays in the titlebar when the front pane enters chat.
export type CompanionPose = 'idle' | 'listen' | 'read' | 'receive' | 'attention' | 'done'

// A clipped corner distinguishes the two stacked panes at title-bar scale.
const pane = 'M9.83 9.5h17.6q2.27 0 3.87 1.6l5.6 5.6q1.6 1.6 1.6 3.87v9.6a5.33 5.33 0 0 1-5.33 5.33H9.83a5.33 5.33 0 0 1-5.33-5.33V14.83a5.33 5.33 0 0 1 5.33-5.33Z'
// Only bundled artwork goes inline. Mount each drawing once so its moving parts can animate independently.
const accessories = {
  headset: { __html: headset },
  bowtie: { __html: bowtie },
  satchel: { __html: satchel },
  record: { __html: record },
  watchmaker: { __html: watchmaker },
}

function backplateStyle(color?: string | null) {
  return color ? { '--janus-backplate-color': color } as CSSProperties : undefined
}

interface CompanionProps {
  pose: CompanionPose
  direction: 1 | -1
  label?: string
  outfit?: JanusOutfit
  backplateColor?: string | null
}

// Note: .agents/notes/workbench/ideas/janus-functional-character.md — settings and the live titlebar share this drawing.
export function JanusCompanion({ pose, direction, label, outfit = 'original', backplateColor }: CompanionProps) {
  const accessory = outfit === 'original' ? null : <g key={outfit} data-accessory={outfit} dangerouslySetInnerHTML={accessories[outfit]} />
  return <span className="janus-companion janus-eye-group" data-pose={pose} data-direction={direction} data-outfit={outfit}
    style={backplateStyle(backplateColor)} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <span className="janus-companion-gesture">
      <svg className="janus-companion-mark" viewBox="0 0 46 44" aria-hidden="true" focusable="false">
        <path className="janus-companion-accent" d={pane} />
        {outfit === 'record' && accessory}
        <path className="janus-companion-pane" d={pane} />
        {outfit !== 'record' && accessory}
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

export function JanusDockBackplate({ expanded, label, onCollapse, backplateColor }: { expanded: boolean; label: string; onCollapse: () => void; backplateColor?: string | null }) {
  return (
    <ThemedTooltip label={label} placement="bottom" disabled={!expanded} dismissOnScroll={false}>
      <button
        type="button"
        className="janus-dock-backplate"
        style={backplateStyle(backplateColor)}
        data-island-companion
        aria-label={label}
        aria-controls="janus-expanded-panel"
        aria-expanded={expanded}
        aria-hidden={!expanded}
        disabled={!expanded}
        onClick={onCollapse}
      >
        <svg viewBox="0 0 46 44" width="46" height="44" aria-hidden="true" focusable="false">
          <path className="janus-dock-pane" d={pane} />
          <path d="m16 24.5 5.5-5 5.5 5" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </ThemedTooltip>
  )
}
