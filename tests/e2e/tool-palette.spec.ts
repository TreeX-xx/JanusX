import { expect, test, type Locator } from '@playwright/test'

function menuSurface(menu: Locator) {
  return menu.evaluate(node => {
    const { backgroundColor, borderTopColor, borderTopLeftRadius, boxShadow } = getComputedStyle(node)
    return { backgroundColor, borderTopColor, borderTopLeftRadius, boxShadow }
  })
}

for (const [theme, dockColor, menuColor, hoverColor] of [
  ['planche', 'rgb(239, 228, 197)', 'rgb(243, 235, 215)', 'rgb(234, 224, 200)'],
  ['dark', 'rgb(30, 30, 32)', 'rgb(37, 37, 39)', 'rgba(255, 255, 255, 0.06)'],
  ['white', 'rgb(244, 245, 247)', 'rgb(255, 255, 255)', 'rgb(240, 242, 245)'],
]) {
  test(`tool and workspace menu surfaces resolve in ${theme}`, async ({ page }) => {
    await page.goto(`/tool-palette.html?theme=${theme}&toolbox=1`)
    const files = page.getByRole('region', { name: /文件/ })
    await expect(files).toBeVisible()
    const dock = files.locator('..').locator('..').locator('..')
    await expect(dock).toHaveCSS('background-color', dockColor)
    await page.locator('.ws').filter({ hasText: 'JanusX' }).hover()
    await page.getByRole('button', { name: '更多操作', exact: true }).click()
    const action = page.getByRole('button', { name: /运行配置/ }).last()
    await expect(action).toBeVisible()
    const menu = action.locator('..')
    await expect(menu).toHaveCSS('background-color', menuColor)
    const sidebarSurface = await menuSurface(menu)
    await action.hover()
    await expect(action).toHaveCSS('background-color', hoverColor)
    await page.screenshot({ path: test.info().outputPath(`tool-palette-${theme}.png`) })
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)

    const toolbox = page.getByRole('button', { name: '展开选择要打开的工具', exact: true })
    await toolbox.click()
    const toolMenu = page.getByRole('menu', { name: '工作区工具' })
    const item = toolMenu.getByRole('menuitem', { name: '打开工作区浏览器', exact: true })
    await expect(toolMenu).toBeVisible()
    expect(await menuSurface(toolMenu)).toEqual(sidebarSurface)
    await item.hover()
    await expect(item).toHaveCSS('background-color', hoverColor)
    await page.screenshot({ path: test.info().outputPath(`toolbox-${theme}.png`) })
    await page.mouse.move(10, 200)
    await page.keyboard.press('Tab')
    await expect(item).toBeFocused()
    await expect(item).toHaveCSS('outline-style', 'solid')
    await expect(item).toHaveCSS('background-color', hoverColor)
    await page.keyboard.press('Escape')
    await expect(toolMenu).toHaveCount(0)
    await page.getByRole('button', { name: '会话历史', exact: true }).click()
    await expect(page.getByText('优化文件管理和工作区菜单的视觉层级', { exact: true }).first()).toBeVisible()
    await page.screenshot({ path: test.info().outputPath(`tool-sessions-${theme}.png`) })
  })
}

test('the expanded toolbox shows the bundled Figma mark', async ({ page }, testInfo) => {
  for (const theme of ['planche', 'dark', 'white']) {
    await page.goto(`/tool-palette.html?theme=${theme}&figma=1`)
    await page.locator('button[data-id="tool-menu"]').click()
    const menu = page.getByRole('menu', { name: '工作区工具' })
    const mark = menu.getByRole('menuitem', { name: 'Figma', exact: true }).locator('svg image')
    await expect(mark).toBeVisible()
    for (const plugin of ['blueprint', 'automations', 'repository']) {
      await expect(menu.locator(`image[data-plugin-icon="official.${plugin}"]`)).toBeVisible()
    }
    const fills = await mark.evaluate(async image => {
      const response = await fetch(image.getAttribute('href')!)
      const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml')
      return Array.from(svg.querySelectorAll('path, circle'), shape => shape.getAttribute('fill'))
    })
    expect(fills.sort()).toEqual(['#00B6FF', '#24CB71', '#874FFF', '#FF3737', '#FF7237'])
    await menu.screenshot({ path: testInfo.outputPath(`figma-toolbox-${theme}.png`) })
  }
})

test('sidebar toolbox follows the rail and drops below only when the menu cannot fit beside it', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 760 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/onboarding.html?existing&theme=dark')
  const sidebar = page.locator('aside.workspace-sidebar')
  const toolbox = sidebar.locator('[data-id="tool-menu"]')
  const toggleSidebar = page.locator('[aria-controls="workspace-sidebar-content"]')
  const menu = page.getByRole('menu', { name: '工作区工具' })

  const verifyPosition = async (placement: 'right' | 'below') => {
    await expect(menu).toBeVisible()
    await expect(async () => {
      const [rail, trigger, list] = await Promise.all([sidebar.boundingBox(), toolbox.boundingBox(), menu.boundingBox()])
      expect(list!.width).toBe(210)
      expect(list!.x).toBeCloseTo(placement === 'right' ? rail!.x + rail!.width + 6 : trigger!.x, 0)
      expect(list!.y).toBeCloseTo(placement === 'right' ? trigger!.y : trigger!.y + trigger!.height + 4, 0)
      expect(list!.x + list!.width).toBeLessThanOrEqual(page.viewportSize()!.width - 8)
      expect(list!.y + list!.height).toBeLessThanOrEqual(page.viewportSize()!.height - 8)
    }).toPass({ timeout: 3000 })
  }

  const idle = await toolbox.evaluate(node => getComputedStyle(node).backgroundColor)
  await toolbox.click()
  await page.mouse.move(900, 640)
  await verifyPosition('right')
  await expect(toolbox).not.toHaveCSS('background-color', idle)
  await page.screenshot({ path: testInfo.outputPath('expanded.png') })
  await page.keyboard.press('Escape')
  await expect(toolbox).toBeFocused()
  await expect(toolbox).toHaveCSS('background-color', idle)

  await toggleSidebar.click()
  await expect(sidebar).toHaveAttribute('data-compact', 'true')
  await toolbox.press('ArrowDown')
  await verifyPosition('right')
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath('folded.png') })

  await page.setViewportSize({ width: 680, height: 640 })
  await expect(menu).toHaveCount(0)
  await toggleSidebar.click()
  await toolbox.click()
  await verifyPosition('right')
  await page.setViewportSize({ width: 390, height: 640 })
  await verifyPosition('below')
  await page.screenshot({ path: testInfo.outputPath('narrow.png') })
  await page.setViewportSize({ width: 390, height: Math.ceil((await menu.boundingBox())!.y) + 48 })
  await expect.poll(() => menu.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
  await menu.locator('[data-id="markdown"]').click()
  await expect(menu).toHaveCount(0)
  await expect(toolbox).toHaveAttribute('aria-expanded', 'false')
})
