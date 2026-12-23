import { afterEach, describe, expect, it, vi } from 'vitest'
import { BUILTIN_RIGHT_EXTENSIONS, builtinRightViewId } from '../../src/renderer/src/extensions/builtins'
import { extensionRegistry } from '../../src/renderer/src/extensions/registry'
import { openExtensionView } from '../../src/renderer/src/extensions/workbench'
import { getRightToolDefinitions, getRightToolView, isRightToolEnabled } from '../../src/renderer/src/right-tools/registry'
import { normalizeRightToolIds } from '../../src/renderer/src/right-tools/state'
import { useRightToolStore } from '../../src/renderer/src/stores/right-tools'
import { useExperimentalStore } from '../../src/renderer/src/stores/experimental'
import { useWorkbenchNavigation } from '../../src/renderer/src/stores/workbench-navigation'
import { useGlobalToolsStore } from '../../src/renderer/src/stores/global-tools'
import { getLeafPanes } from '../../src/renderer/src/lib/workspace-pane'
import { useWorkspaceStore } from '../../src/renderer/src/stores/workspace'

vi.hoisted(() => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  } })
})

afterEach(() => {
  for (const { definition } of BUILTIN_RIGHT_EXTENSIONS) extensionRegistry.enable(definition.id)
  useWorkspaceStore.setState({ activeWorkspaceId: null })
  useGlobalToolsStore.setState({ paneTree: null })
  useRightToolStore.setState({ openToolIds: [], activeToolId: null, panelWidths: undefined })
})

describe('built-in right-hand extensions', () => {
  it.each(BUILTIN_RIGHT_EXTENSIONS)('preserves the legacy identity and width of $tool.id across disable and enable', (builtin) => {
    const id = builtin.tool.id
    const viewId = builtinRightViewId(builtin)
    const view = getRightToolView(id)!
    expect(view.id).toBe(viewId)
    useWorkspaceStore.setState({ activeWorkspaceId: 'project' })
    const tabs = () => getLeafPanes(useGlobalToolsStore.getState().paneTree).flatMap(leaf => leaf.tabs)
    expect(view.scope).toBe('project')
    expect(view.location).toBe('workspace')
    expect(getRightToolDefinitions().filter((tool) => tool.id === id || tool.id === viewId)).toEqual([builtin.tool])
    useRightToolStore.getState().openTool(id)
    useRightToolStore.getState().setPanelWidth(390, viewId)
    expect(openExtensionView(viewId)).toBe(true)
    expect(useRightToolStore.getState().openToolIds).toEqual([])
    expect(tabs()).toMatchObject([{ viewId }])
    expect(normalizeRightToolIds([viewId, id])).toEqual([id])

    extensionRegistry.disable(builtin.definition.id)
    expect(tabs()).toEqual([])
    expect(getRightToolDefinitions().some((tool) => tool.id === id)).toBe(false)
    expect(useRightToolStore.getState().openToolIds).toEqual([])
    expect(useRightToolStore.getState().activeToolId).toBeNull()
    expect(useRightToolStore.getState().panelWidths).toEqual({ [id]: 390 })
    expect(openExtensionView(viewId)).toBe(false)
    useRightToolStore.getState().openTool(id)
    expect(useRightToolStore.getState().openToolIds).toEqual([])

    extensionRegistry.enable(builtin.definition.id)
    expect(getRightToolView(id)!.activationId).not.toBe(view.activationId)
    expect(useRightToolStore.getState().openToolIds).toEqual([])
    expect(openExtensionView(viewId)).toBe(true)
    expect(useRightToolStore.getState().openToolIds).toEqual([])
    expect(tabs()).toMatchObject([{ viewId }])
    useRightToolStore.getState().closeTool(viewId)
    expect(tabs()).toEqual([])
    expect(useRightToolStore.getState().openToolIds).toEqual([])
    expect(getRightToolView(id)).toBeDefined()
  })

  it('opens old session links in the workbench history with the dock closed', () => {
    const viewId = 'extension:janusx.sessions/panel'
    useExperimentalStore.getState().apply({ knowledge: false, persona: false })
    expect(isRightToolEnabled(viewId, { knowledge: false, persona: false })).toBe(false)
    expect(openExtensionView(viewId)).toBe(true)
    expect(useWorkbenchNavigation.getState().page).toBe('history')
    expect(useRightToolStore.getState().openToolIds).toEqual([])
  })

  it('requires a project and keeps the tools available after a rejected open', () => {
    useWorkspaceStore.setState({ activeWorkspaceId: null })
    for (const builtin of BUILTIN_RIGHT_EXTENSIONS) {
      expect(openExtensionView(builtinRightViewId(builtin))).toBe(false)
      useRightToolStore.getState().closeTool(builtin.tool.id)
      expect(getRightToolView(builtin.tool.id)).toBeDefined()
    }
    expect(useRightToolStore.getState().openToolIds).toEqual([])
  })
})
