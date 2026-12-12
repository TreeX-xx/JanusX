import { useCallback, useRef, useSyncExternalStore } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { getWorkspaceDockLayout } from '@/lib/auxiliary-layout'
import { COMPACT_SIDEBAR_WIDTH } from './useWorkspaceSidebar'

type DockOptions = Omit<Parameters<typeof getWorkspaceDockLayout>[0], 'availableWidth'>

// CSS positions the chrome continuously. Re-render the workbench only when the dock layout changes.
// Note: .agents/notes/workbench/terminal-sidebar-states.md
export function useWorkspaceDockLayout(docked: boolean, compact: boolean, options: DockOptions) {
  const gridRef = useRef<HTMLDivElement>(null)
  const width = useRef(window.innerWidth)
  const subscribe = useCallback((notify: () => void) => {
    const grid = gridRef.current
    if (!grid) return () => {}
    const observer = new ResizeObserver(([entry]) => {
      width.current = entry.contentRect.width
      notify()
    })
    observer.observe(grid)
    return () => observer.disconnect()
  }, [])
  const select = useShallow((gridWidth: number) => {
    const expanded = Math.round(Math.min(280, Math.max(216, gridWidth * 0.1875)))
    const sidebar = docked ? expanded : compact ? COMPACT_SIDEBAR_WIDTH : 0
    return getWorkspaceDockLayout({ ...options, availableWidth: gridWidth - sidebar })
  })
  const layout = useSyncExternalStore(subscribe, () => select(width.current))
  return { gridRef, layout }
}
