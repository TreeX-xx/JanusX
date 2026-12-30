import { useCallback, useState } from 'react'
import type { GitHistoryScope } from '../../../../shared/ipc/git'

export interface GitViewState {
  tab: 'changes' | 'turn' | 'history'
  fileMode: 'tree' | 'list'
  fileSearch: string
  collapsed: Record<string, boolean>
  subject: string
  description: string
  descriptionOpen: boolean
  historyScope: GitHistoryScope
  historySearch: string
  selectedCommit: string | null
  selectedFile: string | null
  changesScroll: number
  historyScroll: number
}
const scopes = new Map<string, GitViewState>()
export const getGitViewState = (scope: string) => scopes.get(scope)
// Views follow the session. Commit drafts belong to the worktree's shared index.
const drafts = new Map<string, Pick<GitViewState, 'subject' | 'description' | 'descriptionOpen'>>()
export function useGitViewState(scope: string, repository: string) {
  const [state, setState] = useState<GitViewState>(() => {
    const initial: GitViewState = {
      tab: 'changes', fileMode: 'list', fileSearch: '', collapsed: {}, subject: '', description: '', descriptionOpen: false,
      historyScope: 'all', historySearch: '', selectedCommit: null, selectedFile: null, changesScroll: 0, historyScroll: 0,
      ...scopes.get(scope), ...drafts.get(repository),
    }
    scopes.set(scope, initial)
    return initial
  })
  const update = useCallback((patch: Partial<GitViewState>) => {
    const next = { ...scopes.get(scope)!, ...patch }
    if ('subject' in patch || 'description' in patch || 'descriptionOpen' in patch) {
      const { subject, description, descriptionOpen } = next
      drafts.set(repository, { subject, description, descriptionOpen })
    }
    scopes.set(scope, next)
    setState(next)
  }, [scope, repository])
  // Scroll positions need no React render; drafts and view state live only in this app session.
  const saveScroll = (key: 'changesScroll' | 'historyScroll', value: number) => {
    scopes.set(scope, { ...(scopes.get(scope) ?? state), [key]: value })
  }
  return { state, update, saveScroll }
}
