import { create } from 'zustand'

// Actual space available to the shared tools region, independent of its saved collapsed preference.
export const useAuxiliaryPanelsStore = create<{ toolsCompact: boolean }>(() => ({ toolsCompact: false }))
