import { create } from 'zustand'
import type { DesignEntry, DesignScope } from '../../../shared/ipc/design'

const latest = new Map<string, { entries: Promise<DesignEntry[]>; expires: number }>()
export const useLibraryRevision = create<number>(() => 0)
const scopeKey = ({ workspaceId, worktree }: DesignScope) => JSON.stringify([workspaceId, worktree])

function read(key: string, list: () => Promise<DesignEntry[]>) {
  const cached = latest.get(key)
  if (cached && cached.expires > Date.now()) return cached.entries
  const entries = list().catch(error => {
    if (latest.get(key)?.entries === entries) latest.delete(key)
    throw error
  })
  latest.delete(key)
  latest.set(key, { entries, expires: Date.now() + 30_000 })
  if (latest.size > 8) latest.delete(latest.keys().next().value!)
  return entries
}

export function readDesignLibraries(scope: DesignScope) {
  const api = window.electron.design!
  return Promise.all([
    scope.worktree ? read(scopeKey(scope), () => api.list(scope)) : Promise.resolve([]),
    read('independent', () => api.independentList()),
  ])
}

export function invalidateDesignLibrary(scope?: DesignScope) {
  latest.delete(scope ? scopeKey(scope) : 'independent')
  useLibraryRevision.setState(n => n + 1)
}
