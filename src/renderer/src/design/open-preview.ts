import { DESIGN_VIEW } from '../../../shared/design/plugin'
import { isProjectPage, localPageUrl, readManagedPage } from '../../../shared/design/targets'
import { isExternalWorkspaceRuntime } from '../../../shared/workspace-runtime'
import { extensionRegistry } from '@/extensions/registry'
import { openExtensionView } from '@/extensions/workbench'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { createExtensionPaneContent, findPaneContent } from '@/lib/workspace-pane'
import { focusWorkspaceFront } from '@/lib/global-tool-entry'
import { SUPERAGENT_PREVIEW_MIN_WIDTH, superAgentPreviewSplitElementId } from '@/lib/superagent-preview-split'
import { revealSuperAgent } from '@/lib/superagent-navigation'
import { designSessionKey, setDesignSession, useDesignSessions, useSuperAgentDesignTarget, superAgentDesignSessionKey, type SuperAgentDesignTarget } from './session-state'

export function openBesideSuperAgent(viewId: Parameters<typeof openExtensionView>[0], workspaceId: string): boolean {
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

export function openSuperAgentDesign(target: SuperAgentDesignTarget, source: string): boolean {
  if (useWorkspaceStore.getState().activeWorkspaceId !== target.workspaceId || !extensionRegistry.getView(DESIGN_VIEW)) return false
  if (source && isProjectPage(source)) {
    try { if (!readManagedPage(source)) source = localPageUrl(source).href } catch { return false }
  }
  useSuperAgentDesignTarget.setState({ target })
  setDesignSession(superAgentDesignSessionKey(target), { page: 'preview', source })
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
  useSuperAgentDesignTarget.setState({ target: undefined })
  setDesignSession(key, selected ? { page: 'preview', source: selected } : { page: 'home' })
  return openExtensionView(DESIGN_VIEW)
}
