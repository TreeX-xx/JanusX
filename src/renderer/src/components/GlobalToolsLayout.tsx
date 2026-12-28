// weave:workbench-aux-panels - shared geometry and responsive collapse.
import { dividerHighlight } from '@/lib/divider-highlight'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { PanelRightOpen } from 'lucide-react'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useI18n } from '@/i18n/useI18n'
import { AUTOMATIONS_VIEW, FORK_REVIEW_VIEW, hasSelectedExtension, type WorkspacePaneNode } from '@/lib/workspace-pane'
import { useReducedMotion } from './shared/CardFrame'
import styles from './GlobalToolsLayout.module.css'
import { projectMinimumWidth, PANEL_RESTORE_MARGIN, TOOLS_DIVIDER_WIDTH } from '@/lib/auxiliary-layout'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { ToolsFullscreenContext, ToolsMotionContext } from '@/lib/tools-motion'

const TOOLS_MOTION_MS = 240

/** Keep the drag alive when Electron loses pointer capture over the other pane. */
function useDividerDrag(enabled: boolean, available: number, ratio: number, resize: (next: number) => void) {
  const [resizing, setResizing] = useState(false)
  const cancel = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => cancel.current?.(), [enabled, available])

  function begin(event: ReactMouseEvent<HTMLDivElement>, pointerId?: number) {
    if (!enabled || event.button !== 0) return
    if (cancel.current) return
    const handle = event.currentTarget
    const startX = event.clientX
    const controller = new AbortController()
    const options = { capture: true, signal: controller.signal }
    let frame = 0
    let lastX = startX
    let appliedX = startX
    function apply() {
      frame = 0
      if (lastX === appliedX) return
      appliedX = lastX
      resize(ratio + (lastX - startX) / available)
    }
    function finish() {
      controller.abort()
      if (frame) cancelAnimationFrame(frame)
      cancel.current = null
      if (pointerId !== undefined && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
      setResizing(false)
    }
    function move(e: MouseEvent) {
      // On macOS a chorded mouse drag can report buttons=16 even before
      // the left mouseup. Only a pointer session can infer a release here.
      if (pointerId !== undefined) {
        if (!('pointerId' in e) || e.pointerId !== pointerId) return
        if (!(e.buttons & 1)) return finish()
      }
      lastX = e.clientX
      if (!frame) frame = requestAnimationFrame(apply)
    }
    function up(e: MouseEvent) {
      if (e.button !== 0 || (pointerId !== undefined && (!('pointerId' in e) || e.pointerId !== pointerId))) return
      lastX = e.clientX
      finish()
      apply()
    }

    cancel.current = finish
    setResizing(true)
    window.addEventListener('blur', finish, options)
    window.addEventListener('selectstart', e => e.preventDefault(), options)
    if (pointerId !== undefined) {
      window.addEventListener('pointermove', move, options)
      window.addEventListener('pointerup', up, options)
      window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) finish() }, options)
      try { handle.setPointerCapture(pointerId) } catch { /* Window listeners still track the drag. */ }
    } else {
      // A left press while another button is held may only produce mousedown.
      window.addEventListener('mousemove', move, options)
      window.addEventListener('mouseup', up, options)
    }
  }
  return { resizing, begin }
}

/** The two region containers keep their identity when a project or responsive mode changes. */
export function GlobalToolsLayout({ hasProject, projectTree, project, tools, externalControls = false }: {
  hasProject: boolean
  projectTree: WorkspacePaneNode | null
  project: (visible: boolean, toolsVisible: boolean) => ReactNode
  tools: (visible: boolean) => ReactNode
  externalControls?: boolean
}) {
  const { t } = useI18n('common')
  const paneTree = useGlobalToolsStore((s) => s.paneTree)
  const collapsed = useGlobalToolsStore((s) => s.collapsed)
  const ratio = useGlobalToolsStore((s) => s.projectRatio)
  const setCollapsed = useGlobalToolsStore((s) => s.setCollapsed)
  const setRatio = useGlobalToolsStore((s) => s.setProjectRatio)
  const root = useRef<HTMLDivElement>(null)
  const toolsBody = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const reducedMotion = useReducedMotion()
  const minimum = projectMinimumWidth(projectTree)
  const available = Math.max(1, width - TOOLS_DIVIDER_WIDTH)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    setCompact(previous => hasProject && width > 0 && available < minimum + 320 + (previous ? PANEL_RESTORE_MARGIN : -0.5))
  }, [hasProject, width, available, minimum])
  const compactTools = compact && !hasSelectedExtension(paneTree, AUTOMATIONS_VIEW) && !hasSelectedExtension(paneTree, FORK_REVIEW_VIEW)
  useLayoutEffect(() => {
    if (externalControls) useAuxiliaryPanelsStore.setState({ toolsCompact: compactTools })
  }, [compactTools, externalControls])
  // Constrain presentation only; restore the preferred ratio when space returns.
  const requiredRatio = minimum / available
  const allowedRatio = 1 - 320 / available
  const effectiveRatio = width > 0 ? Math.max(0, Math.min(1, Math.max(requiredRatio, Math.min(allowedRatio, ratio)))) : ratio
  // Match stored drag limits, while including a responsive ratio outside those limits.
  const minRatio = Math.min(effectiveRatio, Math.max(0.2, requiredRatio))
  const maxRatio = Math.max(effectiveRatio, Math.min(0.8, allowedRatio))
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])
  const toolsVisible = !!paneTree && !collapsed && !compactTools
  const projectVisible = hasProject && !(compact && toolsVisible)
  useLayoutEffect(() => {
    if (!toolsVisible) useGlobalToolsStore.getState().setFocused(false)
  }, [toolsVisible])
  // Motion bookkeeping must not rerender the terminal/editor trees.
  const projectContent = useMemo(() => project(projectVisible, toolsVisible), [project, projectVisible, toolsVisible])
  const toolsContent = useMemo(() => tools(toolsVisible), [tools, toolsVisible])
  const divided = hasProject && toolsVisible && !compact
  const resize = (next: number) => setRatio(Math.max(minRatio, Math.min(maxRatio, next)))
  const { resizing, begin } = useDividerDrag(divided, available, effectiveRatio, resize)
  const railVisible = !!paneTree && !toolsVisible && !externalControls
  // Native views track size changes via ResizeObserver. Only cover them when
  // a region enters or exits, otherwise dragging detaches them until release.
  // A reversal is a new transition even if it returns to the last settled layout.
  const presentation = useMemo(() => ({
    toolsVisible, projectVisible, handoffs: [] as Promise<boolean>[],
  }), [toolsVisible, projectVisible])
  const [settled, setSettled] = useState(presentation)
  const moving = settled !== presentation && !reducedMotion && !resizing
  useBrowserOcclusion(moving, 'workspace')
  // Slide a full-width tool pane through the clipping region. Keep that width
  // across reversals, so tabs and editors never measure a near-zero viewport.
  const openWidth = divided ? available * (1 - effectiveRatio) : width
  useLayoutEffect(() => {
    const body = toolsBody.current
    if (!body) return
    if (!moving) body.style.removeProperty('width')
    else if (toolsVisible) body.style.width = `${openWidth}px`
    else if (collapsed && !body.style.width) body.style.width = `${body.getBoundingClientRect().width}px`
  }, [moving, toolsVisible, openWidth, collapsed])
  useLayoutEffect(() => {
    if (settled === presentation) return
    if (!moving) {
      setSettled(presentation)
      return
    }
    const { handoffs } = presentation
    const slide = root.current?.getAnimations().find(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === 'grid-template-columns')
    if (!slide) {
      setSettled(presentation)
      return
    }
    let cancelled = false
    if (handoffs.length) {
      // An opening pane already has its frame and can move on the first paint.
      if (!presentation.toolsVisible) slide.pause()
      void Promise.all(handoffs).then(ready => {
        if (cancelled || slide.playState === 'idle') return
        if (!ready.every(Boolean)) slide.finish()
        else if (!presentation.toolsVisible) slide.play()
      })
    }
    // Reversed CSS transitions can finish far sooner than the nominal duration.
    const finish = () => { if (!cancelled) setSettled(presentation) }
    void slide.finished.then(finish, finish)
    return () => {
      cancelled = true
      if (slide.playState === 'paused') slide.play()
    }
  }, [presentation, moving, settled])
  return (
    <div ref={root} className={styles.layout} data-global-tools-layout="" data-compact={compact}
      data-resizing={resizing} data-moving={moving} data-reduced-motion={reducedMotion}
      style={{ '--tools-motion': `${TOOLS_MOTION_MS}ms`,
        gridTemplateColumns: `minmax(0, ${projectVisible ? divided ? effectiveRatio : 1 : 0}fr) ${divided ? TOOLS_DIVIDER_WIDTH : 0}px minmax(0, ${toolsVisible ? divided ? 1 - effectiveRatio : 1 : 0}fr) ${railVisible ? 29 : 0}px`,
      } as CSSProperties}>
      <div className={styles.project} data-pane-region="project"
        data-visible={projectVisible}
        aria-hidden={!projectVisible} {...(!projectVisible ? { inert: '' } : {})}>
        <div className={styles.regionContent}>{projectContent}</div>
      </div>
      <div role="separator" tabIndex={divided ? 0 : -1} className={styles.divider}
        {...dividerHighlight} data-resize-axis="x" data-resizing={resizing}
        data-visible={divided} data-open={toolsVisible} aria-hidden={!divided} {...(!divided ? { inert: '' } : {})}
        onFocus={() => useGlobalToolsStore.getState().setFocused(true)}
        aria-label={t('common:toolGroup.resizeRegions')} aria-orientation="vertical"
        aria-valuemin={Math.round(minRatio * 100)} aria-valuemax={Math.round(maxRatio * 100)} aria-valuenow={Math.round(effectiveRatio * 100)}
        onPointerDown={event => { if (event.isPrimary) begin(event, event.pointerId) }}
        onMouseDown={event => begin(event)}
        onDoubleClick={() => resize(0.62)}
        onKeyDown={(event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          resize(event.key === 'Home' ? minRatio : event.key === 'End' ? maxRatio : effectiveRatio + (event.key === 'ArrowLeft' ? -0.05 : 0.05))
        }} />
      <div id="global-tools-region" className={styles.tools} data-pane-region="tools" data-visible={toolsVisible}
        aria-hidden={!toolsVisible} {...(!toolsVisible ? { inert: '' } : {})}
        onPointerDownCapture={() => {
          useGlobalToolsStore.getState().setFocused(true)
        }}>
        <ToolsMotionContext.Provider value={moving && (toolsVisible || collapsed) ? presentation : null}>
          <ToolsFullscreenContext.Provider value={compact}>
            <div ref={toolsBody} className={styles.regionContent}>{toolsContent}</div>
          </ToolsFullscreenContext.Provider>
        </ToolsMotionContext.Provider>
      </div>
      {!externalControls && <div className={styles.rail} data-visible={railVisible} aria-hidden={!railVisible} {...(!railVisible ? { inert: '' } : {})}><button type="button" className={styles.toggle} data-tools-toggle=""
        aria-label={t('common:toolGroup.expandTools')} title={t(compact ? 'common:toolGroup.toolsNeedSpace' : 'common:toolGroup.expandTools')} disabled={compact}
        aria-expanded={false} onClick={() => setCollapsed(false)}>
        <PanelRightOpen size={14} />
      </button></div>}
    </div>
  )
}
