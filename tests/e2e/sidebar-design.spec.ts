import { expect, test, type Page } from '@playwright/test'

async function fixtureState(page: Page) {
  return page.evaluate(() => (window as unknown as { sidebarFixture: { state: () => { workspace: string; terminal: string; pane: string; tab: string; terminals: number; scope: string } } }).sidebarFixture.state())
}

async function revealBranch(page: Page, path: string) {
  const disclosure = page.locator('[data-branch-disclosure="' + path + '"]')
  if (await disclosure.getAttribute('aria-expanded') === 'false') await disclosure.click()
}

async function expandFirst(page: Page) {
  await page.locator('.workspace-sidebar__expanded .ws').first().locator('button').first().click()
  await expect(page.locator('[data-sidebar-terminal="review"]')).toBeVisible()
  // Native HTML drag is cancelled if the expanding ancestor moves during dragstart.
  await page.locator('.workspace-sidebar__expanded').evaluate(async node => {
    await Promise.all(node.getAnimations({ subtree: true })
      .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => undefined)))
  })
}

test('sidebar clicks focus the existing pane and follow the terminal checkout', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  await page.locator('[data-sidebar-terminal="feature-cli"]').click()
  expect(await fixtureState(page)).toMatchObject({ workspace: 'ws-0', terminal: 'feature-cli', pane: 'right', tab: 'terminal:feature-cli', terminals: 3, scope: 'C:/projects/JanusX-sidebar' })
  await revealBranch(page, 'C:/projects/JanusX')
  const shell = page.locator('[data-sidebar-terminal="shell"]')
  await shell.focus()
  await page.keyboard.press('Enter')
  expect(await fixtureState(page)).toMatchObject({ terminal: 'shell', pane: 'left', tab: 'terminal:shell', scope: 'C:/projects/JanusX' })
  await page.locator('[data-sidebar-terminal="review"]').focus()
  await page.keyboard.press('Space')
  expect(await fixtureState(page)).toMatchObject({ terminal: 'review', pane: 'left', terminals: 3 })
})

test('the branch icon folds its sessions without moving the label or switching checkouts', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  const row = page.getByRole('button', { name: 'C:/projects/JanusX-sidebar', exact: true })
  const label = row.getByText('feature/sidebar-design', { exact: true })
  const toggle = row.getByRole('button', { name: 'feature/sidebar-design 的会话', exact: true })
  const fork = toggle.locator('svg > g')
  const tipX = () => fork.locator('circle').evaluate(circle => circle.getBoundingClientRect().x)
  const terminal = page.locator('[data-sidebar-terminal="feature-cli"]')
  const collapsedX = await tipX()
  const labelBounds = await label.boundingBox()
  await expect(toggle.locator('..').locator('svg')).toHaveCount(1)
  await expect(toggle).toHaveCSS('width', '24px')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(fork).toHaveCSS('transition-property', 'transform')

  await toggle.press('Space')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(terminal).toBeVisible()
  await expect.poll(tipX).toBeGreaterThan(collapsedX + 3)
  expect(await label.boundingBox()).toEqual(labelBounds)
  expect((await fixtureState(page)).scope).toBe('C:/projects/JanusX')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(fork).toHaveCSS('transition-duration', '0s')
  await toggle.press('Enter')
  await expect(terminal).toHaveCount(0)
  await expect(toggle).toBeFocused()
  expect(await tipX()).toBeCloseTo(collapsedX, 2)
})

test('background terminal restores its workspace and can return to the prior pane', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  await page.locator('.workspace-sidebar__expanded .ws').nth(1).locator('button').first().click()
  await page.locator('[data-sidebar-terminal="background"]').click()
  expect(await fixtureState(page)).toMatchObject({ workspace: 'ws-1', terminal: 'background', tab: 'terminal:background', terminals: 1, scope: 'C:/projects/Agent runtime' })
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  await page.locator('[data-sidebar-terminal="feature-cli"]').click()
  expect(await fixtureState(page)).toMatchObject({ workspace: 'ws-0', terminal: 'feature-cli', pane: 'right', terminals: 3 })
})

test('hover and keyboard reveal actions without moving the project name', async ({ page }) => {
  await page.goto('/sidebar.html?hosted')
  const row = page.locator('.workspace-sidebar__expanded .ws').first()
  const name = row.getByText('JanusX', { exact: true })
  await page.mouse.move(600, 600)
  const before = await name.boundingBox()
  await row.hover()
  await expect(row.locator('.lucide-folder')).toBeVisible()
  await expect(row.locator('img')).toHaveCount(0)
  await expect(page.locator('body')).not.toHaveAttribute('data-avatar-requested', 'true')
  await expect(row.getByRole('button', { name: '更多操作' })).toHaveCSS('opacity', '1')
  expect(await name.boundingBox()).toEqual(before)
  await page.mouse.move(600, 600)
  const more = row.getByRole('button', { name: '更多操作' })
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '运行配置…', exact: true })).toBeVisible()
  const buttonBox = (await more.boundingBox())!
  const menuBox = (await page.locator('[data-workspace-context-menu]').boundingBox())!
  expect(menuBox.x).toBeGreaterThan(buttonBox.x + buttonBox.width)
  expect(menuBox.y).toBeCloseTo(buttonBox.y, 0)
})

test('workspace folders preview children and selecting the name opens that workspace', async ({ page }) => {
  await page.goto('/sidebar.html')
  const row = page.locator('.workspace-sidebar__expanded .ws').nth(1)
  const folder = row.locator('button[aria-controls]')
  const closedIcon = folder.locator('.lucide-folder')
  const openIcon = folder.locator('.lucide-folder-open')
  const children = page.locator('#workspace-terminals-ws-1')
  await expect(closedIcon).toHaveCSS('opacity', '1')
  await expect(openIcon).toHaveCSS('opacity', '0')
  await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  await expect(openIcon).toHaveCSS('opacity', '1')
  await expect(closedIcon).toHaveCSS('opacity', '0')
  expect((await fixtureState(page)).workspace).toBe('ws-0')
  await row.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('ArrowRight')
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  expect((await fixtureState(page)).workspace).toBe('ws-0')
  await page.keyboard.press('ArrowLeft')
  await expect(closedIcon).toHaveCSS('opacity', '1')
  await expect(children).toHaveCSS('opacity', '0')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(openIcon).toHaveCSS('transition-property', 'none')
  await expect(children).toHaveCSS('transition-property', 'none')
  await row.getByText('Agent runtime', { exact: true }).click()
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  await expect(openIcon).toHaveCSS('opacity', '1')
  expect((await fixtureState(page)).workspace).toBe('ws-1')
  await expect(page.locator('[data-sidebar-terminal="background"]')).toBeVisible()
})

test('worktree actions share the count slot and leave checkout selection alone', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  const row = page.getByRole('button', { name: 'C:/projects/JanusX-sidebar', exact: true })
  const branch = row.getByText('feature/sidebar-design', { exact: true })
  const before = await branch.boundingBox()
  await row.hover()
  const more = row.getByRole('button', { name: 'feature/sidebar-design · 更多操作' })
  await more.focus()
  await page.keyboard.press('Enter')
  const menu = page.getByRole('dialog', { name: 'feature/sidebar-design · 更多操作' })
  await expect(menu.getByRole('button', { name: '合并' })).toBeFocused()
  await expect(menu.getByRole('button', { name: '删除任务盘' })).toBeVisible()
  expect(await branch.boundingBox()).toEqual(before)
  expect((await fixtureState(page)).scope).toBe('C:/projects/JanusX')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(more).toBeFocused()
})

test('terminal drag keeps its existing transfer identity without selecting it', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  await page.locator('[data-sidebar-terminal="feature-cli"]').dragTo(page.locator('[data-terminal-drop-target]'))
  expect(await fixtureState(page)).toMatchObject({ terminal: 'review', pane: 'left', terminals: 3, droppedTerminal: 'feature-cli' })
})

for (const theme of ['planche', 'dark', 'white']) {
  test(`sidebar distinguishes terminal selection from hover and stays compact in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 })
    await page.goto(`/sidebar.html?theme=${theme}`)
    await expandFirst(page)
    await page.mouse.move(600, 600)
    const sidebar = page.locator('aside')
    expect(await sidebar.locator('.workspace-sidebar__expanded').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
    const current = sidebar.locator('[data-sidebar-terminal="review"]')
    await current.click()
    const selectedFill = await current.evaluate(node => getComputedStyle(node).backgroundColor)
    const clear = 'rgba(0, 0, 0, 0)'
    expect(selectedFill).not.toBe(clear)
    await expect(current).toHaveCSS('font-family', await sidebar.evaluate(node => getComputedStyle(node).fontFamily))
    const branch = sidebar.getByRole('button', { name: 'C:/projects/JanusX', exact: true })
    const disclosure = branch.locator('[data-branch-disclosure]')
    const idleInk = await disclosure.evaluate(node => getComputedStyle(node).color)
    await branch.hover()
    await expect(disclosure).not.toHaveCSS('color', idleInk)
    for (const target of [
      branch, disclosure,
      sidebar.locator('[data-sidebar-terminal="shell"]'), sidebar.locator('.ws').nth(1),
      sidebar.getByRole('button', { name: '会话历史', exact: true }), sidebar.locator('[data-id="tool-menu"]'),
    ]) {
      await target.hover()
      await expect(target).toHaveCSS('background-color', clear)
      await expect(current).toHaveCSS('background-color', selectedFill)
      await expect(current).toHaveAttribute('aria-current', 'true')
    }
    await page.mouse.move(600, 600)
    await sidebar.screenshot({ path: test.info().outputPath(`sidebar-${theme}.png`) })
    await page.getByRole('button', { name: '收起工作区侧栏' }).click()
    await expect(sidebar).toHaveAttribute('data-collapsed', 'true')
    await page.getByRole('button', { name: '展开工作区侧栏' }).click()
    await expect(sidebar).toHaveAttribute('data-collapsed', 'false')
  })
}

for (const theme of ['dark', 'planche', 'white']) {
  test(`sidebar navigation feedback uses neutral colors in ${theme}`, async ({ page }) => {
    await page.goto(`/sidebar.html?theme=${theme}`)
    const sidebar = page.locator('aside')
    const neutral = await sidebar.evaluate(node => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--interaction-accent)'
      node.append(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    })
    const row = page.locator('.workspace-sidebar__expanded .ws').first()
    await row.focus()
    await expect(row).toHaveCSS('outline-color', neutral)
    await expect(row).toHaveCSS('outline-style', 'solid')
    await sidebar.screenshot({ path: test.info().outputPath('expanded-focus.png'), animations: 'disabled' })
    for (const presentation of ['docked', 'floating']) {
      if (presentation === 'floating') {
        await page.setViewportSize({ width: 1000, height: 720 })
        await page.locator('[aria-controls="workspace-sidebar-content"]').click()
      }
      const rows = page.locator('.workspace-sidebar__expanded .ws')
      const source = rows.first()
      const target = rows.nth(1)
      const transfer = await page.evaluateHandle(() => new DataTransfer())
      await source.dispatchEvent('dragstart', { dataTransfer: transfer })
      const rect = (await target.boundingBox())!
      await target.dispatchEvent('dragover', { dataTransfer: transfer, clientY: rect.y + 1 })
      await expect(target.locator(':scope > .pointer-events-none')).toHaveCSS('background-color', neutral)
      await sidebar.screenshot({ path: test.info().outputPath(`${presentation}-insertion.png`), animations: 'disabled' })
      await target.dispatchEvent('dragover', { dataTransfer: transfer, clientY: rect.y + rect.height / 2 })
      const tint = await target.evaluate(node => {
        const probe = document.createElement('span')
        probe.style.background = 'color-mix(in srgb, var(--interaction-accent) 10%, transparent)'
        node.append(probe)
        const color = getComputedStyle(probe).backgroundColor
        probe.remove()
        return color
      })
      await expect(target).toHaveCSS('background-color', tint)
      await sidebar.screenshot({ path: test.info().outputPath(`${presentation}-group.png`), animations: 'disabled' })
      await source.dispatchEvent('dragend', { dataTransfer: transfer })
      await transfer.dispose()
    }
  })
}
