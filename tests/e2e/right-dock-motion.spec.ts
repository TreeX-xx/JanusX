import { expect, test } from '@playwright/test'

for (const theme of ['planche', 'dark']) {
  test(`docked panels reserve workspace space and animate exit in ${theme}`, async ({ page }) => {
    await page.goto(`/tool-palette.html?rail&theme=${theme}&panel=520`)
    const shell = page.getByTestId('right-tool-panel-shell')
    const dock = shell.locator('..')
    const files = page.locator('[data-rail-tool="extension:fixture.rail/files"]')
    const git = page.locator('[data-rail-tool="extension:fixture.rail/git"]')
    const center = page.locator('#preview-underlay').locator('..')
    await expect(shell).toHaveCSS('width', '520px')
    const beforeWidth = (await center.boundingBox())!.width
    await git.click()
    await expect(page.locator('[id="right-tool-panel-extension:fixture.rail/git"]')).toBeVisible()
    await expect(shell).toHaveAttribute('data-transient', 'false')
    await expect.poll(() => shell.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBe(520)
    await expect.poll(async () => Math.round((await dock.boundingBox())!.width)).toBe(520)
    expect((await center.boundingBox())!.width).toBeCloseTo(beforeWidth, 0)
    await expect(page.locator('[class*="railState"]')).toHaveCount(0)
    await expect(shell).toHaveCSS('border-radius', '0px')
    await git.click()
    await expect(shell).toHaveAttribute('data-visible', 'false')
    // Contents survive the exit animation, but become inert immediately.
    await expect(shell).toHaveAttribute('inert', '')
    await expect.poll(() => shell.evaluate(el => Number(getComputedStyle(el).opacity))).toBe(0)
    await expect(page.locator('[id="right-tool-panel-extension:fixture.rail/git"]')).toHaveAttribute('hidden', '')
    await page.locator('.workbench-dock-trigger').click()
    await files.click()
    await expect(shell).toHaveAttribute('data-visible', 'true')
    await expect(shell).toHaveCSS('opacity', '1')
    await page.screenshot({ path: test.info().outputPath(`docked-panel-${theme}.png`) })
  })
}

test('panel resizing persists widths without reserving a shortcut column and tool switches preserve input', async ({ page }) => {
  await page.goto('/tool-palette.html?rail')
  await page.locator('[data-rail-tool="extension:fixture.rail/git"]').click()
  const commit = page.locator('[id="right-tool-panel-extension:fixture.rail/git"]').getByRole('textbox').first()
  await commit.fill('保留提交说明')
  const shell = page.getByTestId('right-tool-panel-shell')
  await page.getByRole('button', { name: '固定在右侧' }).click()
  const handle = page.getByRole('separator')
  await expect.poll(() => shell.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBe(360)
  await expect(shell).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + 3, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x - 57, box.y + 100)
  await expect.poll(() => shell.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBe(420)
  await page.mouse.up()
  await page.locator('[data-rail-tool="extension:fixture.rail/files"]').click()
  await expect(page.locator('[id="right-tool-panel-extension:fixture.rail/files"]')).toBeVisible()
  await page.locator('[data-rail-tool="extension:fixture.rail/git"]').click()
  await expect(commit).toHaveValue('保留提交说明')
  await expect.poll(() => shell.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBe(420)
  await expect.poll(async () => Math.round((await shell.locator('..').boundingBox())!.width)).toBe(420)
})

test('reduced motion disables card and selection transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/tool-palette.html?rail&panel=520')
  await page.locator('[data-rail-tool="extension:fixture.rail/git"]').click()
  await expect(page.getByTestId('right-tool-panel-shell')).toHaveCSS('transition-duration', '0s')
  await expect(page.locator('[id="right-tool-panel-extension:fixture.rail/git"]')).toHaveCSS('animation-name', 'none')
  await expect(page.getByTestId('right-tool-rail-indicator')).toHaveCSS('transition-duration', '0s')
})

test('a floating inspector moves and resizes without moving the workspace or losing the file query', async ({ page }) => {
  const viewport = { width: 1344, height: 1200 }
  await page.setViewportSize(viewport)
  await page.goto('/tool-palette.html?rail&theme=dark')
  const shell = page.getByTestId('right-tool-panel-shell')
  const workspace = page.getByRole('heading', { name: 'JanusX' })
  const before = await workspace.boundingBox()
  await expect(shell).toHaveCSS('opacity', '1')
  const query = shell.getByRole('textbox').first()
  await query.fill('README')
  const initial = (await shell.boundingBox())!
  const move = shell.getByRole('button', { name: /移动浮动面板/ })
  const corner = shell.getByRole('button', { name: /调整浮动面板大小/ })
  const grip = (await move.boundingBox())!
  await page.mouse.move(grip.x + 8, grip.y + 8)
  await page.mouse.down()
  await page.mouse.move(grip.x - 102, grip.y + 68, { steps: 5 })
  await page.mouse.up()
  expect(await shell.boundingBox()).toEqual({ ...initial, x: initial.x - 110, y: initial.y + 60 })

  const handle = (await corner.boundingBox())!
  await page.mouse.move(handle.x + 8, handle.y + 8)
  await page.mouse.down()
  await page.mouse.move(handle.x - 152, handle.y + 118, { steps: 5 })
  await page.mouse.up()
  const resized = (await shell.boundingBox())!
  expect(resized).toEqual({ x: initial.x - 270, y: initial.y + 60, width: initial.width + 160, height: initial.height + 110 })
  expect(await workspace.boundingBox()).toEqual(before)
  await expect(query).toHaveValue('README')
  await shell.getByRole('button', { name: '固定在右侧' }).click()
  await expect(move).toBeHidden()
  await expect(shell).toHaveCSS('width', '360px')
  await shell.getByRole('button', { name: '取消固定' }).click()
  await expect.poll(() => shell.boundingBox()).toEqual(resized)
  await shell.locator('[data-rail-tool="extension:fixture.rail/git"]').click()
  await expect(shell.locator('[id="right-tool-panel-extension:fixture.rail/git"]')).toBeVisible()
  expect(await shell.boundingBox()).toEqual(resized)
  await shell.locator('[data-rail-tool="extension:fixture.rail/files"]').click()
  await expect(query).toHaveValue('README')
  await page.keyboard.press('Escape')
  await page.locator('.workbench-dock-trigger').click()
  await expect(shell).toHaveCSS('opacity', '1')
  await expect.poll(() => shell.boundingBox()).toEqual(resized)

  await page.setViewportSize({ width: 390, height: 360 })
  await expect.poll(async () => {
    const b = (await shell.boundingBox())!
    return b.x >= 8 && b.y >= 8 && b.x + b.width <= 382 && b.y + b.height <= 352
  }).toBe(true)
  await page.setViewportSize(viewport)
  await expect.poll(() => shell.boundingBox()).toEqual(resized)
})

test('floating panel handles accept arrow keys and release capture when a gesture is cancelled', async ({ page }) => {
  await page.goto('/tool-palette.html?rail')
  const shell = page.getByTestId('right-tool-panel-shell')
  const move = shell.getByRole('button', { name: /移动浮动面板/ })
  const size = shell.getByRole('button', { name: /调整浮动面板大小/ })
  const initial = (await shell.boundingBox())!
  const left = initial.x + 3
  const middleY = initial.y + initial.height / 2
  await page.mouse.move(left, middleY)
  await page.mouse.down()
  await page.mouse.move(left - 40, middleY + 40)
  await page.mouse.up()
  expect(await shell.boundingBox()).toEqual({ ...initial, x: initial.x - 40, width: initial.width + 40 })
  const bottom = initial.y + initial.height - 3
  await page.mouse.move(initial.x + 100, bottom)
  await page.mouse.down()
  await page.mouse.move(initial.x + 140, bottom + 40)
  await page.mouse.up()
  const expanded = (await shell.boundingBox())!
  expect(expanded).toEqual({ ...initial, x: initial.x - 40, width: initial.width + 40, height: initial.height + 40 })
  await move.press('ArrowLeft')
  await move.press('ArrowDown')
  await size.press('ArrowLeft')
  await size.press('ArrowDown')
  expect(await shell.boundingBox()).toEqual({
    x: expanded.x - 32, y: expanded.y + 16, width: expanded.width + 16, height: expanded.height + 16,
  })
  await move.hover()
  await page.mouse.down()
  await expect(shell).toHaveAttribute('data-float-gesture', 'move')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  const stopped = await shell.boundingBox()
  await page.mouse.move(30, 45)
  await page.mouse.up()
  expect(await shell.boundingBox()).toEqual(stopped)
  await expect(shell).not.toHaveAttribute('data-float-gesture', 'move')
})
