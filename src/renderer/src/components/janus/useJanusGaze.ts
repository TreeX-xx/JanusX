// Note: Janus 眼睛行为系统 rAF 桥 — 把 janusBehavior 的输出写成 CSS 变量。
// 变量挂 face 容器，子级自定义属性继承（face 平移/压扁 + 眼组注视/眼睑）。
// 停帧策略：输出收敛且下个事件 >300ms 时取消 rAF，按 nextWakeupAt 唤醒。
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useThemeStore } from '@/stores/theme'
import type { JanusMode } from './janusIdentity'
import { JanusGazeScheduler, type JanusGazeFrame, type JanusReaction } from './janusBehavior'

const HOVER_PAD = 14
const LEAVE_PAD = 22

export interface UseJanusGazeOptions {
  /** 承载 --gaze/--lid/--face 变量的容器（janus-face-mini） */
  faceRef: RefObject<HTMLElement | null>
  /** 胶囊本体（几何参照：中心/悬停判定） */
  islandRef: RefObject<HTMLElement | null>
  mode: JanusMode
  /** 眼睛可见时驱动 */
  enabled: boolean
  /** 通知中心展开时进入阅读态 */
  panelOpen?: boolean
  /** Chat 展开时即使系统减少动态效果也保留眼睛动作 */
  chatOpen: boolean
  /** 下滑手势进行中：悬停判定挂起，不触发摸头 */
  suspendRef?: RefObject<boolean>
  /** 外部忙（传话中等）：待机动作让位 */
  busyRef?: RefObject<boolean>
}

export interface JanusGazeControls {
  pointerNear: boolean
  react: (kind: JanusReaction) => void
  lookAt: (x: number, y: number, durationMs: number) => void
  scheduler: JanusGazeScheduler
}

export function useJanusGaze(options: UseJanusGazeOptions): JanusGazeControls {
  const { faceRef, islandRef, mode, enabled, panelOpen = false, chatOpen, suspendRef, busyRef } = options
  const lightweight = useThemeStore(state => state.preferences.memorySaver)
  const schedulerRef = useRef<JanusGazeScheduler | null>(null)
  if (!schedulerRef.current) schedulerRef.current = new JanusGazeScheduler()
  const scheduler = schedulerRef.current

  const [pointerNear, setPointerNear] = useState(false)
  const presentationRef = useRef({ mode, panelOpen, chatOpen })
  presentationRef.current = { mode, panelOpen, chatOpen }
  const resumeRef = useRef<(() => void) | null>(null)

  const writeVars = useCallback((frame: JanusGazeFrame) => {
    const el = faceRef.current
    if (!el) return
    const s = el.style
    s.setProperty('--gaze-x', `${frame.gazeX.toFixed(3)}px`)
    s.setProperty('--gaze-y', `${frame.gazeY.toFixed(3)}px`)
    s.setProperty('--face-x', `${frame.faceX.toFixed(3)}px`)
    s.setProperty('--face-y', `${frame.faceY.toFixed(3)}px`)
    s.setProperty('--rot', `${frame.rot.toFixed(2)}deg`)
    s.setProperty('--lid', frame.lid.toFixed(3))
    s.setProperty('--sx', frame.sx.toFixed(3))
    s.setProperty('--sy', frame.sy.toFixed(3))
  }, [faceRef])

  useEffect(() => {
    if (!enabled) return
    scheduler.reset(performance.now())
    writeVars({
      gazeX: 0, gazeY: 0, faceX: 0, faceY: 0, lid: 1, sx: 1, sy: 1, rot: 0, act: null,
      state: 'wander', settled: true, nextWakeupAt: Infinity,
    })
    if (lightweight) return

    let raf = 0
    let wakeTimer: ReturnType<typeof setTimeout> | null = null
    let lastT = performance.now()
    let running = true
    let pointer: { x: number; y: number; movedAt: number } | null = null
    let near = false
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')

    const stepOnce = () => {
      const now = performance.now()
      const dtMs = Math.min(64, now - lastT)
      lastT = now

      const island = islandRef.current
      const rect = island?.getBoundingClientRect()
      const center = rect
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : { x: 0, y: 0 }
      const pointerFresh = !!pointer && now - pointer.movedAt < 1400
      const pad = near ? LEAVE_PAD : HOVER_PAD
      const hover = !!pointer && !!rect &&
        pointer.x >= rect.left - pad && pointer.x <= rect.right + pad &&
        pointer.y >= rect.top - pad && pointer.y <= rect.bottom + pad

      const { mode, panelOpen, chatOpen } = presentationRef.current
      const nextNear = !chatOpen && hover
      if (near !== nextNear) {
        near = nextNear
        setPointerNear(near)
      }
      const frame = scheduler.step({
        now,
        dtMs,
        mode,
        pointer: pointer ? { x: pointer.x, y: pointer.y } : null,
        pointerFresh,
        islandCenter: center,
        hover: hover && suspendRef?.current !== true,
        panelOpen: panelOpen || chatOpen,
        busy: suspendRef?.current === true || busyRef?.current === true,
        reducedMotion: motionPreference.matches && !chatOpen,
      })
      writeVars(frame)

      if (frame.settled && frame.nextWakeupAt - now > 300) {
        // 闲置停帧：到下一个必然变化的时刻再醒
        running = false
        wakeTimer = setTimeout(() => {
          wakeTimer = null
          if (!running) {
            running = true
            lastT = performance.now()
            raf = requestAnimationFrame(tick)
          }
        }, Math.max(32, frame.nextWakeupAt - now - 20))
        return
      }
      raf = requestAnimationFrame(tick)
    }

    const tick = () => {
      if (!running) return
      stepOnce()
    }

    const resume = () => {
      if (running) return
      running = true
      if (wakeTimer) {
        clearTimeout(wakeTimer)
        wakeTimer = null
      }
      lastT = performance.now()
      raf = requestAnimationFrame(tick)
    }
    resumeRef.current = resume

    const clearPointer = () => {
      pointer = null
      if (near) {
        near = false
        setPointerNear(false)
      }
      resume()
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return clearPointer()
      pointer = { x: event.clientX, y: event.clientY, movedAt: performance.now() }
      resume()
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', clearPointer)
    window.addEventListener('blur', clearPointer)
    motionPreference.addEventListener('change', resume)
    raf = requestAnimationFrame(tick)

    return () => {
      running = false
      resumeRef.current = null
      if (raf) cancelAnimationFrame(raf)
      if (wakeTimer) clearTimeout(wakeTimer)
      window.removeEventListener('pointermove', onPointerMove)
      document.documentElement.removeEventListener('pointerleave', clearPointer)
      window.removeEventListener('blur', clearPointer)
      if (near) setPointerNear(false)
      motionPreference.removeEventListener('change', resume)
    }
  }, [busyRef, enabled, islandRef, lightweight, scheduler, suspendRef, writeVars])

  useEffect(() => { resumeRef.current?.() }, [mode, panelOpen, chatOpen])

  const react = useCallback((kind: JanusReaction) => {
    scheduler.react(kind, performance.now())
    resumeRef.current?.()
  }, [scheduler])

  const lookAt = useCallback((x: number, y: number, durationMs: number) => {
    scheduler.lookAt(x, y, durationMs, performance.now())
    resumeRef.current?.()
  }, [scheduler])

  return { pointerNear, react, lookAt, scheduler }
}
