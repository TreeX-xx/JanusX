import { expect, test } from '@playwright/test'

test('a single pane with the sidebar collapsed can switch sessions and drag the selected session into a split', async ({ page }) => {
  await page.goto('/pane-tabs.html?single&rail')
  const project = page.locator('[data-pane-region="project"]')
  const heading = project.locator('[data-pane-drag-handle]')
  await expect(project.locator('[data-tab-strip]')).toHaveCount(0)
  await heading.press('Enter')
  await page.getByRole('menuitemradio').nth(1).click()
  await expect(heading).toHaveAttribute('data-pane-drag-handle', 'terminal:b')
  const pane = project.locator('[data-pane-id]')
  const bounds = (await pane.boundingBox())!
  await heading.dragTo(pane, { targetPosition: { x: bounds.width - 8, y: bounds.height / 2 } })
  await expect(pane).toHaveCount(2)
  await expect(pane.last().locator('[data-pane-drag-handle]')).toHaveAttribute('data-pane-drag-handle', 'terminal:b')
  await expect(project.locator('[data-tab-strip]')).toHaveCount(0)
})

for (const navigation of ['docked', 'rail']) {
  test(`split panes use local title menus and preserve selection with the sidebar ${navigation}`, async ({ page }) => {
    await page.goto('/pane-tabs.html?' + navigation)
    const panes = page.locator('[data-pane-region="project"] [data-pane-id]')
    const left = panes.first()
    const right = panes.last()
    const title = left.locator('[data-pane-drag-handle]')
    const menu = page.getByRole('menu', { name: 'Pane actions' })
    await expect(panes.locator('[data-pane-heading]')).toHaveCount(2)
    await expect(panes.locator('[data-tab-strip]')).toHaveCount(0)
    await expect(left.locator('[data-pane-heading]')).toHaveCSS('height', '28px')
    await title.press('Enter')
    const choices = menu.getByRole('menuitemradio')
    await expect(choices).toHaveCount(3)
    const selected = menu.getByRole('menuitemradio', { checked: true })
    await expect(selected).toBeFocused()
    const secondName = await choices.nth(1).innerText()
    await choices.nth(1).click()
    await expect(title).toHaveAttribute('data-pane-drag-handle', 'terminal:b')
    await expect(right.locator('[data-pane-drag-handle]')).toHaveAttribute('data-pane-drag-handle', 'browser:d')
    await title.click()
    await expect(selected).toBeFocused()
    await selected.press('Alt+ArrowUp')
    await expect(choices.first()).toContainText(secondName)
    await choices.first().dragTo(choices.last(), { targetPosition: { x: 28, y: 26 } })
    await expect(choices.last()).toContainText(secondName)
    await page.keyboard.press('Escape')
    await expect(title).toBeFocused()
    await expect(menu).toHaveCount(0)
    await right.getByRole('button', { name: /Pane actions/ }).press('Enter')
    await expect(menu.getByRole('menuitemradio')).toHaveCount(2)
    await expect(right).toHaveAttribute('data-focused', 'true')
  })
}

test('holding a pane command shows progress below its label and clears on release', async ({ page }) => {
  await page.goto('/pane-tabs.html?docked')
  const headings = page.locator('[data-pane-heading]')
  await headings.first().getByRole('button').click()
  const merge = page.getByRole('menuitem', { name: /Merge panes/ })
  await merge.focus()
  await page.clock.install()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 100)))

  for (const motion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion: motion })
    await page.keyboard.down('Space')
    try {
      const feedback = await merge.evaluate(el => {
        const line = getComputedStyle(el, '::before')
        return {
          bottom: line.bottom, thickness: line.borderBottomWidth, easing: line.animationTimingFunction,
          overlay: getComputedStyle(el, '::after').content, labelOpacity: getComputedStyle(el.firstElementChild!).opacity,
        }
      })
      expect(feedback).toEqual({
        bottom: '2px', thickness: '2px', easing: motion === 'reduce' ? 'steps(4)' : 'linear',
        overlay: 'none', labelOpacity: '1',
      })
    } finally {
      await page.keyboard.up('Space')
    }
    expect(await merge.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none')
    await expect(headings).toHaveCount(2)
  }
})

test('dragging a pane title previews a move; Escape cancels and a center drop moves the selected content', async ({ page }) => {
  await page.goto('/pane-tabs.html?docked')
  const panes = page.locator('[data-pane-region="project"] [data-pane-id]')
  const source = panes.first().locator('[data-pane-drag-handle]')
  const destination = panes.last()
  const start = (await source.boundingBox())!
  const target = (await destination.boundingBox())!
  async function preview() {
    await page.mouse.move(start.x + 12, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 14 })
    await expect(page.locator('[data-tab-drag-hint]')).toHaveAttribute('data-zone', 'center')
  }
  await preview()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(source).toHaveAttribute('data-pane-drag-handle', 'terminal:a')
  await expect(page.locator('[data-tab-drag-clone]')).toHaveCount(0)
  await preview()
  await page.mouse.up()
  await expect(destination.locator('[data-pane-drag-handle]')).toHaveAttribute('data-pane-drag-handle', 'terminal:a')
  await expect(panes.locator('[data-tab-strip]')).toHaveCount(0)
  await expect(page.getByRole('menu')).toHaveCount(0)
})
