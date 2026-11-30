import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import type { RightToolId } from '@/right-tools/types'
import { GripVertical, Pin, PinOff, X } from 'lucide-react'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import { useAppStore } from '@/stores/app'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { getRightToolView, isRightToolEnabled } from '@/right-tools/registry'
import { useExtensionViews } from '@/extensions/react'
import { useExperimentalStore } from '@/stores/experimental'
import { useRightToolStore } from '@/stores/right-tools'
import { useWorkspaceStore } from '@/stores/workspace'
import { useIslandStore } from '@/stores/island'
import { useI18n } from '@/i18n/useI18n'
import { clampInspectorWidth, INSPECTOR_MIN_WIDTH } from '@/right-tools/state'
import { useFloatingPanelGesture } from './useFloatingPanelGesture'
import { RightToolHost } from './RightToolHost'
import { RightToolRail } from './RightToolRail'
import { useAnimatedOpen } from '@/components/shared/CardFrame'
import styles from './RightDock.module.css'

export interface RightDockProps {
  visible?: boolean
  effectiveCollapsed: boolean
  effectiveMaxWidth: number
  forcedCollapsed: boolean
  onResizingChange: (resizing: boolean) => void
}

interface ResizeSession {
  pointerId: number
  target: HTMLDivElement
  startX: number
  startWidth: number
}

export function RightDock({
  visible = true,
  effectiveCollapsed,
  effectiveMaxWidth,
  forcedCollapsed,
  onResizingChange,
}: RightDockProps) {
  const { t } = useI18n('common')
  const collapsed = useAppStore(state => state.panelCollapsed)
  const pinned = useRightToolStore(state => state.pinned)
  const inspectorWidth = useRightToolStore(state => state.inspectorWidth)
  const hidePanel = useRightToolStore(state => state.hidePanel)
  const setPinned = useRightToolStore(state => state.setPinned)
  const setInspectorWidth = useRightToolStore(state => state.setInspectorWidth)
  const extensionViews = useExtensionViews()
  const storedOpenToolIds = useRightToolStore((state) => state.openToolIds)
  const storedActiveToolId = useRightToolStore((state) => state.activeToolId)
  const closeTool = useRightToolStore(state => state.closeTool)
  const personaEnabled = useExperimentalStore((state) => state.persona)
  const knowledgeEnabled = useExperimentalStore((state) => state.knowledge)
  const activeWorkspaceId = useWorkspaceStore(state => state.activeWorkspaceId)
  const features = { persona: personaEnabled, knowledge: knowledgeEnabled }
  const openToolIds = storedOpenToolIds.filter(toolId => isRightToolEnabled(toolId, features)
    && (getRightToolView(toolId)?.scope !== 'project' || activeWorkspaceId))
  const activeToolId = storedActiveToolId && openToolIds.includes(storedActiveToolId) ? storedActiveToolId : null
  const loadExperimental = useExperimentalStore((state) => state.load)
  const workspaces = useWorkspaceStore((state) => state.workspaces)
  const resizeSessionRef = useRef<ResizeSession | null>(null)
  const bodyStyleRef = useRef<{ cursor: string; userSelect: string } | null>(null)
  const [resizing, setResizing] = useState(false)
  const workspacePath = workspaces.find(({ id }) => id === activeWorkspaceId)?.path ?? null
  const panelVisible = visible && !collapsed && activeToolId !== null
  const lastFloating = useRef(true)
  if (panelVisible) lastFloating.current = !pinned || effectiveCollapsed
  const floating = lastFloating.current
  const motion = useAnimatedOpen(panelVisible, 180)
  const dockRef = useRef<HTMLElement>(null)
  const insideEvents = useRef(new WeakSet<Event>())
  const returnFocus = useRef<HTMLElement | null>(null)
  const companionToolId = useIslandStore(state => state.companionToolId)
  const panelRef = useRef<HTMLDivElement>(null)
  const pairedAutomation = useIslandStore(state => state.companionToolId === 'automations' && state.stage === 'expanded')
  const adjustable = floating && !(pairedAutomation && activeToolId === 'automations')
  const gesture = useFloatingPanelGesture(panelRef, adjustable && panelVisible, activeToolId)
  const minimum = INSPECTOR_MIN_WIDTH
  const maximum = Math.max(minimum, effectiveMaxWidth)
  const renderedPanelWidth = floating ? minimum : clampInspectorWidth(inspectorWidth ?? minimum, maximum)
  useBrowserOcclusion(visible && floating && motion.rendered, 'workspace')

  useEffect(() => {
    if (!panelVisible || !floating) return
    return useRightToolStore.subscribe((state, previous) => {
      if (state.overlayDismissSequence !== previous.overlayDismissSequence) hidePanel()
    })
  }, [panelVisible, floating, hidePanel])

  const focusOpener = useCallback(() => {
    const saved = returnFocus.current
    const opener = saved && saved !== document.body && saved.isConnected && saved.checkVisibility() ? saved
      : document.querySelector<HTMLElement>('.workbench-dock-trigger')
    opener?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!panelVisible) return
    const opener = document.activeElement
    if (opener instanceof HTMLElement && !dockRef.current?.contains(opener)) returnFocus.current = opener
    if (opener?.matches('.workbench-dock-trigger:focus-visible')) {
      dockRef.current?.querySelector<HTMLElement>('[data-visual-active="true"]')?.focus({ preventScroll: true })
    }
  }, [panelVisible])

  useEffect(() => {
    if (!panelVisible || !floating || companionToolId) return
    const outside = (event: globalThis.PointerEvent) => {
      if (insideEvents.current.has(event) || !(event.target instanceof Element)
        || event.target.closest('.workbench-dock-trigger') || dockRef.current?.contains(event.target)) return
      hidePanel()
    }
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || insideEvents.current.has(event)
        || document.querySelector('[aria-modal="true"]:not([hidden]), [data-select-dropdown]')) return
      hidePanel()
      focusOpener()
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape)
    }
  }, [panelVisible, floating, companionToolId, hidePanel, focusOpener])

  const finishResize = useCallback(() => {
    const session = resizeSessionRef.current
    if (session?.target.hasPointerCapture(session.pointerId)) {
      session.target.releasePointerCapture(session.pointerId)
    }
    resizeSessionRef.current = null
    if (session) {
      onResizingChange(false)
      setResizing(false)
    }
    if (bodyStyleRef.current) {
      document.body.style.cursor = bodyStyleRef.current.cursor
      document.body.style.userSelect = bodyStyleRef.current.userSelect
      bodyStyleRef.current = null
    }
  }, [onResizingChange])

  useEffect(() => finishResize, [finishResize])

  useEffect(() => {
    if (effectiveCollapsed) finishResize()
  }, [effectiveCollapsed, finishResize])

  useEffect(() => finishResize(), [activeToolId, finishResize])

  useEffect(() => {
    void loadExperimental()
  }, [loadExperimental])

  // Close disabled tools as well as hiding them so re-enabling starts closed.
  useEffect(() => {
    for (const toolId of storedOpenToolIds) {
      if (!isRightToolEnabled(toolId, { persona: personaEnabled, knowledge: knowledgeEnabled })
        || (getRightToolView(toolId)?.scope === 'project' && !activeWorkspaceId)) closeTool(toolId)
    }
  }, [personaEnabled, knowledgeEnabled, storedOpenToolIds, closeTool, extensionViews, activeWorkspaceId])

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    finishResize()
    resizeSessionRef.current = {
      pointerId: event.pointerId,
      target: event.currentTarget,
      startX: event.clientX,
      startWidth: renderedPanelWidth,
    }
    bodyStyleRef.current = {
      cursor: document.body.style.cursor,
      userSelect: document.body.style.userSelect,
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    event.currentTarget.setPointerCapture(event.pointerId)
    onResizingChange(true)
    setResizing(true)
    event.preventDefault()
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const session = resizeSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return
    setInspectorWidth(clampInspectorWidth(session.startWidth + session.startX - event.clientX, maximum))
  }

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (resizeSessionRef.current?.pointerId === event.pointerId) finishResize()
  }

  const handleResizeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const widths: Partial<Record<string, number>> = {
      ArrowLeft: renderedPanelWidth + 16,
      ArrowRight: renderedPanelWidth - 16,
      Home: minimum,
      End: maximum,
    }
    const width = widths[event.key]
    if (width === undefined) return
    setInspectorWidth(clampInspectorWidth(width, maximum))
    event.preventDefault()
  }

  const closePanel = () => {
    hidePanel()
    focusOpener()
  }
  const selectTool = (id: RightToolId) => {
    if (panelVisible && id === activeToolId) closePanel()
    else useRightToolStore.getState().openTool(id)
  }
  const pinLabel = t(pinned ? 'common:rightDock.unpin' : 'common:rightDock.pin')

  return (
    <aside ref={dockRef} className={styles.dock} data-collapsed={!panelVisible} data-preview={motion.rendered}
      onPointerDownCapture={event => { insideEvents.current.add(event.nativeEvent) }}
      onKeyDownCapture={event => {
        if (!event.currentTarget.contains(event.target as Node)) insideEvents.current.add(event.nativeEvent)
      }} aria-label={t('common:rightDock.dockAria')}>
      <div ref={panelRef} className={styles.panel} id="right-tool-panel" {...gesture.panelEvents}
        data-adjustable={adjustable || undefined}
        style={{ '--right-tool-content-width': renderedPanelWidth + 'px' } as CSSProperties}
        data-visible={panelVisible} data-preview={floating} data-transient={floating} data-tool={activeToolId}
        data-resizing={resizing} aria-hidden={!panelVisible} {...(!panelVisible ? { inert: '' } : {})}
        data-testid="right-tool-panel-shell">
        <header className={styles.header} hidden={!motion.rendered}
          onPointerDown={event => {
            const target = event.target as Element
            if (!adjustable || target.closest('button')) return
            const tools = target.closest('[data-jx-scroll-area]')
            if (tools && tools.scrollWidth > tools.clientWidth) return
            gesture.begin(event, 'move')
          }}>
          {adjustable && <button type="button" className={styles.moveGrip} aria-label={t('common:rightDock.moveFloat')}
            title={t('common:rightDock.moveFloat')} onPointerDown={event => gesture.begin(event, 'move')}
            onKeyDown={event => gesture.keyDown(event, 'move')}><GripVertical size={14} aria-hidden="true" /></button>}
          <RightToolRail openToolIds={openToolIds} activeToolId={activeToolId} visible={panelVisible} onToggleTool={selectTool} />
          <div className={styles.headerActions}>
            <ThemedTooltip label={pinLabel} placement="bottom">
              <button type="button" aria-label={pinLabel} aria-pressed={pinned} disabled={forcedCollapsed && !pinned}
                onClick={() => setPinned(!pinned)}>{pinned ? <PinOff /> : <Pin />}</button>
            </ThemedTooltip>
            <ThemedTooltip label={t('common:rightDock.collapseTitle')} placement="bottom">
              <button type="button" aria-label={t('common:rightDock.collapseAria')} onClick={closePanel}><X /></button>
            </ThemedTooltip>
          </div>
        </header>
        <div
          className={styles.resizeHandle}
          data-resizing={resizing}
          role="separator"
          aria-label={t('common:rightDock.resizeAria')}
          aria-orientation="vertical"
          aria-valuemin={minimum}
          aria-valuemax={Math.round(maximum)}
          aria-valuenow={Math.round(renderedPanelWidth)}
          tabIndex={floating ? -1 : 0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
          onKeyDown={handleResizeKeyDown}
        />
        {adjustable && <>
          <div className={styles.floatLeft} aria-hidden="true" onPointerDown={event => gesture.begin(event, 'width')} />
          <div className={styles.floatBottom} aria-hidden="true" onPointerDown={event => gesture.begin(event, 'height')} />
          <button type="button" className={styles.floatCorner} aria-label={t('common:rightDock.resizeFloat')}
            title={t('common:rightDock.resizeFloat')} onPointerDown={event => gesture.begin(event, 'corner')}
            onKeyDown={event => gesture.keyDown(event, 'corner')} />
        </>}
        <RightToolHost
          openToolIds={openToolIds}
          activeToolId={activeToolId}
          workspaceId={activeWorkspaceId}
          workspacePath={workspacePath}
          dockVisible={panelVisible}
          onClose={closeTool}
        />
      </div>
    </aside>
  )
}
