import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/renderer/src/i18n/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('../../src/renderer/src/components/knowledge/useAssistantPendingCount', () => ({ useAssistantPendingCount: () => null }))
import {
  CENTER_WORKSPACE_MIN_WIDTH,
  getRightDockLayout,
} from '../../src/renderer/src/components/right-tools/layout'
import { repositoryExtension } from '../../src/renderer/src/extensions/builtins'
import { extensionRegistry } from '../../src/renderer/src/extensions/registry'
import { RightToolRail } from '../../src/renderer/src/components/right-tools/RightToolRail'
import {
  retryToolErrorBoundary,
  RightToolHost,
} from '../../src/renderer/src/components/right-tools/RightToolHost'

describe('right dock layout', () => {
  it('only reserves the shared inspector width after pinning', () => {
    const input = { availableWidth: 1000, panelCollapsed: false, inspectorWidth: 412, hasActiveTool: true }
    expect(getRightDockLayout(input).dockWidth).toBe(0)
    expect(getRightDockLayout({ ...input, pinned: true }).dockWidth).toBe(412)
    expect(getRightDockLayout({ ...input, pinned: true, panelCollapsed: true }).dockWidth).toBe(0)
  })
  it('constrains pinned geometry, then floats when the center cannot fit', () => {
    const input = { availableWidth: 760, panelCollapsed: false, inspectorWidth: 510, pinned: true, hasActiveTool: true }
    const layout = getRightDockLayout(input)
    expect(layout.dockWidth).toBe(760 - CENTER_WORKSPACE_MIN_WIDTH)
    expect(layout.panelWidth).toBe(440)
    expect(getRightDockLayout({ ...input, availableWidth: 679 })).toMatchObject({ responsiveAutoCollapsed: true, dockWidth: 0 })
    expect(getRightDockLayout({ ...input, availableWidth: 1200 }).panelWidth).toBe(510)
  })
})

describe('right dock lifecycle shell', () => {
  it('keeps open tool subtrees mounted and inert when the dock is hidden', () => {
    const markup = renderToStaticMarkup(
      createElement(RightToolHost, {
        openToolIds: ['files', 'git'],
        activeToolId: 'files',
        workspaceId: null,
        workspacePath: null,
        dockVisible: false,
        onClose: vi.fn(),
      }),
    )

    expect(markup).toContain('hidden=""')
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).toContain('inert=""')
    expect(markup).toContain('right-tool-panel-files')
    expect(markup).toContain('right-tool-panel-git')
  })

  it('clears the error and advances the remount key on retry', () => {
    expect(retryToolErrorBoundary({ failed: true, retryKey: 4 })).toEqual({
      failed: false,
      retryKey: 5,
    })
  })
})

describe('right tool rail', () => {
  it('keeps project tabs off the rail and exposes plugin states and controls', () => {
    const unregister = extensionRegistry.register(repositoryExtension.definition)
    try {
      const render = (openToolIds: string[], activeToolId: string | null, visible = true) => renderToStaticMarkup(
        createElement(RightToolRail, { openToolIds, activeToolId, onToggleTool: vi.fn(), visible }),
      )
      const rail = render(['repository', 'files', 'git'], 'repository')
      expect(rail).toContain('role="toolbar"')
      expect(rail).toContain('data-state="active"')
      expect(rail).toContain('common:rightTool.railButtonAria')
      expect(rail).toContain('aria-controls="right-tool-panel-repository"')
      expect(rail).not.toContain('data-rail-tool="files"')
      expect(rail).not.toContain('data-rail-tool="git"')
      expect(render(['repository'], null)).toContain('data-state="open"')
      expect(render([], null)).toContain('data-state="closed"')
      expect(render(['repository'], 'repository', false)).toContain('aria-expanded="false"')
    } finally { unregister() }
  })

  it('hides the panel toggle when no tool is open', () => {
    const markup = renderToStaticMarkup(
      createElement(RightToolRail, {
        openToolIds: [],
        activeToolId: null,
        onToggleTool: vi.fn(),
        visible: false,
      }),
    )

    expect(markup).not.toContain('aria-controls="right-tool-panel"')
    expect(markup).not.toContain('common:rightDock.expandAria')
  })
})
