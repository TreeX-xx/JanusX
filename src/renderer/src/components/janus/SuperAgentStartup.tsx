// weave:agent-superagent-work-items — presentation only, never starts execution.
import { useReducedMotion } from '@/lib/motion-preference'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import wordmark from '../../assets/superagent-wordmark.svg'
import wordmarkAccent from '../../assets/wordmarks/janusx-accent.svg'
import styles from './SuperAgentStartup.module.css'

const REVEAL_MS = 2600
const EXIT_MS = 420
const wordmarkMask = { maskImage: `url(${JSON.stringify(wordmark)})` }

// Own the entrance at workspace level. A remounted empty state must not replay it.
export function useStartup(eligible: boolean) {
  const reduced = useReducedMotion()
  const [phase, setPhase] = useState<'playing' | 'finished' | 'dismissed'>('playing')
  const finish = useCallback(() => setPhase('finished'), [])
  const dismiss = useCallback(() => setPhase('dismissed'), [])
  useLayoutEffect(() => {
    if (!eligible || reduced) dismiss()
  }, [eligible, reduced, dismiss])

  // Only a natural finish can reveal the guides. Typing also stops that last transition.
  const guideAnimation = useRef<Animation>()
  const guides = useCallback((lines: SVGSVGElement | null) => {
    if (!lines) {
      guideAnimation.current?.cancel()
      return
    }
    if (guideAnimation.current || !lines.getClientRects().length) return
    guideAnimation.current = lines.animate([
      { opacity: 0, clipPath: 'inset(45% 35%)' },
      { opacity: 1, clipPath: 'inset(0)' },
    ], { duration: 740, easing: 'cubic-bezier(.22,1,.36,1)' })
  }, [])
  return {
    playing: phase === 'playing' && eligible && !reduced,
    finish,
    dismiss: phase === 'dismissed' ? undefined : dismiss,
    guides: phase === 'finished' ? guides : undefined,
  }
}

export function SuperAgentStandby({ loading, guides }: { loading: boolean; guides: ReturnType<typeof useStartup>['guides'] }) {
  const { t } = useTranslation('janus')
  return <div className={styles.standby} data-superagent-standby="" aria-busy={loading}>
    <div className={styles.mark} role="img" aria-label="JanusX">
      {/* Registration lines share the 420 × 80 wordmark's cap height and the 3:4 slope of its X. */}
      <svg ref={guides} className={styles.guides} viewBox="-420 -240 1260 560" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
        <path opacity=".13" d="M-420 8H-12M430 8H840M-420 72H-12M430 72H840M-21 -240V320M439 -240V320" />
        <path opacity=".31" d="M-30 8H-12M-21 -1V17M-30 72H-12M-21 63V81M430 8H448M439 -1V17M430 72H448M439 63V81" />
        <path opacity=".07" d="M72 -240V-6M72 86V320M142 -240V-6M142 86V320M212 -240V-6M212 86V320M282 -240V-6M282 86V320M352 -240V-6M352 86V320" />
        <path opacity=".24" d="M406 0L586 -240M422 0L602 -240M346 80L166 320M362 80L182 320" />
      </svg>
      <span className={styles.logoFace} style={wordmarkMask}>
        <span className={styles.logoAccent} style={{ maskImage: `url(${JSON.stringify(wordmarkAccent)})` }} />
      </span>
    </div>
    <span className={styles.announcement} role="status">{t(loading ? 'startup.preparing' : 'board.ready')}</span>
  </div>
}

export function SuperAgentStartup({ ready, active, onComplete }: { ready: boolean; active: boolean; onComplete: () => void }) {
  const { t } = useTranslation('janus')
  const canvas = useRef<HTMLCanvasElement>(null)
  const lockup = useRef<HTMLHeadingElement>(null)
  const visibleMs = useRef(0)
  const animationMs = useRef(0)
  const [settled, setSettled] = useState(false)
  const [pageVisible, setPageVisible] = useState(() => !document.hidden)
  const running = active && pageVisible

  useEffect(() => {
    const visibility = () => setPageVisible(!document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [])

  useEffect(() => {
    if (!running) return
    // The presentation uses visible time only. It never gates restoration or sending.
    const started = performance.now()
    const settle = setTimeout(() => setSettled(true), Math.max(0, REVEAL_MS - visibleMs.current))
    const finish = setTimeout(onComplete, Math.max(0, REVEAL_MS + EXIT_MS - visibleMs.current))
    return () => {
      visibleMs.current += performance.now() - started
      clearTimeout(settle)
      clearTimeout(finish)
    }
  }, [running, onComplete])

  useEffect(() => {
    if (!running) return
    const surface = canvas.current, context = surface?.getContext('2d')
    if (!surface || !context) {
      lockup.current?.style.setProperty('--logo-reveal', '100%')
      return
    }
    let fieldColor = getComputedStyle(surface).getPropertyValue('--startup-dot').trim()
    let frame = 0, width = 0, height = 0, dpr = 1, previous = performance.now()
    let cells: { x: number; y: number; seed: number }[] = []
    let pitch = 12
    // Full-bleed square-dot atmosphere, inspired by CPA's left-hand brand panel.
    // A local wave field follows the active palette and needs no external assets.
    const paint = () => {
      // Reveal the accepted wordmark on the same visible-time clock as the field.
      // The visual sweep never represents restoration progress or starts execution.
      const progress = settled ? 1 : Math.max(0, Math.min(1, (animationMs.current - 300) / 1500))
      lockup.current?.style.setProperty('--logo-reveal', `${progress * 100}%`)
      lockup.current?.style.setProperty('--logo-scan-x', `${progress * 100 - 5}%`)
      lockup.current?.style.setProperty('--logo-scan-opacity', progress > 0 && progress < 1 ? '1' : '0')
      const time = animationMs.current / 1000
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)
      context.fillStyle = fieldColor
      const diagonal = Math.hypot(width, height) || 1
      for (const cell of cells) {
        const x = cell.x / pitch, y = cell.y / pitch
        const field = Math.sin(x * .15 + time * .24) * Math.cos(y * .13 - time * .16)
          + Math.sin(x * .07 + y * .11 - time * .2) * .65
          + Math.cos(x * .31 - y * .23 + time * .12) * .25
        const density = Math.max(0, Math.min(1, (field + .45) * .58))
        const reveal = Math.max(0, Math.min(1, (time - Math.hypot(cell.x - width, cell.y - height) / diagonal * .85) / .65))
        const alpha = cell.seed < density ? (.16 + density * .22) : .018
        context.globalAlpha = alpha * reveal
        context.fillRect(cell.x, cell.y, Math.round(pitch * .52), Math.round(pitch * .52))
      }
      context.globalAlpha = 1
    }
    const draw = (now: number) => {
      if (now - previous >= 1000 / 30) {
        animationMs.current += Math.min(now - previous, 100)
        previous = now
        paint()
      }
      frame = requestAnimationFrame(draw)
    }
    const resize = () => {
      const rect = surface.getBoundingClientRect()
      width = rect.width; height = rect.height; dpr = Math.min(window.devicePixelRatio || 1, 2)
      surface.width = Math.round(width * dpr); surface.height = Math.round(height * dpr)
      // Bound point count on large displays while maintaining crisp square pixels.
      pitch = Math.max(10, Math.round(Math.sqrt(width * height / 6500)))
      cells = []
      for (let y = 0, row = 0; y < height; y += pitch, row++) for (let x = 0, col = 0; x < width; x += pitch, col++) {
        const noise = Math.sin(col * 127.1 + row * 311.7) * 43758.5453
        cells.push({ x: x + (pitch - Math.round(pitch * .52)) / 2, y: y + (pitch - Math.round(pitch * .52)) / 2, seed: noise - Math.floor(noise) })
      }
      paint()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(surface)
    // Keep the visible-time clock intact so a theme switch never restarts the entrance.
    const paletteObserver = new MutationObserver(() => {
      fieldColor = getComputedStyle(surface).getPropertyValue('--startup-dot').trim()
      paint()
    })
    paletteObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-plugin-theme', 'style'] })
    if (!settled) frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); observer.disconnect(); paletteObserver.disconnect() }
  }, [running, settled])

  return <div className={styles.startup} data-superagent-startup="" data-settled={settled} data-active={running} aria-busy={!ready}>
    <canvas ref={canvas} className={styles.field} aria-hidden="true" />
    <div className={styles.identity}>
      <div className={styles.overline}>{t('startup.eyebrow')}</div>
      <h1 ref={lockup} className={styles.name} aria-label="JanusX">
        <span className={styles.logoGhost} style={wordmarkMask} aria-hidden="true" />
        <span className={styles.logoFace} data-startup-wordmark="" style={wordmarkMask} aria-hidden="true">
          <span className={styles.logoAccent} style={{ maskImage: `url(${JSON.stringify(wordmarkAccent)})` }} />
        </span>
        <span className={styles.logoScan} data-startup-scan="" style={wordmarkMask} aria-hidden="true" />
      </h1>
      <p className={styles.subtitle}>{t('startup.tagline')}</p>
      <p className={styles.status} role="status">{t(ready ? 'startup.ready' : 'startup.preparing')}</p>
      <div className={styles.track} aria-hidden="true"><span /></div>
    </div>
  </div>
}
