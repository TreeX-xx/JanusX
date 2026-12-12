import type { AgentSessionDetail, AgentSessionSummary } from '../../../shared/ipc/session'
import type { Terminal } from '@/types'
import type { WorktreeInfo } from '../../../shared/ipc/worktree'
import { useWorkspaceStore } from '@/stores/workspace'
import { EMPTY_WORKTREE_LIST, useWorktreeStore } from '@/stores/worktree'
import { useAppStore } from '@/stores/app'
import { sessionRecentKey, terminalRecentKey, useRecentSessions } from '@/stores/recent-sessions'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { invalidateEditorFileCache } from '@/stores/editor'
import { getActiveScopePath, getScopePathForWorkspace, loadWorkspaceFileTree, switchActiveWorktree } from '@/features/workspace/actions'

// Note: terminals are level-3 items grouped under their worktree (hi-fi:
// design/session-mgmt-hifi.html `.terms` block follows each `.ws` row) — see
// .agents/notes/workbench/terminal-sidebar-states.md
/** Terminal cwd belongs to a worktree path across git/native spellings and case. */
function isCwdWithinWorktree(cwd: string, base: string): boolean {
  const norm = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '')
  const left = norm(cwd)
  const right = norm(base)
  if (!left || !right) return false
  if (left === right || left.startsWith(`${right}/`)) return true
  if (left.startsWith('janusx-workspace://') || right.startsWith('janusx-workspace://')) return false
  const lowerLeft = left.toLowerCase()
  const lowerRight = right.toLowerCase()
  return lowerLeft === lowerRight || lowerLeft.startsWith(`${lowerRight}/`)
}

interface WorktreeTerminalGroup {
  worktree: WorktreeInfo | null
  terminals: Terminal[]
}

/** Terminals follow their worktree; unmatched fall back to main, then to a bare group. */
export function groupTerminalsByWorktree(worktrees: WorktreeInfo[], terminals: Terminal[]): WorktreeTerminalGroup[] {
  const buckets = new Map<string, Terminal[]>()
  const unmatched: Terminal[] = []
  for (const terminal of terminals) {
    const owner = terminal.cwd
      ? worktrees.find((worktree) => isCwdWithinWorktree(terminal.cwd, worktree.path))
      : undefined
    if (owner) {
      const list = buckets.get(owner.id) ?? []
      list.push(terminal)
      buckets.set(owner.id, list)
    } else {
      unmatched.push(terminal)
    }
  }
  const groups = worktrees.map((worktree) => ({ worktree, terminals: buckets.get(worktree.id) ?? [] }))
  if (unmatched.length === 0) return groups
  const fallback = groups.find((group) => group.worktree?.isMain) ?? groups[0]
  if (fallback) {
    fallback.terminals.push(...unmatched)
    return groups
  }
  return [{ worktree: null, terminals: unmatched }]
}

export function selectWorkspaceTerminal(terminal: Terminal) {
  const state = useWorkspaceStore.getState()
  const workspace = state.workspaces.find((item) => item.id === terminal.workspaceId)
  if (!workspace) return
  useRecentSessions.getState().visit(terminalRecentKey(terminal.id), true)
  const switchingWorkspace = state.activeWorkspaceId !== workspace.id
  if (switchingWorkspace) state.setActiveWorkspace(workspace.id)
  useWorkspaceStore.getState().setActiveTerminal(terminal.id)
  useWorkbenchNavigation.getState().navigate('workspace', terminal.id)
  useAppStore.getState().setLoadState('terminal-active')
  // Resolve scope exactly as the rendered groups do; cwd may be a subdirectory.
  const worktrees = useWorktreeStore.getState().worktreesByWorkspace[workspace.id] ?? EMPTY_WORKTREE_LIST
  const group = groupTerminalsByWorktree(worktrees, [terminal]).find((item) => item.terminals.length > 0)
  const scopePath = group?.worktree?.path ?? getScopePathForWorkspace(workspace.id, workspace.path)
  if (switchingWorkspace) {
    useWorktreeStore.getState().setActivePath(workspace.id, scopePath)
    invalidateEditorFileCache(scopePath)
    void loadWorkspaceFileTree(scopePath, () => getActiveScopePath() === scopePath, { visualTransition: true }).catch(() => {})
  } else {
    void switchActiveWorktree(workspace.id, scopePath)
  }
}

export function openWorkspaceSession(session: AgentSessionSummary, terminal?: Terminal, initialRead?: Promise<AgentSessionDetail | null>) {
  if (!session.archived) useRecentSessions.getState().visit(sessionRecentKey(session.id), true)
  if (terminal) selectWorkspaceTerminal(terminal)
  else useWorkbenchNavigation.getState().openSessionReader({ session, lastTurnOnly: false, initialRead })
}
