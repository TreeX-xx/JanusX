// Note: .agents/notes/workbench/requirements/session-launcher-placement.md
import { parkWorkspaceBlueprint } from '@/extensions/workspace-blueprint'
import { useWorkbenchNavigation, type LauncherTarget } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'
import { focusWorkspaceFront } from './global-tool-entry'

export function openSessionLauncher(target?: LauncherTarget) {
  const { activeWorkspaceId: workspaceId, terminals } = useWorkspaceStore.getState()
  parkWorkspaceBlueprint()
  focusWorkspaceFront()
  useWorkbenchNavigation.setState({
    sessionEntry: { page: 'compose', workspaceId, target, compact: terminals.some(terminal => terminal.workspaceId === workspaceId) },
  })
}
