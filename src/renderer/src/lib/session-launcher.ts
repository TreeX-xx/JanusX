// weave:workbench-new-session
import { useWorkbenchNavigation, type LauncherTarget } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'
import { focusWorkspaceFront } from './global-tool-entry'

export function openSessionLauncher(target?: LauncherTarget) {
  const { activeWorkspaceId: workspaceId, terminals } = useWorkspaceStore.getState()
  const nav = useWorkbenchNavigation.getState()
  const besideAgent = !target && nav.page === 'workspace' && !nav.settings && !nav.runConfig && !nav.sessionReader
    && (nav.superAgent || !!nav.superAgentSide)
  const compact = !besideAgent && terminals.some(terminal => terminal.workspaceId === workspaceId)
  focusWorkspaceFront()
  useWorkbenchNavigation.setState({
    superAgent: besideAgent && nav.superAgent,
    sessionEntry: { page: 'compose', workspaceId, target, compact, besideAgent },
  })
}
