import { expect, test } from '@playwright/test'

for (const axis of ['x', 'y']) {
  test(`SuperAgent and conversation resize with a mouse-only Mac drag on ${axis}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: axis === 'x' ? 1460 : 820, height: 870 })
    await page.goto('/global-tools.html?companion&sidebar&chat')
    await page.getByRole('button', { name: 'Collapse tools', exact: true }).click()
    await page.locator('[data-superagent-entry]').click({ modifiers: ['Shift'] })
    const pair = page.locator('[data-agent-pair]')
    const divider = pair.locator(`:scope > div > [role=separator][data-resize-axis="${axis}"]`)
    await expect(divider).toHaveAttribute('aria-valuenow', '50')
    const before = (await divider.boundingBox())!
    const coord = axis === 'x' ? 'x' : 'y'
    const point = (delta: number) => ({
      clientX: before.x + before.width / 2 + (axis === 'x' ? delta : 0),
      clientY: before.y + before.height / 2 + (axis === 'y' ? delta : 0),
    })
    // Electron can report a side button before the left press and throughout the drag.
    await divider.dispatchEvent('mousedown', { button: 0, buttons: 9, ...point(0) })
    await page.evaluate(p => window.dispatchEvent(new MouseEvent('mousemove', { buttons: 8, ...p })), point(-50))
    await expect(divider).toHaveAttribute('data-resizing', 'true')
    await expect.poll(async () => (await divider.boundingBox())![coord]).toBeCloseTo(before[coord] - 50, 0)
    await page.evaluate(([move, up]) => {
      window.dispatchEvent(new MouseEvent('mousemove', { buttons: 8, ...move }))
      window.dispatchEvent(new MouseEvent('mouseup', { button: 0, buttons: 8, ...up }))
    }, [point(-65), point(-100)])
    await expect(divider).toHaveAttribute('data-resizing', 'false')
    await page.mouse.move(100, 90)
    await expect.poll(async () => (await divider.boundingBox())![coord]).toBeCloseTo(before[coord] - 100, 0)
    await divider.dblclick()
    await expect(divider).toHaveAttribute('aria-valuenow', '50')
  })

  test(`Resize handles follow the pointer and reset on the ${axis} axis`, async ({ page }) => {
    const columns = axis === 'x'
    await page.goto('/pane-tabs.html' + (columns ? '' : '?vertical'))
    const handle = page.locator(`[data-resize-axis="${axis}"]`).first()
    const dimension = columns ? 'width' : 'height'
    await expect(handle).toHaveCSS('cursor', columns ? 'col-resize' : 'row-resize')
    const at = (position: number) => columns ? { x: 4, y: position } : { x: position, y: 4 }
    await handle.hover({ position: at(120) })
    await expect(handle).toHaveCSS('opacity', '0.52', { pseudo: 'before' })
    await expect(handle).toHaveCSS('background-image', /radial-gradient.*120px/, { pseudo: 'before' })
    await handle.hover({ position: at(240) })
    await expect(handle).toHaveCSS('background-image', /radial-gradient.*240px/, { pseudo: 'before' })
    await expect(handle).toHaveCSS('transition-property', 'opacity', { pseudo: 'before' })
    await page.mouse.down()
    await expect(handle).toHaveCSS('opacity', '0.84', { pseudo: 'before' })
    await page.mouse.up()
    await expect(handle).toHaveCSS('opacity', '0.52', { pseudo: 'before' })
    await page.mouse.down()
    await page.mouse.move(5, 5)
    await expect(handle).toHaveCSS('opacity', '0.84', { pseudo: 'before' })
    await expect(handle).toHaveCSS(dimension, '1px', { pseudo: 'after' })
    await expect(handle).toHaveAttribute('aria-valuenow', '15')
    await page.mouse.up()
    await expect(handle).toHaveCSS('opacity', '0', { pseudo: 'before' })
    await expect(handle).toHaveCSS(dimension, '1px', { pseudo: 'after' })
    await expect(handle).toHaveCSS('opacity', '0.18', { pseudo: 'after' })
    await handle.press('End')
    await expect(handle).toHaveAttribute('aria-valuenow', '85')
    await handle.dblclick()
    await expect(handle).toHaveAttribute('aria-valuenow', '50')
  })
}

test('divider feedback respects motion preferences without hiding the drag position', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/pane-tabs.html')
  const handle = page.locator('[data-resize-axis="x"]').first()
  await handle.hover()
  await expect(handle).toHaveCSS('transition-duration', '0s', { pseudo: 'before' })
  await expect(handle).toHaveCSS('opacity', '0.52', { pseudo: 'before' })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => { document.documentElement.dataset.memorySaver = 'true' })
  await expect(handle).toHaveCSS('transition-duration', '0s', { pseudo: 'before' })
})

for (const file of ['notes.md', 'test.html']) {
  test(`viewer divider captures drags from outside the visible line in ${file}`, async ({ page }) => {
    await page.goto('/editor-preview.html')
    const divider = page.locator('.viewer-divider:visible')
    await expect(divider).toBeVisible()
    if (file.endsWith('html')) {
      await page.evaluate(name => (window as any).previewHarness.open(name, '<p>Preview</p>'), file)
      await expect(page.locator('.filetab[data-active=true]')).toContainText(file)
    }
    const box = (await divider.boundingBox())!
    await page.mouse.move(box.x - 2, box.y + 80)
    await page.mouse.down()
    await page.mouse.move(1250, 300)
    await expect(divider).toHaveAttribute('aria-valuenow', '80')
    await expect(divider).toHaveAttribute('data-resizing', 'true')
    await page.mouse.up()
    await page.mouse.move(20, 300)
    await expect(divider).toHaveAttribute('data-resizing', 'false')
    await expect(divider).toHaveAttribute('aria-valuenow', '80')
    await divider.press('Home')
    await expect(divider).toHaveAttribute('aria-valuenow', '20')
  })
}

test('usage divider tracks the mouse outside the drawer and cancels on window blur', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/pane-tabs.html?single&usage')
  await page.getByRole('button', { name: 'Toggle usage panel', exact: true }).click()
  const panel = page.getByRole('region', { name: 'Usage', exact: true })
  const handle = panel.getByRole('separator')
  await handle.hover()
  const box = (await handle.boundingBox())!
  const height = (await panel.boundingBox())!.height
  await page.mouse.down()
  await page.mouse.move(box.x + 30, box.y + box.height / 2 - 40)
  await expect.poll(async () => (await panel.boundingBox())!.height).toBeCloseTo(height + 40, 0)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.move(box.x + 50, box.y + 50)
  await page.mouse.up()
  await expect(handle).toHaveAttribute('data-resizing', 'false')
  expect((await panel.boundingBox())!.height).toBeCloseTo(height + 40, 0)
})

test('pinned inspector divider keeps the new width after release', async ({ page }) => {
  await page.goto('/tool-palette.html?panel=360')
  const shell = page.getByTestId('right-tool-panel-shell')
  const handle = shell.getByRole('separator')
  await expect(shell).toHaveCSS('width', '360px')
  await handle.hover()
  const box = (await handle.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + 100)
  await expect(handle).toHaveCSS('opacity', '0.84', { pseudo: 'before' })
  await page.mouse.up()
  await page.mouse.move(100, 100)
  await expect(shell).toHaveCSS('width', '420px')
  await expect(handle).toHaveCSS('opacity', '0', { pseudo: 'before' })
})
