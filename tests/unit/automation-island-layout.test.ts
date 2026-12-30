import { afterEach, describe, expect, it } from 'vitest'
import { parsePluginManifest } from '@janusx/plugin-sdk'
import superAgentManifest from '../../plugins/superagent/manifest.json'
import { usePluginSnapshot } from '../../src/renderer/src/extensions/plugin-snapshot'
import { layoutAutomationIsland } from '../../src/renderer/src/components/automations/automationIslandLayout'
import { useIslandStore } from '../../src/renderer/src/stores/island'
import { useSuperAgentUIStore } from '../../src/renderer/src/stores/superagent-ui'
import { useWorkbenchNavigation } from '../../src/renderer/src/stores/workbench-navigation'
import { useGlobalToolsStore } from '../../src/renderer/src/stores/global-tools'
import { openSuperAgent } from '../../src/renderer/src/lib/superagent-navigation'

afterEach(() => {
  usePluginSnapshot.setState({ plugins: [] })
  useIslandStore.setState({ automationLocked: false })
  useIslandStore.getState().releaseCompanion()
  useIslandStore.getState().dispatch({ type: 'dismiss' })
  useSuperAgentUIStore.setState({ started: false, restoreTab: false })
  useGlobalToolsStore.setState({ paneTree: null, focusedPaneId: null, focusedTabId: null, focused: false, collapsed: false })
})

describe('automation companion geometry', () => {
  for (const [viewportWidth, viewportHeight, panelLeft] of [[1400, 900, 932], [1024, 720, 556], [680, 780, 212], [480, 640, 12]]) {
    it(`keeps both surfaces separate at ${viewportWidth} × ${viewportHeight}`, () => {
      const layout = layoutAutomationIsland({ viewportWidth, viewportHeight, panelLeft, dockTop: 40 })
      const box = layout.island
      expect(box.left - 48).toBeGreaterThanOrEqual(12)
      expect(box.left + box.width).toBeLessThanOrEqual(viewportWidth - 12)
      expect(box.top + box.height).toBeLessThanOrEqual(viewportHeight)
      if (layout.mode === 'parallel') {
        expect(box.left + box.width).toBeLessThan(panelLeft)
        expect(layout.panelOffset).toBe(0)
        expect(viewportWidth - layout.veil.right).toBe(panelLeft)
      } else {
        expect(box.top + box.height).toBeLessThan(40 + layout.panelOffset)
        expect(viewportHeight - layout.veil.bottom).toBe(40 + layout.panelOffset)
        expect(viewportHeight - 40 - layout.panelOffset).toBeGreaterThan(200)
      }
    })
  }
})

describe('Island companion lifetime', () => {
  it('announces workspace-loading opportunities only on opening or explicit chat activation', () => {
    useIslandStore.getState().dispatch({ type: 'dismiss' })
    const sequence = useIslandStore.getState().openSequence
    useIslandStore.getState().dispatch({ type: 'single-activate' })
    expect(useIslandStore.getState().openSequence).toBe(sequence)
    useIslandStore.getState().dispatch({ type: 'double-activate' })
    expect(useIslandStore.getState().openSequence).toBe(sequence + 1)
    useIslandStore.getState().openChat()
    expect(useIslandStore.getState().openSequence).toBe(sequence + 2)
    useIslandStore.getState().dispatch({ type: 'dismiss' })
    expect(useIslandStore.getState().openSequence).toBe(sequence + 2)
  })
  it('opens without a prefill and stays locked until the panel releases it', () => {
    useIslandStore.setState({ automationLocked: true })
    useIslandStore.getState().openChat('', 'automations')
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', companionToolId: 'automations', chatRequest: { prefill: '' } })
    useIslandStore.getState().dispatch({ type: 'dismiss' })
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', companionToolId: 'automations' })
    useIslandStore.getState().releaseCompanion()
    useIslandStore.setState({ automationLocked: false })
    useIslandStore.getState().dispatch({ type: 'dismiss' })
    expect(useIslandStore.getState()).toMatchObject({ stage: 'collapsed', companionToolId: null })
  })
  it('keeps the connection across terminal changes and other chat requests', () => {
    useIslandStore.setState({ automationLocked: true })
    useIslandStore.getState().openChat('', 'automations')
    useIslandStore.getState().dispatch({ type: 'terminal-changed' })
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', companionToolId: 'automations' })
    useIslandStore.getState().openChat('', 'automations')
    useIslandStore.getState().openChat('Another request')
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', companionToolId: 'automations', chatRequest: { prefill: 'Another request' } })
  })
  it('hides the Island on an outside press while keeping the automation connection', () => {
    useIslandStore.setState({ automationLocked: true })
    useIslandStore.getState().openChat('', 'automations')
    useIslandStore.getState().dispatch({ type: 'outside-dismiss' })
    expect(useIslandStore.getState()).toMatchObject({ stage: 'collapsed', automationLocked: true, companionToolId: 'automations' })
    useIslandStore.getState().openChat()
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', companionToolId: 'automations' })
  })
  it('keeps chat pinned while memo temporarily owns the companion geometry', () => {
    useIslandStore.setState({ automationLocked: true })
    useIslandStore.getState().openChat('', 'automations')
    useIslandStore.getState().releaseCompanion()
    useIslandStore.getState().dispatch({ type: 'dismiss' })
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', automationLocked: true, companionToolId: null })
  })
  it('opens Island Chat independently of the SuperAgent workspace', () => {
    usePluginSnapshot.setState({ plugins: [{
      manifest: parsePluginManifest(JSON.stringify(superAgentManifest)), source: { kind: 'official', directory: 'fixture' },
      enabled: true, state: 'active', projects: [], projectScope: 'all', failures: 0, digest: 'fixture',
    }] })
    openSuperAgent()
    useIslandStore.getState().openChat('', 'automations')
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', companionToolId: 'automations', chatRequest: { prefill: '' } })
    expect(useWorkbenchNavigation.getState().superAgent).toBe(true)
    expect(useGlobalToolsStore.getState().paneTree).toBeNull()
    useIslandStore.getState().dispatch({ type: 'dismiss' })
    expect(useIslandStore.getState().companionToolId).toBe('automations')
    useIslandStore.getState().releaseCompanion()
    expect(useIslandStore.getState().companionToolId).toBeNull()
    expect(useWorkbenchNavigation.getState().superAgent).toBe(true)
    useWorkbenchNavigation.getState().navigate('workspace', 'terminal')
    expect(useSuperAgentUIStore.getState()).toMatchObject({ started: true, restoreTab: false })
    useIslandStore.getState().openChat('', 'automations')
    expect(useIslandStore.getState()).toMatchObject({ stage: 'expanded', companionToolId: 'automations' })
    expect(useGlobalToolsStore.getState().paneTree).toBeNull()
  })
})
