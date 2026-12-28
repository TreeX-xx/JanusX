import { expect, test } from '@playwright/test'

for (const plugin of ['blueprint', 'superagent', 'feishu']) {
  test(`${plugin} centers the loading hint while reading settings`, async ({ page }) => {
    await page.setViewportSize({ width: 560, height: 760 })
    await page.goto(`/settings-plugins.html?plugin=${plugin}&lang=zh-CN&settings-only&hold-settings`)
    const frame = page.frameLocator('iframe')
    const hint = frame.getByRole('status').filter({ hasText: /^加载中…$/ })
    try {
      await expect(hint).toBeVisible()
      const offset = await hint.evaluate(element => {
        const range = document.createRange()
        range.selectNodeContents(element)
        const rect = range.getBoundingClientRect()
        return { x: Math.abs(rect.x + rect.width / 2 - innerWidth / 2), y: Math.abs(rect.y + rect.height / 2 - innerHeight / 2) }
      })
      expect(offset.x).toBeLessThan(2)
      expect(offset.y).toBeLessThan(2)
    } finally { await page.evaluate(() => window.dispatchEvent(new Event('release-fixture-settings'))) }
    await expect(hint).toHaveCount(0)
    if (plugin === 'feishu') await expect(frame.getByRole('heading', { name: '飞书通知与远程操作' })).toBeVisible()
    else await expect(frame.getByRole('checkbox').first()).toBeVisible()
  })
}

test('settings select supports keyboard selection and Escape without closing settings', async ({ page }) => {
  await page.goto('/settings.html?tab=general&theme=dark')
  const mode = page.getByRole('button', { name: '新会话默认视图', exact: true })
  await mode.press('ArrowDown')
  await expect(page.getByRole('listbox')).toBeVisible()
  await mode.press('End')
  await mode.press('Enter')
  await expect(mode).toHaveText('对话')
  await mode.press('ArrowDown')
  await mode.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(mode).toBeFocused()
  await expect(page.locator('[data-workbench-settings]')).toBeVisible()
})

for (const theme of ['dark', 'planche', 'white']) {
  for (const plugin of ['blueprint', 'cpa', 'superagent', 'figma']) {
    test(`${plugin} settings share neutral controls and fit ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 650, height: 900 })
      await page.goto(`/settings-plugins.html?plugin=${plugin}&theme=${theme}`)
      const frame = page.frameLocator('iframe')
      await expect(frame.locator('html')).toHaveAttribute('data-theme', theme)
      if (plugin !== 'figma') await expect(frame.locator('[data-jx-control="checkbox"]').first()).toBeVisible()
      if (plugin === 'blueprint') {
        const provider = frame.locator('[data-jx-control="select"]').first()
        await provider.click()
        await frame.getByRole('option', { name: 'Local provider', exact: true }).click()
        await expect(provider).toContainText('Local provider')
        const workflow = frame.getByRole('group', { name: 'Weave', exact: true })
        const open = workflow.getByRole('button', { name: 'View Weave in the marketplace' })
        await expect(open).toHaveCSS('color', await workflow.getByRole('heading').evaluate(node => getComputedStyle(node).color))
        await open.click()
        await expect.poll(() => page.evaluate(() => (window as unknown as { settingsCalls: Array<{ method: string }> }).settingsCalls.filter(call => call.method === 'weave.open').length)).toBe(1)
      } else if (plugin === 'cpa') {
        const mode = frame.getByRole('combobox')
        await mode.click()
        await frame.getByRole('option').last().click()
        await expect(frame.locator('[data-jx-control="input"]')).toHaveCount(1)
        await frame.getByRole('button', { name: 'Save', exact: true }).click()
        await expect.poll(() => page.evaluate(() => (window as unknown as { settingsCalls: Array<{ method: string }> }).settingsCalls.filter(call => call.method === 'settings.save').length)).toBe(1)
      } else if (plugin === 'superagent') {
        const capacity = frame.getByRole('spinbutton', { name: 'Concurrency limit' })
        const idle = frame.getByRole('spinbutton', { name: 'Idle auto-close time' })
        await expect(capacity).toHaveValue('3')
        expect((await capacity.boundingBox())!.x).toBe((await idle.boundingBox())!.x)
        await expect(frame.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
        await capacity.fill('4')
        await expect.poll(() => page.evaluate(() => (window as unknown as { settingsCalls: Array<{ method: string; input: unknown }> }).settingsCalls
          .filter(call => call.method === 'settings.capacity').map(call => call.input))).toEqual([4])
      } else {
        await expect(frame.getByRole('heading', { name: 'Connection credentials' })).toBeVisible()
        await expect(frame.getByRole('heading', { name: 'Figma', exact: true })).toHaveCount(0)
        const token = frame.getByLabel('Personal access token')
        const save = frame.getByRole('button', { name: 'Save token' })
        await expect(save).toBeDisabled()
        await token.fill('invalid fixture')
        await token.press('Enter')
        await expect(frame.getByRole('alert')).toContainText('Enter a valid personal access token')
        await expect(token).toHaveValue('invalid fixture')
        await token.fill('fixture-token')
        await save.click()
        await expect(frame.getByRole('status')).toHaveText('Token stored')
        await expect(token).toHaveValue('')
        await frame.getByRole('button', { name: 'Remove token' }).click()
        await expect(frame.getByRole('status')).toHaveText('No token stored')
        await expect(save).toBeDisabled()
      }
      for (const width of [650, 360]) {
        await page.setViewportSize({ width, height: 900 })
        expect(await frame.locator('body').evaluate(node => node.scrollWidth <= window.innerWidth)).toBe(true)
        const scroll = frame.locator('[data-jx-settings-scroll]')
        expect(await scroll.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
        await page.screenshot({ path: test.info().outputPath(`${plugin}-${theme}-${width}.png`) })
      }
    })
  }
}

test('SuperAgent proactive analysis opts in independently of project knowledge and can be turned off', async ({ page }) => {
  await page.goto('/settings-plugins.html?plugin=superagent&weave=available')
  const frame = page.frameLocator('iframe')
  const toggle = frame.getByLabel('Proactive analysis')
  await expect(toggle).not.toBeChecked()
  await expect(toggle).toHaveAccessibleDescription(/extra calls.*Only you can reply/)
  const saves = () => page.evaluate(() => (window as unknown as { settingsCalls: { method: string; input?: unknown }[] })
    .settingsCalls.filter(row => row.method === 'settings.save').map(row => row.input))
  await toggle.check()
  await expect.poll(saves).toEqual([{ defaultBackend: 'codex', enabled: ['codex', 'claude'], proactive: true }])
  await toggle.uncheck()
  await expect.poll(async () => (await saves()).at(-1)).toMatchObject({ proactive: false })
  await expect(frame.getByLabel('Connect project knowledge')).not.toBeChecked()
})

for (const [state, label] of [
  ['available', 'View Weave in the marketplace'],
  ['installed', 'Manage Weave'],
  ['enabled', 'Open Weave settings'],
]) {
  test(`SuperAgent links to Weave when its plugin state is ${state}`, async ({ page }) => {
    await page.goto(`/settings-plugins.html?plugin=superagent&weave=${state}`)
    const frame = page.frameLocator('iframe')
    const knowledge = frame.getByRole('region', { name: 'Project knowledge', exact: true })
    const toggle = knowledge.getByLabel('Connect project knowledge')
    await expect(knowledge.getByRole('checkbox')).toHaveCount(1)
    await expect(toggle).toHaveAccessibleDescription(/SuperAgent and new Workers use Weave.*Blueprint Plus/)
    await expect(toggle).not.toBeChecked()
    await frame.getByRole('button', { name: label }).click()
    const calls = () => page.evaluate(() => (window as unknown as { settingsCalls: { method: string; input?: unknown }[] }).settingsCalls)
    await expect.poll(async () => (await calls()).filter(row => row.method === 'weave.open').length).toBe(1)
    if (state === 'enabled') {
      await toggle.check()
      await expect.poll(async () => (await calls()).find(row => row.method === 'settings.save')?.input).toMatchObject({ weave: true })
      await toggle.uncheck()
      await expect.poll(async () => (await calls()).filter(row => row.method === 'settings.save').at(-1)?.input).toMatchObject({ weave: false })
    } else {
      await expect(toggle).toBeDisabled()
      expect((await calls()).some(row => row.method === 'settings.save')).toBe(false)
    }
  })
}
