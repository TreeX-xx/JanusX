import { useLayoutEffect, useRef } from 'react'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { prefersReducedMotion, subscribeReducedMotion } from '@/lib/motion-preference'

// Note: .agents/notes/workbench/files/file-tree-reveal-race.md
export function useSessionEntryMotion() {
  const root = useRef<HTMLDivElement>(null)
  const playing = useRef<Animation | null>(null)
  const entry = useWorkbenchNavigation(s => s.sessionEntry)

  useLayoutEffect(() => {
    const cancel = () => {
      playing.current?.cancel()
      playing.current = null
    }
    const unsubscribe = subscribeReducedMotion(cancel)
    return () => {
      unsubscribe()
      cancel()
    }
  }, [])

  useLayoutEffect(() => {
    const previous = playing.current
    let content: HTMLElement | null = null
    if (entry && entry.page !== 'compose' && !prefersReducedMotion()) {
      const selector = entry.page === 'workspace' ? `[data-session-terminal="${CSS.escape(entry.terminalId)}"]`
        : '.workbench-history:not([hidden])'
      const host = root.current?.querySelector<HTMLElement>(selector)
      content = host?.hasAttribute('data-refresh-content') ? host
        : host?.querySelector<HTMLElement>('[data-refresh-content]:not([data-refresh-content="inactive"])') ?? null
    }

    // A second click during the same reveal lets it finish. A new pane takes over immediately.
    if (previous?.playState === 'running' && content && (previous.effect as KeyframeEffect).target === content) return
    previous?.cancel()
    playing.current = null
    if (!content) return

    const animation = content.animate([
      { filter: 'blur(0px)', offset: 0, easing: 'ease-out' },
      { filter: 'blur(7px)', offset: 0.14 },
      { filter: 'blur(7px)', offset: 0.27, easing: 'cubic-bezier(.35,.02,.25,1)' },
      { filter: 'blur(0px)', offset: 1 },
    ], { id: 'session-navigation', duration: 240, composite: 'add' })
    playing.current = animation
    animation.onfinish = () => {
      if (playing.current === animation) playing.current = null
    }
  }, [entry])

  return root
}
