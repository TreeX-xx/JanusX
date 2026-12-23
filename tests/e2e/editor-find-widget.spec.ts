import { electron, expect, test, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createDesktopTestEnv } from './desktop-test-env'

test('editor find widget controls remain clickable in a compact preview window', async () => {
  const entry = resolve('out/main/index.js')
  let root = ''
  let application: ElectronApplication | undefined
  let page: Page | undefined

  try {
    await access(entry)
    root = await mkdtemp(join(tmpdir(), 'janusx-editor-find-'))
    const userDataDir = join(root, 'user-data')
    const workspacePath = join(root, 'workspace')
    const filePath = join(workspacePath, 'find-widget.txt')
    await Promise.all([mkdir(userDataDir, { recursive: true }), mkdir(workspacePath, { recursive: true })])
    await writeFile(filePath, 'needle one\nline\nneedle two\n')

    application = await electron.launch({
      args: [entry, `--user-data-dir=${userDataDir}`],
      env: createDesktopTestEnv(root),
    })
    page = await application.firstWindow({ timeout: 30_000 })
    await page.waitForFunction(() => !!window.electron?.system)
    await page.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    const rendererUrl = new URL(page.url())
    rendererUrl.searchParams.set('editorWindow', '1')
    rendererUrl.searchParams.set('editorFile', filePath)
    rendererUrl.searchParams.set('workspacePath', workspacePath)
    await page.goto(rendererUrl.toString())
    await page.waitForSelector('.cm-editor', { timeout: 30_000 })
    await page.setViewportSize({ width: 820, height: 520 })

    await page.locator('.cm-editor').click()
    await page.keyboard.press('Control+f')
    const widget = page.locator('.cm-search')
    await expect(widget).toBeVisible()
    const input = widget.locator('input[name=search]')
    if (await input.count() === 0) {
      const snapshot = await widget.evaluate((element) => element.outerHTML)
      throw new Error(`Find widget has no input: ${snapshot}`)
    }
    await input.fill('needle')

    const previous = widget.locator('button[name=prev]')
    const next = widget.locator('button[name=next]')
    const selection = widget.locator('button[name=selection]')
    const close = widget.locator('button[name=close]')
    const hitTest = (control: typeof next) => control.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el
    })
    for (const control of [previous, next, selection, close]) {
      await expect(control).toBeVisible()
      await expect(control).toBeEnabled()
      await expect.poll(() => hitTest(control)).toBe(true)
    }
    const controlBoxes = await Promise.all([previous, next, selection, close].map((control) => control.boundingBox()))
    expect(controlBoxes.every((box) => box?.width === 22 && box.height === 22)).toBe(true)
    const controlCenters = controlBoxes.map((box) => box!.y + box!.height / 2)
    expect(Math.max(...controlCenters) - Math.min(...controlCenters)).toBeLessThanOrEqual(1)
    await previous.click()
    await next.click()
    await selection.click()
    await expect(close).toBeVisible()

    // A delayed hover overlay used to intercept the action under the pointer.
    const optionToggles = await widget.locator('button:is([name=case],[name=word],[name=regexp])').all()
    expect(optionToggles).toHaveLength(3)
    for (const control of [close, selection, ...optionToggles]) {
      await control.hover()
      await page.waitForTimeout(1200)
      expect(await hitTest(control)).toBe(true)
      expect(await control.evaluate(el => el.matches(':hover'))).toBe(true)
    }

    for (const [locator, expected] of [
      [close, 'Escape'],
      // '+' 需转义：new RegExp('Alt+L') 里 t+ 是量词，永远匹配不到字面 "Alt+L"
      [selection, 'Alt\\+L'],
      [previous, '上一个匹配'],
      [next, '下一个匹配'],
    ] as const) {
      await expect(locator).toHaveAttribute('title', new RegExp(expected))
    }
    // Find in Selection silently does nothing without a selection, so its title has to say so.
    await expect(selection).toHaveAttribute('title', /选中/)
    for (const toggle of optionToggles) {
      await expect(toggle).toHaveAttribute('title', /.+/)
    }

    const closeBounds = await close.boundingBox()
    expect(closeBounds).not.toBeNull()
    const closeX = closeBounds!.x + closeBounds!.width / 2
    const closeY = closeBounds!.y + closeBounds!.height / 2
    await page.mouse.move(closeX, closeY)
    await page.mouse.click(closeX, closeY)
    await expect(widget).toHaveCount(0)
    await expect(widget).not.toBeVisible()
  } finally {
    if (application) await application.close().catch(() => undefined)
    if (root) await rm(root, { recursive: true, force: true })
  }
})
