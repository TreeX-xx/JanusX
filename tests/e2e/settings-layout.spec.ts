import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('opening settings paints navigation immediately and delays the loading hint inside the panel', async ({ page }) => {
  await page.goto('/onboarding.html?existing')
  let releasePanel!: () => void
  const held = new Promise<void>(resolve => { releasePanel = resolve })
  await page.route(/\/UsageStatsPanel\.tsx(?:\?|$)/, async route => { await held; await route.continue() })
  const settings = page.locator('[data-workbench-settings]')
  const main = settings.getByRole('main')
  const hint = main.getByRole('status')
  try {
    const firstFrame = await page.locator('[data-settings-trigger]').evaluate((button: HTMLButtonElement) => {
      button.click()
      return new Promise(resolve => requestAnimationFrame(() => {
        const wrapper = document.querySelector('.workbench-settings')
        resolve({
          tab: wrapper?.querySelector('nav [aria-current="page"]')?.getAttribute('data-tab'),
          title: wrapper?.querySelector('h2')?.textContent,
          loadingText: wrapper?.querySelector('[role="status"]')?.textContent ?? '',
        })
      }))
    })
    expect(firstFrame).toEqual({ tab: 'usage', title: '用量统计', loadingText: '' })
    await expect(hint).toHaveText('加载中…')
    const centered = await hint.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const text = range.getBoundingClientRect()
      const body = el.closest('main')!.getBoundingClientRect()
      return Math.abs(text.x + text.width / 2 - (body.x + body.width / 2)) < body.width * 0.1
        && Math.abs(text.y + text.height / 2 - (body.y + body.height / 2)) < body.height * 0.1
    })
    expect(centered).toBe(true)
  } finally { releasePanel() }
  await expect(main.getByTestId('usage-input')).toBeVisible()
  await expect(main.getByText('加载中…', { exact: true })).toHaveCount(0)
})

test('settings pages have one page title, including the plugin directory', async ({ page }) => {
  await page.goto('/settings.html')
  const dialog = page.locator('[data-workbench-settings]')
  const header = dialog.locator(':scope > section > header')
  const tabs = dialog.locator('nav [data-tab]')
  await expect(header.getByRole('heading', { name: '通用', exact: true })).toBeVisible()
  for (const tab of await tabs.all()) {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    if (await tab.getAttribute('data-tab') === 'plugins') {
      await expect(header).toHaveCount(0)
      await expect(dialog.locator('[data-plugin-settings] header h2')).toBeVisible()
    } else {
      await expect(header).toHaveText(await header.getByRole('heading', { level: 2 }).innerText())
    }
  }
})

test('daily preferences, appearance and data management have distinct destinations', async ({ page }) => {
  await page.goto('/settings.html')
  await expect(page.getByRole('heading', { name: '语言偏好', exact: true })).toBeVisible()
  await expect(page.getByText('WorkflowX', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '工作区数据', exact: true })).toHaveCount(0)
  await page.locator('[data-tab="appearance"]').click()
  await expect(page.getByRole('group', { name: '外观主题', exact: true }).getByRole('radio')).toHaveCount(3)
  await expect(page.getByRole('group', { name: '选择 Janus 造型' }).getByRole('radio')).toHaveCount(4)
  await expect(page.getByRole('heading', { name: '语言偏好', exact: true })).toHaveCount(0)
  await page.locator('[data-tab="storage"]').click()
  await expect(page.getByRole('heading', { name: '工作区数据', exact: true })).toBeVisible()
  await page.locator('[data-tab="general"]').click()
  await page.evaluate(() => window.dispatchEvent(new Event('janusx:open-storage-settings')))
  await expect(page.locator('[data-tab="storage"]')).toHaveAttribute('aria-current', 'page')
})

test('settings tabs align with the page title and fit their content at desktop and narrow widths', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings.html')
  const settings = page.locator('[data-workbench-settings]')
  const tabs = settings.locator('nav [data-tab]')
  const ids = await tabs.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-tab')!))
  const forms = new Set(['general', 'appearance', 'notifications', 'storage', 'browser-control', 'computer-control', 'agent', 'team', 'about'])
  expect(ids).toEqual(expect.arrayContaining([...forms]))

  for (const id of ids) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await settings.locator(`nav [data-tab="${id}"]`).click()
    const main = settings.locator('main[data-jx-settings-scroll]')
    const content = main.locator(':scope > :first-child:not([role="status"])')
    await expect(content, id).toBeVisible()
    const title = (await settings.locator('header h2').first().boundingBox())!
    const box = (await content.boundingBox())!
    expect(Math.abs(box.x - title.x), id).toBeLessThan(1)
    if (forms.has(id)) {
      expect(box.width, id).toBeCloseTo(736, 0)
      const pane = (await main.boundingBox())!
      expect(box.x - pane.x, id).toBeCloseTo((pane.width - box.width) / 2, 0)
    } else expect(box.width, id).toBeGreaterThan(736)

    await page.setViewportSize({ width: 640, height: 860 })
    await expect(settings.getByRole('combobox', { name: '设置分类' }), id).toBeVisible()
    expect(await main.evaluate(node => node.scrollWidth <= node.clientWidth), id).toBe(true)
  }
})

test('background image and preview fit together without native transparency', async ({ page }) => {
  await page.goto('/settings.html?tab=appearance&theme=white')
  const group = page.getByRole('group', { name: '终端与对话背景', exact: true })
  await expect(group.getByRole('slider')).toHaveCount(0)
  await expect(group.getByRole('spinbutton')).toHaveCount(0)
  await expect(group.getByRole('button', { name: '导入图片' })).toBeEnabled()
  const name = 'Workspace landscape with a long original filename for readability.png'
  await group.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer: await readFile('resources/icon.png') })
  await expect(group.getByText(name, { exact: true })).toBeVisible()
  const preview = group.locator('[data-transparency-preview="conversation"]')
  expect(await preview.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toContain('blob:')
  for (const width of [1280, 420]) {
    await page.setViewportSize({ width, height: 800 })
    const choose = (await group.getByRole('button', { name: '更换图片' }).boundingBox())!
    const box = (await preview.boundingBox())!
    if (width === 1280) expect(box.x).toBeGreaterThan(choose.x + choose.width)
    else expect(box.y).toBeGreaterThan(choose.y + choose.height)
    expect(await group.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})

test('transparency previews follow theme changes at the selected transparency', async ({ page }) => {
  await page.goto('/onboarding.html?existing&appearance-preview&theme=dark')
  const sidebar = page.locator('[data-transparency-preview="sidebar"]')
  const conversation = page.locator('[data-transparency-preview="conversation"]')
  const sidebarInput = page.getByRole('spinbutton', { name: '侧栏透明度' })
  const conversationInput = page.getByRole('spinbutton', { name: '背景透明度' })
  await sidebarInput.fill('80')
  await conversationInput.fill('100')
  const photos = new Set<string>()
  for (const theme of ['dark', 'planche', 'white']) {
    await page.locator(`input[value="${theme}"]`).locator('..').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const background = await conversation.evaluate(el => getComputedStyle(el).backgroundImage)
    const photo = background.match(/^url\("([^"]+)"\)/)?.[1] ?? ''
    expect(photo).not.toBe('')
    await page.evaluate(async src => {
      const image = new Image()
      image.src = src
      await image.decode()
    }, photo)
    await expect(sidebar).toHaveCSS('background-image', background)
    expect(await conversation.evaluate(el => getComputedStyle(el, '::before').opacity)).toBe('0')
    await expect(page.locator('#sidebar-transparency')).toHaveValue('80')
    await expect(conversationInput).toHaveValue('100')
    photos.add(photo)
  }
  expect(photos.size).toBe(3)
  await page.locator('#conversation-transparency').fill('0')
  await expect(conversationInput).toHaveValue('0')
  expect(await conversation.evaluate(el => getComputedStyle(el, '::before').opacity)).toBe('1')
  await page.emulateMedia({ forcedColors: 'active' })
  await expect(sidebar).toHaveCSS('background-image', 'none')
  await expect(conversation).toHaveCSS('background-image', 'none')
})

test('transparency accepts keyboard input and keeps each slider in sync', async ({ page }) => {
  await page.goto('/onboarding.html?existing&appearance-preview&theme=dark')
  const input = page.getByRole('spinbutton', { name: '侧栏透明度' })
  const slider = page.getByRole('slider', { name: '侧栏透明度' })
  const conversation = page.getByRole('spinbutton', { name: '背景透明度' })
  await input.fill('')
  await expect(slider).toHaveValue('75')
  await input.pressSequentially('34')
  await expect(slider).toHaveValue('34')
  await input.press('ArrowUp')
  await expect(slider).toHaveValue('35')
  await slider.fill('68')
  await expect(input).toHaveValue('68')
  await input.fill('')
  await input.press('Tab')
  await expect(input).toHaveValue('68')
  await input.fill('150')
  await expect(slider).toHaveValue('68')
  await input.press('Enter')
  await expect(input).toHaveValue('100')
  await expect(slider).toHaveValue('100')
  await input.fill('-1')
  await input.press('Tab')
  await expect(input).toHaveValue('0')
  await expect(slider).toHaveValue('0')
  await expect(conversation).toHaveValue('75')
})

test('notification disclosure keeps draft values through collapse, discard and save', async ({ page }) => {
  await page.goto('/settings.html?tab=notifications')
  const save = page.getByRole('button', { name: '保存', exact: true })
  const remote = page.getByRole('checkbox', { name: '启用远程提醒', exact: true })
  await expect(save).toBeDisabled()
  await expect(page.getByText('去重窗口', { exact: true })).toHaveCount(0)
  await remote.press('Space')
  await expect(page.getByRole('status')).toHaveText('有未保存的修改')
  await expect(page.getByText('去重窗口', { exact: true })).toBeHidden()
  await page.getByText('高级设置', { exact: true }).click()
  const dedupe = page.getByText('去重窗口', { exact: true }).locator('../..').getByRole('spinbutton')
  await dedupe.fill('600')
  await page.getByRole('checkbox', { name: '启用飞书提醒', exact: true }).press('Space')
  const url = page.getByRole('textbox', { name: 'Webhook URL', exact: true })
  await url.fill('https://example.com/test-hook')
  await remote.press('Space')
  await expect(url).toHaveCount(0)
  await remote.press('Space')
  await expect(url).toHaveValue('https://example.com/test-hook')
  await page.getByText('高级设置', { exact: true }).click()
  await expect(dedupe).toHaveValue('600')
  await save.click()
  await expect(page.getByRole('status')).toHaveText('已保存')
  await expect(save).toBeDisabled()
  await dedupe.fill('900')
  await page.getByRole('button', { name: '撤销修改' }).click()
  await expect(dedupe).toHaveValue('600')
  // The saved draft survives a panel remount.
  await page.locator('[data-tab="general"]').click()
  await page.locator('[data-tab="notifications"]').click()
  await expect(remote).toBeChecked()
  await expect(url).toHaveValue('https://example.com/test-hook')
})

test('failed notification save preserves edits and permits retry or discard', async ({ page }) => {
  await page.goto('/settings.html?tab=notifications&fail')
  const remote = page.getByRole('checkbox', { name: '启用远程提醒', exact: true })
  await remote.press('Space')
  const save = page.getByRole('button', { name: '保存', exact: true })
  await save.click()
  await expect(page.getByRole('status')).toHaveText('Fixture save failed')
  await expect(remote).toBeChecked()
  await expect(save).toBeEnabled()
  await page.getByRole('button', { name: '撤销修改' }).click()
  await expect(remote).not.toBeChecked()
  await expect(save).toBeDisabled()
})

test('agent settings enable saving only for changes and discard restores saved values', async ({ page }) => {
  await page.goto('/settings.html?tab=agent')
  const save = page.getByRole('button', { name: '保存', exact: true })
  const autoAllow = page.getByRole('checkbox', { name: '安全编译自动放行' })
  await expect(save).toBeDisabled()
  await autoAllow.uncheck()
  await expect(page.getByRole('status')).toHaveText('有未保存的修改')
  await page.getByRole('button', { name: '撤销修改' }).click()
  await expect(autoAllow).toBeChecked()
  await autoAllow.uncheck()
  await save.click()
  await expect(page.getByRole('status')).toHaveText('已保存')
  await expect(save).toBeDisabled()
})

for (const theme of ['planche', 'dark', 'white']) {
  test(`settings and portalled lists use the workbench scrollbar in ${theme}`, async ({ page }) => {
    await page.goto(`/settings.html?theme=${theme}`)
    const main = page.locator('main[data-jx-settings-scroll]')
    const nav = page.locator('aside nav')
    await main.locator('[data-jx-control="select"]').first().click()
    const menu = page.getByRole('listbox')
    await expect(menu).toBeVisible()
    await page.mouse.move(0, 0)
    for (const container of [main, nav, menu]) {
      await expect(container).toHaveCSS('overflow-y', 'auto')
      const style = await container.evaluate(node => {
        const probe = document.createElement('span')
        const opacity = node.matches(':focus-within, :hover') ? 62 : 42
        probe.style.color = `color-mix(in srgb, var(--interaction-accent) ${opacity}%, transparent)`
        node.append(probe)
        const thumb = getComputedStyle(node, '::-webkit-scrollbar-thumb')
        const result = {
          size: getComputedStyle(node, '::-webkit-scrollbar').width,
          inset: thumb.borderLeftWidth,
          color: thumb.backgroundColor,
          neutral: getComputedStyle(probe).color,
        }
        probe.remove()
        return result
      })
      expect(style).toMatchObject({ size: '12px', inset: '4px', color: style.neutral })
    }
    await nav.evaluate(node => node.style.setProperty('--jx-scrollbar-size', '16px'))
    expect(await nav.evaluate(node => getComputedStyle(node, '::-webkit-scrollbar').width)).toBe('16px')
    expect(await main.evaluate(node => getComputedStyle(node, '::-webkit-scrollbar').width)).toBe('12px')
    await nav.evaluate(node => node.parentElement!.setAttribute('data-jx-scrollbar', 'custom'))
    expect(await nav.evaluate(node => getComputedStyle(node, '::-webkit-scrollbar').width)).not.toBe('16px')
  })

  for (const width of [1440, 900, 640]) {
    test(`settings fit ${theme} at ${width}px with reachable navigation and footer`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/settings.html?theme=${theme}`)
      await expect(page.getByRole('heading', { name: '语言偏好', exact: true })).toBeVisible()
      const group = page.getByRole('region', { name: '语言偏好' }).locator('[data-jx-settings-group]')
      await expect(group).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(group).toHaveCSS('border-inline-start-width', '0px')
      await expect(group).toHaveCSS('border-top-width', '1px')
      await expect(group.locator('[data-jx-row]')).toHaveCSS('padding-inline-start', '0px')
      const dialog = page.locator('[data-workbench-settings]')
      const sidebar = dialog.locator('aside')
      const learning = sidebar.getByRole('button', { name: '帮助与学习', exact: true })
      await expect(learning).toBeInViewport()
      await page.evaluate(async () => {
        await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined)))
      })
      expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
      await page.screenshot({ path: test.info().outputPath(`general-${theme}-${width}.png`) })
      if (width > 1050) await page.locator('[data-tab="notifications"]').click()
      else {
        await page.getByRole('combobox', { name: '设置分类' }).click()
        await page.getByRole('option', { name: '通知提醒' }).click()
      }
      const save = page.getByRole('button', { name: '保存', exact: true })
      await expect(save).toBeInViewport()
      await expect(learning).toBeInViewport()
      const body = page.locator('main')
      expect(await body.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
      await page.screenshot({ path: test.info().outputPath(`notifications-${theme}-${width}.png`) })
      await page.setViewportSize({ width, height: 480 })
      await expect(learning).toBeInViewport()
      const before = (await learning.boundingBox())!
      if (width > 1050) {
        const bounds = (await sidebar.boundingBox())!
        expect(bounds.y + bounds.height - before.y - before.height).toBeLessThanOrEqual(20)
      }
      await sidebar.locator('nav').evaluate(node => { node.scrollTop = node.scrollHeight; node.scrollLeft = node.scrollWidth })
      const after = (await learning.boundingBox())!
      expect(after.y).toBeCloseTo(before.y, 0)
      await expect(learning).toBeInViewport()
      await page.screenshot({ path: test.info().outputPath(`learning-footer-${theme}-${width}-480.png`) })
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    })
  }
}

test('sidebar tools can be pinned, reordered, restored and opened from the compact rail', async ({ page }) => {
  await page.goto('/onboarding.html?existing&appearance-preview&theme=white')
  const shortcuts = page.locator('[data-sidebar-tool]')
  const settings = page.getByRole('region', { name: '侧栏常驻工具' })
  const add = settings.getByRole('button', { name: '添加工具' })
  await expect(add).toBeVisible()
  await expect(shortcuts).toHaveCount(0)
  for (const name of ['浏览器', 'Markdown']) {
    await add.click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await expect(shortcuts).toHaveText(['浏览器', 'Markdown'])
  await settings.getByRole('button', { name: '上移「Markdown」' }).press('Enter')
  await expect(shortcuts).toHaveText(['Markdown', '浏览器'])
  await page.reload()
  await expect(shortcuts).toHaveText(['Markdown', '浏览器'])
  await page.setViewportSize({ width: 420, height: 840 })
  await settings.scrollIntoViewIfNeeded()
  expect(await settings.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })
  await settings.screenshot({ path: test.info().outputPath('sidebar-tools-settings.png') })
  await settings.getByRole('button', { name: '取消常驻「浏览器」' }).click()
  await expect(shortcuts).toHaveText(['Markdown'])
  await page.locator('[data-id="tool-menu"]').click()
  await expect(page.getByRole('menuitem').filter({ hasText: '浏览器' })).toBeVisible()
  await expect(page.getByRole('menuitem').filter({ hasText: 'Markdown' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('button[aria-controls="workspace-sidebar-content"]').click()
  const markdown = page.locator('[data-sidebar-tool="markdown"]')
  await expect(page.locator('#workspace-sidebar-content')).toHaveAttribute('data-compact', 'true')
  await expect(markdown).toHaveAccessibleName('Markdown')
  await markdown.press('Enter')
  await expect(page.getByRole('region', { name: '笔记编辑器' })).toBeVisible()
  await markdown.click()
  await expect(page.getByRole('region', { name: '笔记编辑器' })).toHaveCount(1)
})
