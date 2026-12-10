import { hasOpenSuperAgent } from '@/lib/superagent-plugin'
import { focusWorkspaceFront } from '@/lib/global-tool-entry'
import { AUTOMATIONS_VIEW } from '../../../shared/optional-tools'
import { createExtensionPaneContent, findPaneContent, hasSelectedExtension } from '@/lib/workspace-pane'
import { extensionRegistry } from '@/extensions/registry'
import { create } from 'zustand'
import type { AutomationDraft, AutomationRun } from '../../../shared/automations'
import { useGlobalToolsStore } from './global-tools'
import { useWorkspaceStore } from './workspace'
import { useIslandStore } from './island'

export const useAutomationsStore = create<{
  draft: AutomationDraft | null; notices: AutomationRun[]; draftSequence: number; removedIds: string[];
  focusedRun: Pick<AutomationRun, 'definitionId' | 'id'> | null;
  setDraft(draft: AutomationDraft | null): void;
}>((set) => ({ draft: null, notices: [], draftSequence: 0, removedIds: [], focusedRun: null, setDraft: draft => set({ draft }) }))

function showAutomations(): void {
  if (!extensionRegistry.getView(AUTOMATIONS_VIEW)) return
  focusWorkspaceFront()
  useWorkspaceStore.getState().openExtensionView(AUTOMATIONS_VIEW)
}

export function showAutomationWithSuperAgent(): boolean {
  if (!hasOpenSuperAgent()) return false
  const content = createExtensionPaneContent(AUTOMATIONS_VIEW, null)
  const tools = useGlobalToolsStore.getState()
  const agent = findPaneContent(tools.paneTree, 'superagent')
  if (!content || !agent.paneId) return false
  showAutomations()
  const current = useGlobalToolsStore.getState()
  const panel = findPaneContent(current.paneTree, content.id)
  if (panel.paneId === agent.paneId) current.dropContent(content.id, agent.paneId, 'right')
  useGlobalToolsStore.getState().setPaneTab(agent.paneId, 'superagent')
  useIslandStore.setState({ automationLocked: true, companionToolId: 'automations' })
  return true
}

export function receiveAutomationRemoval(id: string): void {
  useAutomationsStore.setState(state => ({
    draft: state.draft?.id === id ? null : state.draft,
    focusedRun: state.focusedRun?.definitionId === id ? null : state.focusedRun,
    notices: state.notices.filter(run => run.definitionId !== id),
    removedIds: state.removedIds.includes(id) ? state.removedIds : [...state.removedIds, id],
  }))
}

export function receiveAutomationDraft(draft: AutomationDraft): void {
  if (draft.id && useAutomationsStore.getState().removedIds.includes(draft.id)) return
  useAutomationsStore.setState(state => ({ draft, draftSequence: state.draftSequence + 1, focusedRun: null }))
  activateAutomationCompanion()
}

export function openAutomationRun(run: Pick<AutomationRun, 'definitionId' | 'id'>): void {
  if (useAutomationsStore.getState().removedIds.includes(run.definitionId)) return
  showAutomations()
  useAutomationsStore.setState({ focusedRun: { definitionId: run.definitionId, id: run.id } })
}
export function activateAutomationCompanion(): void {
  if (!extensionRegistry.getView(AUTOMATIONS_VIEW)) return
  const island = useIslandStore.getState()
  // Note: .agents/notes/workbench/ideas/automation-platform.md
  if (island.stage !== 'expanded' && showAutomationWithSuperAgent()) return
  showAutomations()
  if (island.companionToolId !== 'automations' || island.stage !== 'expanded') island.openChat('', 'automations')
}
export function subscribeAutomations(): () => void {
  const api = window.electron.automations
  if (!api) return () => {}
  const subscriptions = [
    useGlobalToolsStore.subscribe((state, previous) => {
      const island = useIslandStore.getState()
      if (!island.automationLocked || (state.paneTree === previous.paneTree && state.collapsed === previous.collapsed)) return
      if (state.collapsed || !hasSelectedExtension(state.paneTree, AUTOMATIONS_VIEW)) island.disconnectAutomation()
    }),
    api.onDraft(receiveAutomationDraft),
    api.onRemoved(receiveAutomationRemoval),
    api.onCompleted(run => useAutomationsStore.setState(state => state.removedIds.includes(run.definitionId) ? state : ({ notices: [...state.notices.filter(item => item.id !== run.id).slice(-49), run] }))),
    api.onFocus(openAutomationRun),
  ]
  return () => subscriptions.forEach(unsubscribe => unsubscribe())
}
