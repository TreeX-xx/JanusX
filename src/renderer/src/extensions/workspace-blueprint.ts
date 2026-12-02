// Note: .agents/notes/blueprint/navigation/module.md — project-row navigation keeps the terminal and Blueprint separate.
import { create } from 'zustand'
import { useAppStore } from '@/stores/app'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { openExtensionView } from './workbench'

export const WORKSPACE_BLUEPRINT = 'extension:official.blueprint/blueprint'
export const useParkedBlueprint = create<{ project: string | null; path: string | null }>(() => ({ project: null, path: null }))

export function parkWorkspaceBlueprint() {
  if (useAppStore.getState().activeWorkbench !== WORKSPACE_BLUEPRINT) return
  const { activeWorkspaceId: project, workspaces } = useWorkspaceStore.getState()
  const path = project ? useWorktreeStore.getState().activePaths[project] ?? workspaces.find(item => item.id === project)?.path : null
  useParkedBlueprint.setState({ project, path: path ?? null })
  useAppStore.getState().closePluginWorkbench()
}

export function openWorkspaceBlueprint(project: string) {
  const workspace = useWorkspaceStore.getState()
  if (workspace.activeWorkspaceId !== project) workspace.setActiveWorkspace(project)
  const parked = useParkedBlueprint.getState()
  const trees = useWorktreeStore.getState()
  if (parked.project === project && parked.path && trees.worktreesByWorkspace[project]?.some(tree => tree.path === parked.path)) {
    trees.setActivePath(project, parked.path)
  }
  openExtensionView(WORKSPACE_BLUEPRINT)
  useParkedBlueprint.setState({ project: null, path: null })
}
