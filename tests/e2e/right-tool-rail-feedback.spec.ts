import { expect, test } from '@playwright/test'

const filesId = 'extension:fixture.rail/files'
const gitId = 'extension:fixture.rail/git'
const filesPanel = `[id="right-tool-panel-${filesId}"]`
const gitPanel = `[id="right-tool-panel-${gitId}"]`

for (const theme of ['planche', 'dark']) {
  test(`rail feedback precedes activation and rapid switches coalesce in ${theme}`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-19T00:00:00Z') })
    await page.goto(`/tool-palette.html?rail&theme=${theme}`)
    await expect(page.locator(filesPanel).getByText('README.md', { exact: true })).toBeVisible()
    await page.clock.pauseAt(new Date('2026-10-19T00:01:00Z'))
    const rail = page.getByRole('toolbar')
    const git = rail.getByRole('button', { name: /Git/ })
    const repository = rail.locator('[data-rail-tool=repository]')
    await git.dispatchEvent('click')
    await page.clock.runFor(32)
    // A pending click must not activate a heavy intermediate panel.
    expect(await page.evaluate(() => (window as any).builtinExtensionFixture.state().active)).toBe(filesId)
    await expect(git).toHaveAttribute('data-pending', 'true')
    const marker = page.getByTestId('right-tool-rail-indicator')
    const startX = (await rail.locator(`[data-rail-tool="${filesId}"]`).boundingBox())!.x
    await expect.poll(async () => (await marker.boundingBox())!.x).toBeGreaterThan(startX)
    for (const button of [repository, git, repository]) {
      await button.dispatchEvent('click')
      await page.clock.runFor(32)
    }
    await page.clock.runFor(160)
    await expect(repository).toHaveAttribute('aria-pressed', 'true')
    await expect(rail).toHaveAttribute('aria-busy', 'false')
    expect(await page.evaluate(() => (window as any).builtinExtensionFixture.state().toolActivations)).toEqual(['repository'])
    await expect.poll(async () => Math.abs((await marker.boundingBox())!.x - (await repository.boundingBox())!.x)).toBeLessThan(0.5)
    await page.screenshot({ path: test.info().outputPath(`rail-feedback-${theme}.png`) })
  })
}

test('rail reversals cancel work while a fresh active-tool click still collapses and expands', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-19T00:00:00Z') })
  await page.goto('/tool-palette.html?rail')
  await expect(page.locator(filesPanel).getByText('README.md', { exact: true })).toBeVisible()
  await page.clock.pauseAt(new Date('2026-10-19T00:01:00Z'))
  const rail = page.getByRole('toolbar')
  const files = rail.getByRole('button', { name: /Files/ })
  const git = rail.getByRole('button', { name: /Git/ })
  const repository = rail.locator('[data-rail-tool=repository]')
  await git.dispatchEvent('click')
  await page.clock.runFor(32)
  await files.dispatchEvent('click')
  await page.clock.runFor(200)
  await expect(page.locator(filesPanel)).toBeVisible()
  await expect(rail).toHaveAttribute('aria-busy', 'false')
  await files.dispatchEvent('click')
  await page.clock.runFor(400)
  await expect(page.locator('[id^="right-tool-panel-"]:visible')).toHaveCount(0)
  await page.locator('.workbench-dock-trigger').dispatchEvent('click')
  await page.clock.runFor(400)
  await expect(page.locator(filesPanel)).toBeVisible()
  // Closing a pending target must not reopen it after the deadline.
  await git.dispatchEvent('click')
  await page.clock.runFor(32)
  await page.evaluate(() => (window as any).builtinExtensionFixture.close('extension:fixture.rail/git'))
  await page.clock.runFor(200)
  await expect(page.locator(gitPanel)).toHaveCount(0)
  // Disabling a contribution while it is pending cancels activation too.
  await repository.dispatchEvent('click')
  await page.clock.runFor(32)
  await page.evaluate(() => (window as any).builtinExtensionFixture.disable('repository'))
  await page.clock.runFor(200)
  await expect(repository).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).builtinExtensionFixture.state().toolActivations)).toEqual([])
  // A still-registered closed tool can be reopened through the rail.
  await git.dispatchEvent('click')
  await page.clock.runFor(160)
  await expect(page.locator(gitPanel)).toBeVisible()
})

test('rail pending work cancels on collapse and external activation; repeated targets keep their deadline', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-19T00:00:00Z') })
  await page.goto('/tool-palette.html?rail')
  await expect(page.locator(filesPanel).getByText('README.md', { exact: true })).toBeVisible()
  await page.clock.pauseAt(new Date('2026-10-19T00:01:00Z'))
  const rail = page.getByRole('toolbar')
  const git = rail.getByRole('button', { name: /Git/ })
  await git.dispatchEvent('click')
  await page.clock.runFor(32)
  await rail.locator(`[data-rail-tool="${filesId}"]`).dispatchEvent('click')
  await page.clock.runFor(400)
  expect(await page.evaluate(() => (window as any).builtinExtensionFixture.state().active)).toBe(filesId)
  await page.evaluate(() => (window as any).builtinExtensionFixture.collapse())
  await page.clock.runFor(400)
  await page.locator('.workbench-dock-trigger').dispatchEvent('click')
  await git.dispatchEvent('click')
  await page.clock.runFor(32)
  await page.evaluate(() => (window as any).builtinExtensionFixture.open('repository'))
  await page.clock.runFor(200)
  await expect(page.locator('#right-tool-panel-repository')).toBeVisible()
  await git.dispatchEvent('click')
  await page.clock.runFor(64)
  await git.dispatchEvent('click')
  await page.clock.runFor(48)
  await expect(git).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => (window as any).builtinExtensionFixture.state().toolActivations)).toEqual(['repository', gitId])
})

test('rail supports native keyboard activation and reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/tool-palette.html?rail')
  const git = page.getByRole('toolbar').getByRole('button', { name: /Git/ })
  await git.focus()
  await page.keyboard.press('Enter')
  await expect(git).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('right-tool-rail-indicator')).toHaveCSS('transition-duration', '0s')
  await page.keyboard.press('Space')
  await expect(page.locator('[id^="right-tool-panel-"]:visible')).toHaveCount(0)
})
