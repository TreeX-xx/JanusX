import { useSyncExternalStore } from 'react'
import { useThemeStore } from '@/stores/theme'

const systemMotion = typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-reduced-motion: reduce)')

export function prefersReducedMotion(): boolean {
  return useThemeStore.getState().preferences.memorySaver || !!systemMotion?.matches
}

export function subscribeReducedMotion(listener: () => void): () => void {
  let reduced = prefersReducedMotion()
  const changed = () => {
    const next = prefersReducedMotion()
    if (next === reduced) return
    reduced = next
    listener()
  }
  const unsubscribe = useThemeStore.subscribe(changed)
  systemMotion?.addEventListener('change', changed)
  return () => {
    systemMotion?.removeEventListener('change', changed)
    unsubscribe()
  }
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false)
}
