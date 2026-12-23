import { expect, test } from '@playwright/test'

test('a crowded inspector rail preserves each input and exposes only the active panel', async ({ page }) => {
  await page.goto('/tool-palette.html?panel=420&rail&many')
  const panels = page.locator('[id^="right-tool-panel-"][role="region"]')
  await expect(panels).toHaveCount(19)
  const field = (i: number) => page.locator(`[data-rail-field="${i}"]`)
  const select = async (i: number) => {
    await page.locator(`[data-rail-tool="extension:fixture.rail/tool-${i}"]`).click()
    await expect(field(i)).toBeVisible()
    await expect(panels.filter({ visible: true })).toHaveCount(1)
  }
  for (const i of [15, 0, 8]) {
    await select(i)
    await field(i).fill('Draft ' + i)
  }
  for (const i of [0, 15, 8]) {
    await select(i)
    await expect(field(i)).toHaveValue('Draft ' + i)
  }
  await expect(panels).toHaveCount(19)
  await expect(page.locator('[data-rail-field]')).toHaveCount(16)
})

test('large Git worktrees keep offscreen file actions reachable after switching', async ({ page }) => {
  await page.goto('/tool-palette.html?rail')
  await page.evaluate(() => (window as any).builtinExtensionFixture.largeGit())
  await page.locator('[data-rail-tool="extension:fixture.rail/git"]').click()
  await expect(page.locator('[id="right-tool-panel-extension:fixture.rail/git"] [data-workspace-transition]')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('button', { name: /^未暂存/ })).toContainText('500')
  await page.getByTestId('git-scroll-region').evaluate(el => { el.scrollTop = el.scrollHeight })
  const lastFile = page.getByRole('button', { name: 'src/large/file-499.tsx', exact: true })
  await lastFile.scrollIntoViewIfNeeded()
  await expect(lastFile).toBeVisible()
  await page.locator('[data-rail-tool="extension:fixture.rail/files"]').click()
  await expect(page.locator('[data-rail-tool="extension:fixture.rail/files"]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-rail-tool="extension:fixture.rail/git"]').click()
  await lastFile.scrollIntoViewIfNeeded()
  const row = lastFile.locator('..')
  await page.evaluate(() => (window as any).builtinExtensionFixture.refreshGit(false))
  await expect(lastFile).toBeVisible()
  await expect(row.locator('[data-status]')).toHaveCount(0) // Modified is the default, with no badge.
  await page.evaluate(() => (window as any).builtinExtensionFixture.refreshGit(true))
  await expect(row.locator('[data-status]')).toHaveText('A')
  await row.hover()
  await row.getByRole('button', { name: '暂存更改', exact: true }).click()
  expect((await page.evaluate(() => (window as any).builtinExtensionFixture.state())).stagedPaths).toEqual([['src/large/file-499.tsx']])
})

test('pinned tools switch at one shared width', async ({ page }) => {
  await page.goto('/tool-palette.html?panel=520&rail')
  await expect(page.locator('[id="right-tool-panel-extension:fixture.rail/files"]')).toBeVisible()
  const samples = await page.evaluate(async () => {
    const shell = document.querySelector<HTMLElement>('[data-testid="right-tool-panel-shell"]')!
    const result: { id: string; shell: number; content: number }[] = []
    for (const id of ['repository', 'extension:fixture.rail/files', 'extension:fixture.rail/git', 'extension:fixture.rail/files']) {
      document.querySelector<HTMLButtonElement>(`[data-rail-tool="${id}"]`)!.click()
      const start = performance.now()
      const previous = result.length
      while (performance.now() - start < 450) {
        await new Promise(requestAnimationFrame)
        const panel = document.getElementById(`right-tool-panel-${id}`)!
        if (!panel.hidden) result.push({ id, shell: shell.getBoundingClientRect().width, content: panel.getBoundingClientRect().width })
      }
      if (result.length === previous) throw Error(`Panel did not open: ${id}`)
    }
    return result
  })
  expect(samples.length).toBeGreaterThan(10)
  expect(samples.every(({ shell }) => Math.abs(shell - 520) < 1)).toBe(true)
  expect(Math.max(...samples.map(({ content }) => Math.abs(content - 518)))).toBeLessThan(1)
  await test.info().attach('switch-layout-samples.json', { body: JSON.stringify(samples), contentType: 'application/json' })
})

test('switching dock tools leaves history reads and subscriptions idle', async ({ page }) => {
  await page.goto('/tool-palette.html?rail')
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
      const tool = page.locator(`[data-rail-tool="extension:fixture.rail/${id}"]`)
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
  expect(after.toolActivations).toEqual(Array.from({ length: 8 }, () => ['extension:fixture.rail/git', 'extension:fixture.rail/files']).flat())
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
