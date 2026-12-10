import { test, expect } from '@playwright/test'

for (const [engine, name] of [['codex', 'review'], ['opencode', 'team/review'], ['pi', 'skill:review']]) {
  test(`${engine}: icon menu completes without dispatch and invokes a structured command with arguments`, async ({ page }) => {
    await page.goto(`/codex-conversation.html?engine=${engine}&initialView=conversation`)
    await page.evaluate(() => (window as any).codexFixture.catalog())
    const input = page.locator('[data-conversation-input]')
    await input.fill('/' + name.slice(0, -1))
    const option = page.getByRole('option').filter({ hasText: '/' + name })
    await expect(option).toBeVisible()
    await expect(option.locator('svg')).toHaveCount(1)
    await input.press('Tab')
    await expect(input).toHaveText('/' + name + ' ')
    expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'invoke'))).toHaveLength(0)
    await input.fill('/' + name + ' inspect args')
    await input.press('Escape')
    await expect(input).toHaveText('/' + name + ' inspect args')
    await input.press('Enter')
    await expect(input).toHaveText('')
    const calls = await page.evaluate(() => (window as any).codexFixture.calls)
    expect(calls.sends).toEqual([])
    expect(calls.commands.filter((c: any) => c.type === 'invoke')).toEqual([expect.objectContaining({ entryId: 'native-review', arguments: 'inspect args', catalogRevision: 1 })])
  })
}

test('native /help does not accidentally activate the first session command', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.locator('[data-conversation-input]')
  await input.fill('/help'); await input.press('Enter')
  const calls = await page.evaluate(() => (window as any).codexFixture.calls.commands)
  expect(calls.some((c: any) => c.type === 'new')).toBe(false)
  expect(calls).toContainEqual(expect.objectContaining({ type: 'terminal-command', name: 'help' }))
})

test('catalog loading leaves ordinary input and terminal inspection available', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.holdCatalog())
  const input = page.locator('[data-conversation-input]')
  await input.fill('/')
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.commands.some((c: any) => c.type === 'commands'))).toBe(true)
  await input.fill('Continue while the catalog loads')
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Switch to terminal view', exact: true })).toBeEnabled()
  await input.press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['Continue while the catalog loads'])
  await page.evaluate(() => (window as any).codexFixture.releaseCatalog())
})

test('Enter on the refresh button refreshes the catalog and preserves the command draft', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.catalog())
  const input = page.locator('[data-conversation-input]')
  await input.fill('/review')
  await page.getByRole('button', { name: 'Refresh commands', exact: true }).press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.commands.map((command: any) => command.type))).toContain('commands')
  await expect(input).toHaveText('/review')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.some((command: any) => command.type === 'invoke'))).toBe(false)
})

test('new conversation can hand off before timeout without locking the interface', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.holdNew())
  const input = page.locator('[data-conversation-input]')
  await input.fill('/new'); await input.press('Enter')
  await expect(page.getByText('Waiting for Codex to open a new conversation.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Switch to terminal', exact: true }).click()
  await expect(input).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'Switch to conversation view', exact: true })).toBeEnabled()
})

test('new timeout reveals native interaction and permits returning to the existing conversation', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.holdNew())
  const input = page.locator('[data-conversation-input]')
  await input.fill('/new'); await input.press('Enter')
  await expect(page.getByText('Waiting for Codex to open a new conversation.', { exact: false })).toBeVisible()
  await page.evaluate(() => (window as any).codexFixture.failNew())
  await expect(input).not.toBeVisible()
  const notice = page.locator('[data-conversation-notice]:visible')
  await notice.getByText('View details', { exact: true }).click()
  await expect(notice.getByText('Error: Codex new conversation could not be confirmed. Check the terminal before retrying.', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'artifacts/command-recovery/new-handoff.png' })
  await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
  await input.fill('Continue')
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
})

test('prefixes complete without execution and unsupported arguments are preserved', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.locator('[data-conversation-input]')
  await input.fill('/ne'); await input.press('Enter')
  await expect(input).toHaveText('/new ')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.some((c: any) => c.type === 'new'))).toBe(false)
  await input.fill('/new keep these arguments'); await input.press('Enter')
  await expect(page.getByRole('option', { name: /\/new/ })).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('option', { name: /\/new/ }).dispatchEvent('click')
  await expect(input).toHaveText('/new keep these arguments')
  await expect(page.getByRole('button', { name: 'Apply command', exact: true })).toBeDisabled()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.some((c: any) => c.type === 'new'))).toBe(false)
})

test('Claude terminal command submits the selected native command without a raw chat prompt', async ({ page }) => {
  await page.goto('/codex-conversation.html?engine=claude&initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.catalog())
  const input = page.locator('[data-conversation-input]')
  await input.fill('/review args')
  await expect(page.getByRole('option').filter({ hasText: '/review' })).toContainText('Terminal')
  await input.press('Enter')
  await expect(input).not.toBeVisible()
  const calls = await page.evaluate(() => (window as any).codexFixture.calls)
  expect(calls.sends).toEqual([])
  expect(calls.commands.filter((c: any) => c.type === 'invoke')).toEqual([expect.objectContaining({ entryId: 'native-review', arguments: 'args' })])
})

for (const engine of ['claude', 'opencode']) {
  test(`${engine}: reset commands show their execution mode before catalog discovery`, async ({ page }) => {
    await page.goto(`/codex-conversation.html?engine=${engine}&initialView=conversation`)
    await page.evaluate(() => (window as any).codexFixture.holdCatalog())
    const input = page.locator('[data-conversation-input]')
    for (const name of ['clear', 'new']) {
      await input.fill('/' + name)
      const option = page.getByRole('option').filter({ hasText: '/' + name })
      await expect(option).toContainText(engine === 'claude' ? 'Start a new conversation when idle' : 'Run in the native terminal')
    }
    await page.evaluate(() => (window as any).codexFixture.releaseCatalog())
  })
}

for (const engine of ['claude', 'codex', 'opencode', 'pi', 'dsh']) {
  test(`${engine}: a typed native command executes even outside the API catalog`, async ({ page }) => {
    await page.goto(`/codex-conversation.html?engine=${engine}&initialView=conversation`)
    const input = page.locator('[data-conversation-input]')
    await input.fill('/native-extra 中文 args')
    await expect(page.getByRole('option').filter({ hasText: '/native-extra' })).toContainText('Run in the native terminal')
    await input.press('Enter')
    await expect(input).not.toBeVisible()
    const calls = await page.evaluate(() => (window as any).codexFixture.calls)
    expect(calls.sends).toEqual([])
    expect(calls.commands.filter((c: any) => c.type === 'terminal-command')).toEqual([expect.objectContaining({ name: 'native-extra', arguments: '中文 args' })])
  })
}
