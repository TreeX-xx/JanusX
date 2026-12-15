import { useLayoutEffect, useRef } from 'react'
import { Zap } from 'lucide-react'
import styles from './ResponseSpeed.module.css'

export function speedLevel(tier?: string | null) {
  if (tier === 'ultrafast') return 'ultrafast'
  if (tier === 'fast' || tier === 'priority') return 'fast'
  return 'standard'
}

export type SpeedLevel = ReturnType<typeof speedLevel>
type SpeedPhase = 'pending' | 'confirmed'

export function SpeedGlyph({ tier, phase }: { tier: SpeedLevel; phase: SpeedPhase | null }) {
  return <span className={styles.glyph} data-speed-icon={tier} data-phase={phase ?? undefined} aria-hidden="true">
    {tier === 'ultrafast' && <Zap className={styles.echo} strokeWidth={1.6} />}
    <Zap className={styles.front} strokeWidth={1.8} />
    {phase && tier === 'fast' && <Zap className={styles.charge} strokeWidth={1.8} />}
  </span>
}

// Composer speed feedback follows .agents/notes/workbench/conversation/terminal-dialog-dual-mode.md.
export function SpeedTrace({ tier, phase, onFinish }: { tier: SpeedLevel; phase: SpeedPhase; onFinish(): void }) {
  const outbound = useRef<SVGRectElement>(null)
  useLayoutEffect(() => {
    if (phase !== 'confirmed') return
    const path = outbound.current
    const fade = path?.ownerSVGElement?.getAnimations()[0]
    if (!fade?.effect) {
      // Reduced motion shows the static confirmation for the same 420 ms.
      const timer = window.setTimeout(onFinish, 420)
      return () => window.clearTimeout(timer)
    }
    const lap = path?.getAnimations()[0]?.effect?.getComputedTiming()
    if (lap) {
      // An immediate reply can arrive before the first frame of the orbit.
      fade.effect.updateTiming({ delay: Math.max(0, Number(lap.duration) - Number(lap.localTime)) })
    }
    fade.onfinish = onFinish
    fade.oncancel = onFinish
    return () => {
      fade.onfinish = null
      fade.oncancel = null
    }
  }, [phase, onFinish])
  return <svg className={styles.trace} data-speed-trace={tier} data-phase={phase} aria-hidden="true">
    <rect ref={outbound} className={styles.outbound} pathLength="100" x="1" y="1" />
    {tier === 'ultrafast' && <rect className={styles.returnTrace} pathLength="100" x="1" y="1" />}
  </svg>
}
