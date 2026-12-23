import { expect, test, type Locator } from '@playwright/test'

test('the session launcher owns engine choices in both single-pane layouts', async ({ page }) => {
  await page.goto('/theme-surfaces.html?project')
  await page.getByRole('combobox', { name: 'Choose terminal' }).click()
  const choices = page.getByRole('listbox')
  const readPresets = (container: Locator) => container.locator('[data-preset]:not([data-preset="shell"])')
    .evaluateAll(nodes => nodes.map(node => node.getAttribute('data-preset')))
  const launcherPresets = await readPresets(choices)
  expect(launcherPresets).toContain('codex')
  expect(launcherPresets.slice(0, 3)).toEqual(['claude', 'codex', 'agy'])
  await page.goto('/pane-tabs.html?single&docked')
  await expect(page.getByRole('button', { name: /End current session/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Session actions' })).toHaveCount(0)
  await page.goto('/pane-tabs.html?single&rail')
  await page.getByRole('button', { name: /Pane actions/ }).click()
  const menu = page.getByRole('menu', { name: 'Pane actions', exact: true })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /New .*terminal|New session/i })).toHaveCount(0)
  await expect(menu.getByRole('menuitem', { name: /end current terminal/i })).toBeVisible()
})

test('titlebar close requires a full hold on the same session', async ({ page }) => {
  await page.goto('/pane-tabs.html?single&docked')
  const close = page.getByRole('button', { name: 'End current session, hold to confirm' })
  const kills = () => page.evaluate(() => (window as any).paneFixture.state().kills)
  await close.click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await close.hover()
  await page.mouse.down()
  await page.mouse.move(0, 0)
  await page.waitForTimeout(1100)
  await page.mouse.up()
  expect(await kills()).toBe(0)

  await close.hover()
  await page.mouse.down()
  await page.evaluate(() => (window as any).paneFixture.removeSource())
  await expect.poll(() => page.evaluate(() => (window as any).paneFixture.state().focusedTab)).toBe('terminal:b')
  await page.waitForTimeout(1100)
  await page.mouse.up()
  expect(await kills()).toBe(0)

  await close.hover()
  await page.mouse.down()
  try { await expect.poll(kills).toBe(1) } finally { await page.mouse.up() }
})

test('a restored mixed project pane switches content from its heading with the sidebar docked', async ({ page }) => {
  await page.goto('/pane-tabs.html?single&docked&mixed')
  const project = page.locator('[data-pane-region="project"]')
  await expect(project.locator('[data-tab-strip]')).toHaveCount(0)
  const heading = project.locator('[data-pane-drag-handle]')
  await heading.click()
  await page.getByRole('menuitemradio').last().click()
  await expect(heading).toHaveAttribute('data-pane-drag-handle', 'browser:d')
  await expect(page.getByRole('button', { name: /End current session/ })).toHaveCount(0)
})

test('CLI rows retain install, upgrade, detection and visibility actions', async ({ page }) => {
  await page.goto('/shell-settings.html?cliStates')
  const cli = page.getByRole('region', { name: '外部 CLI', exact: true })
  await expect(cli.locator('[data-cli-tool]')).toHaveCount(6)
  await expect(cli.locator('[data-cli-tool]').nth(2)).toHaveAttribute('data-cli-tool', 'agy')
  const claude = cli.getByRole('group', { name: 'Claude Code', exact: true })
  const codex = cli.getByRole('group', { name: 'Codex', exact: true })
  await expect(claude.getByText('有新版', { exact: true })).toBeVisible()
  await claude.getByRole('button', { name: '升级', exact: true }).click()
  await expect(claude.getByText('就绪', { exact: true })).toBeVisible()
  await codex.getByRole('button', { name: '安装', exact: true }).click()
  await expect(codex.getByText('就绪', { exact: true })).toBeVisible()
  await codex.getByRole('button', { name: '重新检测', exact: true }).click()
  await expect(codex.getByRole('button', { name: '重新检测', exact: true })).toBeVisible()
  await codex.locator('[data-tool="codex"]').click()
  await expect(codex.getByRole('button', { name: '在新建终端入口显示', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(codex.getByRole('button', { name: '在新建终端入口显示', exact: true }).locator('svg')).toBeVisible()
  await codex.getByRole('button', { name: '在新建终端入口显示', exact: true }).click()
  await expect(codex.getByRole('button', { name: '已从新建终端入口隐藏', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(cli.getByRole('group', { name: 'OpenCode', exact: true }).getByText('已安装但不可运行')).toBeVisible()
})

for (const theme of ['planche', 'dark']) {
  for (const width of [1100, 640, 390]) {
    test(`CLI identity, status and actions fit ${theme} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1100 })
      await page.goto(`/shell-settings.html?cliStates&opencode=v1&theme=${theme}`)
      const cli = page.getByRole('region', { name: '外部 CLI', exact: true })
      await expect(cli.getByRole('group', { name: 'DeepSeek Harness', exact: true })).toBeVisible()
      for (const row of await cli.locator('[data-cli-tool]').all()) {
        expect(await row.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
        const bounds = await row.boundingBox()
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
      }
      await cli.screenshot({ path: test.info().outputPath(`external-cli-${theme}-${width}.png`) })
    })
  }
}

test('OpenCode v1 updates independently, then explicitly upgrades to v2', async ({ page }) => {
  await page.goto('/shell-settings.html?opencode=v1')
  const row = page.getByRole('group', { name: 'OpenCode', exact: true })
  await expect(row.getByText('1.18.0 · → 1.19.4 · path', { exact: true })).toBeVisible()
  await expect(row.getByRole('button', { name: '升级到 v2 · 2.1.4', exact: true })).toBeVisible()
  await row.getByRole('button', { name: '更新 v1', exact: true }).click()
  await expect(row.getByText('就绪', { exact: true })).toBeVisible()
  await expect(row.getByRole('button', { name: '更新 v1', exact: true })).toHaveCount(0)
  await row.getByRole('button', { name: '升级到 v2 · 2.1.4', exact: true }).click()
  await expect(row.getByText('2.1.4 · path', { exact: true })).toBeVisible()
  await expect(row.getByRole('button', { name: /升级到 v2/ })).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { cliInstallRequests: unknown }).cliInstallRequests)).toEqual([
    { toolId: 'opencode', options: { channel: 'v1', version: '1.19.4' } },
    { toolId: 'opencode', options: { channel: 'v2', version: '2.1.4' } },
  ])
})

test('OpenCode v2 updates within v2', async ({ page }) => {
  await page.goto('/shell-settings.html?opencode=v2&en')
  const row = page.getByRole('group', { name: 'OpenCode', exact: true })
  await row.getByRole('button', { name: 'Update v2', exact: true }).click()
  await expect(row.getByText('2.1.4 · path', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { cliInstallRequests: unknown }).cliInstallRequests)).toEqual([
    { toolId: 'opencode', options: { channel: 'v2', version: '2.1.4' } },
  ])
})

test('a new OpenCode installation defaults to v2', async ({ page }) => {
  await page.goto('/shell-settings.html?opencode=missing')
  const row = page.getByRole('group', { name: 'OpenCode', exact: true })
  await row.getByRole('button', { name: '安装 v2', exact: true }).click()
  await expect(row.getByText('2.1.4 · path', { exact: true })).toBeVisible()
})

for (const scenario of ['offline', 'v1-offline', 'unknown', 'v1-ready']) {
  test(`OpenCode ${scenario} does not invent a v1 update`, async ({ page }) => {
    await page.goto(`/shell-settings.html?opencode=${scenario}`)
    const row = page.getByRole('group', { name: 'OpenCode', exact: true })
    await expect(row.getByRole('button', { name: '重新检测', exact: true })).toBeVisible()
    await expect(row.getByRole('button', { name: '更新 v1', exact: true })).toHaveCount(0)
    await expect(row.getByRole('button', { name: '升级到 v2 · 2.1.4', exact: true })).toHaveCount(scenario === 'offline' ? 0 : 1)
  })
}

for (const scenario of ['fail', 'shadow']) {
  test(`OpenCode ${scenario} preserves the upgrade error`, async ({ page }) => {
    await page.goto(`/shell-settings.html?opencode=${scenario}`)
    const row = page.getByRole('group', { name: 'OpenCode', exact: true })
    await row.getByRole('button', { name: '升级到 v2 · 2.1.4', exact: true }).click()
    await expect(row.getByRole('alert')).toContainText(scenario === 'fail' ? 'Fixture download failed' : 'Check PATH')
    await expect(row.getByText('1.18.0 · → 1.19.4 · path', { exact: true })).toBeVisible()
    await expect(row.getByText('安装完成，重启终端后生效。')).toHaveCount(0)
  })
}
