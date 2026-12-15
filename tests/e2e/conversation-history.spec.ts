import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ConversationHistoryItem } from '../../src/shared/conversation-history'
import type { ConversationItem } from '../../src/shared/conversation-display'
import type { codexWindow } from './island-harness/codex-conversation'

const reader = (page: Page) => page.locator('[data-conversation-history-browser]')
async function setup(page: Page, query = '') {
  await page.goto('/codex-conversation.html?initialView=conversation' + query)
  await page.evaluate(() => (window as any).codexFixture.pagedHistory())
  await expect(page.getByText('Complete native original preview', { exact: true })).toBeVisible()
}
async function edge(browser: Locator, end = false) {
  return browser.getByRole('region').evaluate(async (host, end) => {
    host.scrollTop = end ? host.scrollHeight : 0
    host.dispatchEvent(new Event('scroll'))
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const top = host.getBoundingClientRect().top
    const row = [...host.querySelectorAll<HTMLElement>('[data-history-item]')].find(row => row.getBoundingClientRect().bottom > top)
    const anchor = { id: row?.dataset.historyItem, top: row ? row.getBoundingClientRect().top - top : 0 }
    return anchor
  }, end)
}

test('the history rail jumps to virtual prompts without fetching another page or losing the draft', async ({ page }) => {
  await setup(page)
  const composer = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await composer.fill('Draft while reading')
  await page.getByRole('button', { name: 'Load earlier content' }).click()
  const browser = reader(page)
  const nav = browser.getByRole('navigation', { name: 'Navigate inputs' })
  await expect(nav.getByRole('button')).toHaveCount(20)
  const first = browser.locator('[data-user-message="archive-880:item-880"]')
  await expect(first).toHaveCount(0)
  await nav.getByRole('button', { name: 'Input 1', exact: true }).click()
  await expect(first).toBeInViewport()
  await expect(nav.locator('[aria-current="step"]')).toHaveAccessibleName('Input 1')
  await nav.getByRole('button', { name: 'Input 13', exact: true }).press('Enter')
  await expect(browser.locator('[data-user-message="archive-904:item-904"]')).toBeInViewport()
  expect(await page.evaluate(() => (window as typeof codexWindow).codexFixture.archiveRequests)).toHaveLength(1)
  await browser.getByRole('button', { name: 'Back to latest' }).click()
  await expect(composer).toHaveText('Draft while reading')
  await expect(page.getByRole('navigation', { name: 'Navigate inputs' }).getByRole('button')).toHaveCount(50)
})

test('a finished Codex turn keeps the question and answer, and reads earlier work only on demand', async ({ page }, info) => {
  await page.setViewportSize({ width: 430, height: 780 })
  await page.goto('/codex-conversation.html?initialView=conversation&lang=zh-CN&theme=light')
  await page.evaluate(() => {
    const fixture = (window as typeof codexWindow).codexFixture
    window.electron.terminal.conversationHistory = fixture.archiveRead
    const turnId = 'archive-904'
    const row = (id: string, type: string, text: string) => ({ id, turnId, type, text, status: 'completed' })
    const items: ConversationItem[] = [
      row('prompt', 'userMessage', '导出的文件能保留原来的顺序吗？'),
      { ...row('progress', 'agentMessage', '我会核对导出逻辑和现有测试。'), phase: 'commentary' },
      { ...row('archive-904:item-904', 'archivedWork', ''), archivedCount: 82 },
      { ...row('test', 'commandExecution', 'npm test\nPreview'), deferred: true },
      { ...row('reply', 'agentMessage', '会。导出的文件顺序与列表中的排列一致。'), phase: 'final_answer' },
    ]
    fixture.progressSnapshot({ turnId: null, items })
  })
  const summary = page.locator('.conversation-work-toggle')
  await expect(summary).toHaveCount(1)
  await expect(summary).toContainText('84 项')
  await expect(summary).toContainText('npm test')
  await expect(page.getByRole('button', { name: '加载更早内容' })).toHaveCount(0)
  await expect(page.locator('[data-user-message="prompt"]')).toBeVisible()
  await expect(page.locator('[data-side-item="reply"]')).toBeVisible()
  const progress = page.locator('[data-side-item="progress"]')
  await expect(progress).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('compact-zh.png') })
  await summary.click()
  await expect(progress).toBeVisible()
  expect(await page.evaluate(() => (window as typeof codexWindow).codexFixture.archiveRequests)).toEqual([])
  await page.locator('.conversation-work summary').click()
  await expect(page.locator('.conversation-work pre')).toContainText('Complete native original')
  await expect(reader(page)).toHaveCount(0)
  await page.getByRole('button', { name: /过程记录.*82 项/ }).click()
  await expect(reader(page).locator('[data-history-item="archive-904:item-904"]')).toBeInViewport()
  expect(await page.evaluate(() => (window as typeof codexWindow).codexFixture.archiveRequests.at(-1))).toMatchObject({
    type: 'page', beforeItemId: 'archive-904:item-904',
  })
})

test('a deferred answer can be read in place with the input rail still available', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => {
    const fixture = (window as typeof codexWindow).codexFixture
    window.electron.terminal.conversationHistory = fixture.archiveRead
    fixture.progressSnapshot({ turnId: null, items: [
      { id: 'q', turnId: 'first', type: 'userMessage', text: 'First question', status: 'completed' },
      { id: 'a', turnId: 'first', type: 'agentMessage', text: 'Preview', status: 'completed', deferred: true, truncated: true },
      { id: 'latest', turnId: 'last', type: 'userMessage', text: 'Follow up', status: 'completed' },
    ] })
  })
  await page.getByRole('button', { name: 'Expand message' }).click()
  await expect(page.locator('[data-history-text-offset="0"]')).toContainText('Complete native original')
  await expect(reader(page)).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Navigate inputs' }).getByRole('button')).toHaveCount(2)
  await page.getByRole('button', { name: 'Collapse message' }).click()
  await expect(page.locator('[data-history-text-offset]')).toHaveCount(0)
})

test('scrolling stays in the transcript and the explicit history reader pages with a stable anchor', async ({ page }, info) => {
  // A cold Vite fixture build can share CPU with native integration checks.
  test.setTimeout(90000)
  await setup(page)
  await page.getByRole('region', { name: 'Conversation history', exact: true }).evaluate(host => { host.scrollTop = 0; host.dispatchEvent(new Event('scroll')) })
  const browser = reader(page)
  await expect(browser).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).codexFixture.archiveRequests)).toEqual([])
  await page.getByRole('button', { name: 'Load earlier content', exact: true }).click()
  await expect(browser).toBeVisible()
  await expect(browser).toHaveAttribute('data-page-count', '1')
  await expect(browser).not.toHaveAttribute('aria-busy', 'true')
  for (let index = 0; index < 8; index++) {
    const count = await page.evaluate(() => (window as any).codexFixture.archiveRequests.length)
    await page.evaluate(() => (window as any).codexFixture.holdArchive())
    const saved = await edge(browser)
    await page.evaluate(() => (window as any).codexFixture.releaseArchive())
    await expect.poll(() => page.evaluate(() => (window as any).codexFixture.archiveRequests.length)).toBe(count + 1)
    await expect(browser).not.toHaveAttribute('aria-busy', 'true')
    if (saved.id) {
      const offset = await browser.locator(`[data-history-item="${saved.id}"]`).evaluate(row => row.getBoundingClientRect().top - row.closest('[role="region"]')!.getBoundingClientRect().top)
      expect(Math.abs(offset - saved.top)).toBeLessThan(5)
    }
    expect(Number(await browser.getAttribute('data-page-count'))).toBeLessThanOrEqual(3)
    expect(await browser.locator('[data-history-item]').count()).toBeLessThan(30)
  }
  await expect(browser).toHaveAttribute('data-page-count', '3')
  const requestCount = await page.evaluate(() => (window as any).codexFixture.archiveRequests.length)
  await edge(browser, true)
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.archiveRequests.length)).toBe(requestCount + 1)
  await expect(browser).toHaveAttribute('data-page-count', '3')
  await page.screenshot({ path: `${info.outputDir}/bounded-history.png` })
  await browser.getByRole('button', { name: 'Back to latest', exact: true }).click()
  await expect(browser).toHaveCount(0)
  const calls = await page.evaluate(() => (window as any).codexFixture.calls)
  expect(calls.sends).toEqual([]); expect(calls.create).toBe(0); expect(calls.kill).toBe(0)
})

test('long originals use one chunk, retain the draft and restore after hiding the pane', async ({ page }, info) => {
  await page.setViewportSize({ width: 420, height: 740 })
  await setup(page, '&theme=light')
  const composer = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await composer.fill('Keep my unsent draft')
  await page.getByRole('button', { name: 'Read full content', exact: true }).click()
  const browser = reader(page), content = browser.locator('[data-history-text-offset]')
  await expect(content).toHaveAttribute('data-history-text-offset', '0')
  let offset = 0
  while (await browser.getByRole('button', { name: 'Next section', exact: true }).isEnabled()) {
    expect((await content.textContent())!.length).toBeLessThanOrEqual(16000)
    await browser.getByRole('button', { name: 'Next section', exact: true }).click()
    offset += 16000
    await expect(content).toHaveAttribute('data-history-text-offset', String(offset))
  }
  await expect(content).toContainText('END OF NATIVE ORIGINAL')
  await page.getByRole('button', { name: 'Other workspace', exact: true }).click()
  await expect(browser).toHaveCount(0)
  await page.getByRole('button', { name: 'Other workspace', exact: true }).click()
  await expect(content).toHaveAttribute('data-history-text-offset', String(offset))
  await browser.getByRole('button', { name: 'Previous section', exact: true }).click()
  await expect(content).toHaveAttribute('data-history-text-offset', String(offset - 16000))
  expect(await browser.evaluate(host => host.scrollWidth - host.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `${info.outputDir}/long-content-light.png` })
  await browser.getByRole('button', { name: 'Back to history', exact: true }).click()
  await expect(browser.locator('[data-history-item="archive-999:item-999"]')).toBeInViewport()
  await browser.getByRole('button', { name: 'Back to latest', exact: true }).click()
  await expect(composer).toHaveText('Keep my unsent draft')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  await page.getByRole('button', { name: 'Read full content', exact: true }).click()
  await expect(browser).toBeVisible()
  await composer.press('Enter')
  await expect(browser).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['Keep my unsent draft'])
})

test('failed reads retry and late responses cannot enter a different thread', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => (window as any).codexFixture.archiveFailure(true))
  await page.getByRole('button', { name: 'Read full content', exact: true }).click()
  await expect(reader(page).getByRole('alert')).toContainText('Fixture history unavailable')
  await page.evaluate(() => (window as any).codexFixture.archiveFailure(false))
  await reader(page).getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(reader(page).locator('[data-history-text-offset]')).toContainText('Complete native original')
  await page.evaluate(() => (window as any).codexFixture.holdArchive())
  await reader(page).getByRole('button', { name: 'Next section', exact: true }).click()
  await page.evaluate(() => { (window as any).codexFixture.changeThread(); (window as any).codexFixture.releaseArchive() })
  await expect(reader(page)).toHaveCount(0)
  await expect(page.getByText('Complete native original', { exact: true })).toHaveCount(0)
})

for (const view of ['transcript', 'archive'] as const) {
  test(`expanding truncated reasoning reads its original in the ${view} row`, async ({ page }) => {
    await page.goto('/codex-conversation.html?initialView=conversation')
    await page.evaluate(() => (window as any).codexFixture.truncatedReasoning())
    if (view === 'archive') await page.getByRole('button', { name: 'Load earlier content', exact: true }).click()
    else await page.locator('.conversation-work-toggle').click()
    const host = view === 'archive' ? reader(page) : page.locator('.conversation-work')
    const row = host.locator('details'), toggle = row.locator('summary')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(host.getByRole('button', { name: 'Read full content', exact: true })).toHaveCount(0)
    expect(await page.evaluate(() => (window as any).codexFixture.archiveRequests)).toEqual([])

    await page.evaluate(() => (window as any).codexFixture.archiveFailure(true))
    await toggle.press('Enter')
    await expect(row.getByRole('alert')).toBeVisible()
    await expect(row.locator('pre')).toHaveText('Thinking preview')
    await page.evaluate(() => (window as any).codexFixture.archiveFailure(false))
    await row.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(row.locator('pre')).toContainText('Complete native original')
    await expect(host.getByRole('button', { name: 'Read full content', exact: true })).toHaveCount(0)
    await row.getByRole('button', { name: 'Next section', exact: true }).click()
    await expect(row.getByRole('button', { name: 'Previous section', exact: true })).toBeEnabled()
    expect((await row.locator('pre').textContent())!.length).toEqual(16000)
    expect(await page.evaluate(() => (window as any).codexFixture.archiveRequests.at(-1))).toMatchObject({
      type: 'text', threadId: 'native-thread', itemId: 'older:thinking', turnId: 'older', offset: 16000, version: 'fixture-version',
    })
    await page.evaluate(() => (window as any).codexFixture.holdArchive())
    await row.getByRole('button', { name: 'Previous section', exact: true }).click()
    await toggle.press('Enter')
    await page.evaluate(() => (window as any).codexFixture.releaseArchive())
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(row.locator('pre')).toHaveCount(0)
    await expect(reader(page)).toHaveCount(view === 'archive' ? 1 : 0)
  })
}

test('paged history keeps progress and tool output in one disclosure and attachments with the reply', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.pagedTurnAttachments())
  await page.getByRole('button', { name: 'Load earlier content', exact: true }).click()
  const browser = reader(page)
  const oldReply = browser.locator('[data-history-item="older:answer"]')
  const process = browser.locator('[data-history-item="older:thinking"]')
  const toggle = process.locator(':scope > details > summary')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toContainText('4 activities')
  await expect(process.locator('[data-history-detail], pre')).toHaveCount(0)
  await expect(browser.getByText('Checking the archived file.', { exact: true })).toHaveCount(0)
  await expect(browser.getByRole('button', { name: 'Read full content' })).toHaveCount(0)
  await expect(browser.locator('[data-history-item="older:prompt"]')).toHaveText('Archived request')
  await expect(oldReply).toContainText('Archived answer')
  await toggle.press('Enter')
  await expect(process.getByText('Checking the archived file.', { exact: true })).toBeVisible()
  const thinking = process.locator('[data-history-detail="older:thinking"]')
  await expect(thinking.locator('summary')).toHaveAttribute('aria-expanded', 'false')
  await thinking.locator('summary').press('Enter')
  await expect(thinking).toContainText('Compare the earlier changes.')
  const command = process.locator('[data-history-detail="older:command"]')
  expect(await page.evaluate(() => (window as any).codexFixture.archiveRequests)).toEqual([])
  await command.locator('summary').press('Enter')
  await expect(command.locator('pre')).toContainText('Complete native original')
  await command.getByRole('button', { name: 'Next section' }).click()
  await expect(command.locator('pre')).toHaveAttribute('data-history-text-offset', '16000')
  await toggle.press('Enter')
  await expect(process.locator('[data-history-detail], pre')).toHaveCount(0)
  const plan = oldReply.getByRole('region', { name: 'Execution plan', exact: true })
  await expect(browser.getByRole('region', { name: 'Execution plan', exact: true })).toHaveCount(1)
  await plan.getByRole('button').click()
  await expect(plan).toContainText('Inspect earlier work')
  await oldReply.locator('[data-turn-files="older"]').click()
  const files = browser.locator('[data-turn-files-panel="older"]')
  await expect(files.locator('summary')).toContainText('src/archived.ts')
  await expect(files.locator('details[open], pre')).toHaveCount(0)
  await files.locator('summary').press('Enter')
  await expect(files.locator('pre')).toContainText('+archived')
  await expect(browser.locator('[data-history-item="recent:answer"] [data-turn-files]')).toHaveCount(0)
})

test('a truncated reply expands in place, resumes its section, and collapses without losing the conversation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 })
  await page.goto('/codex-conversation.html?initialView=conversation&theme=light&engine=agy')
  await page.evaluate(() => {
    const fixture = (window as any).codexFixture
    fixture.pagedHistory()
    const read = window.electron.terminal.conversationHistory!
    window.electron.terminal.conversationHistory = async (id, request) => {
      if (request.type === 'text') return read(id, request)
      return { type: 'page', threadId: request.threadId, olderCursor: null, newerCursor: null, anchorId: 'step:2', items: [
        { id: 'step:1', turnId: 'step:1', type: 'userMessage', text: 'Archived request', textLength: 16, status: 'completed' },
        { id: 'step:2', turnId: 'step:1', type: 'agentMessage', text: 'Long reply preview. '.repeat(250), textLength: 100000, truncated: true, status: 'completed' },
      ] }
    }
  })
  await page.getByRole('button', { name: 'Load earlier content' }).click()
  const browser = reader(page), reply = browser.locator('[data-history-item="step:2"]')
  await expect(reply.getByText('Antigravity', { exact: true })).toBeVisible()
  await expect(browser.getByRole('button', { name: 'Expand message' })).toHaveCount(1)
  expect(await page.evaluate(() => (window as any).codexFixture.archiveRequests)).toEqual([])
  await reply.getByRole('button', { name: 'Expand message' }).press('Enter')
  await expect(reply.locator('[data-history-text-offset="0"]')).toContainText('Complete native original')
  await expect(browser.getByRole('heading', { name: 'Conversation history' })).toBeVisible()
  await expect(browser.locator('[data-history-item="step:1"]')).toHaveText('Archived request')
  await reply.getByRole('button', { name: 'Next section' }).click()
  await expect(reply.locator('[data-history-text-offset="16000"]')).toBeVisible()
  await page.getByRole('button', { name: 'Other workspace' }).click()
  await expect(browser).toHaveCount(0)
  await page.getByRole('button', { name: 'Other workspace' }).click()
  await expect(reply.locator('[data-history-text-offset="16000"]')).toBeVisible()
  await reply.getByRole('button', { name: 'Collapse message' }).press('Enter')
  await expect(browser.locator('[data-history-text-offset]')).toHaveCount(0)
  await expect(reply.getByRole('button', { name: 'Expand message' })).toBeFocused()
  expect(await browser.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
})

test('opening at a native page boundary reveals the previous question and joins work across both pages', async ({ page }, info) => {
  await page.setViewportSize({ width: 820, height: 800 })
  await page.goto('/codex-conversation.html?initialView=conversation&theme=light&lang=zh-CN')
  await page.evaluate(() => {
    const fixture = (window as any).codexFixture
    fixture.truncatedReasoning()
    const item = (turnId: string, id: string, type: string, text: string, fields: Partial<ConversationHistoryItem> = {}): ConversationHistoryItem =>
      ({ turnId, id: turnId + ':' + id, type, text, textLength: text.length, status: 'completed', ...fields })
    const older = [
      item('older', 'prompt', 'userMessage', '导出清单时，如果没有选中任何文件，会发生什么？'),
      item('older', 'progress', 'agentMessage', '我会核对导出入口和已有测试。', { phase: 'commentary' }),
    ]
    const newer = [
      item('older', 'thinking', 'reasoning', '检查空列表分支。'),
      item('older', 'command', 'commandExecution', 'npm test\nAll tests passed.', { activity: 'npm test' }),
      item('older', 'answer', 'agentMessage', '没有选中文件时，导出按钮会保持禁用。选中至少一个文件后，就可以导出清单。', { phase: 'final_answer' }),
      item('next', 'prompt', 'userMessage', '导出的文件会保留原来的顺序吗？'),
      item('next', 'reply', 'agentMessage', '会。清单按照你在列表中排列的顺序写入，文件名和相对路径也会一并保留。'),
    ]
    window.electron.terminal.conversationHistory = async (_id, request) => {
      if (request.type !== 'page') throw new Error('Unexpected text read')
      return { type: 'page', threadId: request.threadId, items: request.cursor ? older : newer,
        olderCursor: request.cursor ? null : 'earlier-page', newerCursor: request.cursor ? 'later-page' : null }
    }
  })
  await page.getByRole('button', { name: '加载更早内容' }).click()
  const browser = reader(page)
  await expect(browser).toHaveAttribute('data-page-count', '2')
  const prompt = browser.locator('[data-history-item="older:prompt"]')
  await expect(prompt).toBeInViewport()
  await expect(browser.getByText('检查空列表分支。')).toHaveCount(0)
  await expect(browser.getByText('我会核对导出入口和已有测试。')).toHaveCount(0)
  const toggle = browser.locator('summary')
  await expect(toggle).toHaveCount(1)
  await expect(toggle).toHaveText(/过程记录.*3 项/)
  await expect(browser.getByText('会。清单按照', { exact: false })).toBeVisible()
  await browser.screenshot({ path: info.outputPath('history-collapsed-zh.png') })
  await toggle.press('Enter')
  await expect(browser.getByText('我会核对导出入口和已有测试。')).toBeVisible()
  await expect(browser.locator('[data-history-detail="older:thinking"] details')).not.toHaveAttribute('open', '')
  await browser.screenshot({ path: info.outputPath('history-expanded-zh.png') })
})
