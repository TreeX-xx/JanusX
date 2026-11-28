import { expect, test, type Page } from '@playwright/test'

const state = (page: Page) => page.evaluate(() => (window as any).builtinExtensionFixture.state())

test('built-ins use extension lifecycle while preserving file search, Git actions and width preferences', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.goto('/tool-palette.html?panel=480')
  const files = page.locator('#right-tool-panel-files')
  await expect(files.getByText('README.md', { exact: true })).toBeVisible()
  await files.getByRole('textbox').fill('README')
  await page.locator('#right-tool-rail-git').click()
  const git = page.locator('#right-tool-panel-git')
  await git.getByRole('button', { name: /^工作区变更/ }).click()
  await expect(git.getByRole('button', { name: 'src/renderer/RightDock.tsx', exact: true })).toBeVisible()
  await git.getByRole('button', { name: '暂存更改', exact: true }).click()
  await expect.poll(async () => (await state(page)).stagedPaths).toEqual([['src/renderer/RightDock.tsx']])
  await page.locator('#right-tool-rail-files').click()
  await expect(files.getByRole('textbox')).toHaveValue('README')

  for (const id of ['files', 'git', 'repository']) {
    await page.evaluate((id) => (window as any).builtinExtensionFixture.disable(id), id)
    await expect(page.locator(`#right-tool-rail-${id}`)).toHaveCount(0)
    await expect(page.locator(`#right-tool-panel-${id}`)).toHaveCount(0)
    expect(await page.evaluate((id) => (window as any).builtinExtensionFixture.open(id), id)).toBe(false)
    await page.evaluate((id) => (window as any).builtinExtensionFixture.enable(id), id)
    await expect(page.locator(`#right-tool-panel-${id}`)).toHaveCount(0)
    expect(await page.evaluate((id) => (window as any).builtinExtensionFixture.open(id), id)).toBe(true)
    await expect(page.locator(`#right-tool-panel-${id}`)).toBeVisible()
    expect((await state(page)).open.filter((item: string) => item === id)).toHaveLength(1)
  }
  expect((await state(page)).widths).toEqual({ git: 480, repository: 480 })
  expect(errors).toEqual([])
})

test('workbench history subscribes only while open and closes without stopping execution', async ({ page }) => {
  await page.goto('/tool-palette.html')
  const history = page.getByRole('button', { name: '会话历史', exact: true })
  const panel = page.getByRole('region', { name: '会话历史', exact: true })
  await expect(page.locator('[data-rail-tool=sessions]')).toHaveCount(0)
  await history.click()
  await expect(panel.locator('[data-session-id="session-review"]')).toBeVisible()
  await expect.poll(async () => (await state(page)).listeners).toBe(2)
  await panel.getByRole('textbox').fill('终端管理')
  await page.evaluate(() => (window as any).builtinExtensionFixture.selectProject('other'))
  await expect(panel.getByRole('textbox')).toHaveValue('终端管理')
  await expect.poll(async () => (await state(page)).sessionFilters.at(-1)).toEqual({ cwd: 'C:/other' })
  for (let cycle = 0; cycle < 3; cycle++) {
    await page.getByRole('button', { name: '新建会话', exact: true }).click()
    await expect(panel).toHaveCount(0)
    await expect.poll(async () => (await state(page)).listeners).toBe(0)
    await history.click()
    await expect(panel.locator('[data-session-id="session-review"]')).toBeVisible()
    await expect.poll(async () => (await state(page)).listeners).toBe(2)
  }
  expect((await state(page)).terminalKills).toBe(0)
})

test('a saved history link can continue a session and return to the workspace', async ({ page }) => {
  await page.goto('/tool-palette.html')
  expect(await page.evaluate(() => (window as any).builtinExtensionFixture.open('sessions'))).toBe(true)
  const panel = page.getByRole('region', { name: '会话历史', exact: true })
  const row = panel.locator('[data-session-id="session-palette"]')
  await row.getByRole('button', { name: '展开', exact: true }).click()
  await row.getByRole('button', { name: '在新会话中继续', exact: true }).click()
  await page.getByRole('button', { name: '开始新会话', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await expect(page.locator('#right-tool-panel-files')).toBeVisible()
  expect((await state(page)).continuedSessions).toEqual(['session-palette'])
  await expect(page.locator('[data-rail-tool=sessions]')).toHaveCount(0)
})
