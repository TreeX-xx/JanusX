import type { DesignScope } from '../../../src/shared/ipc/design'
import { designApi, invalidateLibrary, usePanel } from './client'

export const useLibraryRevision = () => usePanel(s => s.context?.libraryRevision ?? 0)
export function readDesignLibraries(scope: DesignScope) {
  return Promise.all([scope.worktree ? designApi.list(scope) : [], designApi.independentList()])
}
export const invalidateDesignLibrary = (scope?: DesignScope) => invalidateLibrary(Boolean(scope))
