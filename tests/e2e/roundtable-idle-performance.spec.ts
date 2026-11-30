import { expect, test } from '@playwright/test'

test('hidden roundtable stops layout polling and resumes when shown', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Element.prototype.getBoundingClientRect
    ;(window as any).roundtableReads = 0
    Element.prototype.getBoundingClientRect = function () {
      if (this.matches('.janus-roundtable-stage, .janus-roundtable-seat-pod')) (window as any).roundtableReads++
      return original.call(this)
    }
  })
  await page.goto('/?roundtablePlugin')
  await expect(page.locator('.janus-roundtable-stage')).toHaveCount(0)
  await page.waitForTimeout(200)
  await page.evaluate(() => { (window as any).roundtableReads = 0 })
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => (window as any).roundtableReads)).toBe(0)

  await page.getByTestId('reopen-island').click()
  await page.locator('.janus-expanded-view-button[data-view="roundtable"]').click()
  await expect(page.locator('.janus-roundtable-stage')).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as any).roundtableReads)).toBeGreaterThan(5)
  await page.locator('.janus-expanded-view-button[data-view="chat"]').click()
  await expect(page.locator('.janus-roundtable-stage')).toHaveCount(0)
  await page.waitForTimeout(200)
  await page.evaluate(() => { (window as any).roundtableReads = 0 })
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => (window as any).roundtableReads)).toBe(0)
})

test('Island preserves separate chat and roundtable drafts across plugin view mounts', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('reopen-island').click()
  await expect(page.locator('[data-view="roundtable"]')).toHaveCount(0)
  await page.goto('/?roundtablePlugin')
  await page.getByTestId('reopen-island').click()
  const chat = page.locator('.janus-chat-view textarea:visible').last()
  await chat.fill('ordinary chat draft')
  const open = page.locator('.janus-expanded-view-button[data-view="roundtable"]')
  const back = page.locator('.janus-expanded-view-button[data-view="chat"]')
  await open.click()
  const topic = page.locator('.janus-roundtable-view textarea:visible').last()
  await topic.fill('roundtable topic draft')
  await back.click()
  await expect(chat).toHaveValue('ordinary chat draft')
  await open.click()
  await expect(topic).toHaveValue('roundtable topic draft')
})
