import { create } from 'zustand'
let chatSequence = 0
import {
  INITIAL_ISLAND_CONTROLLER_STATE,
  reduceIslandController,
  type IslandControllerAction,
  type IslandControllerState,
} from '../components/janus/islandController'

interface IslandStore {
  openSequence: number
  automationLocked: boolean
  companionToolId: 'automations' | 'memo' | 'roundtable-minutes' | null
  releaseCompanion: () => void
  disconnectAutomation: () => void
  chatRequest: { prefill: string; sequence: number } | null
  openChat: (prefill?: string, companionToolId?: 'automations') => void
  consumeChat: (sequence: number) => void
  pluginViewRequest: { viewId: `extension:${string}/${string}`; sequence: number } | null
  activePluginViewId: `extension:${string}/${string}` | null
  openPluginView: (viewId: `extension:${string}/${string}`) => void
  stage: IslandControllerState['stage']
  knowledge: IslandControllerState['knowledge']
  dispatch: (action: IslandControllerAction) => void
}

/** The capsule/peek/expanded stage lives here instead of inside the Titlebar so
 *  surfaces outside it — the memo panel above all — can follow the island
 *  without prop drilling. The reducer stays the single source of transitions. */
export const useIslandStore = create<IslandStore>()((set) => ({
  ...INITIAL_ISLAND_CONTROLLER_STATE,
  openSequence: 0,
  automationLocked: false,
  companionToolId: null,
  releaseCompanion: () => set({ companionToolId: null }),
  disconnectAutomation: () => set(current => {
    if (!current.automationLocked) return current
    const next = current.stage === 'expanded'
      ? reduceIslandController(current, { type: 'dismiss' }) : {}
    return { ...next, automationLocked: false, companionToolId: null }
  }),
  chatRequest: null,
  openChat: (prefill = '', companionToolId) => {
    const connection = companionToolId ? { companionToolId, automationLocked: true } : {}
    set(current => ({
      openSequence: current.openSequence + 1,
      ...(current.stage === 'expanded' ? {} : reduceIslandController({ stage: current.stage, knowledge: current.knowledge }, { type: 'double-activate' })),
      chatRequest: { prefill, sequence: ++chatSequence },
      ...connection,
    }))
  },
  consumeChat: sequence => set(current => current.chatRequest?.sequence === sequence ? { chatRequest: null } : {}),
  pluginViewRequest: null,
  activePluginViewId: null,
  openPluginView: viewId => set(current => ({
    openSequence: current.openSequence + 1,
    companionToolId: null,
    ...(current.stage === 'expanded' ? {} : reduceIslandController({ stage: current.stage, knowledge: current.knowledge }, { type: 'double-activate' })),
    pluginViewRequest: { viewId, sequence: (current.pluginViewRequest?.sequence ?? 0) + 1 },
  })),
  dispatch: (action) => set((current) => {
    const next = reduceIslandController({ stage: current.stage, knowledge: current.knowledge }, action)
    // An outside press closes the surface while the automation panel keeps its chat connection.
    // Note: .agents/notes/plugins/automations/automation-platform.md
    if (current.automationLocked && action.type !== 'outside-dismiss' && current.stage === 'expanded' && next.stage !== 'expanded') return current
    return { ...next, ...(next.stage === 'expanded' && current.stage !== 'expanded' ? { openSequence: current.openSequence + 1 } : {}) }
  }),
}))

/** Release only the panel being closed. A connected automation still owns its companion. */
export function closeIslandCompanion(tool: 'memo' | 'roundtable-minutes') {
  useIslandStore.setState(state => state.companionToolId === tool
    ? { companionToolId: state.automationLocked ? 'automations' : null }
    : state)
}
