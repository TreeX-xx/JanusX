// Note: .agents/notes/workbench/appearance/settings-layout.md
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

// Discover each view from its shipped manifest so a new settings page automatically enters CI.
for (const dir of readdirSync('plugins', { withFileTypes: true })) {
  const file = join('plugins', dir.name, 'manifest.json')
  if (!dir.isDirectory() || !existsSync(file)) continue
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  for (const view of manifest.contributes?.views ?? []) {
    if (view.location !== 'settings') continue
    test(`${manifest.id}/${view.id} follows the plugin settings layout`, async ({ page }) => {
      await page.goto(`/settings-plugins.html?settings-only&plugin=${dir.name}&view=${view.id}`)
      const frame = page.frameLocator('iframe')
      const scroll = frame.locator('[data-jx-settings-scroll]')
      const layout = scroll.locator('[data-jx-settings-layout="form"], [data-jx-settings-layout="wide"]').first()
      await expect(layout).toBeVisible()
      // These two existing HTML forms use native form controls. New pages use the shared row and control contract.
      if (!['official.feishu/settings', 'official.feishu-docs/settings'].includes(manifest.id + '/' + view.id)) {
        await expect(layout.locator('[data-jx-row]').first()).toBeVisible()
        await expect(layout.locator('[data-jx-control]').first()).toBeVisible()
        await expect(layout.locator('button:visible:not([data-jx-control]), input:visible:not([data-jx-control]), select:visible:not([data-jx-control]), textarea:visible:not([data-jx-control])')).toHaveCount(0)
      }
      for (const width of [960, 360]) {
        await page.setViewportSize({ width, height: 760 })
        expect(await scroll.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        const bounds = await layout.boundingBox()
        expect(bounds!.x).toBeGreaterThanOrEqual(19)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width - 19)
      }
    })
  }
}

test('WorkflowX registers and removes a CLI with revision checks and recovers from errors', async ({ page }) => {
  await page.goto('/settings-plugins.html?plugin=workflowx&lang=zh-CN&claude=conflict&fail-read&fail-write')
  const frame = page.frameLocator('iframe')
  await expect(frame.getByRole('alert')).toHaveText('无法读取注册状态，请刷新重试。')
  await frame.getByRole('button', { name: '刷新状态' }).click()
  const register = frame.getByRole('button', { name: '注册 · Codex', exact: true })
  await expect(frame.getByRole('button', { name: '注册 · Claude Code' })).toBeDisabled()
  await expect(frame.locator('[data-client]')).toHaveCount(2)
  await register.click()
  await expect(frame.getByRole('alert')).toContainText('注册变更失败')
  await register.press('Enter')
  await expect(frame.locator('#codex-state')).toContainText('已注册')
  await frame.getByRole('button', { name: '撤销注册 · Codex' }).click()
  await expect(frame.locator('#codex-state')).toHaveText('未注册')
  const calls = await page.evaluate(() => (window as unknown as { settingsCalls: { method: string; input: unknown }[] }).settingsCalls)
  expect(calls.filter(c => c.method === 'clients.change').map(c => c.input)).toEqual([
    { client: 'codex', revision: 'a'.repeat(64), register: true },
    { client: 'codex', revision: 'a'.repeat(64), register: true },
    { client: 'codex', revision: 'b'.repeat(64), register: false },
  ])
})

for (const theme of ['white', 'dark', 'planche']) {
  test(`WorkflowX terminal identities and unavailable state remain visible in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 })
    await page.goto(`/settings-plugins.html?plugin=workflowx&theme=${theme}&claude=unavailable`)
    const frame = page.frameLocator('iframe')
    await expect(frame.locator('html')).toHaveAttribute('data-theme', theme)
    await expect(frame.locator('#claude-state')).toContainText('Cannot read the CLI config')
    await expect(frame.getByRole('button', { name: 'Register · Claude Code' })).toBeDisabled()
    for (const client of ['codex', 'claude']) {
      const icon = frame.locator(`[data-client="${client}"]`)
      await expect(icon).toBeVisible()
      expect(await icon.evaluate(el => getComputedStyle(el).maskImage)).toContain('url(')
    }
    await page.screenshot({ path: test.info().outputPath('workflowx-terminals.png') })
  })
}
