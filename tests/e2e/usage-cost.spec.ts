import { test, expect, type Page } from '@playwright/test'

async function selectEngine(page: Page, name: string) {
  await page.locator('[data-usage-engine]').getByRole('button', { name, exact: true }).click()
}

test('shows Fast share and surcharge without weighting usage or leaking across filters', async ({ page }) => {
  await page.goto('/usage.html?fast')
  await expect(page.getByTestId('usage-cost')).toHaveText('$0.0543')
  const fast = page.getByTestId('usage-fast')
  await expect(fast).toHaveText('Fast 50% · +$0.0181')
  await selectEngine(page, 'Codex')
  await expect(page.getByTestId('usage-total')).toHaveText('24ktokens')
  await expect(page.getByText('已计价 100% tokens', { exact: true })).toBeVisible()
  await fast.hover()
  await expect(page.getByText(/基础费用 \$0\.0362/)).toBeVisible()
  await expect(fast).toHaveAccessibleName(/12,000 tokens 档位未知/)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await selectEngine(page, 'Claude Code')
  await expect(fast).toHaveCount(0)
})

test('keeps automatic review tokens visible and out of cost coverage', async ({ page }) => {
  await page.goto('/usage.html?autoReview')
  await expect(page.getByText('应计用量覆盖 0%', { exact: true })).toBeVisible()
  await selectEngine(page, 'Codex')
  await expect(page.getByTestId('usage-total')).toHaveText('12ktokens')
  await expect(page.getByTestId('usage-cost')).toHaveText('不计价')
})

test('filters prices and coverage for all terminal types including existing Janus records', async ({ page }) => {
  await page.goto('/usage.html?pricingEngines')
  await expect(page.getByTestId('usage-cost')).toHaveText('$0.056')
  for (const [index, engine] of ['Claude Code', 'Codex', 'Antigravity CLI', 'OpenCode', 'Pi Agent', 'DeepSeek Harness', 'Janus'].entries()) {
    await selectEngine(page, engine)
    await expect(page.getByTestId('usage-cost')).toHaveText((0.002 * (index + 1)).toLocaleString('en-US', {
      style: 'currency', currency: 'USD', maximumFractionDigits: 4,
    }))
    await expect(page.getByText('已计价 100% tokens', { exact: true })).toBeVisible()
  }
})

for (const theme of ['dark', 'planche']) {
  test(`compact cost total and engine filters in ${theme}`, async ({ page }) => {
    await page.goto(`/usage.html?theme=${theme}`)
    await expect(page.getByTestId('usage-cost')).toContainText('$0.0181')
    await expect(page.getByTestId('usage-cost')).toHaveAttribute('title', '已计价 75% tokens')
    await expect(page.getByText('已计价 75% tokens', { exact: true })).toBeVisible()
    await expect(page.getByTestId('usage-summary').getByTestId('usage-cost')).toBeVisible()
    await expect(page.getByText('按模型查看费用明细')).toHaveCount(0)
    await expect(page.getByText('按当前 OpenRouter 目录报价估算已计价部分', { exact: false })).toHaveCount(0)
    expect((await page.getByTestId('usage-cost').locator('..').boundingBox())!.height).toBeLessThanOrEqual(24)
    await selectEngine(page, 'Codex')
    await expect(page.getByTestId('usage-cost')).toHaveAttribute('title', '已计价 100% tokens')
    await expect(page.getByText('已计价 100% tokens', { exact: true })).toBeVisible()
    await selectEngine(page, 'Claude Code')
    await expect(page.getByTestId('usage-cost')).toHaveText('–')
    await expect(page.getByTestId('usage-cost')).toHaveAttribute('title', '现有用量和报价不足以估算费用')
    await expect(page.getByText('已计价 0% tokens', { exact: true })).toBeVisible()
    await selectEngine(page, '全部')
    await expect(page.getByTestId('usage-cost')).toContainText('$0.0181')
    await page.getByRole('button', { name: '更新价格', exact: true }).click()
    await expect(page.getByTestId('usage-cost')).toContainText('$0.0181')
    await page.screenshot({ path: `artifacts/usage-cost/${theme}.png`, fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
