import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect } from './fixtures/desktop-test'
import { test } from './fixtures/design-market'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import type { PluginHostSnapshot } from '../../src/shared/ipc/plugins'

test('a fresh desktop acquires, updates and rolls back Design through the signed marketplace', async ({ market }) => {
  test.setTimeout(120_000)
  const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-market-user-'))
  market.publish(0)
  const app = await market.launch({ args: ['--user-data-dir=' + join(root, 'profile')], env: createDesktopTestEnv(root) })
  try {
    const page = await app.firstWindow()
    await seedIntroducedLearning(page)
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    await page.reload()
    const snapshot = () => page.evaluate(async () => {
      const result = await window.electron.plugins!.request({ type: 'list' })
      if (!result.ok) throw Error(result.code)
      return result.data as PluginHostSnapshot
    })
    expect((await snapshot()).plugins).toEqual([])
    await page.locator('button[data-id="tool-menu"]').click()
    await expect(page.getByRole('menuitem', { name: /^(Design|Figma|Roundtable)$/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => window.electron.design!.independentList().then(() => false, () => true))).toBe(true)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.locator('[data-tab="plugins"]').click()
    await page.getByRole('tab', { name: 'Discover' }).click()
    await expect(page.getByRole('button', { name: 'Import plugin package' })).toHaveCount(0)
    await page.locator('[data-catalog-id="official.design"]').click()
    await page.getByRole('button', { name: 'Install', exact: true }).click()
    await expect.poll(async () => {
      const state = await snapshot()
      return { versions: state.plugins.map(plugin => plugin.manifest.version), error: state.distribution?.error }
    }).toEqual({ versions: ['0.1.0'], error: undefined })
    await page.getByRole('button', { name: 'Grant and enable' }).click()
    const installed = page.getByRole('tab', { name: /^Installed/ })
    await installed.click()
    const row = page.locator('[data-plugin-id="official.design"]')
    const hasVersion = (version: string, enabled: boolean) => expect.poll(async () => (await snapshot()).plugins.map(p => [p.manifest.version, p.enabled])).toEqual([[version, enabled]])
    await hasVersion('0.1.0', true)
    market.publish(1)
    await page.getByRole('button', { name: 'Check for updates' }).click()
    const update = row.getByRole('button', { name: 'Update to v0.1.1' })
    await update.click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await hasVersion('0.1.0', true)
    market.corrupt(true)
    await update.click()
    await row.getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect.poll(async () => (await snapshot()).distribution?.error).toMatch(/INVALID_PACKAGE|INVALID_SIGNATURE/)
    await hasVersion('0.1.0', true)
    market.corrupt(false)
    await row.getByRole('button', { name: 'Confirm', exact: true }).click()
    await hasVersion('0.1.1', true)
    market.publish(2)
    await page.getByRole('button', { name: 'Check for updates' }).click()
    await row.getByRole('button', { name: 'Update to v0.1.2' }).click()
    await row.getByRole('button', { name: 'Confirm', exact: true }).click()
    await hasVersion('0.1.2', false)
    await row.getByRole('button', { name: 'Cancel', exact: true }).click()
    await row.locator('[data-plugin-management] > summary').click()
    await row.getByRole('button', { name: /Restore previous version/ }).click()
    await row.getByRole('button', { name: 'Confirm', exact: true }).click()
    await hasVersion('0.1.1', false)
    expect(market.hits).toEqual(expect.arrayContaining(['/index.json', '/official.design-0.1.0.jxp', '/official.design-0.1.1.jxp', '/official.design-0.1.2.jxp']))
  } finally {
    market.corrupt(false); market.publish(0)
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('returning to the session keeps the marketplace download running', async ({ market }) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-background-install-'))
  const app = await market.launch({ args: ['--user-data-dir=' + join(root, 'profile')], env: createDesktopTestEnv(root) })
  const resume = market.pauseNextDownload()
  try {
    const page = await app.firstWindow()
    await seedIntroducedLearning(page)
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    await page.reload()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.locator('[data-tab="plugins"]').click()
    await page.getByRole('tab', { name: 'Discover' }).click()
    await page.locator('[data-catalog-id="official.design"]').click()
    await page.getByRole('button', { name: 'Install', exact: true }).click()
    const snapshot = async () => page.evaluate(async () => {
      const result = await window.electron.plugins!.request({ type: 'list' })
      if (!result.ok) throw Error(result.code)
      return result.data as PluginHostSnapshot
    })
    await expect.poll(async () => (await snapshot()).distribution?.operation?.phase).toBe('downloading')
    await page.keyboard.press('Escape')
    if (await page.locator('[data-workbench-settings]').isVisible()) await page.keyboard.press('Escape')
    await expect(page.locator('[data-workbench-settings]')).toBeHidden()
    await page.locator('button[data-id="tool-menu"]').click()
    await expect(page.getByRole('menuitem').first()).toBeVisible()
    expect((await snapshot()).distribution?.operation?.phase).toBe('downloading')
    resume()
    await expect.poll(async () => (await snapshot()).plugins.map(record => [record.manifest.id, record.enabled])).toEqual([['official.design', false]])
  } finally {
    resume()
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
