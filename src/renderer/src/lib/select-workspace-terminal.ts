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
  const fallback = worktrees.find(tree => tree.isMain) ?? worktrees[0]
  if (!fallback) return terminals.length ? [{ worktree: null, terminals }] : []
  const buckets = new Map<string, Terminal[]>()
  for (const terminal of terminals) {
    // Assign the fallback in place so unmatched sessions keep their opening order.
    const owner = (terminal.cwd && worktrees.find(tree => isCwdWithinWorktree(terminal.cwd, tree.path))) || fallback
    const list = buckets.get(owner.id) ?? []
    list.push(terminal)
    buckets.set(owner.id, list)
  }
  return worktrees.map(worktree => ({ worktree, terminals: buckets.get(worktree.id) ?? [] }))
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
