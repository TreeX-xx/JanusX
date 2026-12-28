import { expect, test, type Page } from '@playwright/test'
import type { SubagentRequest } from '../../src/shared/conversation-subagents'

async function open(page: Page, options: { plan?: boolean; zh?: boolean; long?: boolean; light?: boolean; engine?: string; readOnly?: boolean } = {}) {
  await page.goto('/codex-conversation.html?initialView=conversation&engine=' + (options.engine ?? 'codex') + (options.light ? '&theme=light' : ''))
  await expect(page.getByRole('combobox', { name: /^Message / })).toBeFocused()
  await page.evaluate(async ({ plan, zh, long, engine, readOnly }) => {
    const w = window as any, f = w.codexFixture
    if (zh) await f.changeLanguage('zh-CN')
    const subagents = [
      { threadId: 'ui', parentTurnId: 'root', title: zh ? '检查登录表单的重试交互' : 'Check the login form', status: 'running' },
      { threadId: 'api', parentTurnId: 'root', title: zh ? '修复令牌刷新失败后的重试逻辑' : 'Fix token refresh', status: 'completed' },
      { threadId: 'tests', parentTurnId: 'root', title: zh ? '补充会话过期的回归测试' : 'Cover expired sessions in the regression suite', status: 'waiting' },
    ]
    w.received = []
    const item = (id: string, type: string, text: string, turnId = 'child-turn') =>
      ({ id: turnId + ':' + id, turnId, type, text, textLength: text.length, status: 'completed' })
    const delivered: Record<string, any[]> = {}
    w.electron.terminal.subagent = async (terminal: string, req: SubagentRequest) => {
      w.received.push({ terminal, ...req })
      const { threadId } = req
      const status = subagents.find(agent => agent.threadId === threadId)!.status
      if (req.type === 'send') {
        if (w.hold) await new Promise(resolve => { w.release = resolve })
        if (w.reject) return { type: w.reject }
        const messages = delivered[threadId] ??= []
        messages.push(item('sent-' + messages.length, 'userMessage', req.text))
        return { type: 'sent', turnId: 'child-turn' }
      }
      const target = status === 'waiting' ? null : { mode: status === 'running' ? 'steer' : 'start', turnId: 'child-turn' }
      const earlier = req.history.type === 'page' && !!req.history.cursor
      const history = req.history.type === 'text'
        ? { type: 'text', threadId, itemId: req.history.itemId, text: 'Complete child output', total: 21, offset: 0, previousOffset: null, nextOffset: null }
        : { type: 'page', threadId, olderCursor: earlier ? null : 'previous', newerCursor: earlier ? 'next' : null,
          items: earlier ? [item('old', 'userMessage', 'Older child instructions', 'first')] : [
            item('task', 'userMessage', zh ? '检查登录失败后的重试交互，确认按钮能恢复。' : 'Inspect the login flow for ' + threadId),
            { ...item('reading', 'agentMessage', zh ? '正在检查登录表单和错误处理逻辑。' : 'Reading the login form'), phase: 'commentary' },
            { ...item('tool', 'commandExecution', 'npm run test:login\n3 checks passed'), activity: 'npm run test:login' },
            { ...item('reply', 'agentMessage', zh ? '重试按钮在请求失败后仍然禁用。我会补上失败分支的状态重置，再验证重复点击。' : 'The retry button stays disabled after a failed request.'), truncated: !!long },
            ...(delivered[threadId] ?? []),
          ] }
      return { type: 'history', history, target: readOnly ? null : target, status, readOnly }
    }
    f.progressSnapshot({ turnId: 'root', items: [
      item('q', 'userMessage', zh ? '修复登录失败后无法重试的问题，并补充测试。' : 'Fix login retries and add a regression test.', 'root'),
      { ...item('a', 'agentMessage', zh ? '我会并行检查表单、令牌刷新和回归测试，再一起验证登录流程。' : 'I’ll check the form, token refresh, and regression tests in parallel.', 'root'), phase: 'commentary' },
    ], subagents: engine === 'pi' ? undefined : subagents, needsTerminal: false })
    if (plan) f.plan()
  }, options)
}
const child = (page: Page) => page.locator('[data-subagent-thread]')
const direct = (page: Page) => child(page).getByRole('textbox')
const sends = (page: Page) => page.evaluate(() => (window as any).received.filter((r: any) => r.type === 'send'))

test('shares the plan card and keeps parent and sibling drafts, disclosures and delivery separate', async ({ page }) => {
  await open(page, { plan: true, light: true, long: true })
  const plan = page.locator('[data-turn-plan="root"]')
  await expect(plan).toHaveCount(1)
  await expect(plan.getByText('Build interface')).toBeVisible()
  const main = page.getByRole('combobox', { name: 'Message Codex' })
  await main.fill('Main draft')
  await plan.getByRole('button', { name: 'Subagents', exact: true }).click()
  await expect(plan).toContainText('1 / 3 completed')
  await expect(plan.locator('li')).toHaveCount(3)
  await expect(plan.getByText('Build interface')).toHaveCount(0)
  await plan.locator('button[aria-expanded]').click()
  await expect(plan.locator('li')).toHaveCount(0)
  await plan.locator('button[aria-expanded]').click()
  await plan.locator('[data-subagent="ui"]').click()
  await expect(direct(page)).toBeFocused()
  await expect(main).not.toBeVisible()
  await expect(child(page)).toContainText('Inspect the login flow for ui')
  await child(page).locator('summary').first().click()
  await expect(child(page)).toContainText('Reading the login form')
  await child(page).locator('[data-history-item="child-turn:reply"] button[aria-expanded]').click()
  await expect(child(page)).toContainText('Complete child output')
  await direct(page).fill('Only for UI')
  const select = child(page).getByRole('button', { name: 'Switch subagent in this turn' })
  await select.click()
  await page.getByRole('option', { name: 'Fix token refresh' }).click()
  await expect(direct(page)).toBeEmpty()
  await direct(page).fill('Only for API')
  await direct(page).press('Enter')
  await expect(child(page).locator('[data-user-message]').last()).toHaveText('Only for API')
  await select.click()
  await page.getByRole('option', { name: 'Check the login form' }).click()
  await expect(direct(page)).toHaveText('Only for UI')
  await expect(child(page).getByText('Reading the login form')).toBeVisible()
  await direct(page).press('Enter')
  await expect(child(page).locator('[data-user-message]').last()).toHaveText('Only for UI')
  expect(await sends(page)).toMatchObject([
    { terminal: 'codex', threadId: 'api', rootThreadId: 'native-thread', parentTurnId: 'root', target: { mode: 'start', turnId: 'child-turn' }, text: 'Only for API' },
    { terminal: 'codex', threadId: 'ui', rootThreadId: 'native-thread', parentTurnId: 'root', target: { mode: 'steer', turnId: 'child-turn' }, text: 'Only for UI' },
  ])
  await direct(page).press('Escape')
  await expect(main).toHaveText('Main draft')
  await expect(plan.locator('[data-subagent="ui"]')).toBeFocused()
  await plan.locator('button[aria-pressed=false]').click()
  await expect(plan.getByText('Build interface')).toBeVisible()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('standalone subagents use real history paging and surface a parent request', async ({ page }) => {
  await open(page)
  await page.locator('[data-subagent="tests"]').click()
  await expect(child(page)).toContainText('waiting for confirmation')
  await expect(direct(page)).toHaveAttribute('aria-disabled', 'true')
  await child(page).getByRole('button', { name: 'Load earlier content' }).click()
  await expect(child(page)).toContainText('Older child instructions')
  await page.evaluate(() => (window as any).codexFixture.workApproval())
  await child(page).getByRole('button', { name: /pending request/ }).click()
  await expect(child(page)).toHaveCount(0)
  await expect(page.getByText('Allow workspace inspection')).toBeVisible()
  expect(await sends(page)).toHaveLength(0)
})

test('unconfirmed sends stay scoped while switching targets and never retry on their own', async ({ page }) => {
  await open(page)
  await page.locator('[data-subagent="ui"]').click()
  await page.evaluate(() => { (window as any).hold = true; (window as any).reject = 'unknown' })
  await direct(page).fill('Check before repeating')
  await direct(page).press('Enter')
  await expect(child(page).getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await child(page).getByRole('button', { name: 'Back to main chat' }).click()
  await page.locator('[data-subagent="api"]').click()
  await page.evaluate(() => (window as any).release())
  await expect(direct(page)).toBeEmpty()
  await direct(page).press('Escape')
  await page.locator('[data-subagent="ui"]').click()
  await expect(direct(page)).toHaveText('Check before repeating')
  await expect(child(page)).toContainText('Delivery unconfirmed')
  await page.evaluate(() => (window as any).codexFixture.changeThread())
  await expect(child(page)).toHaveCount(0)
  expect(await sends(page)).toHaveLength(1)
})

test('the shared card and reader fit narrow panes in both themes', async ({ page }) => {
  for (const light of [true, false]) {
    await page.setViewportSize({ width: light ? 860 : 380, height: 720 })
    await open(page, { plan: true, zh: true, light })
    await page.locator('[data-turn-plan] button[aria-pressed=false]').click()
    const name = 'artifacts/native-children-dev/' + (light ? 'light-' : 'dark-')
    const pane = page.locator('[data-agent-session]')
    await page.mouse.move(0, 0)
    await pane.screenshot({ path: name + 'card.png', animations: 'disabled' })
    await page.locator('[data-subagent="ui"]').click()
    await expect(direct(page)).toBeFocused()
    await child(page).locator('summary').first().click()
    await expect(child(page).getByText('正在检查登录表单和错误处理逻辑。')).toBeVisible()
    await pane.screenshot({ path: name + 'reader.png', animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  }
})

test('keeps the parent reading position when background output grows and the child completes', async ({ page }) => {
  await open(page)
  const source = page.getByRole('region', { name: 'Conversation history', exact: true })
  const row = page.locator('[data-subagent="ui"]')
  await page.evaluate(async () => {
    const w = window as any
    const snapshot = await w.electron.terminal.conversation('codex')
    const before = Array.from({ length: 9 }, (_, i) => ({ id: 'past-' + i, turnId: 'previous-' + i, type: 'agentMessage', text: 'Earlier response. '.repeat(60), status: 'completed' }))
    w.codexFixture.progressSnapshot({ ...snapshot, items: [...before, ...snapshot.items] })
  })
  await expect(row).toBeInViewport()
  const start = await source.evaluate(el => el.scrollTop)
  expect(start).toBeGreaterThan(100)
  await row.click()
  await expect(direct(page)).toBeFocused()
  await page.evaluate(async () => {
    const w = window as any, snapshot = await w.electron.terminal.conversation('codex')
    const next = { id: 'new', turnId: 'next', type: 'agentMessage', text: 'New background response. '.repeat(400), status: 'completed' }
    w.codexFixture.progressSnapshot({ ...snapshot, turnId: null, items: [...snapshot.items, next],
      subagents: snapshot.subagents.map((agent: object) => ({ ...agent, status: 'completed' })) })
  })
  await child(page).getByRole('button', { name: 'Back to main chat' }).click()
  await expect(row).toBeFocused()
  await expect(row).toBeInViewport()
  await expect.poll(() => source.evaluate(el => el.scrollTop)).toBeCloseTo(start, 0)
  await expect(page.locator('[data-turn-plan="root"]')).toContainText('3 / 3 completed')
})

test('opens a child from a paged parent turn and returns to that exact history card', async ({ page }) => {
  await open(page)
  await page.evaluate(() => {
    const w = window as any
    w.codexFixture.pagedTurnAttachments()
    const read = w.electron.terminal.conversationHistory
    w.electron.terminal.conversationHistory = async (id: string, req: object) => ({ ...await read(id, req),
      subagents: [{ threadId: 'api', parentTurnId: 'older', title: 'Fix token refresh', status: 'completed' }] })
  })
  await page.getByRole('button', { name: 'Load earlier content' }).click()
  const plan = page.locator('[data-turn-plan="older"]')
  await plan.getByRole('button', { name: 'Subagents', exact: true }).click()
  const row = plan.locator('[data-subagent="api"]')
  await row.click()
  await expect(child(page)).toContainText('Inspect the login flow for api')
  await direct(page).fill('Follow up from history')
  await direct(page).press('Enter')
  await expect(child(page)).toContainText('Message accepted')
  expect(await sends(page)).toMatchObject([{ parentTurnId: 'older', threadId: 'api', target: { mode: 'start' } }])
  await child(page).getByRole('button', { name: 'Back to main chat' }).click()
  await expect(row).toBeFocused()
  await expect(page.getByText('Archived answer')).toBeVisible()
})

for (const engine of ['claude', 'opencode', 'dsh', 'agy']) {
  test(engine + ' uses the shared plan, reader and directed composer', async ({ page }) => {
    await page.setViewportSize({ width: engine === 'agy' ? 375 : 810, height: 680 })
    await open(page, { engine, light: engine !== 'agy' })
    await page.locator('[data-subagent="api"]').click()
    await expect(child(page)).toContainText('Inspect the login flow for api')
    await expect(child(page)).toContainText('The CLI may report task results')
    if (engine === 'agy') {
      await expect(child(page)).toContainText('once this task finishes')
      await expect(direct(page)).toHaveAttribute('aria-disabled', 'true')
      await expect(child(page).getByRole('button', { name: 'Retry' })).toHaveCount(0)
      await page.evaluate(async () => {
        const w = window as any, snapshot = await w.electron.terminal.conversation('agy')
        w.codexFixture.progressSnapshot({ ...snapshot, turnId: null })
      })
    }
    await expect(direct(page)).toBeFocused()
    await direct(page).fill('Only for ' + engine)
    await direct(page).press('Enter')
    await expect(child(page)).toContainText('Only for ' + engine)
    expect(await sends(page)).toEqual([expect.objectContaining({ threadId: 'api', parentTurnId: 'root', target: { mode: 'start', turnId: 'child-turn' } })])
    await page.locator('[data-agent-session]').screenshot({ path: 'artifacts/native-children-dev/' + engine + '-reader.png', animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(child(page)).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: /^Message / })).toBeVisible()
  })
}

test('a history-only child never offers a dead send or retry action', async ({ page }) => {
  await open(page, { engine: 'claude', zh: true, readOnly: true, light: true })
  await page.locator('[data-subagent="api"]').click()
  await expect(child(page)).toContainText('此子任务仅供查看')
  await expect(child(page).getByRole('textbox')).toHaveCount(0)
  await expect(child(page).getByRole('button', { name: /发送|重试$/ })).toHaveCount(0)
  await page.locator('[data-agent-session]').screenshot({ path: 'artifacts/native-children-dev/read-only.png', animations: 'disabled' })
  expect(await sends(page)).toHaveLength(0)
})

test('Pi keeps the native conversation free of empty child controls', async ({ page }) => {
  await open(page, { engine: 'pi' })
  await expect(page.getByText('Fix login retries and add a regression test.', { exact: true })).toBeVisible()
  await expect(page.locator('[data-turn-plan], [data-subagent], [data-subagent-thread]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).received)).toEqual([])
})
