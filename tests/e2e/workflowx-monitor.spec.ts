import { expect, test, type Page } from '@playwright/test'

import { ISLAND_CHAT_ONLY } from '../../src/renderer/src/components/janus/janusIslandTypes'

async function openGeneralStatus(page: Page) {
  await page.getByTestId('open-general-settings').click()
  await page.locator('[data-workbench-settings] summary').filter({ hasText: 'Development environment' }).click()
  return page.getByTestId('workflowx-settings')
}

async function openStatus(page: Page) {
  if (ISLAND_CHAT_ONLY) return openGeneralStatus(page)
  await page.getByTestId('reopen-island').click()
  await page.getByRole('tab').and(page.locator('[data-view=monitor]')).click()
  return page.getByTestId('workflowx-monitor')
}

test('general settings reuses global detection and retains the refreshed result', async ({ page }) => {
  await page.goto('/?workflowx=global')
  await expect.poll(() => page.evaluate(() => (window as any).workflowxFixture?.calls.length)).toBe(1)
  const settings = await openGeneralStatus(page)
  await expect(settings.getByText('Global environment', { exact: true })).toBeVisible()
  await expect(settings.getByText('Detected', { exact: true })).toBeVisible()
  await expect(settings.getByTestId('workflowx-sources')).toHaveText('Global · Codex')
  // Mounting settings consumes the same snapshot without starting another scan.
  expect(await page.evaluate(() => (window as any).workflowxFixture.calls)).toEqual([null])
  await settings.getByRole('button', { name: 'View WorkflowX sources' }).click()
  await expect(settings).toContainText('Checks global Claude / Codex configuration')
  await expect(settings.locator('code')).toContainText('.codex/skills/orchestrateX/SKILL.md')
  await settings.getByRole('button', { name: 'Open WorkflowX repository' }).click()
  expect(await page.evaluate(() => (window as any).workflowxFixture.opened)).toBe(1)
  await page.screenshot({ path: test.info().outputPath('workflowx-settings-global.png') })
  await page.evaluate(() => { (window as any).workflowxFixture.status = 'missing' })
  await settings.getByRole('button', { name: 'Check again' }).click()
  await expect(settings.getByText('Not detected', { exact: true })).toBeVisible()
  await expect(settings.getByTestId('workflowx-sources')).toHaveCount(0)
  // 收起明细后，未检测到的下一步提示仍留在行内，不留一片没有信息的灰字。
  await settings.getByRole('button', { name: 'View WorkflowX sources' }).click()
  await expect(settings).toContainText('Import Claude or Codex configuration from WorkflowX')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-workbench-settings]')).toHaveCount(0)
  const reopened = await openStatus(page)
  await expect(reopened.getByText('Not detected', { exact: true })).toBeVisible()
})

test('general settings follows workspace changes and contains unavailable results', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 720 })
  await page.goto('/?workflowx=detected')
  const settings = await openGeneralStatus(page)
  await expect(settings).toContainText('Current workspace: Workspace One')
  await page.evaluate(() => {
    (window as any).workflowxFixture.sourceScope = 'workspace'
    ;(window as any).workflowxFixture.setWorkspace('workspace-3')
  })
  await expect(settings).toContainText('Current workspace: Workspace Three')
  await expect(settings.getByTestId('workflowx-sources')).toHaveText('Workspace · Codex')
  await expect(settings.getByTestId('workflowx-sources')).not.toHaveText('Global · Codex')
  await settings.getByRole('button', { name: 'View WorkflowX sources' }).click()
  await expect(settings.locator('code')).toContainText('/workspace-3/')
  await settings.scrollIntoViewIfNeeded()
  for (const button of await settings.getByRole('button').all()) {
    const bounds = await button.boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1000)
  }
  await page.screenshot({ path: test.info().outputPath('workflowx-settings-workspace.png') })
  await page.evaluate(() => { (window as any).workflowxFixture.fail = true })
  await settings.getByRole('button', { name: 'Check again' }).click()
  await expect(settings.getByText('Needs confirmation', { exact: true })).toBeVisible()
  await expect(settings).toContainText('Detection is temporarily unavailable')
  await expect(settings).not.toContainText('Error invoking remote method')
})

test('detects global configuration with no workspace before opening Island; sources stay quiet', async ({ page }) => {
  await page.goto('/?workflowx=global')
  await expect.poll(() => page.evaluate(() => (window as any).workflowxFixture?.calls)).toEqual([null])
  await expect(page.getByTestId('harness')).toHaveAttribute('data-stage', 'collapsed')
  await expect(page.getByTestId('workflowx-monitor')).not.toBeVisible()
  const monitor = await openStatus(page)
  await expect(monitor.getByText('Detected', { exact: true })).toBeVisible()
  const summary = monitor.getByRole('button', { name: 'View WorkflowX sources' })
  await expect(summary).toHaveAttribute('aria-expanded', 'false')
  if (!ISLAND_CHAT_ONLY) expect(await summary.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(12)
  await summary.click()
  await expect(monitor.getByText('Codex · Global · Workflow skill')).toBeVisible()
  await expect(monitor.locator('code')).toContainText('.codex/skills/orchestrateX/SKILL.md')
  await monitor.getByRole('button', { name: 'Open WorkflowX repository' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).workflowxFixture.opened)).toBe(1)
  await page.screenshot({ path: test.info().outputPath('workflowx-global.png') })
  // Electron's main window minimum width is 1000px.
  await page.setViewportSize({ width: 1000, height: 640 })
  await expect(monitor.getByRole('button', { name: 'Check again' })).toBeVisible()
  await expect(monitor.getByRole('button', { name: 'Open WorkflowX repository' })).toBeVisible()
  const bounds = await monitor.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1000)
  await page.screenshot({ path: test.info().outputPath('workflowx-compact.png') })
  await summary.focus()
  await summary.press('Escape')
  await expect(summary).toHaveAttribute('aria-expanded', 'false')
})

test('refreshes after workspace changes and window focus, without any terminal or raw exception', async ({ page }) => {
  await page.goto('/?workflowx=missing')
  await expect.poll(() => page.evaluate(() => (window as any).workflowxFixture?.calls)).toEqual(['workspace-1'])
  await page.evaluate(() => (window as any).workflowxFixture.setWorkspace('workspace-3'))
  await expect.poll(() => page.evaluate(() => (window as any).workflowxFixture.calls.at(-1))).toBe('workspace-3')
  await expect(page.getByTestId('harness')).toHaveAttribute('data-stage', 'collapsed')
  const monitor = await openStatus(page)
  await expect(monitor.getByText('Not detected', { exact: true })).toBeVisible()
  await monitor.getByRole('button', { name: 'View WorkflowX sources' }).click()
  await page.evaluate(() => { (window as any).workflowxFixture.status = 'detected'; window.dispatchEvent(new Event('focus')) })
  await expect(monitor.getByText('Detected', { exact: true })).toBeVisible()
  await page.evaluate(() => { (window as any).workflowxFixture.fail = true })
  await monitor.getByRole('button', { name: 'Check again' }).click()
  await expect(monitor.getByText('Needs confirmation', { exact: true })).toBeVisible()
  await expect(monitor).toContainText('Detection is temporarily unavailable')
  await expect(page.getByText(/Error invoking remote method|\[object Object\]/)).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('workflowx-uncertain.png') })
})

test('periodic detection observes configuration changes while Island stays collapsed', async ({ page }) => {
  await page.clock.install()
  await page.goto('/?workflowx=missing')
  await expect.poll(() => page.evaluate(() => (window as any).workflowxFixture?.calls.length)).toBe(1)
  await page.evaluate(() => { (window as any).workflowxFixture.status = 'detected' })
  await page.clock.fastForward(30_001)
  await expect.poll(() => page.evaluate(() => (window as any).workflowxFixture.calls.length)).toBe(2)
  await expect(page.getByTestId('harness')).toHaveAttribute('data-stage', 'collapsed')
})
