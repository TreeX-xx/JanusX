import { expect, test, type Page } from '@playwright/test'

const preferenceKey = 'janusx-workspace-sidebar'
const collapse = async (page: Page) => {
  await page.getByRole('button', { name: '收起工作区侧栏', exact: true }).click()
  await page.locator('aside').evaluate(async node => {
    await Promise.all(node.getAnimations({ subtree: true })
      .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => undefined)))
  })
}
const saved = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).state, preferenceKey)

test('collapsed project children leave the tab order and the sidebar toggle retains focus', async ({ page }) => {
  await page.goto('/sidebar.html')
  await page.locator('.workspace-sidebar__expanded .ws').first().locator('button').first().focus()
  for (let index = 0; index < 10; index++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => !!document.activeElement?.closest('[aria-hidden="true"], [inert]'))).toBe(false)
  }
  await page.getByRole('button', { name: '收起工作区侧栏' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '展开工作区侧栏' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '收起工作区侧栏' })).toBeFocused()
})

test('wide collapse releases the entire track in the first frame and keeps the tree mounted', async ({ page }) => {
  await page.goto('/sidebar.html?grouped')
  const frames = await page.locator('aside').evaluate(async panel => {
    const main = document.querySelector('[data-terminal-drop-target]')!
    const tree = panel.querySelector('.workspace-sidebar__expanded')
    const width = panel.getBoundingClientRect().width
    const positions: number[] = []
    const toggle = document.querySelector<HTMLButtonElement>('[aria-controls="workspace-sidebar-content"]')!
    toggle.click()
    for (let i = 0; i < 18; i++) {
      await new Promise(requestAnimationFrame)
      positions.push(main.getBoundingClientRect().left)
    }
    return { positions, width, mounted: tree === panel.querySelector('.workspace-sidebar__expanded'), inert: panel.inert, right: panel.getBoundingClientRect().right }
  })
  expect(frames.width).toBeGreaterThan(0)
  expect(frames.positions.every(x => x === 0)).toBe(true)
  expect(frames.inert && frames.mounted).toBe(true)
  expect(frames.right).toBeLessThanOrEqual(0)
  const trigger = page.getByRole('button', { name: '展开工作区侧栏' })
  await trigger.hover()
  await page.mouse.move(1, 180)
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: '设置', exact: true })).toHaveCount(0)
  await trigger.click()
  await expect(page.getByRole('button', { name: '设置', exact: true })).toBeInViewport()
})

test('overflowing workspace lists use neutral scrollbar thumbs in docked and floating sidebars', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 480 })
  for (const theme of ['dark', 'planche', 'white']) {
    await page.goto(`/sidebar.html?many&theme=${theme}`)
    await page.mouse.move(600, 240)
    await expect(page.locator('.workspace-sidebar__expanded .ws')).toHaveCount(24)
    const list = page.locator('.workspace-sidebar__expanded > .overflow-y-auto')
    for (const width of [1100, 1000]) {
      await page.setViewportSize({ width, height: 480 })
      if (width < 1100) await page.locator('[aria-controls="workspace-sidebar-content"]').hover()
      const colors = await list.evaluate(node => {
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'color-mix(in srgb, var(--interaction-accent) 42%, transparent)'
        node.append(probe)
        const colors = {
          actual: getComputedStyle(node, '::-webkit-scrollbar-thumb').backgroundColor,
          neutral: getComputedStyle(probe).backgroundColor,
        }
        probe.remove()
        return colors
      })
      expect(colors.actual).toBe(colors.neutral)
      expect(await list.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
    }
    await page.setViewportSize({ width: 1100, height: 480 })
  }
})

test('remembers all three folding levels and prunes removed projects and groups', async ({ page }) => {
  await page.goto('/sidebar.html?grouped')
  await page.locator('.workspace-sidebar__expanded .ws').first().locator('button').first().click()
  await page.getByRole('button', { name: 'Development', exact: true }).click()
  await collapse(page)
  await page.reload()
  await expect(page.locator('aside')).toHaveAttribute('data-collapsed', 'true')
  await page.getByRole('button', { name: '展开工作区侧栏' }).click()
  await expect(page.getByRole('button', { name: 'Development', exact: true })).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Development', exact: true }).click()
  await expect(page.locator('[data-sidebar-terminal="review"]')).toBeVisible()
  await page.getByRole('button', { name: 'Development', exact: true }).click()
  await page.evaluate(() => {
    const fixture = (window as unknown as { sidebarFixture: { removeWorkspace: (id: string) => void } }).sidebarFixture
    fixture.removeWorkspace('ws-0'); fixture.removeWorkspace('ws-1')
  })
  expect(await saved(page)).toMatchObject({ expandedWorkspaceIds: [], collapsedGroupIds: [] })
})

test('the folder stack reverses with its members and releases them when closed', async ({ page }) => {
  await page.goto('/sidebar.html?grouped&many&groupSize=20')
  const group = page.getByRole('button', { name: 'Development', exact: true })
  const members = page.locator('#workspace-group-members-development')
  const flap = group.locator('svg path').last()
  await expect(group).toHaveAttribute('aria-controls', 'workspace-group-members-development')
  await expect(members.locator('.ws')).toHaveCount(20)
  await expect(flap).not.toHaveCSS('transform', 'none')
  await group.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(members).toHaveAttribute('inert', '')
  await page.keyboard.press('ArrowRight')
  await expect(group).toBeFocused()
  await expect(members).toHaveCSS('opacity', '1')
  await expect(members.locator('.ws')).toHaveCount(20)
  await group.locator('svg').click()
  await expect(flap).toHaveCSS('transform', 'none')
  await expect(members).toHaveCSS('height', '0px')
  await expect(members.locator('.ws')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.keyboard.press('Space')
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await expect(flap).toHaveCSS('transition-property', 'none')
  await expect(members).toHaveCSS('transition-property', 'none')
  await expect(members.locator('.ws[aria-current=true]')).toContainText('JanusX')
})

test('opening a cold group shows members immediately and replaces its loading row when the listing arrives', async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify({ state: {
    collapsedGroupIds: ['development'], expandedWorkspaceIds: ['ws-2'],
  }, version: 0 })), preferenceKey)
  await page.goto('/sidebar.html?grouped&groupSize=3')
  const group = page.getByRole('button', { name: 'Development', exact: true })
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  let finish!: () => void
  const listing = new Promise<void>(resolve => { finish = resolve })
  await page.exposeFunction('waitForListing', () => listing)
  await page.evaluate(() => {
    const list = window.electron.worktree.list
    window.electron.worktree.list = async (id, path) => {
      if (id === 'ws-2') await (window as Window & { waitForListing(): Promise<void> }).waitForListing()
      return list(id, path)
    }
  })
  await group.click()
  const children = page.locator('#workspace-terminals-ws-2')
  await expect(page.locator('#workspace-group-members-development .ws')).toHaveCount(3)
  await expect(children.getByRole('status')).toHaveText('加载中…')
  await expect(children.getByText('暂无终端')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(children.getByRole('status')).toHaveCSS('animation-name', 'none')
  finish()
  await expect(children.getByText('暂无终端')).toBeVisible()
  await expect(children.getByRole('status')).toHaveCount(0)
})

test('a closed folder stack accepts a dropped workspace and keeps its rename menu', async ({ page }) => {
  await page.goto('/sidebar.html?grouped&en')
  const group = page.getByRole('button', { name: 'Development', exact: true })
  const members = page.locator('#workspace-group-members-development')
  await group.click()
  await expect(members.locator('.ws')).toHaveCount(0)
  await page.locator('.workspace-sidebar__expanded .ws').filter({ hasText: 'Documentation' }).dragTo(group)
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  await group.click({ button: 'right' })
  await page.getByRole('button', { name: 'Rename group…' }).click()
  const name = page.getByRole('textbox', { name: 'Group name' })
  await name.fill('Projects')
  await name.press('Enter')
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toHaveAttribute('aria-expanded', 'true')
  await expect(members.locator('.ws')).toHaveCount(3)
  await expect(members.locator('.ws[aria-current=true]')).toContainText('JanusX')
})

test('narrow hover opens the full tree above an unchanged workspace and survives crossing the gap', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 480 })
  await page.goto('/sidebar.html?many')
  const panel = page.locator('aside')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const main = page.locator('[data-terminal-drop-target]')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  const before = await main.boundingBox()
  await trigger.hover()
  await expect(panel).not.toHaveAttribute('inert', '')
  await panel.locator('.ws').first().hover()
  const add = page.getByRole('button', { name: '添加工作区', exact: true })
  const position = await add.boundingBox()
  const last = panel.locator('.ws').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  expect(await add.boundingBox()).toEqual(position)
  expect(await main.boundingBox()).toEqual(before)
  await page.mouse.move(800, 350)
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toHaveAttribute('inert', '')
  await page.setViewportSize({ width: 1280, height: 480 })
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect((await main.boundingBox())!.x).toBeGreaterThan(0)
})

test('narrow keyboard and outside dismissal preserve the wide-window preference', async ({ page }) => {
  await page.goto('/sidebar.html')
  await collapse(page)
  await page.setViewportSize({ width: 1000, height: 680 })
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const panel = page.locator('aside')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await trigger.focus()
  await trigger.press('Enter')
  await expect(panel.getByRole('button', { name: '新建会话', exact: true })).toBeFocused()
  await expect(panel).toHaveCSS('transition-property', 'none')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(panel).toHaveAttribute('inert', '')
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await page.locator('[data-terminal-drop-target]').click({ position: { x: 600, y: 100 } })
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await page.setViewportSize({ width: 1280, height: 680 })
  await expect(panel).not.toHaveAttribute('data-floating')
  await expect(panel).toHaveAttribute('inert', '')
  expect(await saved(page)).toMatchObject({ sidebarCollapsed: true })
})

test('a floating project menu handles Escape before the sidebar and keyboard focus can leave it', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 580 })
  await page.goto('/sidebar.html')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const panel = page.locator('aside')
  await trigger.focus()
  await trigger.press('Enter')
  await panel.locator('.ws').first().getByRole('button', { name: '更多操作' }).click()
  const menu = page.locator('[data-workspace-context-menu]')
  await expect(menu).toBeVisible()
  await menu.hover()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const settings = panel.locator('[data-settings-trigger]')
  await settings.focus()
  await page.keyboard.press('Tab')
  await expect(panel).toHaveAttribute('inert', '')
})

test('selecting a background terminal from the floating tree restores its tab and dismisses the overlay', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 580 })
  await page.goto('/sidebar.html')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  await trigger.click()
  await page.locator('.workspace-sidebar__expanded .ws').nth(1).locator('button').first().click()
  const terminal = page.locator('[data-sidebar-terminal="background"]')
  await terminal.click()
  await expect(page.locator('[data-selected-terminal]')).toHaveText('background')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
})

test('adds and activates a workspace from the floating sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 580 })
  await page.goto('/sidebar.html')
  await page.locator('[aria-controls="workspace-sidebar-content"]').click()
  await page.evaluate(() => {
    delete (window.electron as { workspaceRuntime?: unknown }).workspaceRuntime
    window.electron.dialog.openDirectory = async () => ({ canceled: false, filePaths: ['C:/projects/Added'] })
    window.electron.workspace.create = async input => ({ id: 'added', name: input.name, path: input.path, clis: [], layout: { mode: 'tabs', positions: [] }, createdAt: '' })
  })
  await page.getByRole('button', { name: '添加工作区', exact: true }).click()
  await expect(page.locator('.ws[aria-current="true"]')).toContainText('Added')
})
