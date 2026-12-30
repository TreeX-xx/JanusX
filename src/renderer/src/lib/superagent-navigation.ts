import { hasOpenSuperAgent, isSuperAgentEnabled } from '@/lib/superagent-plugin'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useIslandStore } from '@/stores/island'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { focusWorkspaceFront } from './global-tool-entry'
import { isCompactSuperAgentPreview } from './superagent-preview-split'
import { createExtensionPaneContent, type PaneDropEdge } from './workspace-pane'
import { useWorkspaceStore } from '@/stores/workspace'

export const SUPERAGENT_DRAG_TYPE = 'application/x-janus-superagent'

// weave:workbench-session-tools — share the active project's existing panes, never clone a session.
export function splitSuperAgent(side: PaneDropEdge, focusAgent = true) {
  const { activeTerminalId, paneTree } = useWorkspaceStore.getState()
  if (!activeTerminalId || !paneTree || !isSuperAgentEnabled()) return
  showSuperAgent(side, focusAgent)
}

// weave:agent-superagent-entry — every launch path reveals the same resident workspace.
export function openSuperAgent() {
  showSuperAgent(null)
}

export function hideSuperAgent() {
  useWorkbenchNavigation.setState({ superAgent: false, superAgentSide: null })
  useGlobalToolsStore.getState().setFocused(false)
}

function showSuperAgent(side: PaneDropEdge | null, focusAgent = true) {
  if (!isSuperAgentEnabled()) return
  if (focusAgent || !useSuperAgentUIStore.getState().started) useSuperAgentUIStore.getState().start()
  focusWorkspaceFront()
  useWorkbenchNavigation.setState({ superAgent: focusAgent, superAgentSide: side })
  const tools = useGlobalToolsStore.getState()
  if (isCompactSuperAgentPreview()) tools.setCollapsed(true)
  tools.setFocused(false)
  useIslandStore.getState().dispatch({ type: 'outside-dismiss' })
}

export function revealSuperAgent(): boolean {
  if (!isSuperAgentEnabled() || !useSuperAgentUIStore.getState().started) return false
  showSuperAgent(useWorkbenchNavigation.getState().superAgentSide)
  return true
}

export function openBesideSuperAgent(viewId: Parameters<typeof createExtensionPaneContent>[0], workspaceId: string | null): boolean {
  if (!hasOpenSuperAgent()) return false
  const content = createExtensionPaneContent(viewId, workspaceId)
  if (!content) return false
  focusWorkspaceFront()
  const tools = useGlobalToolsStore.getState()
  tools.openContent(content)
  // The composer retains keyboard focus in a wide layout.
  tools.setFocused(false)
  return true
}

export function revealSuperAgentWork() {
  if (!isSuperAgentEnabled()) return
  showSuperAgent(useWorkbenchNavigation.getState().superAgentSide)
  useSuperAgentUIStore.setState({ historyOpen: false })
}

/** Browse the actual checkout through the existing Git/Diff tool; no Worker input is changed. */
export async function openSuperAgentChanges(workspaceId: string, path: string) {
  const [{ activateWorkspaceScope }, { useRightToolStore }] = await Promise.all([
    import('@/features/workspace/actions'), import('@/stores/right-tools'),
  ])
  if (!hasOpenSuperAgent() || !isSuperAgentEnabled(workspaceId)) return
  await activateWorkspaceScope(workspaceId, path)
  if (hasOpenSuperAgent() && useWorkspaceStore.getState().activeWorkspaceId === workspaceId) useRightToolStore.getState().openTool('git')
}
