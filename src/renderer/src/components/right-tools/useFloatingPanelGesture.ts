import { useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'

type Action = 'move' | 'width' | 'height' | 'corner'
const margin = 8

function measure(panel: HTMLElement) {
  const host = panel.offsetParent as HTMLElement
  return {
    right: host.clientWidth - panel.offsetLeft - panel.offsetWidth,
    top: panel.offsetTop,
    width: panel.offsetWidth,
    height: panel.offsetHeight,
    availableWidth: host.getBoundingClientRect().right,
    availableHeight: host.clientHeight,
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function adjust(panel: HTMLElement, start: ReturnType<typeof measure>, action: Action, dx: number, dy: number) {
  const { right, top, width, height, availableWidth, availableHeight } = start
  const set = (name: string, value: number) => panel.style.setProperty(name, Math.round(value) + 'px')
  if (action === 'move') {
    set('--float-right', clamp(right - dx, margin, availableWidth - width - margin))
    set('--float-top', clamp(top + dy, margin, availableHeight - height - margin))
    return
  }
  if (action !== 'height' && dx) {
    set('--float-right', right)
    set('--float-width', clamp(width - dx, 320, availableWidth - right - margin))
  }
  if (action !== 'width' && dy) {
    set('--float-top', top)
    set('--float-height', clamp(height + dy, 200, availableHeight - top - margin))
  }
}

export function useFloatingPanelGesture(panelRef: RefObject<HTMLDivElement>, enabled: boolean, toolId: string | null) {
  const drag = useRef<{
    panel: HTMLElement; action: Action; pointerId: number; x: number; y: number; start: ReturnType<typeof measure>
  } | null>(null)

  const finish = useCallback(() => {
    const session = drag.current
    if (!session) return
    drag.current = null
    delete session.panel.dataset.floatGesture
    if (session.panel.hasPointerCapture(session.pointerId)) session.panel.releasePointerCapture(session.pointerId)
  }, [])

  useEffect(() => {
    if (!enabled) return
    window.addEventListener('blur', finish)
    window.addEventListener('resize', finish)
    return () => {
      finish()
      window.removeEventListener('blur', finish)
      window.removeEventListener('resize', finish)
    }
  }, [enabled, toolId, finish])

  function begin(event: PointerEvent<HTMLElement>, action: Action) {
    const panel = panelRef.current
    if (!enabled || !panel || event.button !== 0 || !event.isPrimary || drag.current) return
    event.preventDefault()
    panel.setPointerCapture(event.pointerId)
    drag.current = { panel, action, pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: measure(panel) }
    panel.dataset.floatGesture = action
  }

  function move(event: PointerEvent<HTMLElement>) {
    const session = drag.current
    if (!session || session.pointerId !== event.pointerId) return
    adjust(session.panel, session.start, session.action, event.clientX - session.x, event.clientY - session.y)
  }

  function end(event: PointerEvent<HTMLElement>) {
    if (event.pointerId === drag.current?.pointerId) finish()
  }

  function keyDown(event: KeyboardEvent<HTMLElement>, action: 'move' | 'corner') {
    const panel = panelRef.current
    if (!enabled || !panel) return
    const dx = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
    const dy = event.key === 'ArrowUp' ? -16 : event.key === 'ArrowDown' ? 16 : 0
    if (!dx && !dy) return
    event.preventDefault()
    adjust(panel, measure(panel), action, dx, dy)
  }

  return { begin, keyDown, panelEvents: { onPointerMove: move, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end } }
}
