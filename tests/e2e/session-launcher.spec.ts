import { expect, test, type Page } from '@playwright/test'

const newSession = (page: Page) => page.locator('[data-new-session-entry]')
const inline = (page: Page) => page.locator('[data-session-launcher="inline"]:visible')
const compact = (page: Page) => page.getByRole('dialog', { name: 'New session' })
const toolTab = (page: Page) => page.locator('[data-pane-region="tools"] [data-tab-id^="markdown:"][aria-selected="true"]')
const project = (page: Page) => page.locator('[data-pane-region="project"]')
const activeSession = (page: Page) => page.locator('.workspace-sidebar [data-sidebar-terminal][aria-current="true"]')
const workspaceRow = (page: Page, name: string) => page.locator('.workspace-sidebar .ws').filter({ hasText: name })

async function openWorkbench(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/onboarding.html?existing&en&launcher')
  await inline(page).getByRole('combobox', { name: 'Choose terminal' }).click()
  await page.getByRole('listbox').getByRole('option', { name: /PowerShell/i }).first().click()
  await inline(page).getByRole('button', { name: 'Start session' }).click()
  await expect(activeSession(page)).toHaveCount(1)
  await page.locator('button[data-id="tool-menu"]').click()
  await page.getByRole('menuitem', { name: 'Open a Markdown document', exact: true }).click()
  await expect(toolTab(page)).toBeVisible()
}

test('inline workspace controls remain hoverable at their left edge', async ({ page }) => {
  await page.goto('/onboarding.html?existing&en&launcher')
  for (const name of ['Choose workspace', 'Switch branch']) {
    const control = inline(page).getByRole('combobox', { name })
    await expect(control).toBeVisible()
    const { x, y, height } = (await control.boundingBox())!
    await page.mouse.move(x + 2, y + height / 2)
    expect(await control.evaluate(element => element.matches(':hover')), name).toBe(true)
  }
})

test('empty workspace keeps its inline launcher and the selected global tool side by side', async ({ page }) => {
  await openWorkbench(page)
  const original = await activeSession(page).getAttribute('data-sidebar-terminal')
  await workspaceRow(page, 'Sandbox').click()
  await expect(toolTab(page)).toHaveCount(0)
  await page.locator('button[data-id="tool-menu"]').click()
  await page.getByRole('menuitem', { name: 'Open a Markdown document', exact: true }).click()
  await expect(toolTab(page)).toBeVisible()
  const form = inline(page)
  const button = form.getByRole('button', { name: 'Start session' })
  const tools = page.locator('[data-pane-region="tools"]')
  const width = (await tools.boundingBox())!.width
  const tab = await toolTab(page).elementHandle()
  const existingForm = await form.elementHandle()
  await newSession(page).click()
  await expect(button).toBeFocused()
  expect(await existingForm!.evaluate(el => el.isConnected)).toBe(true)
  expect(await form.boundingBox()).toEqual(await project(page).locator('[data-launcher-boundary]').boundingBox())
  await toolTab(page).click()
  await expect(form).toBeVisible()
  await form.getByRole('combobox', { name: 'Switch branch' }).click()
  await page.getByRole('listbox').getByRole('option', { name: 'feature', exact: true }).click()
  await button.click()
  await expect(activeSession(page)).toBeVisible()
  await expect(activeSession(page)).not.toHaveAttribute('data-sidebar-terminal', original!)
  await expect(workspaceRow(page, 'Sandbox')).toHaveAttribute('aria-current', 'true')
  await expect(activeSession(page)).toBeVisible()
  expect(await page.evaluate(() => (window as any).activeLauncherTerminal())).toMatchObject({
    workspaceId: 'sandbox', cwd: 'C:/sandbox-feature', pid: 102,
  })
  await expect(toolTab(page)).toBeVisible()
  expect(await tab!.evaluate(el => el.isConnected)).toBe(true)
  expect((await tools.boundingBox())!.width).toBe(width)
})

test('the compact launcher keeps the terminal mounted and commits its draft only after a successful start', async ({ page }) => {
  await openWorkbench(page)
  const original = await activeSession(page).getAttribute('data-sidebar-terminal')
  const terminal = page.locator(`[data-session-terminal="${original}"]`)
  const screen = await terminal.locator('.xterm-screen').elementHandle()
  const tools = page.locator('[data-pane-region="tools"]')
  const width = (await tools.boundingBox())!.width
  const dialog = compact(page)
  const chooseTarget = async () => {
    await dialog.getByRole('combobox', { name: 'Choose workspace' }).click()
    await page.getByRole('listbox').getByRole('option', { name: 'Sandbox', exact: true }).click()
    await dialog.getByRole('combobox', { name: 'Switch branch' }).click()
    const menu = (await page.getByRole('listbox').boundingBox())!
    const region = (await project(page).boundingBox())!
    expect(menu.x + menu.width).toBeLessThanOrEqual(region.x + region.width)
    await page.getByRole('listbox').getByRole('option', { name: 'feature', exact: true }).click()
  }
  await newSession(page).click()
  await expect(dialog.getByRole('button', { name: 'Start session' })).toBeFocused()
  await chooseTarget()
  await expect(activeSession(page)).toHaveAttribute('data-sidebar-terminal', original!)
  await dialog.getByRole('combobox', { name: 'Choose terminal' }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(terminal.locator('.xterm-helper-textarea')).toBeFocused()
  expect(await screen!.evaluate(el => el.isConnected)).toBe(true)
  await page.keyboard.press('Control+n')
  await expect(dialog.getByRole('combobox', { name: 'Choose workspace' })).toContainText('Intro project')
  await toolTab(page).click()
  await expect(dialog).toHaveCount(0)
  await expect(toolTab(page)).toBeFocused()
  await newSession(page).click()
  await chooseTarget()
  const start = dialog.getByRole('button', { name: 'Start session' })
  await page.evaluate(() => { (window as any).onboardingFixture.state.failTerminal = true })
  await start.click()
  await expect(dialog.getByRole('alert')).toContainText('Fixture terminal failure')
  await expect(activeSession(page)).toHaveAttribute('data-sidebar-terminal', original!)
  await page.evaluate(() => { (window as any).onboardingFixture.state.failTerminal = false })
  await start.click()
  await expect(dialog).toHaveCount(0)
  await expect(workspaceRow(page, 'Sandbox')).toHaveAttribute('aria-current', 'true')
  expect(await page.evaluate(() => (window as any).activeLauncherTerminal())).toMatchObject({
    workspaceId: 'sandbox', cwd: 'C:/sandbox-feature', pid: 103,
  })
  await expect(toolTab(page)).toHaveCount(0)
  await page.locator(`[data-sidebar-terminal="${original}"]`).click()
  await expect(toolTab(page)).toBeVisible()
  expect((await tools.boundingBox())!.width).toBe(width)
})

test('switching branch from a conversation preserves the unsent draft and reading position on Escape', async ({ page }) => {
  await page.goto('/onboarding.html?existing&en&launcher')
  await inline(page).getByRole('combobox', { name: 'Starting view' }).click()
  await page.getByRole('listbox').getByRole('option', { name: 'Conversation', exact: true }).click()
  await inline(page).getByRole('button', { name: 'Start session' }).click()
  const editor = page.locator('[data-conversation-input]:visible')
  const history = page.getByRole('region', { name: 'Conversation history' })
  await editor.fill('Keep this unsent draft')
  await expect(history.getByText('Conversation paragraph 39')).toBeAttached()
  await history.evaluate(el => { el.scrollTop = 180 })
  const top = await history.evaluate(el => el.scrollTop)
  expect(top).toBeGreaterThan(0)
  await page.getByRole('combobox', { name: 'Start a session on another branch' }).click()
  await page.getByRole('listbox').getByRole('option', { name: 'feature', exact: true }).click()
  await expect(compact(page).getByRole('combobox', { name: 'Switch branch' })).toHaveText('feature')
  await expect(compact(page).getByRole('radio', { name: 'Conversation' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('Keep this unsent draft')
  expect(await history.evaluate(el => el.scrollTop)).toBe(top)
  await expect(page.getByRole('combobox', { name: 'Start a session on another branch' })).toHaveText('main')
})

test('a pending start finishes in the background when focus moves back to the toolbox', async ({ page }) => {
  await openWorkbench(page)
  const original = await activeSession(page).getAttribute('data-sidebar-terminal')
  await newSession(page).click()
  await page.evaluate(() => {
    const create = window.electron.terminal.create
    window.electron.terminal.create = async options => {
      await new Promise<void>(resolve => window.addEventListener('finish-launch', () => resolve(), { once: true }))
      return create(options)
    }
  })
  await compact(page).getByRole('button', { name: 'Start session' }).click()
  await toolTab(page).click()
  await expect(compact(page)).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('finish-launch')))
  await expect.poll(() => page.evaluate(() => (window as any).onboardingFixture.state.creates)).toBe(2)
  await expect(activeSession(page)).toHaveAttribute('data-sidebar-terminal', original!)
  await expect(toolTab(page)).toBeFocused()
})
