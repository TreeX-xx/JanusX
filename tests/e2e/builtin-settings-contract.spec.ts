import { expect, test } from '@playwright/test'

test('settings pages have one page title, including the plugin directory', async ({ page }) => {
  await page.goto('/settings.html')
  const dialog = page.locator('[data-workbench-settings]')
  const header = dialog.locator(':scope > section > header')
  const tabs = dialog.locator('nav [data-tab]')
  await expect(header.getByRole('heading', { name: '通用', exact: true })).toBeVisible()
  for (const tab of await tabs.all()) {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    if (await tab.getAttribute('data-tab') === 'plugins') {
      await expect(header).toHaveCount(0)
      await expect(dialog.locator('[data-plugin-settings] header h2')).toBeVisible()
    } else {
      await expect(header).toHaveText(await header.getByRole('heading', { level: 2 }).innerText())
    }
  }
})

test('settings tabs keep the same title and content origin at desktop and narrow widths', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings.html')
  const settings = page.locator('[data-workbench-settings]')
  const tabs = settings.locator('nav [data-tab]')
  await expect(tabs.first()).toBeVisible()
  const entries = await tabs.evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute('data-tab')!, label: node.textContent! })))
  expect(entries.map(tab => tab.id)).toContain('team') // Exercise the gated collaboration page too.

  const heading = settings.locator('header h2').first()
  const main = settings.locator('main[data-jx-settings-scroll]')
  for (const width of [1440, 640]) {
    await page.setViewportSize({ width, height: 900 })
    const origin = (await heading.boundingBox())!
    for (const { id, label } of entries) {
      if (width === 1440) await settings.locator(`nav [data-tab="${id}"]`).click()
      else {
        await settings.getByRole('combobox', { name: '设置分类' }).click()
        await page.getByRole('option', { name: label, exact: true }).click()
      }
      const content = main.locator(':scope > :first-child:not([role="status"])')
      await expect(content, id).toBeVisible()
      await expect(content, id).toHaveAttribute('data-jx-settings-layout', /^(form|wide)$/)
      const layout = await content.getAttribute('data-jx-settings-layout')
      const title = (await heading.boundingBox())!
      const box = (await content.boundingBox())!
      expect(Math.abs(title.x - origin.x), id).toBeLessThan(1)
      expect(Math.abs(title.y - origin.y), id).toBeLessThan(1)
      expect(Math.abs(box.x - title.x), id).toBeLessThan(1)
      if (width === 1440) {
        if (layout === 'form') expect(box.width, id).toBeCloseTo(736, 0)
        else expect(box.width, id).toBeGreaterThan(736)
      }
      expect(await main.evaluate(node => node.scrollWidth <= node.clientWidth), id).toBe(true)
    }
  }
})
