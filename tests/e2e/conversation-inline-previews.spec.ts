import { expect, test, type Page } from '@playwright/test'
import type { codexWindow } from './island-harness/codex-conversation'

async function start(page: Page, prompt = 'Preview') {
  await page.goto('/codex-conversation.html?initialView=conversation')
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
