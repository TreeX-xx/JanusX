// weave:workbench-aux-panels - shared geometry and responsive collapse.
import { Button } from '@janusx/ui'
import { useDividerDrag } from '@/hooks/useDividerDrag'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PanelRightOpen } from 'lucide-react'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { SUPERAGENT_PREVIEW_MIN_WIDTH } from '@/lib/superagent-preview-split'
import { returnToSuperAgent } from '@/design/open-preview'
import { useI18n } from '@/i18n/useI18n'
import { AUTOMATIONS_VIEW, FORK_REVIEW_VIEW, hasSelectedExtension, type WorkspacePaneNode } from '@/lib/workspace-pane'
import { useReducedMotion } from './shared/CardFrame'
import styles from './GlobalToolsLayout.module.css'
import { projectMinimumWidth, PANEL_RESTORE_MARGIN, TOOLS_DIVIDER_WIDTH, TOOLS_MIN_WIDTH } from '@/lib/auxiliary-layout'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { ToolsFullscreenContext, ToolsMotionContext } from '@/lib/tools-motion'

const TOOLS_MOTION_MS = 240

/** The two region containers keep their identity when a project or responsive mode changes. */
export function GlobalToolsLayout({ hasProject, projectTree, project, tools, externalControls = false, superAgent = false }: {
  hasProject: boolean
  projectTree: WorkspacePaneNode | null
  project: (visible: boolean, toolsVisible: boolean) => ReactNode
  tools: (visible: boolean) => ReactNode
  externalControls?: boolean
  superAgent?: boolean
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
  const minimum = superAgent ? SUPERAGENT_PREVIEW_MIN_WIDTH - TOOLS_DIVIDER_WIDTH - TOOLS_MIN_WIDTH : projectMinimumWidth(projectTree)
  const available = Math.max(1, width - TOOLS_DIVIDER_WIDTH)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    setCompact(previous => hasProject && width > 0 && available < minimum + 320 + (previous ? PANEL_RESTORE_MARGIN : -0.5))
  }, [hasProject, width, available, minimum])
  const compactTools = compact && !superAgent && !hasSelectedExtension(paneTree, AUTOMATIONS_VIEW) && !hasSelectedExtension(paneTree, FORK_REVIEW_VIEW)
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
  const { resizing, handlers } = useDividerDrag({
    axis: 'x', enabled: divided, resetKey: available,
    start: () => delta => resize(effectiveRatio + delta / available),
  })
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
      data-companion-compact={superAgent && paneTree ? compact : undefined}
      data-resizing={resizing} data-moving={moving} data-reduced-motion={reducedMotion}
      style={{ '--tools-motion': `${TOOLS_MOTION_MS}ms`,
        gridTemplateColumns: `minmax(0, ${projectVisible ? divided ? effectiveRatio : 1 : 0}fr) ${divided ? TOOLS_DIVIDER_WIDTH : 0}px minmax(0, ${toolsVisible ? divided ? 1 - effectiveRatio : 1 : 0}fr) ${railVisible ? 29 : 0}px`,
      } as CSSProperties}>
      <div className={styles.project} data-pane-region="project"
        data-visible={projectVisible}
        aria-hidden={!projectVisible} {...(!projectVisible ? { inert: '' } : {})}>
        {superAgent && compact && paneTree && collapsed && <Button variant="plain" className={styles.switchSide}
          onClick={() => setCollapsed(false)}>{t('terminal:conversation.capabilities.openPreview')}</Button>}
        <div className={styles.regionContent}>{projectContent}</div>
      </div>
      <div role="separator" tabIndex={divided ? 0 : -1} className={styles.divider}
        {...handlers} data-resize-axis="x"
        data-visible={divided} data-open={toolsVisible} aria-hidden={!divided} {...(!divided ? { inert: '' } : {})}
        onFocus={() => useGlobalToolsStore.getState().setFocused(true)}
        aria-label={t('common:toolGroup.resizeRegions')} aria-orientation="vertical"
        aria-valuemin={Math.round(minRatio * 100)} aria-valuemax={Math.round(maxRatio * 100)} aria-valuenow={Math.round(effectiveRatio * 100)}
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
        {superAgent && compact && toolsVisible && <Button variant="plain" className={styles.switchSide} data-companion-return=""
          onClick={returnToSuperAgent}>{t('terminal:conversation.capabilities.returnToChat')}</Button>}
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
