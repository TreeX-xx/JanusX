import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { RECENT_SESSION_COUNT } from '../../../shared/ipc/session'

export type RecentKey = `terminal:${string}` | `session:${string}`
export const terminalRecentKey = (id: string): RecentKey => `terminal:${id}`
export const sessionRecentKey = (id: string): RecentKey => `session:${id}`
const MAX_ENTRIES = 64

interface RecentPreferences {
  visited: RecentKey[]
  pinned: RecentKey[]
  hidden: RecentKey[]
  bindings: Record<string, string>
  visit: (key: RecentKey, reveal?: boolean) => void
  togglePin: (key: RecentKey) => void
  hide: (key: RecentKey) => void
  reconcile: (bindings: Record<string, string>, sessionAliases?: Record<string, string>) => void
}

function bounded(keys: unknown, limit = MAX_ENTRIES): RecentKey[] {
  return Array.isArray(keys) ? [...new Set(keys.filter((key): key is RecentKey =>
    typeof key === 'string' && key.length <= 264 && /^(session|terminal):.+/.test(key)))].slice(0, limit) : []
}

export function boundRecentKey(key: RecentKey, bindings: Record<string, string>, sessionAliases?: Record<string, string>): RecentKey {
  const terminal = key.startsWith('terminal:')
  const id = key.slice(terminal ? 'terminal:'.length : 'session:'.length)
  if (terminal && !Object.hasOwn(bindings, id)) return key
  const session = terminal ? bindings[id] : id
  return sessionRecentKey(sessionAliases && Object.hasOwn(sessionAliases, session) ? sessionAliases[session] : session)
}

export const useRecentSessions = create<RecentPreferences>()(persist((set, get) => ({
  visited: [], pinned: [], hidden: [], bindings: {},
  visit: (requested, reveal) => {
    const { visited, hidden, bindings } = get()
    const key = boundRecentKey(requested, bindings)
    const isHidden = hidden.includes(key)
    if ((isHidden && !reveal) || (visited[0] === key && !isHidden)) return
    set({ visited: bounded([key, ...visited]), hidden: isHidden ? hidden.filter(item => item !== key) : hidden })
  },
  togglePin: key => {
    const { pinned } = get()
    if (pinned.includes(key)) set({ pinned: pinned.filter(item => item !== key) })
    else if (pinned.length < RECENT_SESSION_COUNT) set({ pinned: [key, ...pinned] })
  },
  hide: key => {
    const { visited, pinned, hidden } = get()
    set({ visited: visited.filter(item => item !== key), pinned: pinned.filter(item => item !== key),
      hidden: bounded([key, ...hidden]) })
  },
  reconcile: (bindings, sessionAliases) => {
    const { visited, pinned, hidden, bindings: previous } = get()
    const next = (keys: RecentKey[]) => bounded(keys.map(key => boundRecentKey(key, bindings, sessionAliases)))
    const updatedVisited = next(visited)
    const updatedPinned = next(pinned)
    // An explicit visit to a restored record reveals a previously hidden conversation.
    const updatedHidden = next(hidden).filter(key => !updatedVisited.includes(key) && !updatedPinned.includes(key))
    const equal = (before: RecentKey[], after: RecentKey[]) => before.length === after.length && before.every((key, index) => key === after[index])
    const ids = Object.keys(bindings)
    const sameBindings = ids.length === Object.keys(previous).length && ids.every(id => bindings[id] === previous[id])
    if (!sameBindings || !equal(visited, updatedVisited) || !equal(pinned, updatedPinned) || !equal(hidden, updatedHidden)) {
      set({ visited: updatedVisited, pinned: updatedPinned, hidden: updatedHidden, bindings })
    }
  },
}), {
  name: 'janusx-recent-sessions',
  partialize: ({ visited, pinned, hidden }) => ({ visited, pinned, hidden }),
  merge: (persisted, current) => {
    const saved = persisted as Partial<RecentPreferences> | undefined
    return { ...current, visited: bounded(saved?.visited), pinned: bounded(saved?.pinned, RECENT_SESSION_COUNT), hidden: bounded(saved?.hidden) }
  },
}))
