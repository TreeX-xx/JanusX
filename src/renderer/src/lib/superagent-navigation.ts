import { isSuperAgentEnabled } from '@/lib/superagent-plugin'
import { useAppStore } from '@/stores/app'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useIslandStore } from '@/stores/island'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { focusWorkspaceFront } from './global-tool-entry'
import { createExtensionPaneContent, findPaneContent } from './workspace-pane'
import { openExtensionView } from '@/extensions/workbench'
import { SUPERAGENT_PREVIEW_MIN_WIDTH, superAgentPreviewSplitElementId } from './superagent-preview-split'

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

export function openBesideSuperAgent(viewId: Parameters<typeof openExtensionView>[0], workspaceId: string | null): boolean {
  const content = createExtensionPaneContent(viewId, workspaceId)
  if (!content) return false
  const tools = useGlobalToolsStore.getState()
  const agent = findPaneContent(tools.paneTree, 'superagent')
  if (!agent.paneId) return openExtensionView(viewId)
  const paired = tools.superAgentPreviewSplitId ? document.getElementById(superAgentPreviewSplitElementId(tools.superAgentPreviewSplitId)) : null
  const anchor = document.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(agent.paneId)}"]`)
  const width = paired?.clientWidth || anchor?.clientWidth || document.getElementById('global-tools-region')?.clientWidth || 0
  const compact = paired?.dataset.companionCompact === 'true' || width < SUPERAGENT_PREVIEW_MIN_WIDTH
  focusWorkspaceFront()
  return tools.openSuperAgentPreview(content, compact)
}

export function revealSuperAgentWorkers() {
  if (!isSuperAgentEnabled()) return
  focusWorkspaceFront()
  if (!revealSuperAgent()) openSuperAgent()
  useSuperAgentUIStore.setState({ historyOpen: false, workersOpen: true, compactWorkersOpen: true })
}

/** Browse the actual checkout through the existing Git/Diff tool; no Worker input is changed. */
export async function openSuperAgentChanges(workspaceId: string, path: string) {
  const [{ useWorkspaceStore }, { activateWorkspaceScope }, { useRightToolStore }] = await Promise.all([
    import('@/stores/workspace'), import('@/features/workspace/actions'), import('@/stores/right-tools'),
  ])
  if (!isSuperAgentEnabled(workspaceId)) return
  await activateWorkspaceScope(workspaceId, path)
  if (useWorkspaceStore.getState().activeWorkspaceId === workspaceId) useRightToolStore.getState().openTool('git')
}
