import { useEffect, useLayoutEffect, useRef } from 'react'

export function useWorkbenchPageFocus(isOpen: boolean, onClose: () => void, fallbackSelector: string) {
  const panelRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!isOpen) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    panel?.focus({ preventScroll: true })
    return () => {
      if (!panel?.contains(document.activeElement) && document.activeElement !== document.body) return
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return
        const trigger = document.querySelector<HTMLElement>(fallbackSelector)
        const target = previous?.isConnected && !previous.closest('[inert]') ? previous : trigger
        target?.focus({ preventScroll: true })
      })
    }
  }, [isOpen, fallbackSelector])

  useEffect(() => {
    if (!isOpen) return
    // A nested picker or dialog receives the first Escape, including portalled controls.
    let nested = false
    const capture = (event: KeyboardEvent) => {
      if (event.key === 'Escape') nested = Array.from(document.querySelectorAll<HTMLElement>(
        'dialog[open], [role="dialog"], [role="listbox"], [role="menu"], [aria-haspopup][aria-expanded="true"]',
      )).some(el => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[inert]'))
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && !nested) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', capture, true)
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('keydown', capture, true); window.removeEventListener('keydown', escape) }
  }, [isOpen, onClose])
  return panelRef
}
