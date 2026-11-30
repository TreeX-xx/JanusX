import { useAssistantStore } from './assistant'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { PersistStorage, StateStorage } from 'zustand/middleware'
import { useAppStore } from './app'
import { useExperimentalStore } from './experimental'
import { useIslandStore } from './island'
import { canonicalRightToolId, getRightToolDefinitions, getRightToolView, isRightToolEnabled } from '../right-tools/registry'
import { extensionRegistry } from '@/extensions/registry'
import { useWorkspaceStore } from './workspace'
import {
  activateRightTool,
  clampRightToolPanelWidth,
  clampInspectorWidth,
  closeRightTool,
  createDefaultRightToolPreferences,
  openRightTool,
  reconcileRightToolPreferences,
  RIGHT_TOOL_SCHEMA_VERSION,
  toggleRightToolFromRail,
} from '../right-tools/state'
import type {
  PanelCollapseCommand,
  RightToolId,
  RightToolPreferencesV1,
  RightToolTransition,
} from '../right-tools/types'

export const RIGHT_TOOL_STORAGE_KEY = 'janusx:right-tools:v1'
export const RIGHT_TOOL_PERSIST_VERSION = RIGHT_TOOL_SCHEMA_VERSION
let focusSequence = 0

interface RightToolStore extends RightToolPreferencesV1 {
  pinned: boolean
  setPinned(pinned: boolean): void
  setInspectorWidth(width: number): void
  togglePanel(): void
  preloadPanel(): void
  hidePanel(): void
  overlayDismissSequence: number
  dismissOverlay(): void
  focusRequest: { toolId: RightToolId; itemId: string; runId?: string; sequence: number } | null
  requestFocus: (toolId: RightToolId, itemId: string, runId?: string) => void
  consumeFocus: (sequence: number) => void
  openTool: (toolId: RightToolId) => void
  activateTool: (toolId: RightToolId) => void
  closeTool: (toolId: RightToolId) => void
  toggleFromRail: (toolId: RightToolId) => void
  setPanelWidth: (width: number, toolId?: RightToolId | null) => void
  reconcile: () => void
}

export function selectPersistedRightToolPreferences(
  state: RightToolPreferencesV1,
): RightToolPreferencesV1 {
  // Only display preferences survive restarts; every launch starts rail-only.
  return {
    schemaVersion: state.schemaVersion,
    openToolIds: [],
    activeToolId: null,
    panelWidth: state.panelWidth,
    ...(state.inspectorWidth && { inspectorWidth: state.inspectorWidth }),
    ...(state.panelWidths ? { panelWidths: state.panelWidths } : {}),
  }
}

export function createSafeRightToolStorage(
  getStorage: () => StateStorage,
): PersistStorage<RightToolPreferencesV1> | undefined {
  const storage = createJSONStorage<RightToolPreferencesV1>(() => {
    const underlying = getStorage()
    // Switching tools changes runtime state, but not the persisted widths.
    // Avoid synchronous localStorage writes on that interaction path.
    const written = new Map<string, string>()
    return {
      getItem: (name) => underlying.getItem(name),
      setItem: (name, value) => {
        if (written.get(name) === value) return
        const result = underlying.setItem(name, value)
        // Only cache completed synchronous writes; asynchronous backends retain
        // their own ordering and retry semantics.
        if (!(result instanceof Promise)) written.set(name, value)
        return result
      },
      removeItem: (name) => {
        written.delete(name)
        return underlying.removeItem(name)
      },
    }
  })
  if (!storage) return undefined

  return {
    ...storage,
    getItem: (name) => {
      try {
        const value = storage.getItem(name)
        return value instanceof Promise ? value.catch(() => null) : value
      } catch {
        return null
      }
    },
  }
}

export const useRightToolStore = create<RightToolStore>()(
  persist<RightToolStore, [], [], RightToolPreferencesV1>(
    (set, get) => {
      const applyTransition = (result: RightToolTransition): void => {
        set(result.preferences)
        applyPanelCollapseCommand(result.panelCollapseCommand)
        if (useAppStore.getState().panelCollapsed) set({ pinned: false })
        if (result.preferences.activeToolId !== 'automations' || useAppStore.getState().panelCollapsed) {
          useIslandStore.getState().disconnectAutomation()
        }
      }
      const available = (id: RightToolId) => isRightToolEnabled(id, useExperimentalStore.getState())
        && (getRightToolView(id)?.scope !== 'project' || !!useWorkspaceStore.getState().activeWorkspaceId)
      const panelTarget = () => {
        const { activeToolId } = get()
        const tools = getRightToolDefinitions()
        return activeToolId && available(activeToolId) ? tools.find(tool => tool.id === activeToolId)
          : tools.find(tool => available(tool.id))
      }
      const route = (toolId: RightToolId, transition: typeof openRightTool): void => {
        if (!available(toolId)) return
        if (toolId === 'persona' || toolId === 'review') {
          useAssistantStore.getState().setSection(toolId === 'persona' ? 'personal' : 'review')
        }
        const id = canonicalRightToolId(toolId) as RightToolId
        const result = transition(get(), id)
        applyTransition(result)
      }

      return {
        ...createDefaultRightToolPreferences(),
        pinned: false,
        setPinned: pinned => {
          const { activeToolId, inspectorWidth, panelWidths, panelWidth } = get()
          if (!activeToolId) return
          const previous = panelWidths?.[activeToolId] ?? panelWidth
          set({ pinned, inspectorWidth: inspectorWidth ?? clampInspectorWidth(previous) })
        },
        setInspectorWidth: width => set({ inspectorWidth: clampInspectorWidth(width) }),
        togglePanel: () => {
          const { activeToolId, hidePanel, openTool } = get()
          if (activeToolId && !useAppStore.getState().panelCollapsed) { hidePanel(); return }
          const target = panelTarget()
          if (target) openTool(target.id)
        },
        preloadPanel: () => panelTarget()?.preload?.(),
        hidePanel: () => {
          useAppStore.getState().setPanelCollapsed(true)
          set({ pinned: false })
          useIslandStore.getState().disconnectAutomation()
        },
        overlayDismissSequence: 0,
        dismissOverlay: () => set(state => ({ overlayDismissSequence: state.overlayDismissSequence + 1 })),
        focusRequest: null,
        requestFocus: (toolId, itemId, runId) => { get().openTool(toolId); set({ focusRequest: { toolId, itemId, runId, sequence: ++focusSequence } }) },
        consumeFocus: sequence => { if (get().focusRequest?.sequence === sequence) set({ focusRequest: null }) },
        openTool: toolId => route(toolId, openRightTool),
        activateTool: (toolId) => route(toolId, activateRightTool),
        closeTool: (toolId) => applyTransition(closeRightTool(get(), toolId)),
        toggleFromRail: (toolId) => route(toolId, toggleRightToolFromRail),
        setPanelWidth: (panelWidth, toolId) => {
          const id = canonicalRightToolId(toolId) as RightToolId | null | undefined
          set((state) => id
            ? { panelWidths: { ...state.panelWidths, [id]: clampRightToolPanelWidth(panelWidth, undefined, id) } }
            : { panelWidth: clampRightToolPanelWidth(panelWidth) })
        },
        reconcile: () => set(reconcileRightToolPreferences(get())),
      }
    },
    {
      name: RIGHT_TOOL_STORAGE_KEY,
      version: RIGHT_TOOL_PERSIST_VERSION,
      storage: createSafeRightToolStorage(() => localStorage),
      partialize: selectPersistedRightToolPreferences,
      migrate: () => createDefaultRightToolPreferences(),
      // Force rail-only on launch regardless of legacy persisted open sets.
      merge: (persistedState, currentState) => {
        const saved = reconcileRightToolPreferences(persistedState)
        return { ...currentState, ...saved,
          openToolIds: [], activeToolId: null }
      },
    },
  ),
)

function applyPanelCollapseCommand(command: PanelCollapseCommand): void {
  const appStore = useAppStore.getState()

  if (command === 'expand' && appStore.panelCollapsed) appStore.setPanelCollapsed(false)
  if (command === 'collapse' && !appStore.panelCollapsed) appStore.setPanelCollapsed(true)
  if (command === 'toggle') appStore.togglePanel()
}

extensionRegistry.subscribe(() => useRightToolStore.getState().reconcile())
