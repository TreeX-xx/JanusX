// weave:agent-superagent-handoff
import { createContext, useContext, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject, type SetStateAction } from 'react'

function draft<T>(value: T) {
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(update: SetStateAction<T>) {
      const next = typeof update === 'function' ? (update as (old: T) => T)(value) : update
      if (Object.is(next, value)) return
      value = next
      for (const notify of listeners) notify()
    },
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
  }
}

const Drafts = createContext<Map<string, unknown> | null>(null)

/** In memory for the lifetime of this workspace. Hidden transcript and canvas
 * instances of the same question must always see the same draft and receipt. */
export function WorkflowDrafts({ children }: { children: ReactNode }) {
  const data = useRef(new Map<string, unknown>())
  return <Drafts.Provider value={data.current}>{children}</Drafts.Provider>
}

export function useWorkflowDraft<T>(key: string | undefined, initial: T) {
  const local = useRef(new Map<string, unknown>())
  const shared = useContext(Drafts)
  const data = key === undefined ? local.current : shared ?? local.current
  const id = key ?? ''
  if (!data.has(id)) data.set(id, draft(initial))
  const entry = data.get(id) as ReturnType<typeof draft<T>>
  const value = useSyncExternalStore(entry.subscribe, entry.get)
  return [value, entry.set] as const
}

export function useWorkflowScroll(key: string, ref: RefObject<HTMLElement>) {
  const data = useContext(Drafts)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !data) return
    const position = data.get(key)
    if (typeof position === 'number') element.scrollTop = position
    return () => { if (element.clientHeight) data.set(key, element.scrollTop) }
  }, [key, data, ref])
}
