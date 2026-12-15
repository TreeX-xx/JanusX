import { expect, test } from '@playwright/test'

test('large Git worktrees keep offscreen file actions reachable after switching', async ({ page }) => {
  await page.goto('/tool-palette.html')
  await page.evaluate(() => (window as any).builtinExtensionFixture.largeGit())
  await page.locator('#right-tool-rail-git').click()
  await expect(page.locator('#right-tool-panel-git [data-workspace-transition]')).toHaveAttribute('aria-busy', 'false')
  await page.getByRole('button', { name: /^工作区变更/ }).click()
  const lastFile = page.getByRole('button', { name: 'src/large/file-499.tsx', exact: true })
  await lastFile.scrollIntoViewIfNeeded()
  await expect(lastFile).toBeVisible()
  await page.locator('#right-tool-rail-files').click()
  await expect(page.locator('#right-tool-rail-files')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#right-tool-rail-git').click()
  await lastFile.scrollIntoViewIfNeeded()
  const row = lastFile.locator('..')
  await page.evaluate(() => (window as any).builtinExtensionFixture.refreshGit(false))
  await expect(row).toContainText('M')
  await page.evaluate(() => (window as any).builtinExtensionFixture.refreshGit(true))
  await expect(row).toContainText('A')
  await row.hover()
  await row.getByRole('button', { name: '暂存更改', exact: true }).click()
  expect((await page.evaluate(() => (window as any).builtinExtensionFixture.state())).stagedPaths).toEqual([['src/large/file-499.tsx']])
})

test('pinned tools switch at one shared width', async ({ page }) => {
  // The fixture registers the repository extension together with the other marketplace tools.
  await page.goto('/tool-palette.html?panel=520&figma')
  await expect(page.locator('#right-tool-panel-files')).toBeVisible()
  const samples = await page.evaluate(async () => {
    const shell = document.querySelector<HTMLElement>('[data-testid="right-tool-panel-shell"]')!
    const result: { shell: number; content: number; target: number }[] = []
    for (const [id, target] of [['repository', 518], ['files', 518], ['git', 518], ['files', 518]] as const) {
      document.querySelector<HTMLButtonElement>(`[data-rail-tool="${id}"]`)!.click()
      const start = performance.now()
      while (performance.now() - start < 450) {
        await new Promise(requestAnimationFrame)
        const panel = document.getElementById(`right-tool-panel-${id}`)!
        if (!panel.hidden) result.push({ shell: shell.getBoundingClientRect().width, content: panel.getBoundingClientRect().width, target })
      }
    }
    return result
  })
  expect(samples.length).toBeGreaterThan(10)
  expect(samples.every(({ shell }) => Math.abs(shell - 520) < 1)).toBe(true)
  expect(Math.max(...samples.map(({ content, target }) => Math.abs(content - target)))).toBeLessThan(1)
  await test.info().attach('switch-layout-samples.json', { body: JSON.stringify(samples), contentType: 'application/json' })
})

test('switching dock tools leaves history reads and subscriptions idle', async ({ page }) => {
  await page.goto('/tool-palette.html')
  const history = page.getByRole('button', { name: '会话历史', exact: true })
  await history.click()
  const panel = page.getByRole('region', { name: '会话历史' })
  await expect(panel.locator('[data-session-id]')).toHaveCount(3)
  await panel.getByRole('textbox').fill('终端管理')
  await expect(panel.locator('[data-session-id="session-review"]')).toBeVisible()
  await page.getByRole('button', { name: '新建会话', exact: true }).click()
  await page.locator('.workbench-dock-trigger').click()
  const read = () => page.evaluate(() => (window as any).builtinExtensionFixture.state())
  const before = await read()
  for (let cycle = 0; cycle < 8; cycle++) {
    for (const id of ['git', 'files']) {
      const tool = page.locator(`#right-tool-rail-${id}`)
      await tool.click()
      await expect(tool).toHaveAttribute('aria-pressed', 'true')
    }
  }
  const after = await read()
  expect(after.sessionFilters).toEqual(before.sessionFilters)
  expect(after.sessionScans).toBe(before.sessionScans)
  // Recent sessions in the sidebar keep one subscription when the history page closes.
  expect(before.listeners).toBe(1)
  expect(after.listeners).toBe(before.listeners)
  expect(after.toolActivations).toEqual(Array.from({ length: 8 }, () => ['git', 'files']).flat())
  await history.click()
  await expect(panel.locator('[data-session-id="session-review"]')).toBeVisible()
  await expect.poll(async () => (await read()).listeners).toBe(before.listeners + 2)
})

test('a cached return catches up missed changes without a new event', async ({ page }) => {
  await page.clock.install()
  await page.goto('/tool-palette.html')
  await page.getByRole('button', { name: '会话历史', exact: true }).click()
  const card = page.locator('[data-session-id="session-review"]')
  await expect(card).toBeVisible()
  await page.getByRole('button', { name: '新建会话', exact: true }).click()
  await expect(card).toHaveCount(0)
  // Simulate a mutation while the inactive panel has no event subscriptions.
  await page.evaluate(() => {
    const original = window.electron.session.list
    window.electron.session.list = async (filter) => (await original(filter)).map((session) =>
      session.id === 'session-review' ? { ...session, title: '后台更新后的标题' } : session)
  })
  await page.getByRole('button', { name: '会话历史', exact: true }).click()
  await expect(card).toContainText('检查终端管理')
  await page.clock.fastForward(5100)
  await expect(card).toContainText('后台更新后的标题')
})
