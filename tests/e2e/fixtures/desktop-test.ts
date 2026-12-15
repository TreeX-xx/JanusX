import { _electron, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

export { expect, test, type ElectronApplication, type Frame, type Locator, type Page } from '@playwright/test'

// Note: .agents/notes/desktop/release/reproducible-verification.md
export function desktopWindowsVisible(): boolean {
  const { headless } = test.info().project.use
  return headless === false || (headless === undefined && process.env.CI === 'true')
}

export function visibleDesktopStep(title: string, run: () => Promise<void>): Promise<void> {
  return test.step(title, async step => {
    step.skip(!desktopWindowsVisible(), 'Run with --headed to verify the system desktop.')
    await run()
  })
}

export const electron = {
  launch(options: Parameters<typeof _electron.launch>[0] = {}) {
    if (desktopWindowsVisible()) return _electron.launch(options)
    const args = options.args ?? []
    if (process.platform === 'linux') {
      return _electron.launch({ ...options, args: ['--ozone-platform=headless', ...args] })
    }
    const preload = fileURLToPath(new URL('./desktop-background.cjs', import.meta.url))
    return _electron.launch({ ...options, args: ['-r', preload, ...args] })
  },
}
