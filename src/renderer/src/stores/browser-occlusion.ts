import { create } from 'zustand'

// Window-local: overlapping dialogs each own a lease until their exit completes.
export type BrowserOcclusionScope = 'all' | 'workspace'
export const useBrowserOcclusionStore = create(() => ({ count: 0, workspaceCount: 0 }))

export function acquireBrowserOcclusion(scope: BrowserOcclusionScope = 'all'): () => void {
  const key = scope === 'all' ? 'count' : 'workspaceCount'
  useBrowserOcclusionStore.setState(state => ({ [key]: state[key] + 1 }))
  let released = false
  return () => {
    if (released) return
    released = true
    useBrowserOcclusionStore.setState(state => ({ [key]: state[key] - 1 }))
  }
}
