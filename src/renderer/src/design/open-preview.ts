import { DESIGN_VIEW } from '../../../shared/design/plugin'
import { isProjectPage, localPageUrl } from '../../../shared/design/targets'
import { isExternalWorkspaceRuntime } from '../../../shared/workspace-runtime'
import { extensionRegistry } from '@/extensions/registry'
import { openExtensionView } from '@/extensions/workbench'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { createExtensionPaneContent, findPaneContent, getLeafPanes } from '@/lib/workspace-pane'
import { revealSuperAgent } from '@/lib/superagent-navigation'
import { designSessionKey, setDesignSession, useDesignSessions, useWorkerDesignTarget, workerDesignSessionKey, type WorkerDesignTarget } from './session-state'

export function openBesideSuperAgent(viewId: Parameters<typeof openExtensionView>[0], workspaceId: string): boolean {
  const content = createExtensionPaneContent(viewId, workspaceId)
  if (!content) return false
  const tools = useGlobalToolsStore.getState()
  const agent = findPaneContent(tools.paneTree, 'superagent')
  if (agent.paneId && viewId === 'extension:official.figma/design') useGlobalToolsStore.setState({ figmaCompanion: true })
  if (!agent.paneId || (document.getElementById('global-tools-region')?.clientWidth ?? 0) < 760) return openExtensionView(viewId)
  tools.openContent(content, true)
  const latest = useGlobalToolsStore.getState()
  const current = findPaneContent(latest.paneTree, content.id)
  if (current.paneId === agent.paneId) {
    const companion = getLeafPanes(latest.paneTree).find(pane => pane.id !== agent.paneId
      && pane.tabs.some(tab => tab.type === 'extension' && (tab.viewId === DESIGN_VIEW || tab.viewId === 'extension:official.figma/design')))
    if (companion) latest.movePaneTabToIndex(content.id, companion.id, companion.tabs.length)
    else latest.dropContent(content.id, agent.paneId, 'right')
  }
  else if (current.paneId) latest.setPaneTab(current.paneId, content.id)
  latest.setFocusedPane(agent.paneId)
  return true
}

export function openWorkerDesign(target: WorkerDesignTarget, source: string): boolean {
  if (useWorkspaceStore.getState().activeWorkspaceId !== target.workspaceId || !extensionRegistry.getView(DESIGN_VIEW)) return false
  if (source && isProjectPage(source)) {
    try { source = localPageUrl(source).href } catch { return false }
  }
  useWorkerDesignTarget.setState({ target })
  setDesignSession(workerDesignSessionKey(target), { page: 'preview', source })
  return openBesideSuperAgent(DESIGN_VIEW, target.workspaceId)
}

export function returnToSuperAgent() {
  if (revealSuperAgent()) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-superagent-workspace] .janus-chat-input')?.focus({ preventScroll: true }))
}

export function openTerminalDesign(terminalId: string, source?: string): boolean {
  const workspace = useWorkspaceStore.getState()
  const terminal = findTerminalInState(workspace, terminalId)
  const project = workspace.workspaces.find(item => item.id === terminal?.workspaceId)
  if (!terminal || !project || isExternalWorkspaceRuntime(project.runtime) || !extensionRegistry.getView(DESIGN_VIEW)) return false
  if (source && isProjectPage(source)) {
    try { source = localPageUrl(source).href } catch { return false }
  }
  const key = designSessionKey({ workspaceId: project.id, worktree: terminal.cwd }, terminal.id)
  const selected = source ?? useDesignSessions.getState().sessions[key]?.source
  useWorkerDesignTarget.setState({ target: undefined })
  setDesignSession(key, selected ? { page: 'preview', source: selected } : { page: 'home' })
  return openExtensionView(DESIGN_VIEW)
}
