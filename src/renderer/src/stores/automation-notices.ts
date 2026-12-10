import { create } from 'zustand'
import type { AutomationDraft, AutomationRun } from '../../../shared/automations'

export const useAutomationsStore = create<{
  draft: AutomationDraft | null; notices: AutomationRun[]; draftSequence: number; removedIds: string[];
  focusedRun: Pick<AutomationRun, 'definitionId' | 'id'> | null;
  setDraft(draft: AutomationDraft | null): void;
}>((set) => ({ draft: null, notices: [], draftSequence: 0, removedIds: [], focusedRun: null, setDraft: draft => set({ draft }) }))
