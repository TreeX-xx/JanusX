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
    await page.goto(`/tool-palette.html?rail&theme=${theme}&toolbox=1`)
    const files = page.getByRole('region', { name: /Files/ })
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
    expect(await menuSurface(toolMenu)).toEqual({ ...sidebarSurface, borderTopLeftRadius: '12px' })
    await item.hover()
    await expect(item).toHaveCSS('background-color', hoverColor)
    await page.screenshot({ path: test.info().outputPath(`toolbox-${theme}.png`) })
    await page.mouse.move(10, 200)
    await page.keyboard.press('Tab')
    await expect(toolMenu.locator('button:enabled').first()).toBeFocused()
    await item.focus()
    await expect(item).toHaveCSS('outline-style', 'solid')
    await expect(item).toHaveCSS('background-color', hoverColor)
    await page.keyboard.press('Escape')
    await expect(toolMenu).toHaveCount(0)
    await page.getByRole('button', { name: '会话历史', exact: true }).click()
    await expect(page.getByText('优化文件管理和工作区菜单的视觉层级', { exact: true }).first()).toBeVisible()
    await page.screenshot({ path: test.info().outputPath(`tool-sessions-${theme}.png`) })
  })
}

test('the expanded toolbox shows the bundled Figma mark and distinct Blueprint icons', async ({ page }, testInfo) => {
  for (const theme of ['planche', 'dark', 'white']) {
    await page.goto(`/tool-palette.html?theme=${theme}&figma=1`)
    await page.locator('button[data-id="tool-menu"]').click()
    const menu = page.getByRole('menu', { name: '工作区工具' })
    await expect(menu.locator('[data-id="fork-review"]')).toHaveAccessibleName(/分叉审查/)
    const mark = menu.getByRole('menuitem', { name: 'Figma', exact: true }).locator('svg image')
    await expect(mark).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: /^(Repository|仓库)$/ })).toHaveCount(1)
    for (const [plugin, count] of Object.entries({ blueprint: 2, automations: 1, repository: 1 })) {
      const icons = menu.locator(`image[data-plugin-icon="official.${plugin}"]`)
      await expect(icons).toHaveCount(count)
      for (const icon of await icons.all()) await expect(icon).toBeVisible()
    }
    const blueprintIcon = (name: string) => menu.getByRole('menuitem', { name, exact: true })
      .locator('image[data-plugin-icon="official.blueprint"]').getAttribute('href')
    const legacy = await blueprintIcon('蓝图')
    const plus = await blueprintIcon('蓝图 Plus')
    expect(legacy).toBeTruthy()
    expect(plus).toBeTruthy()
    expect(plus).not.toBe(legacy)
    const fills = await mark.evaluate(async image => {
      const response = await fetch(image.getAttribute('href')!)
      const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml')
      return Array.from(svg.querySelectorAll('path, circle'), shape => shape.getAttribute('fill'))
    })
    expect(fills.sort()).toEqual(['#00B6FF', '#24CB71', '#874FFF', '#FF3737', '#FF7237'])
    await menu.screenshot({ path: testInfo.outputPath(`figma-toolbox-${theme}.png`) })
  }
})

test('a single titlebar toolbox expands left and works independently of the sidebar', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/onboarding.html?existing&theme=dark')
  const toolbox = page.locator('[data-id="tool-menu"]')
  const menu = page.getByRole('menu', { name: '工作区工具' })
  await expect(page.locator('aside.workspace-sidebar [data-id="tool-menu"]')).toHaveCount(0)
  await expect(toolbox).toHaveCount(1)
  await expect(toolbox).toHaveCSS('width', '32px')
  const button = await toolbox.boundingBox()
  const glyph = await toolbox.locator('svg').boundingBox()
  await toolbox.click()
  await expect(toolbox).toHaveCSS('width', '94px')
  await expect(menu).toBeVisible()
  const expanded = await toolbox.locator('svg').boundingBox()
  expect(expanded!.x + expanded!.width / 2).toBeCloseTo(glyph!.x + glyph!.width / 2, 0)
  const box = await menu.boundingBox()
  expect(box!.x + box!.width).toBeCloseTo(button!.x + button!.width, 0)
  await page.screenshot({ path: testInfo.outputPath('expanded.png') })
  await page.keyboard.press('Escape')
  await expect(toolbox).toBeFocused()
  await expect(toolbox).toHaveCSS('width', '32px')
  await page.locator('[aria-controls="workspace-sidebar-content"]').click()
  await toolbox.press('ArrowDown')
  await expect(menu.locator('button:enabled').first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(menu.locator('button:enabled').last()).toBeFocused()
  await page.setViewportSize({ width: 390, height: 330 })
  await expect.poll(() => menu.evaluate(node => node.getBoundingClientRect().right <= innerWidth - 8)).toBe(true)
  await page.setViewportSize({ width: 390, height: 150 })
  await expect.poll(() => menu.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
  await menu.locator('[data-id="markdown"]').click()
  await expect(menu).toHaveCount(0)
  await expect(toolbox).toHaveAttribute('aria-expanded', 'false')
})
