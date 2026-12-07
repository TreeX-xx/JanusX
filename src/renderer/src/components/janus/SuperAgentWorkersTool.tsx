import { ScrollArea } from '@janusx/ui'
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useWorkspaceStore } from '@/stores/workspace'
import { useHasOpenSuperAgent } from '@/lib/superagent-plugin'
import { openSuperAgentChanges, revealSuperAgent, revealSuperAgentWorkers } from '@/lib/superagent-navigation'
import { useRightToolStore } from '@/stores/right-tools'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useJanusChatController } from './JanusChatProvider'
import { SuperAgentMonitorRail, SuperAgentWork, SuperAgentWorkHeader, SuperAgentWorkProvider, WorkerPanelActive } from './SuperAgentWork'
import styles from './SuperAgentWork.module.css'
import layout from './SuperAgentWorkspace.module.css'

// Note: .agents/notes/agent/superagent-interface.md — the chat and its Worker panel share a project feed.
export function SuperAgentWorkbenchProvider({ children }: { children: ReactNode }) {
  const enabled = useHasOpenSuperAgent()
  return <SuperAgentWorkProvider enabled={enabled} onViewChanges={openSuperAgentChanges}
    revealWork={revealSuperAgentWorkers}
    revealConversation={() => {
      useRightToolStore.getState().dismissOverlay()
      useSuperAgentUIStore.setState({ historyOpen: false, compactWorkersOpen: false })
      revealSuperAgent()
    }}>{children}</SuperAgentWorkProvider>
}

const MIN_WORKERS_WIDTH = 280
const MAX_WORKERS_WIDTH = 440
const CHAT_AND_DIVIDER_WIDTH = 369

export function SuperAgentWorkerLayout({ active, workspaceRef, toolbarHost, children }: {
  active: boolean
  workspaceRef: RefObject<HTMLElement>
  toolbarHost: HTMLDivElement | null
  children(chatVisible: boolean): ReactNode
}) {
  const { t } = useTranslation('janus')
  const chat = useJanusChatController()
  const workspaceId = useWorkspaceStore(s => s.activeWorkspaceId)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    // The workspace stays measurable while Saved work hides the chat layout.
    const element = workspaceRef.current!
    const measure = () => { if (element.clientWidth) setWidth(element.clientWidth) }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [workspaceRef])
  const compact = width < MIN_WORKERS_WIDTH + CHAT_AND_DIVIDER_WIDTH
  const expanded = useSuperAgentUIStore(s => compact ? s.compactWorkersOpen : s.workersOpen)
  const preferred = useSuperAgentUIStore(s => s.workersWidth)
  const saveWidth = useSuperAgentUIStore(s => s.setWorkersWidth)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const maximum = Math.max(MIN_WORKERS_WIDTH, Math.min(MAX_WORKERS_WIDTH, width - CHAT_AND_DIVIDER_WIDTH))
  const clamp = (value: number) => Math.min(maximum, Math.max(MIN_WORKERS_WIDTH, Math.round(value)))
  const panelWidth = clamp(dragWidth ?? preferred)
  const chatHidden = compact && expanded
  const [hasOpened, setHasOpened] = useState(false)
  const workerSlot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (expanded) setHasOpened(true)
    else if (workerSlot.current?.contains(document.activeElement)) {
      toolbarHost?.querySelector<HTMLButtonElement>('#superagent-workers-toggle')?.focus({ preventScroll: true })
    }
  }, [expanded, toolbarHost])
  const widthAt = (x: number) => clamp(workspaceRef.current!.getBoundingClientRect().right - x - 4.5)
  const showingWorkers = active && expanded
  return <div className={layout.workerLayout} data-worker-layout="" data-compact={compact}>
    <div className={layout.chat} data-superagent-design="multi-input" aria-hidden={chatHidden || undefined}
      {...(chatHidden ? { inert: '' } : {})}>
      {children(active && !chatHidden)}
    </div>
    <div ref={workerSlot} className={layout.workerSlot} data-worker-slot="" data-expanded={expanded}
      style={{ '--worker-panel-width': `${panelWidth}px` } as CSSProperties}
      aria-hidden={!expanded || undefined} {...(!expanded ? { inert: '' } : {})}>
      {!compact && <div className={layout.workerDivider} role="separator" tabIndex={0}
        aria-label={t('superagent.resizeWorkers')} aria-orientation="vertical" aria-controls="superagent-workers"
        aria-valuemin={MIN_WORKERS_WIDTH} aria-valuemax={maximum} aria-valuenow={panelWidth}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) setDragWidth(widthAt(event.clientX)) }}
        onPointerUp={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
          if (dragWidth !== null) saveWidth(widthAt(event.clientX))
          event.currentTarget.releasePointerCapture(event.pointerId)
        }}
        onLostPointerCapture={() => setDragWidth(null)}
        onKeyDown={event => {
          const values: Record<string, number> = { Home: MIN_WORKERS_WIDTH, End: maximum, ArrowLeft: panelWidth + 16, ArrowRight: panelWidth - 16 }
          if (!(event.key in values)) return
          event.preventDefault()
          saveWidth(clamp(values[event.key]))
        }} />}
      <section id="superagent-workers" aria-label={t('superagent.workers')} className={`${layout.workerDock} ${styles.workersPanel}`}>
        <SuperAgentWorkHeader>
          <SuperAgentMonitorRail toolbarHost={toolbarHost} expanded={showingWorkers} compact={compact} onToggle={() => {
            useSuperAgentUIStore.setState({ historyOpen: false, [compact ? 'compactWorkersOpen' : 'workersOpen']: !showingWorkers })
          }} />
        </SuperAgentWorkHeader>
        {(expanded || hasOpened) && <WorkerPanelActive.Provider value={showingWorkers}>
          <ScrollArea key={workspaceId} className={styles.workersScroll}><SuperAgentWork conversationId={chat.conversationId} /></ScrollArea>
        </WorkerPanelActive.Provider>}
      </section>
    </div>
  </div>
}
