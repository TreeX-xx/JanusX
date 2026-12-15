import { test, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

test('sidebar conversations share a bounded history and keep their own draft and reading position', async ({ page }) => {
  await page.goto('/onboarding.html?existing&en&launcher')
  const launcher = page.locator('[data-session-launcher="inline"]:visible')
  await launcher.getByRole('combobox', { name: 'Starting view' }).click()
  await page.getByRole('option', { name: 'Conversation', exact: true }).click()
  await page.evaluate(() => {
    const read = window.electron.terminal.conversation
    window.electron.terminal.conversation = async id => {
      const snapshot = await read(id)
      if (snapshot) snapshot.items = snapshot.items.slice(0, 18).map(item => ({
        ...item, text: item.text + '\n\n' + 'One **paragraph** with some text.\n\n'.repeat(8),
      }))
      return snapshot
    }
  })
  await launcher.getByRole('button', { name: 'Start session' }).click()
  const active = page.locator('[data-session-terminal]')
  const input = active.locator('[data-conversation-input]')
  await input.fill('Draft in the first session')
  await expect(active.locator('[data-history-key]')).toHaveCount(18)
  const first = await active.getAttribute('data-session-terminal')
  await page.locator('[data-new-session-entry]').click()
  await page.getByRole('dialog', { name: 'New session' }).getByRole('button', { name: 'Start session' }).click()
  await expect(active).not.toHaveAttribute('data-session-terminal', first!)
  const second = await active.getAttribute('data-session-terminal')
  await expect(page.locator('[data-virtual-history]')).toHaveCount(2)
  await expect.poll(() => page.locator('[data-history-key]').count()).toBeLessThan(18)
  const history = active.getByRole('region', { name: 'Conversation history' })
  await expect(history.locator('[data-live-tail]')).toContainText('Conversation paragraph 17')
  await history.evaluate(el => { el.scrollTop = 120 })
  await expect(history.locator('[data-history-key="0"]')).toBeInViewport()
  await page.locator(`[data-sidebar-terminal="${first}"]`).click()
  await expect(input).toHaveText('Draft in the first session')
  await expect.poll(() => history.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2)
  const dock = page.locator('.workbench-dock-trigger')
  await dock.click()
  await expect(page.locator('#right-tool-panel')).toHaveAttribute('data-visible', 'true')
  await dock.click()
  await page.locator(`[data-sidebar-terminal="${second}"]`).click()
  await expect(input).toHaveText('')
  await expect(history.locator('[data-history-key="0"]')).toBeInViewport()
  await expect.poll(() => history.evaluate(el => el.scrollTop)).toBe(120)
  await page.locator(`[data-sidebar-terminal="${first}"]`).click()
  await page.getByRole('button', { name: 'Session actions' }).click()
  await page.getByRole('menuitem', { name: /End current terminal/ }).press('Space', { delay: 1100 })
  await expect(active).toHaveAttribute('data-session-terminal', second!)
  await expect(history.locator('[data-history-key]')).toHaveCount(18)
  await expect.poll(() => history.evaluate(el => el.scrollTop)).toBe(120)
})

// Opt-in measurements: no hardware-dependent threshold in the ordinary suite.
test('measure tools menu presentation and region resize render work', async ({ page }) => {
  test.skip(!process.env.JANUSX_PERF_LABEL, 'Run explicitly for baseline/candidate comparison')
  await page.goto('/global-tools.html')
  await expect(page.locator('[data-tools-toggle]')).toBeAttached()
  await page.waitForTimeout(500)
  const result = await page.evaluate(async () => {
    const fixture = (window as any).toolsFixture
    const longTasks: number[] = []
    const observer = new PerformanceObserver(list => longTasks.push(...list.getEntries().map(e => e.duration)))
    observer.observe({ type: 'longtask', buffered: false })
    const menuMs: number[] = []
    for (let i = 0; i < 30; i++) {
      const button = document.querySelector<HTMLButtonElement>('[data-id="tool-menu"]')!
      const start = performance.now()
      button.click()
      // Two rAFs allow a paint opportunity after React's commit; this is a
      // presentation proxy, not an OS-input-to-display latency measurement.
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      if (!document.querySelector('[role="menu"]')) throw Error('Menu did not open')
      menuMs.push(performance.now() - start)
      button.click()
      await new Promise(requestAnimationFrame)
    }
    fixture.resetRenderWork()
    for (let i = 0; i < 40; i++) {
      fixture.resizeTools(i % 2 ? .60 : .62)
      await new Promise(requestAnimationFrame)
    }
    await new Promise(resolve => setTimeout(resolve, 300))
    observer.disconnect()
    return { menuMs, longTasks, renderWork: fixture.renderWork() }
  })
  const sorted = [...result.menuMs].sort((a, b) => a - b)
  const summary = { ...result, menuP50Ms: sorted[14], menuP95Ms: sorted[28],
    reactActualMs: result.renderWork.reduce((sum: number, value: number) => sum + value, 0) }
  await mkdir('artifacts/performance-current', { recursive: true })
  await writeFile(`artifacts/performance-current/ui-${process.env.JANUSX_PERF_LABEL}.json`, JSON.stringify(summary, null, 2))
  console.log(JSON.stringify({ menuP50Ms: summary.menuP50Ms, menuP95Ms: summary.menuP95Ms,
    reactActualMs: summary.reactActualMs, commits: summary.renderWork.length, longTasks: summary.longTasks }))
})
