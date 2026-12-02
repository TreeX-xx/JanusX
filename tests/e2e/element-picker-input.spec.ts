import { expect, test } from '@playwright/test'

for (const engine of ['codex', 'claude', 'opencode', 'pi', 'dsh', 'agy']) {
  test(engine + ' submits the selected element through its conversation composer', async ({ page }) => {
    await page.goto('/codex-conversation.html?elementPicker&initialView=conversation&engine=' + engine)
    const input = page.locator('[data-conversation-input]').first()
    await input.fill('Only change the Pro card')
    await page.getByRole('button', { name: 'Pick element' }).click()
    await expect(input).toContainText('Only change the Pro card')
    await expect(input.locator('[data-reference-id]')).toHaveCount(1)
    expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
    await input.press('Enter')
    await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends.length)).toBe(1)
    const send = await page.evaluate(() =>
      (window as any).codexFixture.calls.commands.find((item: any) => item.type === 'send'),
    )
    expect(send.text).toContain('Only change the Pro card')
    expect(send.text).toContain('section#pro > button')
    expect(send.text).toContain('C:/attachments/element.jpg')
    expect(send.imagePaths ?? []).toEqual(['codex', 'agy'].includes(engine) ? ['C:/attachments/element.jpg'] : [])
  })
}

test('follows the selected terminal and resets an override after a single pick', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation&split=side&elementPicker')
  const first = page.locator('[data-fixture-pane="first"] [data-conversation-input]')
  const second = page.locator('[data-fixture-pane="second"] [data-conversation-input]')
  await first.fill('Keep A')
  await second.fill('Keep B')
  const pick = page.getByRole('button', { name: 'Pick element' })
  const target = page.getByRole('combobox', { name: 'Target conversation' })
  await expect(target).toHaveText('Second session')
  await first.click()
  await pick.click()
  await expect(first.locator('[data-reference-id]')).toHaveCount(1)
  await expect(second.locator('[data-reference-id]')).toHaveCount(0)
  await target.click()
  await page.getByRole('option', { name: 'Second session' }).click()
  await pick.click()
  await expect(second.locator('[data-reference-id]')).toHaveCount(1)
  await expect(target).toContainText('Codex')
  await pick.click()
  await expect(first.locator('[data-reference-id]')).toHaveCount(2)
  await expect(first).toContainText('Keep A')
  await expect(second).toContainText('Keep B')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})
