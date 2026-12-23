// weave:workbench-splits
import { expect, test } from '@playwright/test'

test('Codex Live follows visible sessions and leaves the tools layout alone', async ({ page }) => {
  await page.goto('/global-tools.html?preview&theme=dark')
  const switchTo = (name: string) => page.getByRole('button', { name: 'Project ' + name, exact: true }).click()
  await switchTo('B')
  const layout = () => page.evaluate(() => {
    const { tools, ratio, collapsed } = (window as any).toolsFixture.state()
    return { tools, ratio, collapsed }
  })
  const anchors = () => page.evaluate(() => (window as any).previewAnchors ?? [])
  const before = await layout()
  for (const id of ['B-1', 'B-2']) {
    await page.evaluate(id => (window as any).toolsFixture.selectTerminal(id), id)
    await page.locator('[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: /Codex Live/ }).click()
  }
  await expect.poll(anchors).toHaveLength(2)
  for (const anchor of await anchors()) {
    const rect = await page.locator('[data-session-terminal="' + anchor.owner.slice(9) + '"]').boundingBox()
    expect(anchor).toMatchObject(rect!)
  }
  expect(await layout()).toEqual(before)
  await switchTo('A')
  await expect.poll(anchors).toEqual([])
  await switchTo('B')
  await expect.poll(anchors).toHaveLength(2)
  const old = await anchors()
  await page.setViewportSize({ width: 1550, height: 800 })
  await expect.poll(anchors).not.toEqual(old)
  await expect.poll(anchors).toHaveLength(2)
})
