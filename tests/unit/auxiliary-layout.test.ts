import { describe, expect, it } from 'vitest'
import { getWorkspaceDockLayout, projectMinimumWidth } from '../../src/renderer/src/lib/auxiliary-layout'
import { createEmptyPaneLeaf } from '../../src/renderer/src/lib/workspace-pane'

const input = { availableWidth: 1000, panelCollapsed: false, pinned: true, inspectorWidth: 360,
  hasActiveTool: true, hasProject: true, projectTree: null }

describe('workspace and inspector geometry', () => {
  it('reserves a single shared tool column for file preview and tools', () => {
    expect(getWorkspaceDockLayout({ ...input, reserveTools: true }).dockWidth).toBe(360)
    expect(getWorkspaceDockLayout({ ...input, reserveTools: true, availableWidth: 810 }).dockWidth).toBe(0)
    expect(getWorkspaceDockLayout({ ...input, availableWidth: 810 }).dockWidth).toBe(360)
  })

  it('keeps both project splits at their existing ratio when allocating a pinned dock', () => {
    const tree = { type: 'split', id: 'split', direction: 'horizontal', ratio: .35,
      first: createEmptyPaneLeaf('first'), second: createEmptyPaneLeaf('second') } as const
    expect(projectMinimumWidth(tree)).toBeCloseTo(240 / .35 + 9)
    expect(getWorkspaceDockLayout({ ...input, projectTree: tree, reserveTools: true }).dockWidth).toBe(0)
  })
})
