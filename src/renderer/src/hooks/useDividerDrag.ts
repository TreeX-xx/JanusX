// weave:workbench-splits
import { useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { dividerHighlight } from '@/lib/divider-highlight'

type DividerDrag = {
  axis: 'x' | 'y'
  enabled?: boolean
  resetKey?: string | number | null
  /** Measure once at press time. The delta is relative to that press, in CSS pixels. */
  start(handle: HTMLElement): (delta: number) => void
  onResizingChange?(active: boolean): void
}

export function useDividerDrag({ axis, enabled = true, resetKey, start, onResizingChange }: DividerDrag) {
  const [resizing, setResizing] = useState(false)
  const cancel = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => cancel.current?.(), [axis, enabled, resetKey])

  function begin(event: ReactMouseEvent<HTMLElement>, pointer?: PointerEvent) {
    // The compatibility mousedown usually follows pointerdown. Only start once.
    if (!enabled || event.button !== 0 || cancel.current) return
    event.stopPropagation()
    const handle = event.currentTarget
    const pointerId = pointer?.pointerId
    const coordinate = axis === 'x' ? 'clientX' : 'clientY'
    const origin = event[coordinate]
    const resize = start(handle)
    const controller = new AbortController()
    const options = { capture: true, signal: controller.signal }
    const style = document.body.style
    const { cursor, userSelect } = style
    let frame = 0
    let latest = origin
    let applied = origin

    function apply() {
      frame = 0
      if (latest === applied) return
      applied = latest
      resize(latest - origin)
    }
    function finish() {
      controller.abort()
      if (frame) cancelAnimationFrame(frame)
      cancel.current = null
      if (pointerId !== undefined && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
      style.cursor = cursor
      style.userSelect = userSelect
      setResizing(false)
      onResizingChange?.(false)
    }
    function move(e: MouseEvent) {
      if (pointerId !== undefined && (!(e instanceof PointerEvent) || e.pointerId !== pointerId)) return
      // A release over a native view can be lost. Don't resize on later hover.
      if (pointer?.pointerType === 'mouse' && e.buttons === 0) return finish()
      latest = e[coordinate]
      if (!frame) frame = requestAnimationFrame(apply)
    }
    function up(e: MouseEvent) {
      if (e.button !== 0 || (e instanceof PointerEvent && e.pointerId !== pointerId)) return
      latest = e[coordinate]
      finish()
      apply()
    }

    cancel.current = finish
    style.cursor = axis === 'x' ? 'col-resize' : 'row-resize'
    style.userSelect = 'none'
    setResizing(true)
    onResizingChange?.(true)
    // Only window blur cancels a drag. Focusing the separator blurs the previous editor.
    window.addEventListener('blur', finish, { signal: controller.signal })
    window.addEventListener('selectstart', e => e.preventDefault(), options)
    if (pointerId !== undefined) {
      window.addEventListener('pointermove', move, options)
      window.addEventListener('pointerup', up, options)
      window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) finish() }, options)
      try { handle.setPointerCapture(pointerId) } catch { /* Window listeners still track the drag. */ }
    } else {
      // macOS can deliver only mousedown and lose the left bit in buttons before mouseup.
      window.addEventListener('mousemove', move, options)
    }
    // A second mouse button can also suppress pointerup during an ordinary mouse drag.
    if (!pointer || pointer.pointerType === 'mouse') {
      window.addEventListener('mouseup', up, options)
      window.addEventListener('pointerdown', finish, options)
    }
  }

  return {
    resizing,
    handlers: {
      ...dividerHighlight,
      'data-resizing': resizing,
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.isPrimary) begin(event, event.nativeEvent)
      },
      onMouseDown: (event: ReactMouseEvent<HTMLElement>) => begin(event),
    },
  }
}
