// Use the signed app's identity but a disposable profile. Never change system permissions.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright'
import { expect } from '@playwright/test'

assert.equal(process.platform, 'darwin')
const bundle = resolve(process.argv[2] ?? '/Applications/JanusX.app')
const screenshots = process.argv[3]
const home = await mkdtemp(join(tmpdir(), 'janusx-notification-settings-'))
let application
try {
  application = await _electron.launch({
    executablePath: join(bundle, 'Contents/MacOS/JanusX'),
    args: ['--user-data-dir=' + join(home, 'profile')],
    env: { ...process.env, HOME: home, USERPROFILE: home, ELECTRON_RENDERER_URL: '',
      JANUSX_KNOWLEDGE_ROOT: join(home, 'knowledge'), JANUSX_OFFICECLI_BINARY: join(home, 'no-officecli') },
  })
  const page = await application.firstWindow()
  page.setDefaultTimeout(10000)
  await page.locator('[data-settings-trigger]').waitFor()
  await page.evaluate(async () => {
    localStorage.setItem('janusx:learning:v1', JSON.stringify({ version: 1, introduced: true }))
    await window.electron.system.setLanguage('zh-CN')
  })
  await page.reload()
  await page.locator('[data-settings-trigger]').click()
  await page.locator('[data-tab="notifications"]').click()
  const style = page.getByRole('combobox', { name: '提醒方式' })
  const send = page.getByRole('button', { name: '发送测试通知' })
  await expect(style).toContainText('macOS 系统通知')
  const permission = await page.evaluate(() => window.electron.notificationSettings.mac.permission())
  console.log('macOS permission:', permission)
  assert.ok(['denied', 'quiet', 'undetermined', 'allowed'].includes(permission))
  await expect(page.getByText('正在检查…', { exact: true })).toHaveCount(0)
  if (permission === 'denied' || permission === 'quiet') {
    await expect(send).toBeDisabled()
    assert.equal(await page.evaluate(() => window.electron.notificationSettings.mac.test('system')), 'blocked')
  }
  if (screenshots) {
    await mkdir(screenshots, { recursive: true })
    await page.locator('[data-workbench-settings]').screenshot({ path: join(screenshots, 'permission.png') })
  }
  await style.click()
  await page.getByRole('option', { name: 'JanusX 独立弹窗' }).click()
  const newWindow = application.waitForEvent('window', { timeout: 8000 })
  await send.click()
  const popup = await newWindow
  await expect(page.getByText('独立弹窗已显示。')).toBeVisible()
  await expect(popup.getByText('JanusX 通知测试')).toBeVisible()
  const panel = await application.browserWindow(popup)
  assert.deepEqual(await panel.evaluate(win => [win.isVisible(), win.isFocused(), win.isVisibleOnAllWorkspaces()]), [true, false, true])
  if (screenshots) {
    await popup.screenshot({ path: join(screenshots, 'popup.png') })
    await page.locator('[data-workbench-settings]').screenshot({ path: join(screenshots, 'settings.png') })
  }
  await popup.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect.poll(() => panel.evaluate(win => win.isVisible())).toBe(false)
  const savedStyle = () => page.evaluate(async () => (await window.electron.notificationSettings.get()).macNotificationStyle)
  assert.equal(await savedStyle(), 'system')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect.poll(savedStyle).toBe('popup')
  console.log('Popup preview, focus, dismissal and explicit save verified')
} finally {
  try { if (application) await application.close() }
  finally { await rm(home, { recursive: true, force: true }) }
}
