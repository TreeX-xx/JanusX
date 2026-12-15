import { expect, test, electron, visibleDesktopStep } from './fixtures/desktop-test'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

for (const platform of ['win32', 'darwin']) {
  for (const theme of ['planche', 'dark']) {
    test(`${platform} controls and panel actions in ${theme}`, async ({ page }) => {
      await page.goto(`/window-controls.html?platform=${platform}&theme=${theme}`)
      const controls = page.locator('.window-controls')
      const actions = controls.locator('button')
      await expect(controls).toBeVisible()
      expect(await actions.evaluateAll(buttons => buttons.map(button => button.dataset.windowAction)))
        .toEqual(platform === 'darwin' ? ['close', 'minimize', 'maximize'] : ['minimize', 'maximize', 'close'])
      const bounds = await controls.boundingBox()
      expect(bounds).not.toBeNull()
      if (platform === 'darwin') expect(bounds!.x).toBeLessThan(20)
      else expect(bounds!.x + bounds!.width).toBe(page.viewportSize()!.width)

      await controls.getByRole('button', { name: 'Maximize', exact: true }).click()
      await expect(controls.getByRole('button', { name: 'Restore', exact: true })).toBeVisible()
      await controls.getByRole('button', { name: 'Restore', exact: true }).click()
      await controls.getByRole('button', { name: 'Minimize', exact: true }).click()
      await controls.getByRole('button', { name: 'Close', exact: true }).click()
      expect(await page.evaluate(() => (window as any).controlCalls)).toEqual(['maximize', 'maximize', 'minimize', 'confirmed-close'])

      const panel = page.locator('[data-floating-panel-interactive]').last()
      await expect(panel.getByRole('button')).toHaveCount(2)
      await panel.getByRole('button', { name: 'Maximize', exact: true }).click()
      await expect(page.getByText('Panel content')).toBeVisible()
      await panel.getByRole('button', { name: 'Restore', exact: true }).click()
      await page.screenshot({ path: test.info().outputPath(`${platform}-${theme}.png`) })
      await panel.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(page.getByText('Panel content')).toHaveCount(0)

      const dialog = page.locator('[data-dialog-header]')
      const closeBounds = await dialog.getByRole('button').boundingBox()
      const dialogBounds = await dialog.boundingBox()
      expect(closeBounds!.x).toBeGreaterThan(dialogBounds!.x + dialogBounds!.width / 2)
      await dialog.getByRole('button').focus()
      await page.keyboard.press('Enter')
      await expect(dialog).toHaveCount(0)
    })
  }
}

test('native window state and close confirmation follow the shared controls', async () => {
  test.skip(process.platform !== 'win32' && process.platform !== 'darwin')
  test.setTimeout(90_000)
  const root = await mkdtemp(join(tmpdir(), 'janusx-window-controls-'))
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    const profile = join(root, 'profile')
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(join(profile, 'janusx', 'config.json'), JSON.stringify({ theme: 'planche', themeMigratedToSlate: true, language: 'en' }))
    app = await electron.launch({ args: [resolve('out/main/index.js'), `--user-data-dir=${profile}`], env: createDesktopTestEnv(root) })
    await seedIntroducedLearning(app.context())
    const page = await app.firstWindow()
    await page.reload()
    const controls = page.locator('.window-controls')
    const shell = page.locator('.workbench-shell')
    const main = await app.browserWindow(page)
    const id = await main.evaluate(w => w.id)
    const addon = join(root, 'macos-window.node')
    const readCornerRadius = () => app!.evaluate(({ BrowserWindow }, { id, addon }) => {
      const { createRequire } = process.getBuiltinModule('node:module') as typeof import('node:module')
      const windowID = Number(BrowserWindow.fromId(id)!.getMediaSourceId().split(':')[1])
      return createRequire(addon)(addon).cornerRadius(windowID) as number
    }, { id, addon })
    await expect(controls).toHaveAttribute('data-platform', process.platform === 'darwin' ? 'mac' : 'windows')
    if (process.platform === 'darwin') {
      const headers = join(process.env.npm_config_nodedir ?? resolve(dirname(await realpath(process.execPath)), '..'), 'include/node')
      execFileSync('xcrun', ['clang', '-bundle', '-fobjc-arc', '-undefined', 'dynamic_lookup', '-framework', 'AppKit',
        '-framework', 'ScreenCaptureKit', '-I', headers, resolve('tests/e2e/fixtures/macos-composited-windows.m'), '-o', addon])
      await expect.poll(readCornerRadius).toBe(12)
      const lights = controls.locator('button > span')
      const positions = await lights.evaluateAll(nodes => {
        const left = nodes[0].closest('.workbench-titlebar')!.getBoundingClientRect().left
        return nodes.map(node => {
          const rect = node.getBoundingClientRect()
          return [rect.left - left, rect.width]
        })
      })
      expect(positions).toEqual([[9, 14], [32, 14], [55, 14]])
      await visibleDesktopStep('The traffic lights follow native focus', async () => {
        await main.evaluate(w => w.focus())
        await expect(controls).toHaveAttribute('data-focused', 'true')
        await controls.locator('button').first().hover()
        await expect(controls.locator('svg').last()).toHaveCSS('opacity', '1')
        await page.screenshot({ path: test.info().outputPath('mac-hover.png'), clip: { x: 0, y: 0, width: 210, height: 38 } })
        await page.mouse.move(300, 150)
        await main.evaluate(w => w.blur())
        await expect(controls).toHaveAttribute('data-focused', 'false')
        await expect(lights.first()).toHaveCSS('background-image', 'none')
        await main.evaluate(w => w.focus())
        await expect(controls).toHaveAttribute('data-focused', 'true')
      })
    }
    await expect(controls).toHaveAttribute('data-maximized', 'false')
    await main.evaluate(w => w.maximize())
    await expect(controls).toHaveAttribute('data-maximized', 'true')
    await expect(shell).toHaveCSS('padding', process.platform === 'darwin' ? '1px' : '0px')
    if (process.platform === 'darwin') {
      await expect.poll(readCornerRadius).toBe(12)
      await expect(page.locator('[data-main-window-resize="e"]')).toBeHidden()
    }
    if (process.platform === 'darwin') await main.evaluate(w => w.unmaximize())
    else await controls.locator('[data-window-action="maximize"]').click()
    await expect.poll(() => main.evaluate(w => w.isMaximized())).toBe(false)
    await expect(controls).toHaveAttribute('data-maximized', 'false')
    if (process.platform === 'darwin') {
      await visibleDesktopStep('The green traffic light toggles edge-to-edge native fullscreen', async () => {
        const normalBounds = await main.evaluate(w => w.getBounds())
        await controls.getByRole('button', { name: 'Enter Full Screen', exact: true }).click()
        await expect(controls).toHaveAttribute('data-fullscreen', 'true')
        const geometry = await app!.evaluate(({ BrowserWindow, screen }, id) => {
          const window = BrowserWindow.fromId(id)!
          const bounds = window.getBounds()
          return { fullScreen: window.isFullScreen(), bounds, content: window.getContentBounds(), display: screen.getDisplayMatching(bounds).bounds }
        }, id)
        expect(geometry.fullScreen).toBe(true)
        expect(geometry.bounds).toEqual(geometry.display)
        expect(geometry.content).toEqual(geometry.display)
        await expect(shell).toHaveCSS('padding', '0px')
        await expect.poll(readCornerRadius).toBe(0)
        await expect(page.locator('[data-main-window-resize="e"]')).toBeHidden()

        await page.reload()
        await expect(shell).toHaveCSS('padding', '0px')
        await controls.getByRole('button', { name: 'Exit Full Screen', exact: true }).click()
        await expect(controls).toHaveAttribute('data-fullscreen', 'false')
        await expect.poll(() => main.evaluate(w => w.getBounds())).toEqual(normalBounds)
        await expect(shell).toHaveCSS('padding', '1px')
        await expect.poll(readCornerRadius).toBe(12)

        await main.evaluate(w => w.setFullScreen(true))
        await expect(controls.getByRole('button', { name: 'Exit Full Screen', exact: true })).toBeVisible()
        await main.evaluate(w => w.setFullScreen(false))
        await expect(controls.getByRole('button', { name: 'Enter Full Screen', exact: true })).toBeVisible()
      })
    }
    await controls.locator('[data-window-action="minimize"]').click()
    await expect.poll(() => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true)
    await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.restore(); window.show() })
    await controls.locator('[data-window-action="close"]').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('dialog').getByRole('button', { name: /cancel/i })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: /cancel/i }).click()
    await expect(controls).toBeVisible()
    await page.screenshot({ path: test.info().outputPath(process.platform + '-desktop-titlebar.png') })
    await controls.locator('[data-window-action="close"]').click()
    const closing = page.waitForEvent('close')
    await page.getByRole('dialog').getByRole('button', { name: 'Quit', exact: true }).click()
    await closing
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
