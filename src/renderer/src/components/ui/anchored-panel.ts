// Note: .agents/notes/workbench/workspace-row-actions-menu.md
import { getContextPopoverPosition } from '../context-popover-position'

export type PanelPlacement = 'sidebar' | 'bottom-end'

export function observeAnchoredPanel(
  trigger: Element,
  panel: HTMLElement,
  placement: PanelPlacement,
  setPosition: (position: { left: number; top: number }) => void,
) {
  const sidebar = placement === 'sidebar' ? trigger.closest('.workspace-sidebar') : null
  const anchor = sidebar ? trigger.closest('[data-sidebar-action-row]') ?? trigger : trigger
  const margin = parseFloat(getComputedStyle(panel).getPropertyValue('--sidebar-flyout-gap')) || 8
  const place = () => {
    const rect = anchor.getBoundingClientRect()
    const size = panel.getBoundingClientRect()
    const viewport = { width: window.innerWidth, height: window.innerHeight }
    const left = placement === 'sidebar' ? (sidebar?.getBoundingClientRect().right ?? rect.right) + margin : rect.right - size.width
    if (placement === 'sidebar' && left + size.width > viewport.width - margin) {
      const belowOrAbove = getContextPopoverPosition(rect, size, viewport, 'start', 'below')
      setPosition({ left: belowOrAbove.left, top: belowOrAbove.top })
      return
    }
    const top = placement === 'sidebar' ? rect.top : rect.bottom + 4
    setPosition({
      left: Math.max(margin, Math.min(left, viewport.width - size.width - margin)),
      top: Math.max(margin, Math.min(top, viewport.height - size.height - margin)),
    })
  }
  place()
  const observer = new ResizeObserver(place)
  if (sidebar) observer.observe(sidebar)
  observer.observe(anchor)
  observer.observe(panel)
  document.addEventListener('scroll', place)
  return () => { observer.disconnect(); document.removeEventListener('scroll', place) }
}
