// Exercise signed installations and upgrade continuity against an isolated test catalog.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, cp } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron, expect } from '@playwright/test'
import { createDesktopTestEnv, seedIntroducedLearning } from '../../tests/e2e/desktop-test-env.ts'
import { createWorkbenchTestMarket } from './optional-tools-test-market.mjs'

const market = await createWorkbenchTestMarket()
const { stage } = market
let app, page
try {
  async function launch(profile) {
    app = await _electron.launch({ args: ['-r', resolve('tests/e2e/fixtures/desktop-background.cjs'), resolve('scripts/plugins/blueprint-dev-entry.mjs'), '--user-data-dir=' + profile],
      env: { ...createDesktopTestEnv(stage), ...await market.launchEnvironment(profile) }, timeout: 40000 })
    await seedIntroducedLearning(app.context())
    page = await app.firstWindow({ timeout: 30000 })
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => console.error('Renderer', error.message))
    await page.waitForFunction(() => Boolean(window.electron?.plugins))
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    await page.reload()
  }
  async function manage(request) {
    const answer = await page.evaluate(request => window.electron.plugins.request(request), request)
    assert.equal(answer.ok, true, request.type + ': ' + answer.code)
    return answer.data
  }
  async function close() {
    if (app) { const current = app; app = undefined; await current.close() }
  }
  const automation = 'official.automations', repository = 'official.repository'
  const profile = join(stage, 'fresh')
  await launch(profile)
  assert.deepEqual((await manage({ type: 'list' })).plugins, [])
  await expect(page.evaluate(() => window.electron.automations.list())).rejects.toThrow(/Enable the Automations plugin/)
  await close()
  await launch(profile)
  assert.deepEqual((await manage({ type: 'list' })).pendingToolMigration, [])
  await manage({ type: 'catalogRefresh' })
  for (const id of [automation, repository]) {
    await manage({ type: 'installOfficial', id })
    assert.equal(await manage({ type: 'toolAvailable', id }), false)
    await manage({ type: 'enable', id })
    assert.equal(await manage({ type: 'toolAvailable', id }), true)
  }
  const toolbox = page.locator('[data-id="tool-menu"]:visible').first()
  if (!await toolbox.count() && await page.locator('.workbench-sidebar-trigger[aria-expanded="false"]').count()) await page.locator('.workbench-sidebar-trigger').click()
  await toolbox.click()
  await expect(page.getByRole('menuitem', { name: /repository|仓库/i })).toHaveCount(0)
  await page.getByRole('menuitem', { name: /automations|自动化/i }).click()
  const frame = page.frameLocator('iframe[src="janusx-plugin://official.automations/panel.html"]')
  await expect(frame.locator('.automation-panel')).toBeVisible()
  await expect(frame.locator('.automation-add-card, .automation-heading button, .automation-new-card, .automation-panel button').first()).toBeVisible()
  assert.equal(await frame.locator('body').evaluate(() => typeof window.electron), 'undefined')
  const card = await page.evaluate(() => window.electron.automations.saveCard('Scheduled test'))
  await expect(frame.getByText('Scheduled test', { exact: true }).first()).toBeVisible()
  const task = await page.evaluate(async cardId => window.electron.automations.save({
    cardId, name: 'Keep me', workspaceId: '', branch: 'main', enabled: true, timezone: 'UTC', schedule: 'interval',
    intervalMinutes: 60, time: '09:00', weekday: 1, providerId: '', modelId: '', tasks: [{ id: 'notify', kind: 'notification', message: 'Hello' }],
  }), card.id)
  await frame.getByRole('button', { name: 'Edit task', exact: true }).click()
  await frame.getByRole('textbox', { name: 'Notification message', exact: true }).fill('Keep scheduled reminder')
  await frame.getByRole('button', { name: 'Save task', exact: true }).click()
  await expect(frame.getByRole('button', { name: 'Keep me', exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(async id => (await window.electron.automations.list()).find(row => row.id === id)?.tasks[0]?.message, task.id)).toBe('Keep scheduled reminder')
  await mkdir(join(stage, 'example'))
  execFileSync('git', ['init', '-q', join(stage, 'example')])
  execFileSync('git', ['-C', join(stage, 'example'), 'remote', 'add', 'origin', 'https://github.com/janusx-fixtures/Example.git'])
  await page.evaluate(async path => { await window.electron.workspace.create({ name: 'Example', path, clis: [] }) }, join(stage, 'example'))
  await page.reload()
  const project = page.getByText('Example', { exact: true }).filter({ visible: true }).first()
  if (!await project.isVisible() && await page.locator('.workbench-sidebar-trigger[aria-expanded="false"]').count()) await page.locator('.workbench-sidebar-trigger').click()
  await project.click()
  const dock = page.locator('.workbench-dock-trigger')
  if (await dock.getAttribute('aria-expanded') !== 'true') await dock.click()
  const repoButton = page.locator('[id="right-tool-rail-extension:official.repository/panel"]')
  await repoButton.click()
  const repo = page.frameLocator('iframe[src="janusx-plugin://official.repository/panel.html"]')
  await expect(repo.locator('body')).toContainText(/Example|repository|仓库/i)
  assert.equal(await repo.locator('body').evaluate(() => typeof window.electron), 'undefined')
  await manage({ type: 'disable', id: automation })
  await expect(page.evaluate(() => window.electron.automations.list())).rejects.toThrow()
  await manage({ type: 'uninstall', id: repository })
  assert.equal(await manage({ type: 'toolAvailable', id: repository }), false)
  await close()

  const empty = join(stage, 'empty-upgrade')
  await mkdir(join(empty, 'janusx/automations/cards'), { recursive: true })
  await mkdir(join(empty, 'janusx/workspaces'), { recursive: true })
  await launch(empty)
  await expect.poll(async () => (await manage({ type: 'list' })).plugins.some(item => item.manifest.id === repository && item.enabled)).toBe(true)
  assert.equal(await manage({ type: 'toolAvailable', id: automation }), false)
  await expect(page.evaluate(() => window.electron.automations.list())).rejects.toThrow()
  await close()

  const legacy = join(stage, 'upgrade')
  await cp(join(profile, 'janusx/automations'), join(legacy, 'janusx/automations'), { recursive: true })
  market.setOffline(true)
  await launch(legacy)
  assert.deepEqual([...(await manage({ type: 'list' })).pendingToolMigration].sort(), [automation, repository])
  await expect.poll(async () => (await page.evaluate(() => window.electron.automations.list())).some(item => item.id === task.id && item.enabled)).toBe(true)
  await expect.poll(async () => (await manage({ type: 'list' })).plugins.length).toBe(0)
  market.setOffline(false)
  await manage({ type: 'catalogRefresh' })
  await expect.poll(async () => (await manage({ type: 'list' })).plugins.filter(item => item.enabled).length, { timeout: 25000 }).toBe(2)
  const definitions = await page.evaluate(() => window.electron.automations.list())
  assert.equal(definitions.find(item => item.id === task.id)?.enabled, true)
  await manage({ type: 'uninstall', id: automation })
  await close()
  await launch(legacy)
  assert.equal(await manage({ type: 'toolAvailable', id: automation }), false)
  await expect(page.evaluate(() => window.electron.automations.list())).rejects.toThrow()
  console.log('Fresh install, UI isolation, navigation, package lifecycle and legacy schedule verified')
} finally {
  if (app) await app.close()
  await market.close()
}
