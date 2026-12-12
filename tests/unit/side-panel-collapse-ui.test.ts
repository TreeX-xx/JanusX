import { readFile } from 'fs/promises'
import { describe, expect, it } from 'vitest'

describe('side panel collapse UI', () => {
  it('keeps loaded project rows while the compact controls remain available', async () => {
    const [app, dockLayout, sidebar, globals, rightDock, rightDockStyles] = await Promise.all([
      readFile('src/renderer/src/App.tsx', 'utf8'),
      readFile('src/renderer/src/hooks/useWorkspaceDockLayout.ts', 'utf8'),
      readFile('src/renderer/src/components/Sidebar.tsx', 'utf8'),
      readFile('src/renderer/src/styles/globals.css', 'utf8'),
      readFile('src/renderer/src/components/right-tools/RightDock.tsx', 'utf8'),
      readFile('src/renderer/src/components/right-tools/RightDock.module.css', 'utf8'),
    ])

    expect(app).toContain('${dockStyles.workbenchGrid}')
    expect(rightDockStyles).toContain('transition: grid-template-columns 240ms')
    expect(app).toContain('auto minmax(0, 1fr)')
    expect(dockLayout).toContain('docked ? expanded : compact ? COMPACT_SIDEBAR_WIDTH : 0')
    expect(sidebar).toContain('id="workspace-sidebar-content"')
    expect(sidebar).toContain('data-compact={compact || undefined}')
    expect(globals).toContain('transition: --sidebar-fold var(--sidebar-fold-motion)')
    expect(rightDock).toContain('data-visible={panelVisible}')
    expect(rightDock).not.toMatch(/\s+hidden=\{!contentVisible\}/)
    expect(rightDockStyles).toContain(".panel[data-visible='false']")
    expect(rightDockStyles).not.toContain('.panel[hidden]')
  })

})
