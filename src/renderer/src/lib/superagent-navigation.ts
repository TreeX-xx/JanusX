import { isSuperAgentEnabled } from '@/lib/superagent-plugin'
import { useAppStore } from '@/stores/app'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useIslandStore } from '@/stores/island'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { focusWorkspaceFront } from './global-tool-entry'
import { findPaneContent } from './workspace-pane'

/** Both launchers reveal one global pane and reuse the existing Janus controller. */
export function openSuperAgent() {
  if (!isSuperAgentEnabled()) return
  useSuperAgentUIStore.getState().start()
  useAppStore.getState().setActiveWorkbench(null)
  const tools = useGlobalToolsStore.getState()
  if (!tools.paneTree) tools.setProjectRatio(.34)
  tools.openContent({ type: 'superagent', id: 'superagent' })
  useIslandStore.getState().dispatch({ type: 'outside-dismiss' })
}

export function revealSuperAgent(): boolean {
  if (!isSuperAgentEnabled()) return false
  const tools = useGlobalToolsStore.getState()
  const { paneId } = findPaneContent(tools.paneTree, 'superagent')
  if (!paneId) return false

  useAppStore.getState().setActiveWorkbench(null)
  tools.setCollapsed(false)
  tools.setPaneTab(paneId, 'superagent')
  useIslandStore.getState().dispatch({ type: 'outside-dismiss' })
  return true
}

export function revealSuperAgentWorkers() {
  if (!isSuperAgentEnabled()) return
  focusWorkspaceFront()
  if (!revealSuperAgent()) openSuperAgent()
  useSuperAgentUIStore.setState({ historyOpen: false, workersOpen: true, compactWorkersOpen: true })
}

/** Browse the actual checkout through the existing Git/Diff tool; no Worker input is changed. */
export async function openSuperAgentChanges(workspaceId: string, path: string) {
  const [{ useWorkspaceStore }, { switchActiveWorktree }, { useRightToolStore }] = await Promise.all([
    import('@/stores/workspace'), import('@/features/workspace/actions'), import('@/stores/right-tools'),
  ])
  if (useWorkspaceStore.getState().activeWorkspaceId !== workspaceId) return
  await switchActiveWorktree(workspaceId, path)
  if (useWorkspaceStore.getState().activeWorkspaceId === workspaceId) useRightToolStore.getState().openTool('git')
}
