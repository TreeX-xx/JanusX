import { expect, test, type Page } from '@playwright/test'
import type { codexWindow } from './island-harness/codex-conversation'

async function start(page: Page, prompt = 'Preview', theme = 'dark') {
  await page.goto('/codex-conversation.html?initialView=conversation&theme=' + theme)
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill(prompt)
  await input.press('Enter')
  await expect(page.locator('[data-side-source="reply"]')).toHaveCount(1)
}

function append(page: Page, text: string, done = false) {
  return page.evaluate(({ text, done }) => {
    const fixture = (window as typeof codexWindow).codexFixture
    fixture.delta(text)
    if (done) fixture.finish()
  }, { text, done })
}

for (const theme of ['white', 'dark']) test('Mermaid keeps Chinese labels at natural size in ' + theme, async ({ page }, testInfo) => {
  await start(page, '检查执行流程', theme)
  const source = 'flowchart TD\nA[打开原始 PRT] --> B[读取探针原生工序] --> C[原始指纹校验一致]'
  await append(page, '当前实际执行流程如下\n\n```mermaid\n' + source + '\n```\n\n后续说明', true)
  const diagram = page.locator('[data-inline-preview=mermaid]')
  const image = diagram.locator('img')
  await expect(image).toBeVisible({ timeout: 10000 })
  await diagram.screenshot({ path: testInfo.outputPath(theme + '.png') })
  const size = await image.evaluate((img: HTMLImageElement) => {
    const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(',')[1]), 'image/svg+xml')
    const boxes = Array.from(svg.querySelectorAll('.node > rect'))
    return { width: img.clientWidth, actual: img.naturalWidth, height: img.clientHeight,
      corners: boxes.map(rect => rect.getAttribute('rx')), rows: Array.from(svg.querySelectorAll('.node text'), text => text.children.length) }
  })
  expect(size.width).toBe(size.actual)
  expect(size.width).toBeLessThan(260)
  expect(size.height).toBeLessThan(280)
  expect(size.corners).toEqual(['8', '8', '8'])
  expect(size.rows).toEqual([1, 1, 1])
  await image.click()
  const dialog = page.getByRole('dialog', { name: 'Open diagram viewer' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Actual size' }).click()
  await expect(dialog.getByRole('button', { name: 'Fit window' })).toHaveText('100%')
  await dialog.locator('img').hover()
  await page.mouse.wheel(0, -100)
  await expect(dialog.getByRole('button', { name: 'Fit window' })).toHaveText('115%')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await diagram.getByText('Source').click()
  await expect(diagram.locator('pre')).toContainText(source)
})

test('a long diagram expands in the transcript and pans only in the viewer', async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 720 })
  await start(page, '长流程', 'white')
  const chain = Array.from({ length: 15 }, (_, index) => 'n' + index + '[处理步骤 ' + index + ']').join(' --> ')
  await append(page, '```mermaid\ngraph TD\n' + chain + '\n```', true)
  const diagram = page.locator('[data-inline-preview=mermaid]')
  const expand = diagram.getByRole('button', { name: 'Show full diagram' })
  await expect(expand).toBeVisible({ timeout: 10000 })
  expect((await diagram.boundingBox())!.height).toBeLessThan(630)
  await expand.click()
  expect((await diagram.boundingBox())!.height).toBeGreaterThan(900)
  await diagram.getByRole('button', { name: 'Collapse diagram' }).click()
  await diagram.getByRole('button', { name: 'Open diagram viewer' }).click()
  const dialog = page.getByRole('dialog', { name: 'Open diagram viewer' })
  const image = dialog.locator('img')
  await expect(image).toBeVisible()
  await expect.poll(async () => (await image.boundingBox())!.height).toBeLessThan(650)
  await dialog.getByRole('button', { name: 'Actual size' }).click()
  const pan = image.locator('..')
  const rect = (await pan.boundingBox())!
  await page.mouse.move(rect.x + rect.width / 2, rect.y + 220)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2, rect.y + 100, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => pan.evaluate(el => el.scrollTop)).toBeGreaterThan(100)
  await dialog.getByRole('button', { name: 'Fit window' }).click()
  await expect.poll(async () => (await image.boundingBox())!.height).toBeLessThan(650)
  await page.keyboard.press('Escape')
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
})

test('wide diagrams follow the available width and retain branches and author colors', async ({ page }, testInfo) => {
  await start(page, '检查流程分支', 'white')
  await append(page, '```mermaid\nflowchart LR\nA[打开原始 PRT] --> B[读取探针原生工序] --> C{指纹一致？}\nC -->|是| D[继续执行]\nC -->|否| E[检查变更]\nstyle E fill:#fff1dc,stroke:#bf7928\n```', true)
  const diagram = page.locator('[data-inline-preview=mermaid]')
  const image = diagram.locator('img')
  await expect(image).toBeVisible({ timeout: 10000 })
  await diagram.screenshot({ path: testInfo.outputPath('branches.png') })
  const wide = (await image.boundingBox())!.width
  await expect(image).toHaveAttribute('src', /bf7928/i)
  await expect(image).toHaveAttribute('src', /polygon/)
  await page.setViewportSize({ width: 390, height: 700 })
  await expect.poll(async () => (await image.boundingBox())!.width).toBeLessThan(390)
  expect(await diagram.locator('[data-folded]').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 1100, height: 700 })
  await expect.poll(async () => (await image.boundingBox())!.width).toBe(wide)
})

test('sequence diagrams keep their own shapes and fit without enlargement', async ({ page }) => {
  await start(page)
  await append(page, '```mermaid\nsequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi\n```', true)
  const image = page.locator('[data-inline-preview=mermaid] img')
  await expect(image).toBeVisible({ timeout: 10000 })
  const rendered = await image.evaluate((img: HTMLImageElement) => {
    const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(',')[1]), 'image/svg+xml')
    return { type: svg.documentElement.getAttribute('aria-roledescription'),
      actors: svg.querySelectorAll('rect.actor').length, fits: img.clientWidth <= img.naturalWidth }
  })
  expect(rendered.type).toBe('sequence')
  expect(rendered.actors).toBeGreaterThanOrEqual(2)
  expect(rendered.fits).toBe(true)
})

test('Mermaid appears between paragraphs only after its fence closes and survives remount', async ({ page }) => {
  await start(page)
  await append(page, 'Before\n\n```mermaid\nflowchart LR\nA[Input] --> B[Output]\n')
  await expect(page.getByText('Preparing preview…')).toBeVisible()
  await expect(page.locator('[data-inline-preview]')).toHaveCount(0)
  await append(page, '```\n\nAfter')
  const preview = page.locator('[data-inline-preview=mermaid]')
  await expect(preview.locator('img')).toBeVisible({ timeout: 10000 })
  await preview.getByRole('button', { name: 'Zoom in' }).click()
  await expect(preview).toContainText('125%')
  await append(page, ' streaming', true)
  await expect(preview).toContainText('125%')
  await expect(page.locator('[data-side-source=reply]')).toContainText('After streaming')
  await preview.getByText('Source').click()
  await expect(preview.locator('pre')).toContainText('B[Output]')
  await page.getByRole('button', { name: 'Remount', exact: true }).click()
  await expect(preview.locator('img')).toBeVisible()
})

test('chart reads points with the keyboard, toggles series and selects pie slices', async ({ page }) => {
  await start(page)
  await append(page, '~~~chart\n{"type":"line","labels":["Q1","Q2"],"series":[{"name":"Cost","data":[-1,3]},{"name":"Price","data":[4,8]}]}\n~~~\n\n')
  const chart = page.locator('[data-inline-preview=chart]').first()
  await chart.getByRole('slider').press('ArrowRight')
  await expect(chart).toContainText('Q2 · Cost 3 · Price 8')
  await chart.getByText('Cost', { exact: true }).click()
  await expect(chart.locator('polyline')).toHaveCount(1)
  await append(page, '```chart\n{"type":"pie","labels":["Red","Blue"],"data":[1,3]}\n```\n\n```chart\n{"type":"bar","data":{"labels":["A","B"],"datasets":[{"data":[0,4]}]}}\n```', true)
  await page.getByRole('button', { name: 'Blue', exact: true }).click()
  await expect(page.locator('[data-inline-preview=chart]').nth(1)).toContainText('75.0%')
  const bar = page.locator('[data-inline-preview=chart]').last()
  await bar.locator('rect[fill=transparent]').last().hover()
  await expect(bar).toContainText('B · 4')
})

test('bounded HTML keeps native disclosure but blocks scripts, navigation and external resources', async ({ page }) => {
  const requests: string[] = []
  await page.route('https://blocked.test/**', route => { requests.push(route.request().url()); return route.abort() })
  await start(page, '```html\n<p>User example</p>\n```')
  await expect(page.locator('[data-inline-preview]')).toHaveCount(0)
  await append(page, '```html\n<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://blocked.test/nav"><style>body{background:url(https://blocked.test/css)}</style></head><body><script>document.body.remove()</script><img src="https://blocked.test/image"><a href="https://blocked.test/link">Example</a><details><summary>Open</summary>Result</details><div style="height:1200px"></div></body></html>\n```', true)
  const frame = page.locator('[data-inline-preview=html] iframe')
  await expect(frame).toHaveAttribute('sandbox', '')
  expect((await frame.boundingBox())!.height).toBeLessThanOrEqual(420)
  const body = frame.contentFrame()
  await body.getByText('Open').click()
  await expect(body.locator('details')).toHaveAttribute('open', '')
  await expect(body.locator('a[href], script, meta[http-equiv=refresh]')).toHaveCount(0)
  expect(requests).toEqual([])
})

test('invalid diagrams, malformed charts and oversized HTML fall back to code', async ({ page }) => {
  await start(page)
  await append(page, '```chart\n{"type":"line","labels":["A"],"data":[]}\n```\n\n```mermaid\ninvalid graph\n```\n\n```html\n' + 'x'.repeat(100001) + '\n```', true)
  await expect(page.locator('[data-inline-preview] pre')).toHaveCount(3, { timeout: 10000 })
  await expect(page.locator('[data-inline-preview=html] iframe')).toHaveCount(0)
})

test('paged replies render charts while incomplete final fences remain readable', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(answer => (window as typeof codexWindow).codexFixture.pagedTurnAttachments(answer),
    '```chart\n{"type":"bar","labels":["Requests"],"data":[21]}\n```\n\n```html\n<p>Interrupted')
  await page.getByRole('button', { name: 'Load earlier content', exact: true }).click()
  const reply = page.locator('[data-history-item="older:answer"]')
  await expect(reply.getByRole('slider')).toHaveAttribute('aria-valuetext', /Requests.*21/)
  await expect(reply.locator('pre')).toContainText('Interrupted')
  await expect(reply.locator('iframe')).toHaveCount(0)
})

test('HTML snippets run in the reply on request without granting network or host access', async ({ page }) => {
  const requests: string[] = []
  await page.route('https://blocked.test/**', route => { requests.push(route.request().url()); return route.abort() })
  await start(page)
  await append(page, '\x60\x60\x60html\n<button onclick="this.textContent = typeof window.electron">Try</button><img src="https://blocked.test/pixel"><a href="https://blocked.test/escape">Leave</a>\n\x60\x60\x60', true)
  const block = page.locator('[data-inline-preview=html]')
  await block.getByRole('button', { name: 'Run in chat' }).click()
  const app = block.frameLocator('iframe').frameLocator('iframe')
  await app.getByText('Try').click()
  await expect(app.getByText('undefined')).toBeVisible()
  await block.getByText('Source').click()
  await expect(block.locator('pre')).toContainText('window.electron')
  await block.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(app.getByText('undefined')).toBeVisible()
  await app.getByText('Leave').click()
  expect(requests).toEqual([])
})
