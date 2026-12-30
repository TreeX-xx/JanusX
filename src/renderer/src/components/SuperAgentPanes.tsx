// weave:workbench-session-tools, weave:workbench-splits
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { Columns2, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { createPaneDropPreview } from '@/lib/pane-drop-preview'
import { selectWorkspaceTerminal } from '@/lib/select-workspace-terminal'
import { hideSuperAgent, openSuperAgent, splitSuperAgent, SUPERAGENT_DRAG_TYPE } from '@/lib/superagent-navigation'
import { clearTerminalDragData, getActiveTerminalDragId, hasTerminalDrag, readTerminalDragData } from '@/lib/terminal-file-reference'
import type { PaneDropEdge } from '@/lib/workspace-pane'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { SuperAgentToolButton } from './janus/SuperAgentToolButton'
import { SuperAgentWorkspace } from './janus/SuperAgentWorkspace'
import { HoldToConfirm } from './ui/HoldToConfirm'
import { JanusIcon } from './ui/JanusIcon'
import { PaneDivider } from './PaneDivider'
import styles from './TerminalArea.module.css'

const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const

function usePairDrop(enabled: boolean, agentTarget: boolean) {
  const [preview] = useState(createPaneDropPreview)
  useEffect(() => {
    if (!enabled) return
    window.addEventListener('dragend', preview.clear)
    window.addEventListener('blur', preview.clear)
    return () => {
      preview.clear()
      window.removeEventListener('dragend', preview.clear)
      window.removeEventListener('blur', preview.clear)
    }
  }, [enabled, preview])
  if (!enabled) return
  function handle(event: DragEvent<HTMLDivElement>) {
    const transfer = event.dataTransfer
    if (agentTarget ? !hasTerminalDrag(transfer) : !transfer.types.includes(SUPERAGENT_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    const edge = preview.show(event.currentTarget, event.clientX, event.clientY, 'none')
    transfer.dropEffect = edge === 'center' ? 'none' : 'move'
    if (event.type !== 'drop') return
    preview.clear()
    if (edge === 'center') return
    if (!agentTarget) {
      if (transfer.getData(SUPERAGENT_DRAG_TYPE) === 'superagent') splitSuperAgent(edge)
      return
    }
    const id = readTerminalDragData(transfer) || getActiveTerminalDragId()
    const terminal = id && findTerminalInState(useWorkspaceStore.getState(), id)
    if (!terminal) return
    clearTerminalDragData(terminal.id)
    selectWorkspaceTerminal(terminal)
    if (useWorkspaceStore.getState().activeTerminalId === terminal.id) splitSuperAgent(opposite[edge], false)
  }
  return {
    onDragEnterCapture: handle, onDragOverCapture: handle, onDropCapture: handle,
    onDragLeaveCapture(event: DragEvent<HTMLDivElement>) {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) preview.clear()
    },
  }
}

// Keep both owners at stable React positions. Only their size, order and visibility change.
export function SuperAgentPanes({ children, side, resident, selected, visible, toolsFocused, hasSession, titleHost }: {
  children: ReactNode
  titleHost?: HTMLDivElement | null
  side: PaneDropEdge | null
  resident: boolean
  selected: boolean
  visible: boolean
  toolsFocused: boolean
  hasSession: boolean
}) {
  const { t } = useI18n('terminal')
  const host = useRef<HTMLDivElement>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const [ratio, setRatio] = useState(.5)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const drop = usePairDrop(visible && !side && (selected || hasSession), selected)
  useLayoutEffect(() => {
    const el = host.current
    if (!side || !el) return
    setRatio(.5)
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [side])
  const horizontal = (side === 'left' || side === 'right') && size.width >= 640
  const first = side === 'left' || side === 'top'
  const min = Math.min(.5, Math.max(.2, horizontal ? 300 / size.width : 230 / size.height))
  const clamp = (value: number) => Math.max(min, Math.min(1 - min, value))
  const basis = `calc((100% - var(--pane-divider-size)) * ${clamp(ratio)})`
  const agentVisible = selected || !!side
  function focus(agent: boolean, event: SyntheticEvent<HTMLDivElement>) {
    const target = event.target as Element
    if (!event.currentTarget.contains(target) || target.closest('[data-hide-agent]')) return
    // Let button clicks finish at their original coordinates before the tools can resize the panes.
    if (event.type !== 'click' && target.closest('button')) return
    const nav = useWorkbenchNavigation.getState()
    if (nav.superAgentSide && nav.superAgent !== agent) useWorkbenchNavigation.setState({ superAgent: agent })
    if (useGlobalToolsStore.getState().focused) useGlobalToolsStore.getState().setFocused(false)
  }
  // The close action travels with the label, from the window title to the split pane.
  const label = <><JanusIcon size={side ? 16 : 18} /><span>SuperAgent</span></>
  const tab = visible && agentVisible && <div data-superagent-tab="" className={styles.agentTab} data-active={selected}>
    {side ? <SuperAgentToolButton label={t('tab.expandAgent')} className={styles.pairTitle} onClick={openSuperAgent}>
      {label}
    </SuperAgentToolButton> : <span className={styles.pairTitle}>{label}</span>}
    <HoldToConfirm key={side ?? 'single'} data-hide-agent="" data-tab-close="true" className={styles.sessionClose}
      label={t(side ? 'tab.hideAgent' : 'tab.collapseAgent')} onConfirm={hideSuperAgent}>
      <X size={14} strokeWidth={1.6} aria-hidden="true" />
    </HoldToConfirm>
  </div>
  return <div ref={host} className={styles.pair} data-agent-pair={side ?? undefined}
    style={{ flexDirection: horizontal ? 'row' : 'column' }}>
    {resident && <div className={styles.agentHost} hidden={!agentVisible} data-agent-pane=""
      style={side ? { order: first ? -1 : 1, flex: first ? '0 0 ' + basis : undefined } : undefined}
      onPointerDownCapture={event => focus(true, event)} onClickCapture={event => focus(true, event)}
      onFocusCapture={event => focus(true, event)} {...(selected ? drop : undefined)}>
      <div className={styles.agentToolbar}>
        {titleHost ? createPortal(tab, titleHost) : tab}
        {!side && hasSession && <SuperAgentToolButton label={t('tab.pairAgent')} onClick={() => splitSuperAgent('left')}>
          <Columns2 size={16} strokeWidth={1.7} />
        </SuperAgentToolButton>}
        <div className="contents" ref={setToolbar} />
      </div>
      <div className="flex-1 min-h-0">
        <SuperAgentWorkspace visible={visible && agentVisible} focused={visible && selected && !toolsFocused} toolbarHost={toolbar} />
      </div>
    </div>}
    {side && <PaneDivider containerRef={host} direction={horizontal ? 'horizontal' : 'vertical'}
      ratio={clamp(ratio)} min={min} onResize={value => setRatio(clamp(value))} />}
    <div className={styles.sessionHost} hidden={selected && !side}
      style={side ? { order: first ? 1 : -1, flex: !first ? '0 0 ' + basis : undefined } : undefined}
      onPointerDownCapture={side ? event => focus(false, event) : undefined}
      onClickCapture={side ? event => focus(false, event) : undefined}
      onFocusCapture={side ? event => focus(false, event) : undefined} {...(!selected ? drop : undefined)}>
      {children}
    </div>
  </div>
}
