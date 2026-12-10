import { create } from 'zustand'
import type { AutomationDraft, AutomationsAPI } from '../../../src/shared/automations'
import { call, usePanel } from '../../shared/workbench-panel/client'

const listeners = new Set<() => void>()
export const automationApi: Pick<AutomationsAPI, 'listCards' | 'list' | 'saveCard' | 'removeCard' | 'save' | 'preview' | 'run' | 'history' | 'cancel' | 'remove' | 'onChanged'> = {
  listCards: () => call('listCards'), list: () => call('list'),
  saveCard: (...args) => call('saveCard', ...args), removeCard: (...args) => call('removeCard', ...args),
  save: (...args) => call('save', ...args), preview: (...args) => call('preview', ...args),
  run: (...args) => call('run', ...args), history: (...args) => call('history', ...args),
  cancel: (...args) => call('cancel', ...args), remove: (...args) => call('remove', ...args),
  onChanged(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
}
export const useAutomationsStore = create<{
  draft: AutomationDraft | null; draftSequence: number; focusedRun: { definitionId: string; id: string } | null
  setDraft(value: AutomationDraft | null): void
}>(set => ({ draft: null, draftSequence: -1, focusedRun: null, setDraft: draft => {
  set({ draft })
  void call('keepDraft', draft).catch(() => {})
} }))
export function receiveAutomationRemoval(id: string) {
  if (useAutomationsStore.getState().draft?.id === id) useAutomationsStore.getState().setDraft(null)
}
usePanel.subscribe((state, previous) => {
  const next = state.automation
  if (!next) return
  if (next.sequence !== previous.automation?.sequence) useAutomationsStore.setState({ draft: next.draft, draftSequence: next.sequence })
  if (next.focus?.id !== previous.automation?.focus?.id) useAutomationsStore.setState({ focusedRun: next.focus })
})
export function notify(event: string, value: unknown) {
  if (event === 'removed' && typeof value === 'string') receiveAutomationRemoval(value)
  if (event === 'changed') for (const listener of listeners) listener()
}
