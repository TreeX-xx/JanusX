import { expect, test, type Page } from '@playwright/test'

// weave:workbench-conversation-clips
async function setup(page: Page, theme = 'light') {
  await page.goto('/codex-conversation.html?initialView=conversation&theme=' + theme)
  await page.getByRole('combobox', { name: 'Message Codex' }).waitFor()
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({ turnId: null, items: [
    { id: 'u', turnId: 'review', type: 'userMessage', status: 'completed', text: '搜索结果一刷新，刚才看的那一行就跳走了。怎么解决？' },
    { id: 'edit', turnId: 'review', type: 'fileChange', status: 'completed', text: '', files: [
      { path: 'src/session.ts', diff: '@@ -1 +1 @@\n-const key = index\n+const key = session.id' },
    ] },
    { id: 'a', turnId: 'review', type: 'agentMessage', receivedAt: Date.now(), status: 'completed', text: [
      '建议分开处理两件事。先记住选中了哪条会话，再记住它在屏幕上的位置。',
      '### 1. 用会话 ID 追踪选中项',
      '用 `session.id` 记录选择。即使搜索结果重新排序，也能找到原来那条会话。',
      '### 2. 让选中行停在原位',
      '刷新前，记下选中行距列表顶部的距离。新结果插入后，按实际高度补偿滚动距离，让选中行留在原来的位置。',
      '### 3. 用户滚动时停止补偿',
      '如果用户已经主动滚动，就以当前看到的位置为准，取消上一次刷新留下的调整。',
    ].join('\n\n') },
  ] }))
  const paragraphs = page.locator('[data-side-item="a"] p')
  const shelf = page.locator('[data-clips]')
  const cards = shelf.locator('article')
  const pin = page.getByRole('button', { name: 'Pin to right' })
  await expect(paragraphs).toHaveCount(4)
  return { paragraphs, pin, shelf, cards }
}

test('pin directly, locate duplicates, reorder and remove through the last clip', async ({ page }) => {
  const { paragraphs, pin, shelf, cards } = await setup(page)
  const input = page.getByRole('combobox', { name: 'Message Codex' })
  await input.fill('Keep my draft')
  await expect(shelf).toHaveCount(0)
  await expect(pin).toHaveCount(0)
  await paragraphs.nth(1).selectText()
  await expect(page.getByRole('button', { name: 'Ask in side chat' })).toBeVisible()
  await pin.click()
  await expect(cards).toHaveCount(1)
  await expect(cards.locator('code')).toHaveText('session.id')
  await paragraphs.nth(3).click({ modifiers: ['Alt'] })
  await expect(cards).toHaveCount(2)
  await paragraphs.nth(1).click({ modifiers: ['Alt'] })
  await expect(cards).toHaveCount(2)
  await cards.last().getByRole('button', { name: /Drag to reorder/ }).press('ArrowUp')
  await expect(cards.first()).toContainText('如果用户已经主动滚动')
  await cards.first().getByRole('button', { name: /Drag to reorder/ }).dragTo(cards.last())
  await expect(cards.last()).toContainText('如果用户已经主动滚动')
  await cards.last().hover()
  await cards.last().getByRole('button', { name: 'Context' }).click()
  await expect(shelf).toContainText('建议分开处理')
  await shelf.getByRole('button', { name: 'Back to clips' }).click()
  await shelf.getByRole('button', { name: 'Hide clips' }).click()
  await expect(shelf).toBeHidden()
  await page.getByRole('button', { name: 'Show clips' }).click()
  await expect(cards).toHaveCount(2)
  await cards.first().hover()
  await cards.first().getByRole('button', { name: 'Remove clip' }).click()
  await expect(cards).toHaveCount(1)
  await cards.first().hover()
  await cards.first().getByRole('button', { name: 'Remove clip' }).click()
  await expect(shelf).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show clips' })).toHaveCount(0)
  await expect(input).toHaveText('Keep my draft')
})

test('docked clips and changes share the area above the stationary composer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { paragraphs, pin, shelf } = await setup(page)
  const composer = page.locator('[data-agent-session] form')
  const initial = (await composer.boundingBox())!
  await paragraphs.nth(1).selectText()
  await pin.click()
  await expect(shelf).toBeVisible()
  expect(await composer.boundingBox()).toEqual(initial)
  await shelf.getByRole('button', { name: 'Resize clips' }).press('ArrowLeft')
  const dock = (await shelf.boundingBox())!
  expect(dock.y + dock.height).toBeLessThanOrEqual(initial.y)
  expect(await composer.boundingBox()).toEqual(initial)
  await page.locator('[data-turn-files="review"]').click()
  const files = page.locator('[data-turn-files-panel]')
  await expect(files).toBeVisible()
  expect(await files.boundingBox()).toEqual(dock)
  await files.getByRole('button', { name: /Clips/ }).click()
  expect(await shelf.boundingBox()).toEqual(dock)
  expect(await composer.boundingBox()).toEqual(initial)
  await page.setViewportSize({ width: 475, height: 790 })
  const narrow = await shelf.boundingBox()
  const bottom = await composer.boundingBox()
  await shelf.getByRole('button', { name: 'File changes' }).click()
  expect(await files.boundingBox()).toEqual(narrow)
  expect(await composer.boundingBox()).toEqual(bottom)
  await expect(paragraphs.last()).toBeInViewport()
})

test('file changes use the same space and retain the expanded patch', async ({ page }) => {
  const { paragraphs, pin, shelf, cards } = await setup(page, 'dark')
  await paragraphs.nth(1).selectText()
  await pin.click()
  const files = page.locator('[data-turn-files-panel]')
  const trigger = page.locator('[data-turn-files="review"]')
  await trigger.click({ modifiers: ['Alt'] })
  await expect(shelf).toBeHidden()
  await files.locator('summary').click()
  await expect(files).toContainText('const key = session.id')
  await files.getByRole('button', { name: /Clips/ }).click()
  await expect(files).toBeHidden()
  await expect(cards).toHaveCount(1)
  await paragraphs.nth(2).selectText()
  await pin.click()
  await expect(cards).toHaveCount(2)
  await shelf.getByRole('button', { name: 'File changes' }).click()
  await expect(files.locator('details')).toHaveAttribute('open', '')
  await files.getByRole('button', { name: /Clips/ }).click()
  await shelf.getByRole('button', { name: 'Float clips' }).click()
  await expect(files).toBeVisible()
  await expect(shelf).toHaveAttribute('data-clips', 'floating')
  await shelf.getByRole('button', { name: 'Dock to right' }).click()
  await trigger.click()
  await expect(files).toBeVisible()
  await files.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(shelf).toBeVisible()
  await expect(cards).toHaveCount(2)
})

test('preserves the reading anchor on resize, and finds a recycled reply while output continues', async ({ page }) => {
  const { shelf, cards, pin } = await setup(page, 'white')
  await page.setViewportSize({ width: 960, height: 780 })
  await page.evaluate(() => {
    const items = Array.from({ length: 48 }, (_, i) => [
      { id: 'q' + i, turnId: 'turn' + i, type: 'userMessage', status: 'completed', text: 'Question ' + i },
      { id: 'r' + i, turnId: 'turn' + i, type: 'agentMessage', status: i === 47 ? 'inProgress' : 'completed',
        text: ['A paragraph that wraps after the shelf opens. '.repeat(12), 'The same words in every reply.', 'Next paragraph. '.repeat(20)].join('\n\n') },
    ]).flat()
    ;(window as any).codexFixture.progressSnapshot({ turnId: 'turn47', items })
  })
  await page.getByRole('button', { name: 'Input 9', exact: true }).press('Enter')
  const original = page.locator('[data-side-item=r8] p').nth(1)
  await expect(original).toBeInViewport()
  const y = (await original.boundingBox())!.y
  await original.selectText()
  await pin.click()
  await expect(shelf).toBeVisible()
  await expect.poll(async () => Math.abs((await original.boundingBox())!.y - y)).toBeLessThan(3)
  await page.evaluate(() => (window as any).codexFixture.delta('\n\nMore output while reading.'))
  await expect.poll(async () => Math.abs((await original.boundingBox())!.y - y)).toBeLessThan(3)
  await page.getByRole('button', { name: 'Back to latest' }).click()
  await expect(original).toHaveCount(0)
  await page.locator('[data-side-item=r47] p').nth(1).click({ modifiers: ['Alt'] })
  await expect(cards).toHaveCount(2)
  await cards.first().hover()
  await cards.first().getByRole('button', { name: 'Go to source' }).click()
  await expect(original).toBeInViewport()
  await expect.poll(() => original.evaluate(node =>
    Math.abs(node.getBoundingClientRect().top - node.closest('[role=region]')!.getBoundingClientRect().top - 40))).toBeLessThan(3)
})

test('drag a partial selection, append several paragraphs, and preserve clips across side chat and narrow layout', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { paragraphs, pin, shelf, cards } = await setup(page)
  const paragraph = paragraphs.nth(1)
  await paragraph.evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node.querySelector('code')!)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  })
  const code = (await paragraph.locator('code').boundingBox())!
  await page.mouse.move(code.x + 10, code.y + 5)
  await page.mouse.down()
  // Chromium on macOS distinguishes reselecting from dragging by the press duration.
  if (process.platform === 'darwin') await page.waitForTimeout(350)
  await page.mouse.move(code.x + 45, code.y + 15, { steps: 5 })
  await expect(page.getByText('Drop to pin')).toBeVisible()
  await page.mouse.move(1170, 340, { steps: 5 })
  await page.mouse.up()
  await expect(cards).toHaveCount(1)
  await expect(cards.first().locator('> div')).toHaveText('session.id')
  await expect(shelf).toHaveCSS('animation-name', 'none')
  await paragraphs.nth(2).evaluate(node => {
    const range = document.createRange()
    range.setStart(node.firstChild!, 4)
    range.setEnd(node.nextElementSibling!.nextElementSibling!.firstChild!, 10)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  })
  await pin.click()
  await expect(cards).toHaveCount(2)
  await expect(cards.last().locator('h3')).toHaveText('3. 用户滚动时停止补偿')
  await expect(cards.last().locator('p')).toHaveCount(2)
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  await expect(shelf).toBeHidden()
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  await expect(cards).toHaveCount(2)
  await page.setViewportSize({ width: 475, height: 790 })
  await expect(shelf).toBeInViewport()
  await expect(paragraphs.last()).toBeInViewport()
  const box = (await shelf.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual((await paragraphs.last().boundingBox())!.y)
})

test('archived replies share the review area and only reply text offers clipping', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { pin, shelf, cards } = await setup(page)
  await page.locator('[data-side-source=message]').first().selectText()
  await expect(page.getByRole('button', { name: 'Ask in side chat' })).toBeVisible()
  await expect(pin).toHaveCount(0)
  await page.evaluate(() => (window as any).codexFixture.pagedTurnAttachments())
  await page.getByRole('button', { name: 'Load earlier content', exact: true }).click()
  const browser = page.locator('[data-conversation-history-browser]')
  const composer = page.locator('[data-agent-session] form')
  const initial = await composer.boundingBox()
  await browser.getByText('Archived answer', { exact: true }).selectText()
  await pin.click()
  await expect(cards).toHaveCount(1)
  const dock = await shelf.boundingBox()
  expect(await composer.boundingBox()).toEqual(initial)
  await browser.locator('[data-turn-files="older"]').click()
  const files = browser.locator('[data-turn-files-panel]')
  expect(await files.boundingBox()).toEqual(dock)
  await files.locator('summary').click()
  await files.locator('pre').selectText()
  await expect(page.getByRole('button', { name: 'Ask in side chat' })).toBeVisible()
  await expect(pin).toHaveCount(0)
  await files.getByRole('button', { name: /Clips/ }).click()
  await cards.hover()
  await cards.getByRole('button', { name: 'Remove clip' }).click()
  await expect(shelf).toHaveCount(0)
  await expect(files.locator('pre')).toBeVisible()
  await expect(files.locator('pre')).toContainText('+archived')
})

test('clips retain the selected revision, support dragging the divider, and respect motion preferences', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const { shelf, cards } = await setup(page)
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({ turnId: 'active', items: [
    { id: 'reply', turnId: 'active', type: 'agentMessage', status: 'inProgress', text: 'An early recommendation.' },
  ] }))
  const answer = page.locator('[data-side-item=reply] p')
  await answer.hover()
  await page.keyboard.down('Alt')
  await expect(answer).toHaveAttribute('data-clip-target', '')
  await answer.click()
  await page.keyboard.up('Alt')
  await expect(shelf).not.toHaveCSS('animation-name', 'none')
  await page.evaluate(() => (window as any).codexFixture.delta(' Additional findings.'))
  await expect(answer).toContainText('Additional findings.')
  await expect(cards).not.toContainText('Additional findings.')
  await cards.hover()
  await cards.getByRole('button', { name: 'Context' }).click()
  await expect(shelf).not.toContainText('Additional findings.')
  await shelf.getByRole('button', { name: 'Back to clips' }).click()
  const divider = shelf.getByRole('button', { name: 'Resize clips' })
  await divider.hover()
  const start = (await divider.boundingBox())!
  const before = (await shelf.boundingBox())!.width
  await page.mouse.down()
  await page.mouse.move(start.x - 50, start.y + 50, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await shelf.boundingBox())!.width).toBeGreaterThan(before + 40)
  await page.evaluate(() => (window as any).codexFixture.changeThread())
  await expect(shelf).toHaveCount(0)
})

test('the two reading positions survive switching and adding while reviewing changes', async ({ page }) => {
  const { paragraphs, pin, shelf, cards } = await setup(page)
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({ turnId: null, items: [
    { id: 'u', type: 'userMessage', turnId: 'review', status: 'completed', text: 'Review the changes' },
    { id: 'f', type: 'fileChange', turnId: 'review', status: 'completed', text: '', files: [
      { path: 'src/example.ts', diff: '@@ -0,0 +1,150 @@\n' + '+const value = 5\n'.repeat(150) },
    ] },
    { id: 'a', type: 'agentMessage', turnId: 'review', status: 'completed',
      text: Array.from({ length: 11 }, (_, i) => 'Note ' + i + ' — ' + 'Keep this sentence in the excerpt. '.repeat(6)).join('\n\n') },
  ] }))
  await expect(paragraphs).toHaveCount(11)
  for (let i = 0; i < 10; i++) await paragraphs.nth(i).click({ modifiers: ['Alt'] })
  const stack = cards.first().locator('..')
  await stack.evaluate(host => { host.scrollTop = 120 })
  await expect.poll(() => stack.evaluate(host => host.scrollTop)).toBe(120)
  await page.locator('[data-turn-files="review"]').click()
  const files = page.locator('[data-turn-files-panel]')
  await files.locator('summary').click()
  await expect(files.locator('pre')).toBeVisible()
  const patches = files.locator('details').locator('..')
  await patches.evaluate(host => { host.scrollTop = 250 })
  await expect.poll(() => patches.evaluate(host => host.scrollTop)).toBe(250)
  await files.getByRole('button', { name: /Clips/ }).click()
  await expect.poll(() => stack.evaluate(host => host.scrollTop)).toBe(120)
  await shelf.getByRole('button', { name: 'File changes' }).click()
  await expect.poll(() => patches.evaluate(host => host.scrollTop)).toBe(250)
  await paragraphs.last().selectText()
  await pin.click()
  await expect(cards).toHaveCount(11)
  await expect(cards.last()).toBeInViewport()
  await shelf.getByRole('button', { name: 'File changes' }).click()
  await expect.poll(() => patches.evaluate(host => host.scrollTop)).toBe(250)
})

async function richReply(page: Page) {
  const controls = await setup(page, 'white')
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 520
    canvas.height = 180
    const context = canvas.getContext('2d')!
    context.fillStyle = '#4271d4'
    context.fillRect(0, 0, canvas.width, canvas.height)
    const base64 = canvas.toDataURL('image/png').split(',')[1]
    window.electron.file.readBinary = async () => ({ base64, mimeType: 'image/png', size: atob(base64).length })
    ;(window as any).codexFixture.progressSnapshot({ turnId: null, items: [
      { id: 'rich', type: 'agentMessage', turnId: 'report', status: 'completed', text: [
        'Leave this out. Begin **here**.',
        '| Metric | Before | After | Change | Project | Date |\n|:---|---:|---:|---:|:---|:---|\n| Latency | 240 ms | 78 ms | -68% | Browser | Friday |',
        '![Latency chart](chart.png)',
        'End here. Leave this out.',
      ].join('\n\n') },
    ] })
  })
  const reply = page.locator('[data-side-item=rich] .chat-markdown')
  const image = reply.locator('img')
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(520)
  return { ...controls, reply, image, table: reply.locator('table') }
}

test('pinning a table keeps its headers, alignment and local overflow, without repeated card chrome', async ({ page }) => {
  await page.setViewportSize({ width: 880, height: 850 })
  const { table, shelf, pin, cards } = await richReply(page)
  await table.getByText('78 ms').selectText()
  await pin.click()
  await expect(cards).toHaveCount(1)
  await expect(cards.locator('th')).toHaveText(['Metric', 'Before', 'After', 'Change', 'Project', 'Date'])
  await expect(cards.locator('td').nth(2)).toHaveCSS('text-align', 'right')
  await expect(cards.locator('td').last()).toHaveText('Friday')
  const wrapper = cards.locator('.md-table-wrap')
  await expect.poll(() => wrapper.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await shelf.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await shelf.evaluate(el => el.clientWidth))
  await table.hover()
  await page.locator('[data-pin-object]').click()
  await expect(cards).toHaveCount(1)
  await expect(cards).toHaveCSS('border-top-width', '0px')
  await expect(cards).toHaveCSS('box-shadow', 'none')
  await expect(cards.locator('header')).toHaveCSS('opacity', '0')
  await cards.hover()
  await expect(cards.locator('header')).toHaveCSS('opacity', '1')
})

test('one selection keeps mixed blocks in order and leaves the original image preview intact', async ({ page }) => {
  const { reply, image, pin, shelf, cards } = await richReply(page)
  await image.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(shelf).toHaveCount(0)
  await reply.evaluate(element => {
    const range = document.createRange()
    const paragraphs = element.querySelectorAll('p')
    range.setStart(paragraphs[0].firstChild!, 16)
    range.setEnd(paragraphs[paragraphs.length - 1].firstChild!, 9)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  })
  await pin.click()
  await expect(cards).toHaveCount(1)
  const content = cards.locator('> div')
  await expect(content).not.toContainText('Leave this out.')
  await expect(content.locator('strong')).toHaveText('here')
  await expect(content.locator('table')).toHaveCount(1)
  await expect(content.locator('img')).toHaveAttribute('alt', 'Latency chart')
  await expect(content.locator('p').last()).toHaveText('End here.')
  await expect(content.getByRole('button', { name: 'Copy image' })).toHaveCount(0)
  await expect(content.locator('img')).toHaveAttribute('src', (await image.getAttribute('src'))!)
  await content.locator('img').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await cards.hover()
  await cards.getByRole('button', { name: 'Context' }).click()
  await expect(shelf.locator('table:visible')).toHaveCount(1)
  await expect(shelf.locator('img:visible')).toHaveCount(1)
  await expect(shelf).toContainText('Leave this out.')
})

test('images can be pinned without a text range and duplicate gestures do not open a preview', async ({ page }) => {
  const { image, cards, pin } = await richReply(page)
  await image.hover()
  await page.locator('[data-pin-object]').click()
  await expect(cards).toHaveCount(1)
  await expect(cards.locator('img')).toBeVisible()
  await expect(cards.locator('table')).toHaveCount(0)
  await expect(cards.locator('> div')).toHaveText('')
  await image.click({ modifiers: ['Alt'] })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await image.evaluate(node => {
    const range = document.createRange()
    range.selectNode(node)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  })
  await expect(page.getByRole('button', { name: 'Ask in side chat' })).toHaveCount(0)
  await pin.click()
  await expect(cards).toHaveCount(1)
  await page.evaluate(() => (window as any).codexFixture.generatedImage())
  const result = page.locator('[data-side-item=image-item] figure img')
  await expect.poll(() => result.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await result.hover()
  await page.locator('[data-pin-object]').click()
  await expect(cards).toHaveCount(2)
  await expect(cards.last().locator('img')).toHaveAttribute('src', (await result.getAttribute('src'))!)
  await expect(cards.last().getByRole('button', { name: 'Save image' })).toHaveCount(0)
  await expect(cards.first().locator('img')).toBeVisible()
})
