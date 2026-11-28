import { readFile } from 'fs/promises'
import { describe, expect, it } from 'vitest'

describe('side panel collapse UI', () => {
  it('keeps the workspace tree mounted and animates it independently of its layout track', async () => {
    const [app, sidebar, globals, rightDock, rightDockStyles] = await Promise.all([
      readFile('src/renderer/src/App.tsx', 'utf8'),
      readFile('src/renderer/src/components/Sidebar.tsx', 'utf8'),
      readFile('src/renderer/src/styles/globals.css', 'utf8'),
      readFile('src/renderer/src/components/right-tools/RightDock.tsx', 'utf8'),
      readFile('src/renderer/src/components/right-tools/RightDock.module.css', 'utf8'),
    ])

    expect(app).toContain('${dockStyles.workbenchGrid}')
    expect(rightDockStyles).toContain('transition: grid-template-columns 240ms')
    expect(app).toContain('auto minmax(0, 1fr)')
    expect(app).toContain('sidebar.docked ? expandedWidth : 0')
    expect(sidebar).toContain('id="workspace-sidebar-content"')
    expect(globals).toContain('.workbench-sidebar-slot > .workspace-sidebar[inert]')
    expect(rightDock).toContain('data-visible={motion.visible}')
    expect(rightDock).not.toMatch(/\s+hidden=\{!contentVisible\}/)
    expect(rightDockStyles).toContain(".panel[data-visible='false']")
    expect(rightDockStyles).not.toContain('.panel[hidden]')
  })

})
