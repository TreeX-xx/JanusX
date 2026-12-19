import { expect, test, type Locator } from '@playwright/test'

for (const theme of ['dark', 'planche', 'white']) {
  test(`sidebar flyouts share the same surface, spacing and reveal in ${theme}`, async ({ page }) => {
    const reduced = theme === 'white'
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await page.goto('/onboarding.html?existing&recentSessions&theme=' + theme)
    const recent = page.locator('[data-recent-session="session:recent-closed"]')
    await expect(recent).toBeVisible()
    await page.evaluate(() => (window as any).recentSessionFixture.addLive())
    const sidebar = (await page.locator('.workspace-sidebar').boundingBox())!
    const inspect = async (panel: Locator, row: Locator) => {
      await expect(panel).toBeVisible()
      const box = (await panel.boundingBox())!
      const anchor = (await row.boundingBox())!
      expect(box.x).toBeCloseTo(sidebar.x + sidebar.width + 8, 0)
      expect(box.y).toBeCloseTo(Math.min(anchor.y, page.viewportSize()!.height - box.height - 8), 0)
      await expect(panel).toHaveCSS('padding', '12px')
      await expect(panel).toHaveCSS('transition-duration', reduced ? '0s' : '0.18s')
      return panel.evaluate(el => {
        const s = getComputedStyle(el)
        const text = document.createRange()
        text.selectNodeContents(el.querySelector('h1, strong, button')!)
        const textInset = text.getBoundingClientRect().left - el.getBoundingClientRect().left
        return [s.backgroundColor, s.color, s.border, s.borderRadius, s.boxShadow,
          s.transitionProperty, s.transitionTimingFunction, s.animationName, textInset]
      })
    }

    const trigger = page.locator('[data-new-session-entry]')
    await trigger.click()
    const launcher = await inspect(page.locator('[data-session-launcher="compact"]'), trigger)
    await page.keyboard.press('Escape')
    const entry = recent.getByRole('button', { name: '补齐工作台使用说明', exact: true })
    await entry.hover()
    const preview = await inspect(page.getByRole('tooltip').filter({ hasText: '已经补齐窄窗说明' }), recent)
    const more = recent.locator('[data-action-menu-trigger]')
    await more.click()
    const menu = await inspect(page.getByRole('dialog', { name: '补齐工作台使用说明的更多操作' }), recent)
    expect(preview).toEqual(launcher)
    expect(menu).toEqual(launcher)
  })
}

test('narrow sidebar previews and actions stay clear of their row and the window edges', async ({ page }) => {
  const viewport = { width: 390, height: 400 }
  await page.setViewportSize(viewport)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/onboarding.html?existing&recentSessions')
  await page.locator('[aria-controls="workspace-sidebar-content"]').click()
  const row = page.locator('[data-recent-session="session:recent-closed"]')
  const check = async (panel: Locator) => {
    await expect(panel).toBeVisible()
    const anchor = (await row.boundingBox())!
    const box = (await panel.boundingBox())!
    expect(box.x).toBeCloseTo(anchor.x, 0)
    const gap = box.y < anchor.y ? anchor.y - box.y - box.height : box.y - anchor.y - anchor.height
    expect(gap).toBeCloseTo(8, 0)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 8)
    expect(box.y).toBeGreaterThanOrEqual(8)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - 8)
  }
  await row.getByRole('button', { name: '补齐工作台使用说明', exact: true }).hover()
  await check(page.getByRole('tooltip').filter({ hasText: '已经补齐窄窗说明' }))
  await row.locator('[data-action-menu-trigger]').click()
  await check(page.getByRole('dialog', { name: '补齐工作台使用说明的更多操作' }))
})

test('recent sessions pair titles with muted terminal icons and reveal details on hover or focus', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  const recent = page.getByRole('region', { name: '最近会话', exact: true })
  const row = recent.locator('[data-recent-session="session:recent-closed"]')
  const entry = row.getByRole('button', { name: '补齐工作台使用说明', exact: true })
  const actions = row.getByRole('button', { name: '补齐工作台使用说明的更多操作' })
  const preview = page.getByRole('tooltip').filter({ hasText: '已经补齐窄窗说明' })
  await expect(row).toHaveText('补齐工作台使用说明')
  const icon = entry.locator('[data-preset="claude"]')
  await expect(icon).toBeVisible()
  await expect(icon).toHaveCSS('width', '12px')
  await expect(icon).toHaveCSS('height', '12px')
  await expect(icon.locator('..')).toHaveCSS('filter', 'grayscale(1)')
  await expect(actions).toHaveCSS('opacity', '0')
  await expect(preview).toHaveCount(0)
  const bounds = (await row.boundingBox())!

  await entry.hover()
  await expect(preview).toBeVisible()
  await expect(preview.locator('strong').filter({ hasText: '已经补齐窄窗说明' })).toBeVisible()
  await expect(preview).toContainText('Claude · 已关闭 · Intro project · main')
  await expect(actions).toHaveCSS('opacity', '1')
  expect(await row.boundingBox()).toEqual(bounds)
  expect((await preview.boundingBox())!.x).toBeGreaterThanOrEqual(bounds.x + bounds.width)
  await recent.getByRole('heading').hover()
  await expect(preview).toHaveCount(0)

  await recent.getByRole('button', { name: '查看全部' }).focus()
  await page.keyboard.press('Tab')
  await expect(entry).toBeFocused()
  await expect(preview).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(actions).toBeFocused()
  await expect(actions).toHaveCSS('opacity', '1')
  await expect(preview).toHaveCount(0)
})

test('recent sessions keep closed conversations readable and resume only on explicit action', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('janusx-conversation-launch', JSON.stringify({ version: 1, state: { initialView: 'conversation' } })))
  await page.goto('/onboarding.html?existing&recentSessions&theme=dark')
  const recent = page.getByRole('region', { name: '最近会话', exact: true })
  const closed = recent.getByRole('button', { name: '补齐工作台使用说明', exact: true })
  const readOnly = recent.getByRole('button', { name: '整理安装问题', exact: true })
  await expect(closed).toHaveAccessibleDescription(/已关闭/)
  await closed.click()
  const reader = page.getByRole('region', { name: '会话阅读' })
  await expect(reader.getByRole('article').getByText('初版说明是什么？')).toBeVisible()
  await expect(reader.locator('strong').filter({ hasText: '已经补齐窄窗说明' })).toBeVisible()
  await expect(reader.getByRole('article').getByText('补一下窄窗用法。')).toBeVisible()
  await expect(closed).toHaveAttribute('aria-current', 'true')
  expect(await page.evaluate(() => (window as any).recentSessionFixture.resumed)).toEqual([])

  const actions = recent.getByRole('button', { name: '补齐工作台使用说明的更多操作' })
  await actions.click()
  const menu = page.getByRole('dialog', { name: '补齐工作台使用说明的更多操作' })
  await expect(menu).toBeVisible()
  const rowBox = (await closed.boundingBox())!
  const menuBox = (await menu.boundingBox())!
  const sidebarBox = (await page.locator('.workspace-sidebar').boundingBox())!
  expect(menuBox.x).toBeCloseTo(sidebarBox.x + sidebarBox.width + 8, 0)
  expect(menuBox.y).toBeCloseTo(rowBox.y, 0)
  await menu.getByRole('button', { name: '查看最近一轮', exact: true }).click()
  await expect(reader.getByRole('heading', { name: '查看最近一轮' })).toBeVisible()
  await expect(reader.getByRole('navigation')).toHaveCount(0)
  await expect(reader.getByRole('article').getByText('补一下窄窗用法。')).toBeVisible()
  await expect(reader.getByRole('article').getByText('初版说明是什么？')).toHaveCount(0)
  await readOnly.click()
  await expect(reader.getByRole('button', { name: '继续会话' })).toHaveCount(0)

  await recent.getByRole('button', { name: '补齐工作台使用说明的更多操作' }).click()
  await page.getByRole('button', { name: '固定', exact: true }).click()
  await expect(closed).toHaveAccessibleDescription(/已固定/)
  await expect(recent.locator('[data-recent-session]').first()).toHaveAttribute('data-recent-session', 'session:recent-closed')
  await recent.getByRole('button', { name: '整理安装问题的更多操作' }).click()
  await page.getByRole('button', { name: '从最近移除', exact: true }).click()
  await expect(readOnly).toHaveCount(0)
  await page.reload()
  await expect(recent.locator('[data-recent-session]').first()).toHaveAttribute('data-recent-session', 'session:recent-closed')
  await expect(readOnly).toHaveCount(0)
  await recent.getByRole('button', { name: '查看全部' }).click()
  const history = page.locator('.workbench-history')
  await expect(history.locator('[data-session-id="recent-readonly"]')).toBeVisible()

  await history.locator('[data-session-id="recent-closed"]').click()
  await expect(reader.getByRole('article').getByText('补一下窄窗用法。')).toBeVisible()
  await reader.getByRole('button', { name: '继续会话' }).click()
  await expect(reader).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).recentSessionFixture.resumed)).toEqual([
    { sessionId: 'recent-closed', mode: 'resume', workspaceId: 'intro-project', initialView: 'conversation' },
  ])
  await expect(closed).toHaveCount(1)
  await expect(closed).toHaveAccessibleDescription(/空闲/)
  await expect(closed).toHaveAccessibleDescription(/已固定/)
  await expect(recent.locator('[data-recent-session]').first()).toHaveAttribute('data-recent-session', 'session:restored-session-1')
  await expect(recent.locator('[data-recent-session="session:recent-closed"]')).toHaveCount(0)
  await expect(closed).toHaveAttribute('aria-current', 'true')
})

test('closing and resuming from recent twice keeps one entry pointing at the latest terminal', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  const recent = page.getByRole('region', { name: '最近会话', exact: true })
  const row = recent.getByRole('button', { name: '补齐工作台使用说明', exact: true })
  for (const attempt of [1, 2]) {
    await expect(row).toHaveAccessibleDescription(/已关闭/)
    await row.click()
    await page.getByRole('region', { name: '会话阅读' }).getByRole('button', { name: '继续会话' }).click()
    await expect(recent.locator('[data-recent-session]').first()).toHaveAttribute('data-recent-session', 'session:restored-session-' + attempt)
    await expect(row).toHaveCount(1)
    await expect(row).toHaveAttribute('aria-current', 'true')
    await page.evaluate(() => (window as any).recentSessionFixture.closeRestored())
  }
  await expect(row).toHaveAccessibleDescription(/已关闭/)
  await row.click()
  await expect.poll(() => page.evaluate(() => (window as any).recentSessionFixture.opened.at(-1))).toBe('restored-session-2')
})

test('recent rows focus existing terminals and keep visit order during background updates', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  const recent = page.getByRole('region', { name: '最近会话', exact: true })
  await expect(recent.getByRole('button', { name: '补齐工作台使用说明', exact: true })).toBeVisible()
  await page.evaluate(() => (window as any).recentSessionFixture.addLive())
  const rows = recent.locator('[data-recent-session]')
  await expect(rows.first()).toHaveAttribute('data-recent-session', 'terminal:live-shell')
  await expect(rows.first().locator('[data-preset="shell"]')).toBeVisible()
  const live = recent.getByRole('button', { name: '优化后台安装提示', exact: true })
  await expect(live.locator('[data-preset="codex"]')).toBeVisible()
  await expect(live).toHaveAccessibleDescription(/运行中/)
  await page.evaluate(() => (window as any).recentSessionFixture.backgroundUpdate())
  await expect(live).toHaveAccessibleDescription(/待处理/)
  await expect(rows.first()).toHaveAttribute('data-recent-session', 'terminal:live-shell')
  await live.click()
  await expect(rows.first()).toHaveAttribute('data-recent-session', 'session:recent-live')
  await expect(live).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('region', { name: '会话阅读' })).toHaveCount(0)
  await page.evaluate(() => (window as any).recentSessionFixture.closeLive())
  await expect(live).toHaveAccessibleDescription(/已关闭/)
})

test('a running Codex row picks up its first title and later rename without opening history', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  await page.evaluate(() => {
    const fixture = (window as any).recentSessionFixture
    fixture.setProviderTitle(undefined)
    fixture.addLive()
  })
  const recent = page.getByRole('region', { name: '最近会话', exact: true })
  const row = recent.locator('[data-recent-session="session:recent-live"]')
  await expect(row.getByRole('button', { name: 'Codex', exact: true })).toBeVisible()
  for (const title of ['修复最近会话标题', '验证后台改名']) {
    await page.evaluate(value => (window as any).recentSessionFixture.setProviderTitle(value), title)
    await expect(row.getByRole('button', { name: title, exact: true })).toBeVisible({ timeout: 8000 })
  }
  await expect(recent.locator('[data-recent-session]').first()).toHaveAttribute('data-recent-session', 'terminal:live-shell')
  expect(await page.evaluate(() => (window as any).recentSessionFixture.historyScans)).toBe(0)
})

test('the reader keeps a right turn index at both widths and follows manual scrolling', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  await page.evaluate(() => {
    window.electron.session.getTranscript = async () => ({
      transcriptPath: 'fixture', totalTurns: 50, truncated: true,
      turns: Array.from({ length: 40 }, (_, i) => ({ prompt: 'Question ' + i, excerpt: 'Answer. '.repeat(100) })),
    })
  })
  await page.getByRole('button', { name: '补齐工作台使用说明', exact: true }).click()
  const reader = page.getByRole('region', { name: '会话阅读' })
  const index = reader.getByRole('navigation', { name: '对话轮次' })
  const pane = reader.getByRole('region', { name: '查看详情' })
  const target = index.getByRole('button', { name: '第 40 轮 · Question 29', exact: true })
  await expect(index.locator('[data-nav]')).toHaveCount(40)
  await expect(pane.getByText('Question 39', { exact: true })).toBeInViewport()
  await expect(pane.getByText('Question 29', { exact: true })).toHaveCount(0)
  for (const width of [1280, 560]) {
    await page.setViewportSize({ width, height: 720 })
    await target.focus()
    await page.keyboard.press('Enter')
    await expect(target).toHaveAttribute('aria-current', 'step')
    await expect(pane.getByText('Question 29', { exact: true })).toBeInViewport()
    await expect.poll(async () => {
      const rail = (await index.boundingBox())!
      const body = (await pane.boundingBox())!
      return rail.x > body.x + body.width - 36
    }).toBe(true)
    await target.hover()
    await expect(index.getByRole('tooltip')).toContainText('Question 29')
    await pane.hover()
    await page.mouse.wheel(0, 1000)
    await expect(target).not.toHaveAttribute('aria-current', 'step')
    await expect.poll(() => pane.evaluate(el => {
      const line = el.getBoundingClientRect().top + 16
      const row = Array.from(el.querySelectorAll<HTMLElement>('[data-history-key]'))
        .find(row => row.getBoundingClientRect().bottom > line)
      const current = el.parentElement?.querySelector<HTMLElement>('nav [aria-current]')
      return !!row && row.dataset.historyKey === current?.dataset.nav
    })).toBe(true)
    await pane.focus()
    await page.keyboard.press('Home')
    await expect(index.locator('[data-nav]').first()).toHaveAttribute('aria-current', 'step')
    await expect(pane.getByText('Question 0', { exact: true })).toBeInViewport()
  }
})

test('an empty reader offers resume and keeps available summaries readable', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  await page.evaluate(() => {
    const get = window.electron.session.get
    window.electron.session.get = async id => {
      const detail = await get(id)
      return detail && { ...detail, turns: [], turnCount: 0, firstPrompt: '',
        conversationPreview: id === 'recent-readonly' ? '**仅保留了摘要**' : undefined }
    }
    window.electron.session.getTranscript = async () => null
  })
  await page.getByRole('button', { name: '补齐工作台使用说明', exact: true }).click()
  const reader = page.getByRole('region', { name: '会话阅读' })
  await expect(reader.getByRole('status')).toHaveText('暂无对话轮次')
  await expect(reader.getByRole('navigation')).toHaveCount(0)
  await expect(reader.getByRole('region').getByRole('button', { name: '继续会话' })).toBeVisible()
  await page.getByRole('button', { name: '整理安装问题', exact: true }).click()
  await expect(reader.locator('strong').filter({ hasText: '仅保留了摘要' })).toBeVisible()
  await expect(reader.getByText('暂无对话轮次')).toHaveCount(0)
})

test('history starts with stable columns and keeps the selection across search, focus and narrow layouts', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/onboarding.html?existing&recentSessions')
  await page.getByRole('button', { name: '查看全部', exact: true }).click()
  const history = page.getByRole('region', { name: '会话历史', exact: true })
  const search = history.getByRole('textbox')
  const reader = history.getByRole('region', { name: '会话阅读' })
  const first = history.locator('[data-session-id="recent-closed"]')
  const second = history.locator('[data-session-id="recent-readonly"]')
  await expect(page.locator('[data-recent-session]')).toHaveCount(0)
  await expect(first).toHaveAttribute('aria-current', 'true')
  await expect(reader.getByRole('heading', { name: '补齐工作台使用说明' })).toBeVisible()
  const listBox = (await first.boundingBox())!
  const readerBox = (await reader.boundingBox())!
  expect(listBox.x + listBox.width).toBeLessThan(readerBox.x)
  await first.press('ArrowDown')
  await expect(second).toBeFocused()
  await expect(second).toHaveAttribute('aria-current', 'true')
  await expect(reader.getByRole('heading', { name: '整理安装问题' })).toBeVisible()
  expect(await first.boundingBox()).toEqual(listBox)
  expect(await reader.boundingBox()).toEqual(readerBox)
  await search.fill('没有这段会话')
  await expect(reader).toHaveCount(0)
  await search.fill('补齐工作台')
  await expect(first).toHaveAttribute('aria-current', 'true')
  await search.press('Escape')
  await expect(second).toHaveAttribute('aria-current', 'true')
  await search.fill('窄窗')
  await second.click()
  await reader.getByRole('button', { name: '隐藏会话列表' }).click()
  await expect(search).toBeHidden()
  expect((await reader.boundingBox())!.width).toBeGreaterThan(readerBox.width)
  await reader.getByRole('button', { name: '显示会话列表' }).click()
  await expect(search).toHaveValue('窄窗')
  await expect(second).toBeFocused()
  await second.click()
  await page.setViewportSize({ width: 390, height: 640 })
  await expect(search).toBeHidden()
  await reader.getByRole('button', { name: '更多操作' }).click()
  await expect(page.getByRole('button', { name: '复制首次提问' })).toBeVisible()
  expect(await history.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(reader).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(second).toBeFocused()
  await expect(search).toHaveValue('窄窗')
  await second.click()
  await page.getByRole('button', { name: '返回会话历史', exact: true }).click()
  await expect(second).toBeFocused()
  await expect(history.getByRole('button', { name: '全部', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('history reads a running session and only switches terminals on explicit action', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  await page.evaluate(() => (window as any).recentSessionFixture.addLive())
  await page.getByRole('button', { name: '查看全部', exact: true }).click()
  await page.locator('[data-session-id="recent-live"]').click()
  const reader = page.getByRole('region', { name: '会话阅读' })
  await expect(reader.getByRole('article')).toHaveCount(2)
  const action = reader.getByRole('button', { name: '回到终端' })
  await expect(action).toBeVisible()
  await expect.poll(() => action.evaluate(el => getComputedStyle(el).color !== getComputedStyle(el).backgroundColor)).toBe(true)
  await action.click()
  await expect(reader).toHaveCount(0)
  await expect(page.locator('[data-recent-session="session:recent-live"] button[aria-current="true"]')).toBeVisible()
  expect(await page.evaluate(() => (window as any).recentSessionFixture.resumed)).toEqual([])
})

test('returning to a long conversation restores the turn and its offset, then End returns to latest', async ({ page }) => {
  await page.goto('/onboarding.html?existing&recentSessions')
  await page.evaluate(() => {
    window.electron.session.getTranscript = async () => ({
      transcriptPath: 'fixture', totalTurns: 100, truncated: true,
      turns: Array.from({ length: 70 }, (_, i) => ({ prompt: 'Question ' + i, excerpt: 'Response. '.repeat(110) })),
    })
  })
  await page.getByRole('button', { name: '查看全部', exact: true }).click()
  const pane = page.getByRole('region', { name: '查看详情' })
  const index = page.getByRole('navigation', { name: '对话轮次' })
  const target = index.getByRole('button', { name: '第 50 轮 · Question 19', exact: true })
  const prompt = pane.getByText('Question 19', { exact: true })
  await expect(pane.getByText('Question 69')).toBeInViewport()
  await target.click()
  await expect(prompt).toBeInViewport()
  await pane.hover()
  await page.mouse.wheel(0, 96)
  await expect.poll(() => prompt.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan((await pane.boundingBox())!.y)
  const saved = (await prompt.boundingBox())!.y
  await page.locator('[data-session-id="recent-readonly"]').click()
  await expect(pane.getByText('Question 69')).toBeInViewport()
  await page.locator('[data-session-id="recent-closed"]').click()
  await expect(target).toHaveAttribute('aria-current', 'step')
  await expect.poll(async () => (await prompt.boundingBox())?.y).toBeCloseTo(saved, 0)
  await pane.press('End')
  await expect(pane.getByText('Question 69')).toBeInViewport()
})
