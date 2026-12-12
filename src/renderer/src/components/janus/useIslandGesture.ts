import { prefersReducedMotion } from '@/lib/motion-preference'
import { useRef, useCallback, useEffect } from 'react'
import {
  isDoubleTapWithinTolerance,
  isInteractiveIslandDescendant,
  type TapPoint,
} from './islandInteraction'

// Note: .agents/notes/workbench/island/island-hifi-optimized-alignment.md — Island activation.
const SWIPE_THRESHOLD = 60          // 下滑展开通知的阈值 px

interface IslandGestureOptions {
  onSwipeDown: () => void           // 下滑达阈值回调
  onDoubleTap: () => void           // 双击回调
  onSingleTap?: () => void
  /** 轻点即时回调（位移≤12px 松手即触发，早于单击确认；用于 flinch/惊醒 伴随反应） */
  onQuickTap?: () => void
  isRunning: boolean
  enableComplexGestures?: boolean
  /** 下滑手势提示文案；缺省保留原型英文 */
  pullHint?: { keep: string; release: string }
}

export function useIslandGesture({
  onSwipeDown,
  onDoubleTap,
  onSingleTap,
  onQuickTap,
  isRunning,
  enableComplexGestures = true,
  pullHint,
}: IslandGestureOptions) {
  const islandRef = useRef<HTMLDivElement>(null)
  const pullHintRef = useRef<HTMLDivElement>(null)

  /*-- 内部状�?--*/
  const isPointerDown = useRef(false)
  const isDragging = useRef(false)
  const startX = useRef(0)
  const startY = useRef(0)
  const currentDragY = useRef(0)

  /*-- 双击检�?--*/
  const lastTapTime = useRef(0)
  const lastTapPoint = useRef<TapPoint | null>(null)
  const pendingSingleTapTimer = useRef<number | null>(null)
  const consumedDoubleClick = useRef(false)
  const singleTapCallbackRef = useRef(onSingleTap)
  const DOUBLE_TAP_DELAY = 420
  const DOUBLE_TAP_TOLERANCE = 18

  singleTapCallbackRef.current = onSingleTap
  const quickTapCallbackRef = useRef(onQuickTap)
  quickTapCallbackRef.current = onQuickTap
  const pullHintLabelsRef = useRef(pullHint)
  pullHintLabelsRef.current = pullHint

  const clearPendingTap = useCallback(() => {
    if (pendingSingleTapTimer.current !== null) clearTimeout(pendingSingleTapTimer.current)
    pendingSingleTapTimer.current = null
    lastTapTime.current = 0
    lastTapPoint.current = null
  }, [])

  useEffect(() => clearPendingTap, [clearPendingTap])

  const consumeClickSequence = useCallback(() => {
    clearPendingTap()
    consumedDoubleClick.current = true
  }, [clearPendingTap])

  const activatePointerDoubleTap = useCallback(() => {
    consumeClickSequence()
    onDoubleTap()
  }, [consumeClickSequence, onDoubleTap])

  const handleClickCapture = useCallback((event: React.MouseEvent) => {
    // A new native click sequence can start without any pointer events on macOS.
    if (event.detail === 1) consumedDoubleClick.current = false
  }, [])

  const handleDoubleClick = useCallback((event: React.MouseEvent) => {
    if (event.button !== 0 || !event.currentTarget.contains(event.target as Node) || isInteractiveIslandDescendant(event.target, event.currentTarget)) return
    // A second click can land on the returning face after the backplate has already closed chat.
    clearPendingTap()
    if (!consumedDoubleClick.current) onDoubleTap()
    consumedDoubleClick.current = false
  }, [clearPendingTap, onDoubleTap])

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return
      // React also bubbles events from the rail and companion portals outside this DOM surface.
      if (!e.currentTarget.contains(e.target as Node) || isInteractiveIslandDescendant(e.target, e.currentTarget)) return
      // In expanded mode, preventDefault() on pointerdown would suppress the
      // subsequent mousedown event, breaking Select dropdown outside-click detection.
      if (enableComplexGestures) e.preventDefault()

      // Keep the release and click on this surface when the second press moves it into the panel.
      if (e.nativeEvent.isTrusted) e.currentTarget.setPointerCapture(e.pointerId)
      const now = Date.now()
      const point = { x: e.clientX, y: e.clientY }
      if (isDoubleTapWithinTolerance(
        lastTapTime.current,
        now,
        DOUBLE_TAP_DELAY,
        lastTapPoint.current,
        point,
        DOUBLE_TAP_TOLERANCE,
      )) {
        activatePointerDoubleTap()
        return
      }

      isPointerDown.current = true
      isDragging.current = false
      startX.current = e.clientX
      startY.current = e.clientY
      currentDragY.current = 0

    },
    [enableComplexGestures, activatePointerDoubleTap],
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isPointerDown.current || !enableComplexGestures) return
      const deltaY = e.clientY - startY.current

      // 拖拽判定：超�?5px 垂直位移
      if (
        !isDragging.current &&
        Math.abs(deltaY) > 5 &&
        Math.abs(deltaY) > Math.abs(e.clientX - startX.current)
      ) {
        isDragging.current = true
        consumeClickSequence()

        const island = islandRef.current
        if (island) {
          island.classList.add('is-dragging')
        }
      }

      if (isDragging.current) {
        currentDragY.current = Math.max(0, deltaY)

        // The hint stays anchored to the island; the capsule itself does not move.
        const hint = pullHintRef.current
        if (hint) {
          if (deltaY > 20 && !isRunning) {
            hint.style.opacity = String(Math.min(deltaY / 30, 1))
            const labels = pullHintLabelsRef.current
            if (deltaY >= SWIPE_THRESHOLD) {
              hint.textContent = labels?.release ?? 'Release to open notifications'
              hint.style.color = 'var(--shell-text)'
            } else {
              hint.textContent = labels?.keep ?? 'Keep pulling to open notifications'
              hint.style.color = 'var(--shell-muted)'
            }
          } else {
            hint.style.opacity = '0'
          }
        }
      }
    },
    [isRunning, enableComplexGestures, consumeClickSequence],
  )

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (!isPointerDown.current) return
      isPointerDown.current = false
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)

      if (!enableComplexGestures) {
        if (Math.hypot(e.clientX - startX.current, e.clientY - startY.current) <= 12) {
          lastTapTime.current = Date.now()
          lastTapPoint.current = { x: e.clientX, y: e.clientY }
        }
        return
      }

      const island = islandRef.current
      if (island) {
        island.classList.remove('is-dragging')
      }

      if (isDragging.current) {
        isDragging.current = false
        const hint = pullHintRef.current
        if (hint) {
          hint.style.opacity = '0'
        }

        const swipedDown = currentDragY.current >= SWIPE_THRESHOLD
        currentDragY.current = 0
        if (swipedDown) onSwipeDown()
      } else {
        // 非拖�?�?检查双�?
        if (enableComplexGestures && Math.hypot(e.clientX - startX.current, e.clientY - startY.current) <= 12) {
          quickTapCallbackRef.current?.()
          const now = Date.now()
          const tapPoint = { x: e.clientX, y: e.clientY }
          if (isDoubleTapWithinTolerance(
            lastTapTime.current,
            now,
            DOUBLE_TAP_DELAY,
            lastTapPoint.current,
            tapPoint,
            DOUBLE_TAP_TOLERANCE,
          )) {
            activatePointerDoubleTap()
          } else {
            lastTapTime.current = now
            lastTapPoint.current = tapPoint
            if (onSingleTap) {
              if (pendingSingleTapTimer.current) clearTimeout(pendingSingleTapTimer.current)
              pendingSingleTapTimer.current = window.setTimeout(() => {
                pendingSingleTapTimer.current = null
                singleTapCallbackRef.current?.()
              }, prefersReducedMotion() ? 0 : 160)
            }
          }
        }
      }
    },
    [enableComplexGestures, onSwipeDown, activatePointerDoubleTap, onSingleTap],
  )

  const handlePointerCancel = useCallback(() => {
    consumeClickSequence()

    isPointerDown.current = false
    isDragging.current = false

    const island = islandRef.current
    if (island) {
      island.classList.remove('is-dragging')
      island.style.transform = ''
      island.style.transition = ''
    }

    const hint = pullHintRef.current
    if (hint) hint.style.opacity = '0'

    currentDragY.current = 0
  }, [consumeClickSequence])

  return {
    islandRef,
    pullHintRef,
    isDraggingRef: isDragging,
    consumeClickSequence,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleClickCapture,
    handleDoubleClick,
  }
}
