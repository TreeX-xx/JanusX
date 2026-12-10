import { expect, test } from '@playwright/test'

declare global {
  interface Window {
    sessionFixture: { reads: () => number; resolve: (success?: boolean) => void; emit: () => void }
  }
}

test('session cards show the conversation title and recent discussion while retaining the first prompt in details', async ({ page }) => {
  await page.goto('/session-panel.html')
  const card = page.locator('[data-session-id="session-0"]')
  await expect(card.getByText('Conversation overview 0', { exact: true })).toBeVisible()
  await expect(card.getByText('Recent discussion 0: implementation and verification', { exact: true })).toBeVisible()
  await expect(card.getByText(/^Session 0\n/)).toHaveCount(0)
  const withoutTitle = page.locator('[data-session-id="session-1"]')
  await expect(withoutTitle.getByText('Recent discussion 1: implementation and verification', { exact: true })).toBeVisible()
  await expect(withoutTitle.getByText('codex', { exact: true })).toHaveCount(2)
  await card.locator('button[aria-expanded]').click()
  await expect(card.getByText(/^Session 0\n/)).toBeVisible()
  await page.getByRole('textbox').fill('Conversation overview 199')
  await expect(page.locator('[data-session-id]')).toHaveCount(1)
  await expect(page.locator('[data-session-id="session-199"]')).toBeVisible()
})

test('large session lists keep unopened bodies out of the DOM; slow reads never gate toggles', async ({ page }) => {
  await page.goto('/session-panel.html')
  const cards = page.locator('[data-session-id]')
  await expect(cards).toHaveCount(20)
  expect(await cards.locator('button').count()).toBe(20)
  const card = page.locator('[data-session-id="session-0"]')
  const fold = card.locator('button[aria-expanded]')
  await fold.click()
  await expect(card).toHaveAttribute('data-expanded', 'true')
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(1)
  // The IPC is still pending. Reverse immediately, then reopen without another read.
  await fold.click()
  await expect(card).toHaveAttribute('data-expanded', 'false')
  await expect(card.locator('[inert]')).toHaveCount(1)
  await fold.click()
  await page.evaluate(() => window.sessionFixture.resolve())
  await expect(card.getByText('Latest answer', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.sessionFixture.reads())).toBe(1)
  await fold.click()
  await fold.click()
  await expect(card.getByText('Latest answer', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.sessionFixture.reads())).toBe(1)
  // Live events invalidate the preview without hiding the existing answer.
  await page.evaluate(() => window.sessionFixture.emit())
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(2)
  await expect(card.getByText('Latest answer', { exact: true })).toBeVisible()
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

test('failed preview reads retry on reopen and only one card stays expanded', async ({ page }) => {
  await page.goto('/session-panel.html')
  const first = page.locator('[data-session-id="session-0"]')
  const second = page.locator('[data-session-id="session-1"]')
  const fold = first.locator('button[aria-expanded]')
  await fold.click()
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(1)
  await page.evaluate(() => window.sessionFixture.resolve(false))
  await fold.click()
  await fold.click()
  await expect.poll(() => page.evaluate(() => window.sessionFixture.reads())).toBe(2)
  await page.evaluate(() => window.sessionFixture.resolve())
  await expect(first.getByText('Latest answer', { exact: true })).toBeVisible()
  await second.locator('button[aria-expanded]').click()
  await expect(first).toHaveAttribute('data-expanded', 'false')
  await expect(second).toHaveAttribute('data-expanded', 'true')
  await expect(page.locator('[data-session-id][data-expanded="true"]')).toHaveCount(1)
})

test('a failed continuation stays visible in the confirmation dialog until retry', async ({ page }) => {
  await page.goto('/session-panel.html')
  const card = page.locator('[data-session-id="session-0"]')
  await card.locator('button[aria-expanded]').click()
  await card.getByRole('button', { name: '在新会话中继续' }).click()
  const dialog = page.getByRole('dialog')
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
  await page.goto('/session-panel.html')
  const card = page.locator('[data-session-id="session-0"]')
  const answer = [
    '## 检查结果', '', '- **通过**，运行 `npm test`。', '- 打开 [报告](https://example.org/report)。',
    '', '| 项目 | 结果 |', '| --- | --- |', '| 输入 | 正常 |',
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
  await card.locator('button[aria-expanded]').click()
  await expect(card.locator('strong').filter({ hasText: '通过' })).toHaveCount(2)
  await card.getByRole('button', { name: '查看详情' }).click()
  const dialog = page.getByRole('dialog')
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
    expect(colors.emphasis).not.toBe(colors.text)
    expect(colors.code).not.toBe(colors.text)
  }
  await page.setViewportSize({ width: 390, height: 720 })
  const table = dialog.getByRole('table')
  await expect(table).toBeVisible()
  const widths = await table.locator('..').evaluate(el => [el.clientWidth, el.scrollWidth])
  expect(widths[1]).toBeGreaterThan(widths[0])
  expect(await dialog.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(390)
})
