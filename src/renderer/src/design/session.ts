import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { designSessionKey } from './session-state'
import { isExternalWorkspaceRuntime } from '../../../shared/workspace-runtime'
export * from './session-state'

export function useDesignScope() {
  const workspace = useWorkspaceStore(s => s.workspaces.find(w => w.id === s.activeWorkspaceId))
  const terminal = useWorkspaceStore(s => s.terminals.find(item => item.id === s.activeTerminalId))
  const activePath = useWorktreeStore(s => workspace && s.activePaths[workspace.id])
  const workspaceId = terminal?.workspaceId ?? workspace?.id ?? ''
  const worktree = terminal?.cwd ?? activePath ?? workspace?.path ?? ''
  const scope = { workspaceId, worktree }
  const key = designSessionKey(scope, terminal?.id ?? null)
  const available = Boolean(workspaceId && worktree && !isExternalWorkspaceRuntime(workspace?.runtime))
  return { scope, key, available, terminal }
}
