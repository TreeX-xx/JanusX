import { expect, test, type Page } from '@playwright/test'

const suggestion = '再跑一次测试，看看结果。'
async function openComposer(page: Page, enabled = true, hold = false) {
  if (enabled) {
    await page.goto('/theme-settings.html?general')
    const toggle = page.getByRole('switch', { name: 'Codex input predictions' })
    await expect(toggle).not.toBeChecked()
    await toggle.check()
    await page.reload()
    await expect(toggle).toBeChecked()
  }
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.locator('[data-conversation-input]')
  await expect(input).toBeVisible()
  await page.evaluate(({ suggestion, hold }) => {
    const fixture = (window as any).codexFixture
    fixture.requests = []
    window.electron.terminal.codexPrediction = async (_id, request) => {
      fixture.requests.push(request.action)
      if (request.action === 'cancel') return null
      if (hold) await new Promise(resolve => { fixture.release = resolve })
      return suggestion
    }
  }, { suggestion, hold })
  await input.fill('Check my work')
  await input.press('Enter')
  await expect(input).toHaveText('')
  await page.evaluate(() => (window as any).codexFixture.delta('Checks passed'))
  return input
}

const finish = (page: Page) => page.evaluate(() => (window as any).codexFixture.finish())
const requests = (page: Page) => page.evaluate(() => (window as any).codexFixture.requests)

test('Codex preview is opt-in and Tab fills an editable draft without sending it', async ({ page }, testInfo) => {
  const input = await openComposer(page)
  await finish(page)
  await expect(input).toHaveAttribute('data-prediction', 'true')
  await expect(input).toHaveAttribute('data-placeholder', suggestion)
  await expect(input).toHaveText('')
  expect(await input.evaluate(el => getComputedStyle(el, '::after').content)).toContain('Tab')
  await page.locator('[data-dictation-composer]').screenshot({ path: testInfo.outputPath('prediction.png') })
  await input.press('Tab')
  await expect(input).toHaveText(suggestion)
  await input.press('!')
  await expect(input).toHaveText(suggestion + '!')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['Check my work'])
  expect(await requests(page)).toEqual(['predict'])
})

test('Escape dismisses the preview and leaves slash completion available', async ({ page }) => {
  const input = await openComposer(page)
  await finish(page)
  await expect(input).toHaveAttribute('data-prediction', 'true')
  await input.press('Escape')
  await expect(input).not.toHaveAttribute('data-prediction', 'true')
  await expect(input).toHaveText('')
  await page.evaluate(() => (window as any).codexFixture.catalog())
  await input.fill('/revie')
  await input.press('Tab')
  await expect(input).toHaveText('/review ')
  expect(await requests(page)).toEqual(['predict'])
})

test('typing cancels pending predictions and late output cannot replace a draft', async ({ page }) => {
  const input = await openComposer(page, true, true)
  await finish(page)
  await expect.poll(() => requests(page)).toEqual(['predict'])
  await input.fill('My own draft')
  await expect.poll(() => requests(page)).toEqual(['predict', 'cancel'])
  await page.evaluate(() => (window as any).codexFixture.release())
  await expect(input).toHaveText('My own draft')
  await input.fill('')
  await page.waitForTimeout(500)
  await expect(input).not.toHaveAttribute('data-prediction', 'true')
  expect(await requests(page)).toEqual(['predict', 'cancel'])
})

test('a Chinese composition in progress at turn completion takes precedence over the preview', async ({ page }) => {
  const input = await openComposer(page)
  await input.dispatchEvent('compositionstart')
  await finish(page)
  await page.waitForTimeout(500)
  await input.dispatchEvent('compositionend')
  expect(await requests(page)).toEqual([])
  await expect(input).not.toHaveAttribute('data-prediction', 'true')
})

for (const enabled of [false, true]) {
  test(enabled ? 'a draft at turn completion prevents sampling' : 'predictions default to off', async ({ page }) => {
    const input = await openComposer(page, enabled)
    if (enabled) await input.fill('Already writing')
    await finish(page)
    await page.waitForTimeout(600)
    expect(await requests(page)).toEqual([])
    await expect(input).toHaveText(enabled ? 'Already writing' : '')
  })
}
