import { beforeEach, describe, expect, it } from 'vitest'
import { acquireBrowserOcclusion, useBrowserOcclusionStore } from '../../src/renderer/src/stores/browser-occlusion'

describe('browser dialog occlusion', () => {
  beforeEach(() => useBrowserOcclusionStore.setState({ count: 0, workspaceCount: 0 }))

  it('allows a floating inspector and the island to share a workspace cover', () => {
    const closeInspector = acquireBrowserOcclusion('workspace')
    expect(useBrowserOcclusionStore.getState()).toMatchObject({ count: 0, workspaceCount: 1 })
    const closeDialog = acquireBrowserOcclusion()
    closeInspector()
    expect(useBrowserOcclusionStore.getState()).toMatchObject({ count: 1, workspaceCount: 0 })
    closeDialog()
  })

  it('keeps views hidden until the last overlapping dialog closes', () => {
    const closeSettings = acquireBrowserOcclusion()
    const closeConfirmation = acquireBrowserOcclusion()
    expect(useBrowserOcclusionStore.getState().count).toBe(2)
    closeConfirmation()
    expect(useBrowserOcclusionStore.getState().count).toBe(1)
    closeConfirmation()
    expect(useBrowserOcclusionStore.getState().count).toBe(1)
    closeSettings()
    expect(useBrowserOcclusionStore.getState().count).toBe(0)
  })
})
