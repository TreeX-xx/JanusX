import { test, expect } from '@playwright/test'
import { CodexConversation, DesktopCodexConversation } from '../../src/main/terminal/codex-conversation'

test('a terminal request stays with the conversation through a round trip and releases the draft on resolution', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 })
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox')
  await input.fill('保留这份草稿')
  await page.evaluate(() => (window as any).codexFixture.changeLanguage('zh-CN'))
  const native = new DesktopCodexConversation('codex', () => {})
  const wire = native as any
  const show = () => page.evaluate(snapshot => (window as any).codexFixture.progressSnapshot(snapshot), native.snapshot())
  const history = page.getByRole('region', { name: '对话记录', exact: true })
  const handoff = history.getByRole('button', { name: '切换到终端', exact: true })
  const send = page.getByRole('button', { name: '发送', exact: true })
  try {
    wire.attach({ id: 'native-thread', turns: [] })
    wire.receive({ method: 'item/completed', params: { threadId: 'native-thread', turnId: 't', item: { id: 'answer', type: 'agentMessage', text: '已有回复' } } })
    wire.receive({ id: 6, method: 'attestation/generate', params: {} })
    await show()
    await expect(history.getByText('已有回复')).toBeVisible()
    await expect(handoff).toHaveCount(0)
    await expect(send).toBeEnabled()
    wire.receive({ id: 7, method: 'mcpServer/elicitation/request', params: {
      threadId: 'native-thread', turnId: 't', serverName: 'fixture', mode: 'form', message: 'Choose a project',
      requestedSchema: { type: 'object', properties: { project: { type: 'string' } }, required: ['project'] },
    } })
    await show()
    await expect(history.getByText('已有回复')).toBeVisible()
    await expect(handoff).toBeInViewport()
    await expect(page.locator('[data-conversation-interactions]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /查看对话|返回待处理提示/ })).toHaveCount(0)
    await expect(send).toBeDisabled()
    await handoff.click()
    await expect(page.locator('.xterm')).toBeVisible()
    await page.getByRole('button', { name: '切换到对话视图' }).click()
    await expect(handoff).toBeVisible()
    await expect(input).toHaveText('保留这份草稿')
    await expect(send).toBeDisabled()
    wire.receive({ method: 'serverRequest/resolved', params: { requestId: 7 } })
    await show()
    await expect(handoff).toHaveCount(0)
    await expect(send).toBeEnabled()
    await expect(input).toHaveText('保留这份草稿')
    expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  } finally {
    await native.dispose()
  }
})

for (const engine of ['claude', 'codex', 'opencode', 'pi', 'dsh', 'agy']) test(`${engine} puts terminal handoff in the message flow`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 })
  await page.goto(`/codex-conversation.html?initialView=conversation&engine=${engine}`)
  const history = page.getByRole('region', { name: 'Conversation history', exact: true })
  const handoff = history.getByRole('button', { name: 'Switch to terminal', exact: true })
  const input = page.locator('[data-conversation-input]')
  const send = page.getByRole('button', { name: 'Send', exact: true })
  const show = (needsTerminal: boolean, withHistory: boolean) => page.evaluate(({ needsTerminal, withHistory }) => {
    (window as any).codexFixture.progressSnapshot({ turnId: null, needsTerminal, items: withHistory
      ? [{ type: 'agentMessage', id: 'earlier', turnId: 'fixture', text: 'Previous response', status: 'completed' }]
      : [] })
  }, { needsTerminal, withHistory })
  await input.fill('Keep my draft')
  for (const withHistory of [false, true]) {
    await show(true, withHistory)
    await expect(handoff).toBeInViewport()
    await expect(page.locator('[data-conversation-interactions]')).toHaveCount(0)
    await expect(send).toBeDisabled()
    if (withHistory) await expect(history.getByText('Previous response')).toBeVisible()
    await show(false, withHistory)
    await expect(handoff).toHaveCount(0)
    await expect(input).toHaveText('Keep my draft')
    await expect(send).toBeEnabled()
  }
})

test('Claude identifies a WebSearch approval and leaves its options in the message flow', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation&engine=claude')
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({ turnId: 't', needsTerminal: false, items: [],
    approvals: [{ id: 'search', itemId: 'tool:search', kind: 'command', toolName: 'WebSearch', description: 'JanusX approval fixture' }] }))
  const approval = page.getByRole('region', { name: 'Conversation history', exact: true }).getByRole('group', { name: 'Pending approval' })
  await expect(approval.getByText('Allow WebSearch?')).toBeVisible()
  await expect(approval.getByText('JanusX approval fixture')).toBeVisible()
  await expect(approval.getByRole('radio', { name: 'Allow once', exact: true })).toBeEnabled()
  await approval.getByRole('radio', { name: 'Decline', exact: true }).check()
  await approval.getByRole('button', { name: 'Confirm · Decline', exact: true }).click()
  await expect(page.locator('[data-request-receipt]')).toContainText('Decline')
  await expect(page.locator('[data-conversation-interactions]')).toHaveCount(0)
})

test('native reasoning and tool starts restore the running footer before any reply text', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await expect(page.getByRole('combobox')).toBeVisible()
  const native = new CodexConversation('codex', () => {})
  const wire = native as any
  const emit = (method: string, params: object) => wire.receive({ method, params: { threadId: 'native-thread', turnId: 't', ...params } })
  const show = () => page.evaluate(snapshot => (window as any).codexFixture.progressSnapshot(snapshot), native.snapshot())
  const retry = page.locator('[data-conversation-notice=retry]')
  const running = page.locator('[data-conversation-running]')
  try {
    wire.attach({ id: 'native-thread', turns: [] })
    emit('turn/started', { turn: { id: 't' } })
    emit('item/completed', { item: { type: 'userMessage', id: 'user', content: [{ type: 'text', text: 'Check the changes' }] } })
    for (const item of [{ type: 'reasoning', id: 'thought' }, { type: 'commandExecution', id: 'tool', command: 'git status' }]) {
      emit('error', { willRetry: true, error: { message: 'Reconnecting... 1/5' } })
      await show()
      await expect(retry).toBeVisible()
      await expect(running).toHaveCount(0)
      emit('item/started', { item })
      await show()
      await expect(retry).toHaveCount(0)
      await expect(running).toBeVisible()
    }
    await expect(running).toContainText('git status')
  } finally {
    await native.dispose()
  }
})

test('retry updates in place, preserves the draft and disappears on recovery without new input', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox')
  await input.fill('Keep my draft')
  await page.evaluate(() => (window as any).codexFixture.retryStatus())
  const notice = page.locator('[data-conversation-notice=retry]')
  await expect(notice.getByRole('status')).toHaveText('Retrying connection1/5')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(notice.locator('pre')).toBeHidden()
  await notice.getByText('View details').click()
  await expect(notice.locator('pre')).toContainText('interrupted')
  await page.evaluate(() => (window as any).codexFixture.retryStatus('retry', 'Reconnecting... 2/5'))
  await expect(notice).toHaveCount(1)
  await expect(notice.getByRole('status')).toHaveText('Retrying connection2/5')
  await page.evaluate(() => (window as any).codexFixture.retryStatus('recovered'))
  await expect(notice).toHaveCount(0)
  await expect(page.getByText('Connection recovered. Review complete.')).toBeVisible()
  await expect(input).toHaveText('Keep my draft')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('native retry, turn failure and connection errors have no duplicate terminal banner', async ({ page }) => {
  await page.goto('/codex-conversation.html')
  for (const stage of ['retry', 'failed']) {
    await page.evaluate(stage => (window as any).codexFixture.retryStatus(stage), stage)
    await expect(page.locator('.xterm')).toBeVisible()
    await expect(page.locator('[data-conversation-notice]:visible')).toHaveCount(0)
    await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
    await expect(page.locator('[data-conversation-notice]:visible')).toHaveCount(1)
    await page.getByRole('button', { name: 'Switch to terminal view', exact: true }).click()
  }
  await page.evaluate(() => (window as any).codexFixture.fail())
  await expect(page.locator('[data-conversation-notice]:visible')).toHaveCount(0)
})

test('failure remains in its own turn, outside collapsed tools, while the next turn runs', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.retryStatus('failed', 'Retry limit reached'))
  const failure = page.locator('[data-conversation-notice=failure]')
  await expect(failure.getByRole('alert')).toHaveText('This response could not be completed')
  await failure.getByText('View details').click()
  await expect(failure.locator('pre')).toHaveText('Retry limit reached')
  await page.getByRole('combobox').fill('Continue the review')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(failure).toHaveCount(1)
  await expect(page.locator('[data-conversation-notice=retry]')).toHaveCount(0)
  await expect(page.getByText('Continue the review', { exact: true })).toBeVisible()
})

for (const theme of ['dark', 'planche', 'white']) test(`retry and failure notices fit a narrow ${theme} pane`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/codex-conversation.html?initialView=conversation&theme=${theme}&lang=zh-CN`)
  await page.evaluate(() => (window as any).codexFixture.retryStatus('retry', 'Reconnecting... 1/5\n' + 'connection-detail/'.repeat(40)))
  const retry = page.locator('[data-conversation-notice=retry]')
  await expect(retry.getByRole('status')).toHaveText('正在重试连接1/5')
  await expect(retry.locator('svg')).toHaveCSS('animation-name', 'none')
  await page.screenshot({ path: `artifacts/conversation-notices/retry-${theme}.png` })
  await page.evaluate(() => (window as any).codexFixture.retryStatus('failed', '连接重试次数已用尽。\n' + 'connection-detail/'.repeat(40)))
  const failure = page.locator('[data-conversation-notice=failure]')
  await failure.getByText('查看详情', { exact: true }).click()
  expect(await failure.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: `artifacts/conversation-notices/failure-${theme}.png` })
})
