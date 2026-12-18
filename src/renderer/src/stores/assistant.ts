import { create } from 'zustand'

// one assistant entry preserves independent domains — see weave:knowledge-assistant
export type AssistantSection = 'engineering' | 'personal' | 'review'
export const useAssistantStore = create<{
  automationView: 'processing' | 'attention' | 'settings' | null
  requestAutomationView: (view: 'processing' | 'attention' | 'settings' | null) => void
  section: AssistantSection
  workbenchDomain: 'engineering' | 'personal'
  setSection: (section: AssistantSection) => void
  setWorkbenchDomain: (workbenchDomain: 'engineering' | 'personal') => void
}>(set => ({
  automationView: null,
  requestAutomationView: automationView => set(automationView ? { automationView, workbenchDomain: 'engineering' } : { automationView }),
  section: 'engineering', workbenchDomain: 'engineering',
  setSection: section => set({ section }),
  setWorkbenchDomain: workbenchDomain => set({ workbenchDomain }),
}))
