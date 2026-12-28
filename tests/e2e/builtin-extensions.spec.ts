import { expect, test, type Page } from '@playwright/test'

const state = (page: Page) => page.evaluate(() => (window as any).builtinExtensionFixture.state())

test('built-ins use extension lifecycle while preserving file search, Git actions and width preferences', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.goto('/tool-palette.html?panel=480&figma&rail')
  const files = page.locator('[id="right-tool-panel-extension:fixture.rail/files"]')
  await expect(files.getByText('README.md', { exact: true })).toBeVisible()
  await files.getByRole('textbox').fill('README')
  await page.locator('[data-rail-tool="extension:fixture.rail/git"]').click()
  const git = page.locator('[id="right-tool-panel-extension:fixture.rail/git"]')
  await expect(git.getByRole('tab', { name: /^全部变更/ })).toHaveAttribute('aria-selected', 'true')
  const file = git.getByRole('button', { name: 'src/renderer/RightDock.tsx', exact: true })
  await expect(file).toBeVisible()
  await file.hover()
  await file.locator('..').getByRole('button', { name: '暂存更改', exact: true }).click()
  await expect.poll(async () => (await state(page)).stagedPaths).toEqual([['src/renderer/RightDock.tsx']])
  await page.locator('[data-rail-tool="extension:fixture.rail/files"]').click()
  await expect(files.getByRole('textbox')).toHaveValue('README')

  // Project tools open in the shared tools pane, while Repository stays on the dock.
  for (const id of ['files', 'git', 'fork-review']) {
    const view = 'extension:janusx.' + id + '/panel'
    const open = () => page.evaluate(id => (window as any).builtinExtensionFixture.open(id), id)
    const instances = async () => (await state(page)).views.filter((item: string) => item === view).length
    expect(await open()).toBe(true)
    await expect.poll(instances).toBe(1)
    await page.evaluate(id => (window as any).builtinExtensionFixture.disable(id), id)
    await expect.poll(instances).toBe(0)
    expect(await open()).toBe(false)
    await page.evaluate(id => (window as any).builtinExtensionFixture.enable(id), id)
    expect(await instances()).toBe(0)
    expect(await open()).toBe(true)
    expect(await open()).toBe(true)
    await expect.poll(instances).toBe(1)
  }
  {
    const id = 'repository'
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
  expect((await state(page)).inspectorWidth).toBe(480)
  expect(errors).toEqual([])
})

test('workbench history subscribes only while open and closes without stopping execution', async ({ page }) => {
  await page.goto('/tool-palette.html')
  const history = page.getByRole('button', { name: '会话历史', exact: true })
  const panel = page.getByRole('region', { name: '会话历史', exact: true })
  await expect(page.locator('[data-rail-tool=sessions]')).toHaveCount(0)
  await history.click()
  await expect(panel.locator('[data-session-id="session-review"]')).toBeVisible()
  await expect.poll(async () => (await state(page)).listeners).toBe(3)
  await panel.getByRole('textbox').fill('终端管理')
  await page.evaluate(() => (window as any).builtinExtensionFixture.selectProject('other'))
  await expect(panel.getByRole('textbox')).toHaveValue('终端管理')
  await expect.poll(async () => (await state(page)).sessionFilters.at(-1)).toEqual({ cwd: 'C:/other', search: '终端管理' })
  await expect(panel.locator('[data-session-id]')).toHaveCount(0)
  await expect(panel.getByRole('region', { name: '会话阅读' })).toHaveCount(0)
  await page.evaluate(() => (window as any).builtinExtensionFixture.selectProject('palette'))
  await expect(panel.locator('[data-session-id="session-review"]')).toBeVisible()
  for (let cycle = 0; cycle < 3; cycle++) {
    await page.getByRole('button', { name: '新建会话', exact: true }).click()
    await expect(panel).toHaveCount(0)
    await expect.poll(async () => (await state(page)).listeners).toBe(1)
    await history.click()
    await expect(panel.locator('[data-session-id="session-review"]')).toBeVisible()
    await expect.poll(async () => (await state(page)).listeners).toBe(3)
  }
  expect((await state(page)).terminalKills).toBe(0)
})

test('a saved history link can continue a session and return to the workspace', async ({ page }) => {
  await page.goto('/tool-palette.html')
  expect(await page.evaluate(() => (window as any).builtinExtensionFixture.open('sessions'))).toBe(true)
  const panel = page.getByRole('region', { name: '会话历史', exact: true })
  const row = panel.locator('[data-session-id="session-palette"]')
  await row.click()
  await panel.getByRole('button', { name: '在新会话中继续', exact: true }).click()
  await page.getByRole('button', { name: '开始新会话', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await expect(page.locator('#right-tool-panel-files')).toBeVisible()
  expect((await state(page)).continuedSessions).toEqual(['session-palette'])
  await expect(page.locator('[data-rail-tool=sessions]')).toHaveCount(0)
})
