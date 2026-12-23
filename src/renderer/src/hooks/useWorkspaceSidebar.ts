import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { useAppStore } from '@/stores/app'

// weave:workbench-navigation
// The native window stops at 1000px. Give its last 100px to the workspace.
export const COMPACT_SIDEBAR_WIDTH = 48
// Allow the 260ms CSS fold a few extra frames, then let the saved layout win
// even if Chromium never completes the transition.
const FOLD_DEADLINE_MS = 360
const narrowQuery = '(width < 1100px)'
const isNarrow = () => window.matchMedia(narrowQuery).matches
const popupSelector = '[role="dialog"], [role="menu"], [role="listbox"]'
function subscribeToWidth(update: () => void) {
  const media = window.matchMedia(narrowQuery)
  media.addEventListener('change', update)
  return () => media.removeEventListener('change', update)
}

export function useWorkspaceSidebar() {
  // Share manual session ordering with the titlebar even when the rail is folded.
  const sessionOrder = useState(() => new Map<string, string[]>())
  const narrow = useSyncExternalStore(subscribeToWidth, isNarrow)
  const collapsed = useAppStore(s => s.sidebarCollapsed)
  const [overlay, setOverlay] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const foldTimer = useRef<number | undefined>(undefined)
  const insidePress = useRef<Event | null>(null)
  const floating = narrow && overlay
  const docked = !narrow && !collapsed
  const visible = docked || floating

  const closeOverlay = useCallback(() => setOverlay(false), [])

  useEffect(() => {
    if (!narrow) closeOverlay()
  }, [narrow, closeOverlay])

  useEffect(() => {
    if (narrow) return
    const shell = panelRef.current?.closest('.workbench-shell')
    return () => {
      window.clearTimeout(foldTimer.current)
      shell?.removeAttribute('data-sidebar-moving')
    }
  }, [narrow])

  useEffect(() => {
    if (!floating) return
    const outside = (event: globalThis.PointerEvent) => {
      // React capture also sees menus portalled out of the sidebar's DOM subtree.
      if (event.target instanceof Element && event.target.closest('[data-quick-split], [data-quick-size]')) return
      if (insidePress.current !== event && !triggerRef.current?.contains(event.target as Node)) closeOverlay()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]') ||
          panelRef.current?.querySelector('[aria-haspopup][aria-expanded="true"]')) return
      event.preventDefault()
      closeOverlay()
      triggerRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [floating, closeOverlay])

  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    // A key or click can arrive before the resize notification reaches React.
    if (!isNarrow()) {
      const shell = panelRef.current?.closest('.workbench-shell')
      if (shell) {
        window.clearTimeout(foldTimer.current)
        shell.setAttribute('data-sidebar-moving', '')
        foldTimer.current = window.setTimeout(() => shell.removeAttribute('data-sidebar-moving'), FOLD_DEADLINE_MS)
      }
      useAppStore.getState().toggleSidebar()
      return
    }
    if (overlay) {
      closeOverlay()
      return
    }
    setOverlay(true)
    if (event.detail === 0) requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLButtonElement>('nav button')?.focus({ preventScroll: true })
    })
  }

  return {
    docked, narrow, visible, floating, collapsed, compact: !narrow && collapsed, closeOverlay, sessionOrder,
    triggerProps: {
      ref: triggerRef,
      onClick: toggle,
    },
    panelProps: {
      ref: panelRef,
      onPointerDownCapture: (event: PointerEvent) => { insidePress.current = event.nativeEvent },
      onKeyDownCapture: (event: ReactKeyboardEvent) => {
        if (!narrow || event.key !== 'Tab') return
        requestAnimationFrame(() => {
          const focus = document.activeElement
          if (!panelRef.current?.contains(focus) && !focus?.closest(popupSelector)) closeOverlay()
        })
      },
    },
  }
}

export type WorkspaceSidebarLayout = ReturnType<typeof useWorkspaceSidebar>
