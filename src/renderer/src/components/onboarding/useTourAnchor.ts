import { useLayoutEffect, useState } from 'react'

interface Anchor {
  kind: string
  left: number
  top: number
  width: number
  height: number
}

function measure(selectors: string[]): Anchor | null {
  // Prefer the live form or session over its navigation entry, regardless of DOM order.
  for (const selector of selectors) {
    if (!selector) continue
    for (const node of document.querySelectorAll<HTMLElement>(selector)) {
      if (node.closest('[inert], [aria-hidden="true"]') || !node.checkVisibility({ visibilityProperty: true })) continue
      const bounds = node.getBoundingClientRect()
      if (!bounds.width || !bounds.height || bounds.bottom <= 0 || bounds.top >= window.innerHeight
        || bounds.right <= 0 || bounds.left >= window.innerWidth) continue
      const left = Math.max(3, bounds.left - 4)
      const top = Math.max(3, bounds.top - 4)
      return {
        kind: node.dataset.onboarding ?? '',
        left, top,
        width: Math.min(bounds.right + 4, window.innerWidth - 3) - left,
        height: Math.min(bounds.bottom + 4, window.innerHeight - 3) - top,
      }
    }
  }
  return null
}

/** The outline lives outside #root. Observe workbench changes without watching our own layout. */
export function useTourAnchor(primary: string, fallback = '') {
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  useLayoutEffect(() => {
    const update = () => {
      const blocked = !!document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]')
      setModalOpen(blocked)
      const next = blocked ? null : measure([primary, fallback])
      setAnchor(prev => prev && next && prev.kind === next.kind && prev.left === next.left
        && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next)
    }
    update()
    let frame: number | undefined
    const schedule = () => {
      if (frame !== undefined) return
      frame = requestAnimationFrame(() => { frame = undefined; update() })
    }
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['aria-modal', 'aria-current', 'aria-expanded', 'inert', 'hidden'] })
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    document.addEventListener('transitionend', schedule, true)
    return () => {
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      document.removeEventListener('transitionend', schedule, true)
    }
  }, [primary, fallback])
  return { anchor, modalOpen }
}
