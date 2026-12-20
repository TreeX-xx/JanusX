import { test, expect, type Locator } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

async function closeWithFocus(target: Locator) {
  await target.focus()
  await expect(target).toBeFocused()
  const released = await target.evaluate(el => {
    let releasedWhileAttached = false
    el.addEventListener('focusout', () => { releasedWhileAttached = el.isConnected }, { once: true })
    ;(window as any).workbenchLoad.close()
    return releasedWhileAttached
  })
  expect(released).toBe(true)
}

test('sidebar conversations share a bounded history and keep their own draft and reading position', async ({ page }) => {
  await page.goto('/onboarding.html?existing&en&launcher')
  const launcher = page.locator('[data-session-launcher="inline"]:visible')
  await launcher.getByRole('combobox', { name: 'Starting view' }).click()
  await page.getByRole('option', { name: 'Conversation', exact: true }).click()
  await page.evaluate(() => {
    const read = window.electron.terminal.conversation
    window.electron.terminal.conversation = async id => {
      const snapshot = await read(id)
      if (snapshot) snapshot.items = snapshot.items.slice(0, 18).map(item => ({
        ...item, text: item.text + '\n\n' + 'One **paragraph** with some text.\n\n'.repeat(8),
      }))
      return snapshot
    }
  })
  await launcher.getByRole('button', { name: 'Start session' }).click()
  const active = page.locator('[data-session-terminal]')
  const input = active.locator('[data-conversation-input]')
  await input.fill('Draft in the first session')
  await expect(active.locator('[data-history-key]')).toHaveCount(18)
  const first = await active.getAttribute('data-session-terminal')
  await page.locator('[data-new-session-entry]').click()
  await page.getByRole('dialog', { name: 'New session' }).getByRole('button', { name: 'Start session' }).click()
  await expect(active).not.toHaveAttribute('data-session-terminal', first!)
  const second = await active.getAttribute('data-session-terminal')
  await expect(page.locator('[data-virtual-history]')).toHaveCount(2)
  await expect.poll(() => page.locator('[data-history-key]').count()).toBeLessThan(18)
  const history = active.getByRole('region', { name: 'Conversation history' })
  await expect(history.locator('[data-live-tail]')).toContainText('Conversation paragraph 17')
  await history.evaluate(el => { el.scrollTop = 120 })
  await expect(history.locator('[data-history-key="0"]')).toBeInViewport()
  await page.locator(`[data-sidebar-terminal="${first}"]`).click()
  await expect(input).toHaveText('Draft in the first session')
  await expect.poll(() => history.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2)
  const dock = page.locator('[data-tools-toggle]')
  await dock.click()
  await expect(page.getByTestId('file-explorer-content')).toBeVisible()
  await dock.click()
  await page.locator(`[data-sidebar-terminal="${second}"]`).click()
  await expect(input).toHaveText('')
  await expect(history.locator('[data-history-key="0"]')).toBeInViewport()
  await expect.poll(() => history.evaluate(el => el.scrollTop)).toBe(120)
  await page.locator(`[data-sidebar-terminal="${first}"]`).click()
  await page.getByRole('button', { name: /End current session/ }).press('Space', { delay: 1100 })
  await expect(active).toHaveAttribute('data-session-terminal', second!)
  await expect(history.locator('[data-history-key]')).toHaveCount(18)
  await expect.poll(() => history.evaluate(el => el.scrollTop)).toBe(120)
})

test('multiple tools keep state without rendering on every draft and telemetry update', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/onboarding.html?existing&en&launcher&projectReview&workbenchLoad')
  await expect(page.locator('[data-session-launcher]').first()).toBeAttached()
  await page.evaluate(() => (window as any).workbenchLoad.seed(12, 8, 100))
  await expect(page.locator('[data-sidebar-terminal]')).toHaveCount(12)
  await expect(page.locator('[data-load-tool]')).toHaveCount(6)
  const tool = page.locator('[data-tab-id$=":instance:7"]')
  const field = page.locator('[data-load-tool="7"]')
  await tool.click()
  await field.fill('Unsaved in tool 7')
  await page.locator('[data-tab-id*="janusx.files/panel"]').click()
  const file = page.locator('[data-file-path="sample-99.html"]')
  await file.click()
  await expect(file).toHaveAttribute('data-selected', 'true')

  const renders = () => page.evaluate(() => (window as any).workbenchLoad.renders())
  const before = await renders()
  const input = page.locator('[data-session-terminal="load-0"] [data-conversation-input]')
  await input.fill('Keep this draft')
  await page.evaluate(() => (window as any).workbenchLoad.telemetry(0, 12500))
  await page.locator('[data-sidebar-terminal="load-1"]').click()
  await expect(page.locator('[data-session-terminal="load-1"] [data-live-tail]')).toBeVisible()
  await page.locator('[data-sidebar-terminal="load-0"]').click()
  await expect(input).toHaveText('Keep this draft')
  expect(await renders()).toBe(before)
  await tool.click()
  await expect(field).toHaveValue('Unsaved in tool 7')

  const toggle = page.getByRole('button', { name: 'Toggle usage panel', exact: true })
  const cards = page.locator('[data-runtime-card]')
  const current = page.locator('[data-runtime-card][data-current="true"]')
  await expect(cards).toHaveCount(0)
  await toggle.click()
  await expect(cards).toHaveCount(12)
  await expect(current).toContainText('12,500')
  await current.locator('summary').click()
  await expect(current.locator('details')).toHaveAttribute('open')
  await toggle.click()
  await expect(cards).toHaveCount(0)
  await page.evaluate(() => (window as any).workbenchLoad.telemetry(0, 13600))
  await toggle.click()
  await expect(current.locator('details')).toHaveAttribute('open')
  await expect(current).toContainText('13,600')
  await toggle.click()
  await closeWithFocus(input)
  await expect(page.locator('[data-load-tool], [data-sidebar-terminal], [data-runtime-card], .xterm-screen')).toHaveCount(0)
})

test('running indicators keep their period and respect reduced motion across session changes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/onboarding.html?existing&launcher&workbenchLoad')
  await expect(page.locator('[data-session-launcher]').first()).toBeAttached()
  await page.evaluate(() => {
    const load = (window as any).workbenchLoad
    load.seed(12, 0, 0)
    load.statusForAll('running')
  })
  const lights = page.locator('[data-sidebar-terminal] .term-status-orbit')
  const compact = page.locator('[data-runtime-card] .term-status-ring--compact .term-status-orbit')
  const moving = (group: Locator) => group.evaluateAll(nodes => nodes.filter(node =>
    node.getAnimations({ subtree: true }).some(animation => {
      const timing = animation.effect?.getTiming()
      return animation.playState === 'running' && timing?.duration === 2400 &&
        timing.iterations === Infinity && timing.easing === 'linear'
    })).length)
  await expect(lights).toHaveCount(12)
  await expect.poll(() => moving(lights)).toBe(12)
  await page.locator('[data-sidebar-terminal="load-3"]').click()
  await expect(page.locator('[data-session-terminal="load-3"]')).toBeVisible()
  await page.getByRole('button', { name: '切换用量面板', exact: true }).click()
  await expect(page.getByRole('region', { name: '用量', exact: true })).toBeVisible()
  await expect(compact).toHaveCount(12)
  await expect.poll(() => moving(compact)).toBe(12)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => moving(lights)).toBe(0)
  await expect.poll(() => moving(compact)).toBe(0)
  await expect(lights).toHaveCount(12)
  await expect(lights.first()).toHaveCSS('opacity', '0.5')
  await expect(compact.first()).toHaveCSS('opacity', '0.5')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(() => moving(lights)).toBe(12)
  await expect.poll(() => moving(compact)).toBe(12)
  await page.evaluate(() => (window as any).workbenchLoad.statusForAll('wait'))
  await expect(lights).toHaveCount(0)
  await expect(compact).toHaveCount(0)
})

test('searching sibling folders preserves the selected file and manual expansion', async ({ page }) => {
  await page.goto('/onboarding.html?existing&en&launcher&projectReview&workbenchLoad')
  await expect(page.locator('[data-session-launcher]').first()).toBeAttached()
  await page.evaluate(() => {
    const load = (window as any).workbenchLoad
    load.seed(1, 2, 0)
    load.directories(20)
  })
  const first = page.locator('[data-file-path="folder-1/needle.html"]')
  const other = page.locator('[data-file-path="folder-10/needle.html"]')
  await page.locator('[data-file-path="folder-1"]').click()
  await first.click()
  await expect(first).toHaveAttribute('data-selected', 'true')
  const filter = page.getByRole('textbox', { name: 'Search files or paths' })
  await filter.fill('needle')
  await expect(page.locator('[data-file-path$="/needle.html"]')).toHaveCount(20)
  await other.click()
  await expect(first).toHaveAttribute('data-selected', 'false')
  await expect(other).toHaveAttribute('data-selected', 'true')
  await filter.press('Escape')
  await expect(first).toBeVisible()
  await expect(other).toHaveCount(0)
  await page.locator('[data-file-path="folder-10"]').click()
  await expect(other).toHaveAttribute('data-selected', 'true')
  await closeWithFocus(filter)
})

// Opt-in measurements: no hardware-dependent threshold in the ordinary suite.
test('measure tools menu presentation and region resize render work', async ({ page }) => {
  test.skip(!process.env.JANUSX_PERF_LABEL, 'Run explicitly for baseline/candidate comparison')
  await page.goto('/global-tools.html')
  await expect(page.locator('[data-tools-toggle]')).toBeAttached()
  await page.waitForTimeout(500)
  const result = await page.evaluate(async () => {
    const fixture = (window as any).toolsFixture
    const longTasks: number[] = []
    const observer = new PerformanceObserver(list => longTasks.push(...list.getEntries().map(e => e.duration)))
    observer.observe({ type: 'longtask', buffered: false })
    const menuMs: number[] = []
    for (let i = 0; i < 30; i++) {
      const button = document.querySelector<HTMLButtonElement>('[data-id="tool-menu"]')!
      const start = performance.now()
      button.click()
      // Two rAFs allow a paint opportunity after React's commit; this is a
      // presentation proxy, not an OS-input-to-display latency measurement.
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      if (!document.querySelector('[role="menu"]')) throw Error('Menu did not open')
      menuMs.push(performance.now() - start)
      button.click()
      await new Promise(requestAnimationFrame)
    }
    fixture.resetRenderWork()
    for (let i = 0; i < 40; i++) {
      fixture.resizeTools(i % 2 ? .60 : .62)
      await new Promise(requestAnimationFrame)
    }
    await new Promise(resolve => setTimeout(resolve, 300))
    observer.disconnect()
    return { menuMs, longTasks, renderWork: fixture.renderWork() }
  })
  const sorted = [...result.menuMs].sort((a, b) => a - b)
  const summary = { ...result, menuP50Ms: sorted[14], menuP95Ms: sorted[28],
    reactActualMs: result.renderWork.reduce((sum: number, value: number) => sum + value, 0) }
  await mkdir('artifacts/performance-current', { recursive: true })
  await writeFile(`artifacts/performance-current/ui-${process.env.JANUSX_PERF_LABEL}.json`, JSON.stringify(summary, null, 2))
  console.log(JSON.stringify({ menuP50Ms: summary.menuP50Ms, menuP95Ms: summary.menuP95Ms,
    reactActualMs: summary.reactActualMs, commits: summary.renderWork.length, longTasks: summary.longTasks }))
})

test('a project conversation can drag in a file, review its status and open a preview card', async ({ page }) => {
  await page.route('**/lease/demo.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>
    <style>body{font:14px system-ui;background:#17181a;color:#ddd;padding:18px;margin:0}button,input{font:inherit;color:inherit;background:#292b2e;border:1px solid #444;border-radius:6px;padding:8px 12px;margin:6px 0}button{cursor:pointer}main{padding:12px 0;border-top:1px solid #333;margin-top:14px}p{font:13px monospace;color:#abb4bb}</style>
    <strong>JanusX</strong><p>工作区 / main</p><button onclick="count++;this.textContent='Git · '+count">Git</button>
    <main><label>提交说明<br><input></label></main><script>let count = 0</script>` }))
  await page.goto('/onboarding.html?existing&launcher&projectReview&theme=dark')
  await page.evaluate(() => {
    const read = window.electron.terminal.conversation
    window.electron.terminal.conversation = async id => {
      const snapshot = await read(id)
      if (snapshot) snapshot.items = [
        { id: 'ask', turnId: 'demo', type: 'userMessage', status: 'completed', text: '我想试试新版文件树和 Git，能在右侧直接预览吗？' },
        { id: 'edit', turnId: 'demo', type: 'fileChange', status: 'completed', text: '', files: [
          { path: 'C:/intro-project/README.md', diff: '@@ -1 +1 @@\n-before\n+updated' },
        ] },
        { id: 'answer', turnId: 'demo', type: 'agentMessage', status: 'completed', text: '直接在这里试用，也可以在右侧展开。\n\n\uE200visualize\uE202{"path":"C:/intro-project/demo.html","title":"文件树和 Git 交互预览","mode":"wide"}\uE201' },
      ]
      return snapshot
    }
    window.electron.file.openHtmlPreview = async request => {
      if (!request.conversation || request.documentPath !== 'C:/intro-project/demo.html') throw new Error('unexpected request')
      return { id: 'lease', url: location.origin + '/lease/demo.html' }
    }
    window.electron.file.closeHtmlPreview = async () => {}
    window.electron.window.openEditor = async payload => {
      Object.assign(window, { previewRequest: payload })
      if (payload.intent === 'read') (window as any).showBrowserPreview()
      return { success: true }
    }
  })
  const launcher = page.locator('[data-session-launcher="inline"]:visible')
  await launcher.getByRole('combobox', { name: '启动视图' }).click()
  await page.getByRole('option', { name: '对话', exact: true }).click()
  await launcher.getByRole('button', { name: '启动会话' }).click()
  const card = page.locator('[data-preview-card="html"]')
  await expect(card).toBeVisible()
  await expect(card).toContainText('文件树和 Git 交互预览')
  const toggle = page.locator('[data-tools-toggle]')
  await toggle.click()
  const folder = page.locator('[data-file-path="src"]')
  await expect(folder.locator('[data-git-dirty]')).toHaveText('1')
  await expect(folder.locator('[data-git-dirty]')).toHaveAttribute('data-has-additions', 'true')
  await expect(folder.locator('[data-has-deletions]')).toHaveCount(0)
  const filter = page.getByRole('textbox', { name: '搜索文件或路径' })
  await filter.fill('src/Preview')
  const nested = page.locator('[data-file-path="src/Preview.tsx"]')
  await expect(nested).toBeVisible()
  await filter.press('Escape')
  await expect(nested).toBeHidden()
  await folder.click()
  await expect(nested).toBeVisible()
  await page.getByRole('button', { name: '折叠所有目录' }).click()
  await expect(nested).toBeHidden()
  await folder.click()
  const row = page.locator('[data-file-path="README.md"]')
  await row.hover()
  await expect(row.getByRole('button', { name: /加入当前对话/ })).toHaveCount(0)
  const plainFile = page.locator('[data-file-path="src/App.tsx"]')
  await expect(row.locator('[data-git-additions]')).toHaveText('+1')
  await expect(row.locator('[data-git-deletions]')).toHaveText('−1')
  await expect(nested.locator('[data-git-additions]')).toHaveText('+12')
  for (const item of [folder, plainFile, nested, row]) await expect(item).toHaveCSS('height', '28px')
  await page.screenshot({ path: test.info().outputPath('project-files.png') })
  const input = page.locator('[data-conversation-input]')
  await row.click()
  await expect(row).toHaveAttribute('data-selected', 'true')
  await expect(input).not.toContainText('README.md')
  expect(await page.evaluate(() => (window as any).previewRequest)).toBeUndefined()
  await row.dragTo(input)
  await expect(input.locator('[data-reference-id]')).toHaveText('README.md')
  expect(await page.evaluate(() => (window as any).previewRequest)).toBeUndefined()
  await plainFile.dblclick()
  expect(await page.evaluate(() => (window as any).previewRequest)).toMatchObject({ filePath: 'C:/intro-project/src/App.tsx' })
  await nested.press('Enter')
  expect(await page.evaluate(() => (window as any).previewRequest)).toMatchObject({ filePath: 'C:/intro-project/src/Preview.tsx' })
  await row.locator('[data-git-status]').click()
  const reader = page.getByTestId('git-diff-detail')
  await expect(reader).toContainText('+updated')
  const turnTab = page.getByRole('tab', { name: /本轮/ })
  await expect(turnTab).toContainText('1')
  await turnTab.click()
  await expect(reader).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('project-review.png') })
  await toggle.click()
  await toggle.click()
  await expect(reader).toBeVisible()
  await expect(page.locator('[data-conversation-input]')).toContainText('README.md')
  await toggle.click()
  const inline = card.frameLocator('iframe').frameLocator('iframe')
  await inline.getByRole('button', { name: 'Git' }).click()
  await inline.getByRole('textbox').fill('调整会话工具栏')
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('inline-html.png') })
  await card.getByRole('button', { name: '在右侧展开' }).click()
  const detail = page.locator('[data-pane-region="tools"] [data-html-detail]')
  const full = detail.frameLocator('iframe').frameLocator('iframe')
  await expect(full.getByRole('textbox')).toHaveValue('调整会话工具栏')
  await full.getByRole('button', { name: 'Git · 1' }).click()
  await page.screenshot({ path: test.info().outputPath('expanded-html.png') })
  await toggle.click()
  await expect(inline.getByRole('button', { name: 'Git · 2' })).toBeVisible()
  await toggle.click()
  await detail.getByRole('button', { name: '回到对话中操作' }).click()
  await expect(inline.getByRole('button', { name: 'Git · 2' })).toBeVisible()
  await expect(inline.getByRole('textbox')).toHaveValue('调整会话工具栏')
  await card.getByRole('button', { name: '在右侧展开' }).click()
  await expect(full.getByRole('textbox')).toHaveValue('调整会话工具栏')
  await detail.getByRole('button', { name: '回到对话中操作' }).click()
  await expect(inline.getByRole('textbox')).toHaveValue('调整会话工具栏')
  const openOriginal = async () => {
    await card.getByRole('button', { name: '更多 HTML 操作' }).click()
    await page.getByRole('button', { name: '在内置浏览器打开' }).click()
  }
  await openOriginal()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('[data-pane-region="tools"] [data-browser-surface="preview"]')).toBeVisible()
  expect(await page.evaluate(() => (window as any).previewRequest)).toMatchObject({ filePath: 'C:/intro-project/demo.html', intent: 'read' })
  await openOriginal()
  await expect(page.locator('[data-tab-id="browser:preview"]')).toHaveCount(1)
  await expect(page.locator('[data-conversation-input]')).toContainText('README.md')
})
