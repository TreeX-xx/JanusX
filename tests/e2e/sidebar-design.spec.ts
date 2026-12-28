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

test('sidebar reveals Add across the panel and Blueprint only for the targeted or selected project', async ({ page }) => {
  await page.goto('/sidebar.html?blueprint')
  const add = page.locator('[data-onboarding="add-workspace"]')
  const first = page.locator('[data-workspace-blueprint="ws-0"]')
  const second = page.locator('[data-workspace-blueprint="ws-1"]')
  const name = page.locator('.ws').getByText('JanusX', { exact: true })
  const outside = page.locator('[data-terminal-drop-target]')
  await outside.hover()
  await expect(add).toHaveCSS('opacity', '0')
  await expect(first).toHaveCSS('opacity', '0')
  const bounds = await name.boundingBox()
  await page.locator('[data-new-session-entry]').hover()
  await expect(add).toHaveCSS('opacity', '1')
  await expect(first).toHaveCSS('opacity', '0')
  await name.hover()
  await expect(first).toHaveCSS('opacity', '1')
  await expect(second).toHaveCSS('opacity', '0')
  expect(await name.boundingBox()).toEqual(bounds)
  await page.locator('.ws').getByText('Agent runtime').hover()
  await expect(first).toHaveCSS('opacity', '0')
  await expect(second).toHaveCSS('opacity', '1')
  await outside.hover()
  await expect(add).toHaveCSS('opacity', '0')
  await expect(second).toHaveCSS('opacity', '0')
  await add.focus()
  await page.keyboard.press('Tab')
  await expect(add).toHaveCSS('opacity', '1')
  await expect(first).toHaveCSS('opacity', '1')
  await first.click()
  await outside.hover()
  await expect(first).toHaveAttribute('aria-current', 'true')
  await expect(first).toHaveCSS('opacity', '1')
  await expect(add).toHaveCSS('opacity', '0')
})

test('Add remains available without projects and during the guided tour', async ({ page }) => {
  const add = page.locator('[data-onboarding="add-workspace"]')
  await page.goto('/sidebar.html?tour')
  await expect(add).toHaveCSS('opacity', '1')
  await page.goto('/sidebar.html')
  await expect(add).toHaveCSS('opacity', '0')
  await page.evaluate(() => {
    for (const id of ['ws-0', 'ws-1', 'ws-2']) (window as any).sidebarFixture.removeWorkspace(id)
  })
  await expect(add).toHaveCSS('opacity', '1')
})

test.describe('non-hover sidebar', () => {
  test.use({ hasTouch: true })
  test('exposes both actions directly', async ({ page }) => {
    await page.goto('/sidebar.html?blueprint')
    await expect(page.locator('[data-onboarding="add-workspace"]')).toHaveCSS('opacity', '1')
    await expect(page.locator('[data-workspace-blueprint="ws-1"]')).toHaveCSS('opacity', '1')
  })
})

test('six worktree sessions renumber on close, preview without navigation and reset on native selection', async ({ page }) => {
  await page.goto('/sidebar.html?recognition')
  await expandFirst(page)
  const rows = page.locator('[data-sidebar-terminal]')
  const fifth = page.locator('[data-sidebar-terminal="fifth"]')
  const sixth = page.locator('[data-sidebar-terminal="sixth"]')
  await expect(page.locator('[data-recent-session]')).toHaveCount(4)
  await expect(page.locator('[data-recent-session="session:native-sixth"]')).toHaveCount(0)
  await expect(page.locator('[data-recent-session="session:native-third"]')).toContainText('终端焦点')
  await expect(sixth).toHaveAccessibleName('06 安装包签名')
  await expect(rows.nth(1)).toHaveAccessibleName('02 Codex')
  await expect(fifth).toHaveAccessibleName('05 侧栏动画')
  await fifth.hover()
  const preview = page.getByRole('tooltip')
  await expect(preview).toContainText('继续检查折叠时的闪动')
  await expect(preview.locator('time')).toBeVisible()
  expect((await fixtureState(page)).terminal).toBe('review')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await page.mouse.move(600, 500)
  await fifth.focus()
  await expect(preview).toContainText('侧栏动画')
  await page.evaluate(() => (window as any).recognition.change())
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1)).toHaveAccessibleName('02 终端焦点')
  await expect(rows.last()).toHaveAccessibleName('05 安装包签名')
  await page.evaluate(() => (window as any).recognition.reset())
  await expect(fifth).toHaveAccessibleName('04 Codex')
  await expect(preview).not.toContainText('继续检查折叠时的闪动')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '收起工作区侧栏' }).click()
  const calls = () => page.evaluate(() => (window as any).recognition.calls.length)
  const count = await calls()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect(await calls()).toBe(count)
  await page.getByRole('button', { name: '展开工作区侧栏' }).click()
  await expect(fifth).toHaveAccessibleName('04 Codex')
})

test('fork guides follow adjacent sessions without changing drag order or crossing worktrees', async ({ page }) => {
  await page.goto('/sidebar.html?forks')
  await expandFirst(page)
  const row = (id: string) => page.locator('[data-sidebar-terminal="' + id + '"]')
  const branch = row('incremental')
  const nested = row('filter')
  const sibling = row('batch')
  await expect(branch).toHaveAccessibleName('02 增量索引')
  await expect(branch).toHaveAccessibleDescription(/分叉自「优化工作区搜索」.*主线/)
  await expect(branch.locator('[data-segment="join"]')).toBeVisible()
  await expect(branch.locator('.lucide-star')).toBeVisible()
  await expect(branch.locator('[data-preset]')).toHaveCount(0)
  await expect(nested).toHaveAttribute('data-fork-depth', '2')
  await expect(nested.locator('[data-segment="line"]')).toBeVisible()
  await expect(sibling.locator('[data-segment="end"]')).toBeVisible()
  await expect(sibling.getByRole('img')).toBeVisible()
  expect(await branch.getByText('增量索引', { exact: true }).evaluate(el => el.getBoundingClientRect().x))
    .toBeGreaterThan(await row('review').getByText('优化工作区搜索', { exact: true }).evaluate(el => el.getBoundingClientRect().x))
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  const separate = row('feature-cli')
  await expect(separate.getByText('分叉自「优化工作区搜索」')).toBeVisible()
  await expect(separate.locator('[data-segment]')).toHaveCount(0)
  await sibling.dragTo(row('shell'), { targetPosition: { x: 40, y: 24 } })
  await expect(sibling).toHaveAccessibleName('05 合并连续保存事件')
  await expect(sibling.getByText('分叉自「优化工作区搜索」')).toBeVisible()
  await expect(branch.locator('[data-segment="end"]')).toBeVisible()
  await expect(nested.locator('[data-segment="line"]')).toHaveCount(0)
  await expect(row('review')).toHaveAttribute('aria-current', 'true')
  await sibling.dragTo(row('shell'), { targetPosition: { x: 40, y: 3 } })
  await expect(sibling).toHaveAccessibleName('04 合并连续保存事件')
  await expect(sibling).toHaveAttribute('data-fork-depth', '1')
  await expect(sibling.getByText('分叉自「优化工作区搜索」')).toHaveCount(0)
})

test('session drag changes only sidebar positions and keeps numbering consecutive', async ({ page }) => {
  await page.goto('/sidebar.html?recognition')
  await expandFirst(page)
  const rows = page.locator('[data-sidebar-terminal]')
  const fifth = page.locator('[data-sidebar-terminal="fifth"]')
  const sixth = page.locator('[data-sidebar-terminal="sixth"]')
  await expect(sixth).toHaveAccessibleName('06 安装包签名')
  const recent = page.locator('[data-recent-session]')
  const before = await fixtureState(page)
  const visits = await recent.allTextContents()
  await sixth.dragTo(rows.first(), { targetPosition: { x: 40, y: 3 } })
  await expect(rows.first()).toHaveAccessibleName('01 安装包签名')
  await expect(rows.nth(1)).toHaveAccessibleName('02 登录回调')
  await sixth.dragTo(fifth, { targetPosition: { x: 40, y: 24 } })
  await expect(rows.last()).toHaveAccessibleName('06 安装包签名')
  await fifth.dragTo(rows.first(), { targetPosition: { x: 40, y: 3 } })
  await expect(rows.first()).toHaveAccessibleName('01 侧栏动画')
  expect(await fixtureState(page)).toEqual(before)
  expect(await recent.allTextContents()).toEqual(visits)
  await page.evaluate(() => (window as any).recognition.change())
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(2)).toHaveAccessibleName('03 终端焦点')
  await expect(sixth).toHaveAccessibleName('05 安装包签名')
  await page.evaluate(() => (window as any).recognition.append())
  await expect(rows.last()).toHaveAccessibleName('06 新增会话')
  await page.getByRole('button', { name: '收起工作区侧栏' }).click()
  await expect(page.locator('.workspace-sidebar__expanded')).toHaveAttribute('aria-hidden', 'true')
  await page.getByRole('button', { name: '展开工作区侧栏' }).click()
  await expect(rows.first()).toHaveAccessibleName('01 侧栏动画')
  await expect(rows.last()).toHaveAccessibleName('06 新增会话')
})

test('cancelling a session drag clears the insertion line without reordering', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  const review = page.locator('[data-sidebar-terminal="review"]')
  const shell = page.locator('[data-sidebar-terminal="shell"]')
  await shell.hover()
  await page.mouse.down()
  const box = (await review.boundingBox())!
  await page.mouse.move(box.x + 44, box.y + 4, { steps: 8 })
  await expect(review).toHaveAttribute('data-drop-position', 'before')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(review).not.toHaveAttribute('data-drop-position')
  await expect(review).toHaveAccessibleName(/^01 /)
  await expect(shell).toHaveAccessibleName(/^02 /)
})

test('session order stays local to a worktree across folds and workspace switches', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  const review = page.locator('[data-sidebar-terminal="review"]')
  const shell = page.locator('[data-sidebar-terminal="shell"]')
  const feature = page.locator('[data-sidebar-terminal="feature-cli"]')
  await shell.dragTo(review, { targetPosition: { x: 40, y: 3 } })
  await expect(shell).toHaveAccessibleName(/^01 /)
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  await feature.dragTo(shell, { targetPosition: { x: 40, y: 3 } })
  await expect(feature).toHaveAccessibleName(/^01 /)
  await expect(shell).toHaveAccessibleName(/^01 /)
  await expect(review).toHaveAccessibleName(/^02 /)
  await page.locator('[data-branch-disclosure="C:/projects/JanusX"]').click()
  await expect(shell).toHaveCount(0)
  await revealBranch(page, 'C:/projects/JanusX')
  await expect(shell).toHaveAccessibleName(/^01 /)
  await page.locator('.ws').getByText('Agent runtime', { exact: true }).click()
  expect((await fixtureState(page)).workspace).toBe('ws-1')
  await page.locator('.ws').getByText('JanusX', { exact: true }).click()
  expect((await fixtureState(page)).workspace).toBe('ws-0')
  await expect(shell).toHaveAccessibleName(/^01 /)
  await expect(review).toHaveAccessibleName(/^02 /)
})

test('sidebar clicks focus the existing pane and follow the terminal checkout', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  const review = page.locator('[data-sidebar-terminal="review"]')
  const shell = page.locator('[data-sidebar-terminal="shell"]')
  await expect(review).toHaveAttribute('data-in-split', 'true')
  await expect(shell).not.toHaveAttribute('data-in-split')
  await expect(page.locator('[data-sidebar-terminal][data-in-split]')).toHaveCount(2)
  await page.locator('[data-sidebar-terminal="feature-cli"]').click()
  expect(await fixtureState(page)).toMatchObject({ workspace: 'ws-0', terminal: 'feature-cli', pane: 'right', tab: 'terminal:feature-cli', terminals: 3, scope: 'C:/projects/JanusX-sidebar' })
  await revealBranch(page, 'C:/projects/JanusX')
  await shell.focus()
  await page.keyboard.press('Enter')
  expect(await fixtureState(page)).toMatchObject({ terminal: 'shell', pane: 'left', tab: 'terminal:shell', scope: 'C:/projects/JanusX' })
  await expect(shell).toHaveAttribute('data-in-split', 'true')
  await expect(shell).toHaveAttribute('aria-current', 'true')
  await expect(review).not.toHaveAttribute('data-in-split')
  await review.focus()
  await page.keyboard.press('Space')
  expect(await fixtureState(page)).toMatchObject({ terminal: 'review', pane: 'left', terminals: 3 })
})

test('the workspace tree shows split terminals across workspaces and recent sessions use their usual selection', async ({ page }) => {
  await page.goto('/sidebar.html?split-preview')
  await expect(page.getByRole('region', { name: '当前分屏' })).toHaveCount(0)
  const guest = page.locator('[data-sidebar-terminal="background"]')
  const guestRecent = page.locator('[data-recent-session="terminal:background"]')
  const recentEntry = guestRecent.getByRole('button', { name: 'Runtime validation', exact: true })
  const local = page.locator('[data-sidebar-terminal="review"]')
  const splitTerminals = page.locator('[data-sidebar-terminal][data-in-split]')
  const guestFolder = page.locator('.ws').nth(1).locator('button').first()
  const featureBranch = page.locator('[data-branch-disclosure="C:/projects/JanusX-sidebar"]')
  await expect(recentEntry).toHaveAttribute('aria-current', 'true')
  await expect(recentEntry).not.toHaveAccessibleDescription(/分屏/)
  await expect(page.locator('[data-recent-session][data-in-split]')).toHaveCount(0)
  await expect(guest).toHaveAccessibleDescription('正在分屏显示')
  await expect(guest).toHaveAttribute('aria-current', 'true')
  await expect(featureBranch).toHaveAttribute('data-split-descendant', 'true')
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  await expect(featureBranch).not.toHaveAttribute('data-split-descendant')
  await expect(splitTerminals).toHaveCount(3)
  await expect(guestRecent).not.toHaveCSS('background-color', await guest.evaluate(node => getComputedStyle(node).backgroundColor))
  await expect(local).not.toHaveCSS('background-color', await guest.evaluate(node => getComputedStyle(node).backgroundColor))
  await recentEntry.hover()
  const preview = page.getByRole('tooltip').filter({ hasText: 'Runtime validation' })
  await expect(preview).toBeVisible()
  await expect(preview).not.toContainText('分屏')
  await guestFolder.click()
  await expect(guestFolder).toHaveAttribute('data-split-descendant', 'true')
  await guestFolder.click()
  const leftPane = page.locator('[data-pane-id="left"]')
  await leftPane.locator('[data-session-terminal="review"] .xterm-screen').click()
  await expect(leftPane).toHaveAttribute('data-focused', 'true')
  await expect(local).toHaveAttribute('aria-current', 'true')
  await expect(guest).not.toHaveAttribute('aria-current')
  await expect(guest).toHaveAttribute('data-in-split', 'true')
  await expect(guestRecent).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

  await leftPane.locator('[data-pane-drag-handle]').click()
  await page.getByRole('menuitemradio', { name: /PowerShell/ }).click()
  await expect(page.locator('[data-sidebar-terminal="shell"]')).toHaveAttribute('data-in-split', 'true')
  await expect(local).not.toHaveAttribute('data-in-split')

  await leftPane.locator('[data-pane-drag-handle]').click()
  await page.getByRole('menuitem', { name: /合并分屏/ }).focus()
  await page.keyboard.down('Space')
  try {
    await expect(page.locator('aside [data-in-split], aside [data-split-descendant]')).toHaveCount(0)
  } finally { await page.keyboard.up('Space') }
  const remaining = page.locator('[data-pane-region="project"] [data-pane-id]')
  await expect(remaining).toHaveCount(1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const rect = (await remaining.boundingBox())!
  await guest.dragTo(remaining, { targetPosition: { x: rect.width - 12, y: rect.height / 2 } })
  await expect(splitTerminals).toHaveCount(2)
  await expect(guest).toHaveAttribute('data-in-split', 'true')
  await expect(guest).toHaveAttribute('aria-current', 'true')
  expect(await fixtureState(page)).toMatchObject({ workspace: 'ws-0', terminal: 'background', terminals: 3 })
  await guest.click()
  expect(await fixtureState(page)).toMatchObject({ workspace: 'ws-1', terminal: 'background', terminals: 1 })
  await expect(page.locator('aside [data-in-split]')).toHaveCount(0)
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
  const menuBox = (await page.getByRole('dialog', { name: '更多操作', exact: true }).boundingBox())!
  expect(menuBox.x).toBeGreaterThan(buttonBox.x + buttonBox.width)
  expect(menuBox.y).toBeCloseTo((await row.boundingBox())!.y, 0)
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

test('group, workspace, worktree and recent session menus share the same column and surface', async ({ page }) => {
  await page.goto('/sidebar.html?grouped')
  await expandFirst(page)
  const triggers = [
    page.getByRole('button', { name: 'Development · 更多操作', exact: true }),
    page.locator('.ws').first().getByRole('button', { name: '更多操作', exact: true }),
    page.getByRole('button', { name: 'feature/sidebar-design · 更多操作', exact: true }),
    page.getByRole('region', { name: '最近会话' }).getByRole('button', { name: /的更多操作/ }).first(),
  ]
  const surfaces = []
  const columns = []
  const sidebar = (await page.locator('.workspace-sidebar').boundingBox())!
  for (const trigger of triggers) {
    await trigger.click()
    const panel = page.getByRole('dialog', { name: (await trigger.getAttribute('aria-label'))!, exact: true })
    await expect(panel.getByRole('button').first()).toBeFocused()
    const button = (await trigger.boundingBox())!
    const rowTop = await trigger.evaluate(el => el.closest('[data-sidebar-action-row]')!.getBoundingClientRect().top)
    const menu = (await panel.boundingBox())!
    expect([button.width, button.height]).toEqual([24, 24])
    expect(menu.x).toBeCloseTo(sidebar.x + sidebar.width + 8, 0)
    expect(menu.y).toBeCloseTo(Math.min(rowTop, page.viewportSize()!.height - menu.height - 8), 0)
    columns.push(menu.x)
    surfaces.push(await panel.evaluate(el => {
      const panel = getComputedStyle(el)
      const item = getComputedStyle(el.querySelector('button')!)
      return [panel.width, panel.padding, panel.borderRadius, panel.borderColor, panel.backgroundColor,
        panel.boxShadow, panel.rowGap, item.padding, item.minHeight, item.borderRadius]
    }))
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(trigger).toBeFocused()
  }
  expect(new Set(columns).size).toBe(1)
  expect(surfaces).toEqual(Array(4).fill(surfaces[0]))

  const project = page.locator('.ws').first()
  await project.press('Shift+F10')
  await expect(triggers[1]).toHaveAttribute('aria-expanded', 'true')
  await triggers[2].click()
  await expect(triggers[1]).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await triggers[2].click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('terminal drag keeps its existing transfer identity without selecting it', async ({ page }) => {
  await page.goto('/sidebar.html')
  await expandFirst(page)
  await revealBranch(page, 'C:/projects/JanusX-sidebar')
  await page.locator('[data-sidebar-terminal="feature-cli"]').dragTo(page.locator('[data-terminal-drop-target]'))
  expect(await fixtureState(page)).toMatchObject({ terminal: 'review', pane: 'left', terminals: 3, droppedTerminal: 'feature-cli' })
})

for (const theme of ['planche', 'dark', 'white']) {
  test(`workspace deletion uses the shared confirmation in ${theme}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const english = theme === 'white'
    await page.goto(`/sidebar.html?theme=${theme}${english ? '&en' : ''}`)
    const row = page.locator('.ws').first()
    const trigger = row.getByRole('button', { name: english ? 'More actions' : '更多操作', exact: true })
    const title = english ? 'Delete workspace' : '删除工作区'
    await trigger.click()
    await page.getByRole('button', { name: title, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: title, exact: true })
    const cancel = dialog.getByRole('button', { name: english ? 'Cancel' : '取消', exact: true })
    const remove = dialog.getByRole('button', { name: english ? 'Delete' : '删除', exact: true })
    await expect(dialog).toHaveClass('prompt-dialog')
    await expect(dialog).toHaveAccessibleDescription(/JanusX/)
    await expect(dialog).toContainText(english ? 'Your project files stay on disk.' : '磁盘上的项目文件会保留。')
    await expect(dialog).toHaveCSS('width', '360px')
    await expect(remove).toHaveCSS('height', '32px')
    await expect(remove).toHaveClass(/blueprint-btn--danger/)
    const box = (await dialog.boundingBox())!
    const viewport = page.viewportSize()!
    expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0)
    expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0)
    await expect(cancel).toBeFocused()
    await page.screenshot({ path: testInfo.outputPath(`workspace-delete-${theme}.png`) })
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(row).toContainText('JanusX')
  })
}

test('workspace deletion waits for the host and can be retried after a failure', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 580 })
  await page.goto('/sidebar.html')
  const calls: string[] = []
  let finish!: (result: { success: boolean }) => void
  const firstAttempt = new Promise<{ success: boolean }>(resolve => { finish = resolve })
  await page.exposeFunction('deleteFixtureWorkspace', (id: string) => {
    calls.push(id)
    return calls.length === 1 ? firstAttempt : { success: true }
  })
  await page.evaluate(() => {
    const fixture = window as Window & { deleteFixtureWorkspace(id: string): Promise<{ success: boolean }> }
    window.electron.workspace.delete = fixture.deleteFixtureWorkspace
  })
  const sidebar = page.locator('aside')
  const toggle = page.locator('[aria-controls="workspace-sidebar-content"]')
  await toggle.click()
  const trigger = sidebar.locator('.ws').first().getByRole('button', { name: '更多操作', exact: true })
  const dialog = page.getByRole('dialog', { name: '删除工作区', exact: true })
  const open = async () => {
    await trigger.click()
    await page.getByRole('button', { name: '删除工作区', exact: true }).click()
    await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  }
  await open()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await open()
  const remove = dialog.getByRole('button', { name: '删除', exact: true })
  await page.keyboard.press('Tab')
  await expect(remove).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(remove).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveAttribute('aria-busy', 'true')
  await expect(dialog.getByRole('button', { name: '正在删除…' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(sidebar.locator('.ws')).toHaveCount(3)
  expect(calls).toEqual(['ws-0'])
  finish({ success: false })
  await expect(dialog.getByRole('alert')).toHaveText('工作区记录未能移除，请重试。')
  await expect(sidebar.locator('.ws')).toHaveCount(3)
  await remove.click()
  await expect(dialog).toHaveCount(0)
  await expect(sidebar.locator('.ws')).toHaveCount(2)
  expect(calls).toEqual(['ws-0', 'ws-0'])
})

for (const theme of ['planche', 'dark', 'white']) {
  test(`sidebar distinguishes terminal selection from hover and stays compact in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 })
    await page.goto(`/sidebar.html?theme=${theme}`)
    await expandFirst(page)
    await revealBranch(page, 'C:/projects/JanusX-sidebar')
    await page.mouse.move(600, 600)
    const sidebar = page.locator('aside')
    expect(await sidebar.locator('.workspace-sidebar__expanded').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
    const current = sidebar.locator('[data-sidebar-terminal="review"]')
    await current.click()
    const selectedFill = await current.evaluate(node => getComputedStyle(node).backgroundColor)
    const clear = 'rgba(0, 0, 0, 0)'
    expect(selectedFill).not.toBe(clear)
    const sibling = sidebar.locator('[data-sidebar-terminal="feature-cli"]')
    await expect(sibling).toHaveAttribute('data-in-split', 'true')
    await expect(sibling).not.toHaveCSS('background-color', clear)
    await expect(sibling).not.toHaveCSS('background-color', selectedFill)
    await expect(sidebar.locator('[data-recent-session="terminal:feature-cli"]')).toHaveCSS('background-color', clear)
    await expect(current).toHaveCSS('font-family', await sidebar.evaluate(node => getComputedStyle(node).fontFamily))
    const branch = sidebar.getByRole('button', { name: 'C:/projects/JanusX', exact: true })
    const disclosure = branch.locator('[data-branch-disclosure]')
    const idleInk = await disclosure.evaluate(node => getComputedStyle(node).color)
    await branch.hover()
    await expect(disclosure).not.toHaveCSS('color', idleInk)
    for (const target of [
      branch, disclosure,
      sidebar.locator('[data-sidebar-terminal="shell"]'), sidebar.locator('.ws').nth(1),
      sidebar.getByRole('button', { name: '会话历史', exact: true }),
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

for (const theme of ['dark', 'white', 'planche']) {
  test(`settings shows the JanusX wordmark and keeps its colored X when folded in ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1344, height: 800 })
    await page.goto(`/onboarding.html?existing&theme=${theme}`)
    const sidebar = page.locator('.workspace-sidebar')
    const settings = sidebar.getByRole('button', { name: '设置', exact: true })
    const brand = settings.getByRole('img', { name: 'JanusX' })
    const layers = () => brand.evaluate(el => ({
      mask: getComputedStyle(el, '::before').maskImage,
      ink: getComputedStyle(el, '::before').backgroundColor,
      accent: getComputedStyle(el.firstElementChild!, '::after').backgroundColor,
    }))
    await expect(brand).toHaveCSS('width', '84px')
    const wordmark = await layers()
    expect(wordmark.mask).toMatch(/url\(/)
    const [red, green, blue] = wordmark.accent.match(/\d+/g)!.map(Number)
    expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeGreaterThan(0)
    expect(wordmark.accent).not.toBe(wordmark.ink)
    const strokes = () => brand.evaluate(el => ({
      handles: getComputedStyle(el, '::after').opacity,
      upper: getComputedStyle(el.firstElementChild!, '::after').clipPath,
      lower: getComputedStyle(el.firstElementChild!, '::before').clipPath,
    }))
    const rest = await strokes()
    expect(rest.handles).toBe('0')
    const parallel = {
      handles: '1',
      upper: 'polygon(13px 4px, 13px 6px, 1px 6px, 1px 4px)',
      lower: 'polygon(1px 10px, 1px 12px, 13px 12px, 13px 10px)',
    }
    const bounds = await settings.boundingBox()
    await brand.hover()
    await expect.poll(strokes).toEqual(parallel)
    expect(await settings.boundingBox()).toEqual(bounds)
    await settings.screenshot({ path: testInfo.outputPath('sliders.png') })
    await page.mouse.move(0, 0)
    await brand.evaluate(el => {
      for (const animation of el.getAnimations({ subtree: true })) {
        if (!(animation instanceof CSSTransition) || animation.transitionProperty !== 'clip-path') continue
        const { delay, duration } = animation.effect!.getTiming()
        animation.pause()
        animation.currentTime = delay + Number(duration) / 2
      }
    })
    const returning = await strokes()
    for (const key of ['upper', 'lower'] as const) {
      expect(returning[key]).not.toBe(parallel[key])
      expect(returning[key]).not.toBe(rest[key])
    }
    // Re-enter during recovery, then let the second exit finish.
    await brand.hover()
    await expect.poll(strokes).toEqual(parallel)
    await page.mouse.move(0, 0)
    await expect.poll(strokes).toEqual(rest)
    await sidebar.screenshot({ path: testInfo.outputPath('expanded.png') })

    await page.getByRole('button', { name: '收起工作区侧栏', exact: true }).click()
    await expect(brand).toHaveCSS('width', '15px')
    expect(await layers()).toEqual(wordmark)
    expect(await strokes()).toEqual(rest)
    await sidebar.screenshot({ path: testInfo.outputPath('compact.png') })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await brand.hover()
    expect(await strokes()).toEqual(parallel)
    expect(await settings.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
    await page.mouse.move(0, 0)
    expect(await strokes()).toEqual(rest)
    await page.keyboard.press('Tab')
    await settings.focus()
    await expect.poll(strokes).toEqual(parallel)
    await settings.press('Enter')
    await expect(settings).toHaveAttribute('aria-current', 'page')
    expect(await strokes()).toEqual(parallel)
  })
}
