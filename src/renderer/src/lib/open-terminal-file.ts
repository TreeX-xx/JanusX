import type { EditorOpenRequest } from '../../../shared/editor'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { resolveTerminalEditorScope } from './terminal-editor-scope'
import { resolveTerminalPath } from './terminal-output-links'
import { warmupEditorRuntime } from './editor-warmup'
import { openFileForReading } from './file-utils'

/** Resolve against this terminal, even if the user just switched worktrees. */
export function openTerminalFile(terminal: { cwd: string; workspaceId: string }, path: string, location?: EditorOpenRequest['location']) {
  const { cwd, workspaceId } = terminal
  const workspace = useWorkspaceStore.getState().workspaces.find(item => item.id === workspaceId)
  const { activePaths, worktreesByWorkspace } = useWorktreeStore.getState()
  const scope = resolveTerminalEditorScope(cwd, [
    workspace?.path,
    activePaths[workspaceId],
    ...(worktreesByWorkspace[workspaceId] ?? []).map(item => item.path),
  ])
  const filePath = resolveTerminalPath(path, cwd, scope)
  if (!filePath) return
  void warmupEditorRuntime(filePath)
  void openFileForReading(filePath, scope, location).catch(error => console.warn('Could not open terminal file', error))
}
