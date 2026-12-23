import { expect, test } from '@playwright/test'

declare global {
  interface Window {
    sessionFixture: { reads: () => number; resolve: (success?: boolean) => void; emit: (id?: string) => void; pages: () => number[]; releasePage: () => void; releaseScan: () => void }
  }
}

test('history rows show a title and recent discussion, with the first prompt available in the reader menu', async ({ page }) => {
  await page.goto('/session-panel.html')
  const row = page.locator('[data-session-id="session-0"]')
  await expect(row.getByText('Conversation overview 0', { exact: true })).toBeVisible()
  await expect(row.getByText('Recent discussion 0: implementation and verification', { exact: true })).toBeVisible()
  await expect(row.getByText(/^Session 0/)).toHaveCount(0)
  const withoutTitle = page.locator('[data-session-id="session-1"]')
  await expect(withoutTitle.getByText('Recent discussion 1: implementation and verification', { exact: true })).toBeVisible()
  await expect(withoutTitle).toHaveAccessibleName('Codex')
  await page.getByRole('button', { name: '更多操作' }).click()
  await expect(page.getByRole('button', { name: '复制首次提问' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('textbox').fill('Conversation overview 199')
  await expect(page.locator('[data-session-id]')).toHaveCount(1)
  await expect(page.locator('[data-session-id="session-199"]')).toBeVisible()
})

test('only the selected session is read, a slow response cannot overwrite it and refresh keeps the visible answer', async ({ page }) => {
  await page.goto('/session-panel.html')
  const rows = page.locator('[data-session-id]')
  await expect(rows).toHaveCount(20)
  await expect(rows.locator('button')).toHaveCount(0)
  expect(await page.evaluate(() => window.sessionFixture.pages())).toEqual([20])
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(1)
  await rows.nth(1).click()
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(2)
  await page.evaluate(() => window.sessionFixture.resolve())
  await expect(page.getByText('Latest question for session-1', { exact: true })).toBeVisible()
  await expect(page.getByText('Latest question for session-0', { exact: true })).toHaveCount(0)
  await rows.nth(1).click()
  expect(await page.evaluate(() => window.sessionFixture.reads())).toBe(2)
  await page.evaluate(() => window.sessionFixture.emit('session-1'))
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(3)
  await expect(page.getByText('Latest answer', { exact: true })).toBeVisible()
  await page.evaluate(() => window.sessionFixture.resolve())
})

test('session pages append only near the bottom and reset on search or scope change', async ({ page }) => {
  await page.goto('/session-panel.html')
  const cards = page.locator('[data-session-id]')
  const list = cards.first().locator('..')
  await expect(cards).toHaveCount(20)
  // The previous implementation filled all 200 cards in under 600ms.
  await page.waitForTimeout(700)
  await expect(cards).toHaveCount(20)
  await list.evaluate((element) => { element.scrollTop = 100 })
  await page.waitForTimeout(100)
  await expect(cards).toHaveCount(20)
  for (let count = 40; count <= 200; count += 20) {
    await list.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await expect(cards).toHaveCount(count)
  }
  await list.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(cards).toHaveCount(200)
  // Search reaches an unloaded record, and clearing it starts a fresh page.
  const search = page.getByRole('textbox')
  await search.fill('Session 199')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toHaveAttribute('data-session-id', 'session-199')
  await search.fill('')
  await expect(cards).toHaveCount(20)
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0)
  await list.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(cards).toHaveCount(40)
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await expect(cards).toHaveCount(20)
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0)
  // A silent update preserves loaded pages instead of restarting pagination.
  await list.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(cards).toHaveCount(40)
  await page.evaluate(() => window.sessionFixture.emit())
  await page.waitForTimeout(700)
  await expect(cards).toHaveCount(40)
})

test('failed reads retry in place and only one row stays selected', async ({ page }) => {
  await page.goto('/session-panel.html')
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(1)
  await page.evaluate(() => window.sessionFixture.resolve(false))
  await page.getByRole('button', { name: '重试' }).click()
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(2)
  await page.evaluate(() => window.sessionFixture.resolve())
  await expect(page.getByText('Latest answer', { exact: true })).toBeVisible()
  const second = page.locator('[data-session-id="session-1"]')
  await second.click()
  await expect(second).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('[data-session-id][aria-current]')).toHaveCount(1)
  await expect(page.getByText('Latest answer', { exact: true })).toHaveCount(0)
})

test('a failed continuation stays visible in the confirmation dialog until retry', async ({ page }) => {
  await page.goto('/session-panel.html')
  await page.getByRole('button', { name: '在新会话中继续' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: '在新会话中继续' }).click()
  await page.evaluate(() => {
    window.electron.session.continue = async () => { throw new Error('Original session history is unavailable') }
  })
  const confirm = dialog.getByRole('button', { name: '开始新会话' })
  await confirm.click()
  await expect(dialog.getByRole('alert')).toHaveText('Original session history is unavailable')
  await page.evaluate(() => window.sessionFixture.emit())
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(2)
  await expect(dialog.getByRole('alert')).toBeVisible()
  await page.evaluate(() => {
    window.electron.session.continue = async () => ({ sessionId: 'continued', terminalId: 'new-terminal' })
  })
  await confirm.click()
  await expect(dialog).toHaveCount(0)
})

test('history renders a compact Markdown excerpt and a structured answer in details', async ({ page }) => {
  await page.setViewportSize({ width: 620, height: 720 })
  await page.goto('/session-panel.html')
  const card = page.locator('[data-session-id="session-0"]')
  const answer = [
    '## 检查结果', '', '- **通过**，运行 `npm test`。', '- 打开 [报告](https://example.org/report)。',
    // A two-column table can fit on a phone. Give the horizontal scroll
    // assertion a genuinely wide table even with compact typography.
    '', '| 项目 | 结果 | 开始 | 结束 | 用时 | 版本 | 平台 | 负责人 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    '| 输入 | 正常 | 10:00 | 10:03 | 3 分钟 | 1.0 | macOS | JanusX |',
    '', '```sh', 'echo "**literal**"', '```',
  ].join('\n')
  await page.evaluate(answer => {
    const list = window.electron.session.list
    window.electron.session.list = async (filter) => (await list(filter)).map(row => ({
      ...row, conversationPreview: answer,
    }))
    const get = window.electron.session.get
    window.electron.session.get = async (id) => {
      const pending = get(id)
      window.sessionFixture.resolve()
      const detail = await pending
      return detail && { ...detail, turns: detail.turns.map(turn => ({ ...turn, excerpt: answer })) }
    }
    window.electron.session.getTranscript = async () => null
  }, answer)
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await expect(card.locator('strong').first()).toHaveText('检查结果')
  await expect(card.locator('a')).toHaveCount(0)
  await card.click()
  const dialog = page.getByRole('region', { name: '会话阅读' })
  const heading = dialog.getByRole('heading', { name: '检查结果' })
  await expect(heading).toBeVisible()
  await expect(dialog.getByRole('listitem')).toHaveCount(2)
  await expect(dialog.locator('pre code')).toHaveText('echo "**literal**"')
  await expect(dialog.getByRole('link', { name: '报告' })).toHaveAttribute('href', 'https://example.org/report')
  for (const theme of ['planche', 'dark', 'white']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
    const colors = await dialog.locator('li').first().evaluate(el => ({
      text: getComputedStyle(el).color,
      emphasis: getComputedStyle(el.querySelector('strong')!).color,
      code: getComputedStyle(el.querySelector('code')!).color,
    }))
    expect(colors.emphasis).toBe(colors.text)
    expect(colors.code).not.toBe(colors.text)
  }
  await page.setViewportSize({ width: 390, height: 720 })
  const table = dialog.getByRole('table')
  await expect(table).toBeVisible()
  const widths = await table.locator('..').evaluate(el => [el.clientWidth, el.scrollWidth])
  expect(widths[1]).toBeGreaterThan(widths[0])
  expect(await dialog.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(390)
})

test('cold loading, an empty archive and an unmatched search have distinct accessible states', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/session-panel.html?empty&hold&holdScan')
  const loading = page.getByRole('status', { name: '加载中' })
  await expect(loading).toBeVisible()
  await expect(page.getByText('暂无会话', { exact: true })).toHaveCount(0)
  await expect(loading.locator('[aria-hidden]').first()).toHaveCSS('animation-name', 'none')
  await page.evaluate(() => window.sessionFixture.releasePage())
  await expect.poll(() => page.evaluate(() => window.sessionFixture.pages())).toEqual([0])
  await expect(loading).toBeVisible()
  await page.evaluate(() => window.sessionFixture.releaseScan())
  await expect(page.getByRole('heading', { name: '暂无会话' })).toBeVisible()
  await expect(loading).toHaveCount(0)
  await page.goto('/session-panel.html')
  await page.getByRole('button', { name: '归档', exact: true }).click()
  await expect(page.getByRole('heading', { name: '暂无归档会话' })).toBeVisible()
  await page.getByRole('button', { name: '查看全部会话' }).click()
  const search = page.getByRole('textbox')
  await search.fill('does not exist')
  await expect(page.getByRole('heading', { name: '没有匹配的会话' })).toBeVisible()
  await page.getByRole('button', { name: '清除搜索' }).click()
  await expect(search).toBeFocused()
  await expect(page.locator('[data-session-id]')).toHaveCount(20)
})

test('narrow history opens on demand and indexes a long transcript before the ledger arrives', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 })
  await page.goto('/session-panel.html')
  await page.evaluate(() => {
    window.electron.session.getTranscript = async () => ({ transcriptPath: 'fixture', totalTurns: 120, truncated: true,
      turns: Array.from({ length: 80 }, (_, i) => ({ prompt: 'Question ' + i, excerpt: '**Answer ' + i + '**\n\n' + 'Conversation text. '.repeat(40) })) })
  })
  const row = page.locator('[data-session-id="session-0"]')
  await expect(row).toBeVisible()
  expect(await page.evaluate(() => window.sessionFixture.reads())).toBe(0)
  await row.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-session-id="session-2"]')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(row).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('region', { name: '会话阅读' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Conversation overview 0' })).toBeFocused()
  const rail = dialog.getByRole('navigation', { name: '对话轮次' })
  const ticks = rail.locator('[data-nav]')
  await expect(ticks).toHaveCount(80)
  await expect(dialog.getByText('最近 80 轮，共 120 轮')).toBeVisible()
  await expect(ticks.first()).toHaveAccessibleName('第 41 轮 · Question 0')
  await expect(ticks.last()).toHaveAccessibleName('第 120 轮 · Question 79')
  await expect(ticks.last()).toHaveAttribute('aria-current', 'step')
  await expect(dialog.getByRole('article').getByText('Question 79', { exact: true })).toBeInViewport()
  expect(await dialog.getByRole('article').count()).toBeLessThan(20)
  await rail.getByRole('button', { name: '对话轮次' }).click()
  const outline = page.getByRole('dialog', { name: '对话轮次' })
  await expect(outline.getByRole('button')).toHaveCount(80)
  await expect(outline.getByRole('button').last()).toBeFocused()
  await page.keyboard.press('Home')
  await expect(outline.getByRole('button').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(outline).toHaveCount(0)
  await expect(dialog.getByRole('article').getByText('Question 0', { exact: true })).toBeInViewport()
  await ticks.first().press('ArrowDown')
  await expect(ticks.nth(1)).toBeFocused()
  await expect(ticks.nth(1)).toHaveAttribute('aria-current', 'step')
  await page.keyboard.press('Home')
  await expect(ticks.first()).toBeFocused()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 720 })
    // Wait for the ResizeObserver-driven list/reader layout to commit.
    await expect(page.locator('[data-session-id]').first()).toBeVisible({ visible: width === 1280 })
    await expect(rail).toBeVisible()
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await dialog.getByRole('button', { name: '更多操作' }).click()
  await expect(page.getByRole('button', { name: '复制首次提问' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(row).toBeFocused()
})

test('scope switches reuse first pages and report click-to-ready timing', async ({ page }, info) => {
  await page.goto('/session-panel.html')
  await expect(page.locator('[data-session-id]')).toHaveCount(20)
  const samples = await page.evaluate(async () => {
    const samples = []
    for (let cycle = 0; cycle < 8; cycle++) {
      for (const tab of ['全部', '归档', '当前项目']) {
        await new Promise(requestAnimationFrame)
        const button = Array.from(document.querySelectorAll('button')).find(el => el.textContent === tab)!
        const start = performance.now()
        await new Promise<void>(resolve => {
          const observer = new MutationObserver(() => {
            const panel = document.querySelector('[data-workspace-transition]')!
            if (button.getAttribute('aria-current') !== 'page' || panel.getAttribute('aria-busy') !== 'false') return
            if (panel.querySelectorAll('[data-session-id]').length !== (tab === '归档' ? 0 : 20)) return
            observer.disconnect()
            resolve()
          })
          observer.observe(document.body, { subtree: true, childList: true, attributes: true })
          button.click()
        })
        samples.push({ tab, ms: performance.now() - start })
      }
    }
    return samples
  })
  expect(await page.evaluate(() => window.sessionFixture.pages())).toEqual([20, 20, 0])
  await info.attach('session-scope-timings.json', { body: JSON.stringify(samples), contentType: 'application/json' })
})
