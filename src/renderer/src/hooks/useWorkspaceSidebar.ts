import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { useAppStore } from '@/stores/app'

// Note: .agents/notes/terminal/terminal-sidebar-states.md
// The native window stops at 1000px. Give its last 100px to the workspace.
export const COMPACT_SIDEBAR_WIDTH = 48
const narrowQuery = '(width < 1100px)'
const isNarrow = () => window.matchMedia(narrowQuery).matches
const popupSelector = '[role="dialog"], [role="menu"], [role="listbox"], [data-workspace-context-menu]'
function subscribeToWidth(update: () => void) {
  const media = window.matchMedia(narrowQuery)
  media.addEventListener('change', update)
  return () => media.removeEventListener('change', update)
}

export function useWorkspaceSidebar() {
  const narrow = useSyncExternalStore(subscribeToWidth, isNarrow)
  const collapsed = useAppStore(s => s.sidebarCollapsed)
  const [overlay, setOverlay] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const insidePress = useRef<Event | null>(null)
  const floating = narrow && overlay
  const docked = !narrow && !collapsed
  const visible = docked || floating

  const closeOverlay = useCallback(() => setOverlay(false), [])

  useEffect(() => {
    if (!narrow) closeOverlay()
  }, [narrow, closeOverlay])

  useEffect(() => {
    if (!floating) return
    const outside = (event: globalThis.PointerEvent) => {
      // React capture also sees menus portalled out of the sidebar's DOM subtree.
      if (insidePress.current !== event && !triggerRef.current?.contains(event.target as Node)) closeOverlay()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (document.querySelector('[aria-modal="true"], [data-workspace-context-menu]') ||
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
    docked, narrow, visible, floating, collapsed, compact: !narrow && collapsed, closeOverlay,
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
