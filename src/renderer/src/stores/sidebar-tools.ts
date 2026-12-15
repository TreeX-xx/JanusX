import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface SidebarToolPreferences {
  pinned: string[]
  pin: (id: string) => void
  unpin: (id: string) => void
  swap: (id: string, neighbor: string) => void
}

export const useSidebarTools = create<SidebarToolPreferences>()(persist(set => ({
  pinned: [],
  pin: id => set(state => state.pinned.includes(id) ? state : { pinned: [...state.pinned, id] }),
  unpin: id => set(state => ({ pinned: state.pinned.filter(item => item !== id) })),
  swap: (id, neighbor) => set(state => {
    const from = state.pinned.indexOf(id)
    const to = state.pinned.indexOf(neighbor)
    if (from < 0 || to < 0) return state
    const pinned = [...state.pinned]
    pinned[from] = neighbor
    pinned[to] = id
    return { pinned }
  }),
}), {
  name: 'janusx-sidebar-tools',
  partialize: ({ pinned }) => ({ pinned }),
  merge: (saved, current) => {
    const ids = (saved as Partial<SidebarToolPreferences> | null)?.pinned
    return { ...current, pinned: Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string').map(id =>
      id === 'menu:janusx.automations/toolbox/panel' ? 'menu:official.automations/toolbox/open' : id))] : [] }
  },
}))

// Resolve against the live toolbox. Hidden or disabled plugins keep their saved position.
export function orderedSidebarTools<T extends { id: string }>(pinned: string[], tools: T[]): T[] {
  const byId = new Map(tools.map(tool => [tool.id, tool]))
  return pinned.flatMap(id => byId.get(id) ?? [])
}
