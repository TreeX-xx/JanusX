import { expect, test } from '@playwright/test'

test('Claude shows consumed tokens until a custom route reports its window', async ({ page }) => {
  await page.goto('/pane-tabs.html?usage')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({
    preset: 'claude', detectedModel: 'zicus-llm/deepseek-flash', contextTokens: 185_430, contextWindowTokens: undefined,
  }))
  const indicator = page.locator('[data-context-indicator]')
  await expect(indicator).toHaveAccessibleName('Context · 185,430')
  await expect(indicator.locator('[data-context-percent]')).toHaveText('185k')
  await expect(indicator.locator('circle[pathLength]')).toHaveCount(0)
  await indicator.hover()
  await expect(page.getByRole('tooltip')).toContainText('185,430 / –')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ contextWindowTokens: 256_000 }))
  await expect(indicator.locator('[data-context-percent]')).toHaveText('72.4%')
})

test('focusing a split pane crossfades the model and smoothly retargets the context ring', async ({ page }) => {
  await page.goto('/pane-tabs.html?navigation&usage&theme=dark')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({
    detectedModel: 'second-longer-model', contextTokens: 170_000, contextWindowTokens: 200_000,
  }, 'c'))
  const toolbar = page.locator('[data-runtime-drawer] > div').first()
  const context = toolbar.locator('[data-context-indicator]')
  const percent = context.locator('[data-context-percent]')
  const modelIdentity = toolbar.getByTitle('second-longer-model').locator('..')
  const left = page.locator('[data-pane-id="left"] .xterm-screen').first()
  const right = page.locator('[data-pane-id="right"] .xterm-screen').first()
  await expect(context.getByText('Context', { exact: true })).toBeVisible()
  await expect(percent).toHaveText('2.0%')
  const before = await context.boundingBox()
  const recording = await toolbar.evaluateHandle(el => {
    const model = el.querySelector('[title="second-longer-model"]')!.parentElement!
    const indicator = el.querySelector('[data-context-indicator]')!
    const arc = indicator.querySelector('circle[pathLength]')!
    const value = indicator.querySelector('[data-context-percent]')!
    const samples = [] as Array<{ modelOpacity: number; percent: number; arc: number; color: string }>
    return { done: new Promise<typeof samples>(resolve => {
      document.addEventListener('pointerdown', () => {
        const start = performance.now()
        const sample = () => {
          samples.push({ modelOpacity: Number(getComputedStyle(model).opacity),
            percent: parseFloat(value.textContent!), arc: parseFloat(arc.getAttribute('stroke-dasharray')!),
            color: getComputedStyle(arc).stroke })
          if (performance.now() - start < 350) requestAnimationFrame(sample)
          else resolve(samples)
        }
        sample()
      }, { capture: true, once: true })
    }) }
  })
  await right.click()
  const frames = await recording.evaluate(({ done }) => done)
  expect(frames.some(f => f.modelOpacity > 0 && f.modelOpacity < 1)).toBe(true)
  expect(frames.some(f => f.arc > 2 && f.arc < 85 && Math.abs(f.arc - f.percent) <= 0.051)).toBe(true)
  expect(new Set(frames.map(f => f.color)).size).toBeGreaterThan(2)
  await expect(context).toHaveAccessibleName('Context · 85.0%')
  await expect(percent).toHaveText('85.0%')
  await expect(context.locator('svg')).toHaveCSS('color', 'rgb(247, 139, 132)')
  expect((await context.boundingBox())!.x).toBeCloseTo(before!.x)
  await expect(modelIdentity).toHaveCSS('opacity', '1')

  await page.clock.install()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)))
  await left.click()
  await page.clock.runFor(64)
  const inFlight = parseFloat((await percent.textContent())!)
  expect(inFlight).toBeGreaterThan(2)
  expect(inFlight).toBeLessThan(85)
  await right.click()
  expect(parseFloat((await percent.textContent())!)).toBe(inFlight)
  await page.clock.runFor(250)
  await expect(percent).toHaveText('85.0%')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await left.click()
  await expect(percent).toHaveText('2.0%')
  await expect(modelIdentity).toHaveCSS('opacity', '0')
  expect(await toolbar.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
})

test('footer context ring follows live usage and the active theme', async ({ page }) => {
  await page.goto('/pane-tabs.html?usage&theme=dark')
  const indicator = page.locator('[data-context-indicator]')
  const arc = indicator.locator('circle[pathLength]')
  const track = indicator.locator('circle').first()
  const percent = indicator.locator('[data-context-percent]')
  await expect(percent).toHaveText('2.0%')
  const samples = [
    [100_000, 'rgb(161, 161, 161)'],
    [140_000, 'rgb(161, 161, 161)'],
    [148_000, 'rgb(214, 164, 150)'],
    [150_000, 'rgb(242, 155, 143)'],
    [180_000, 'rgb(250, 132, 127)'],
    [190_000, 'rgb(252, 124, 121)'],
    [200_000, 'rgb(255, 116, 116)'],
  ] as const
  for (const [tokens, color] of samples) {
    await page.evaluate(tokens => (window as any).paneFixture.updateUsage({ contextTokens: tokens }), tokens)
    await expect(arc).toHaveCSS('stroke', color)
  }
  await page.evaluate(() => (window as any).paneFixture.changeTheme('planche'))
  await expect(arc).toHaveCSS('stroke', 'rgb(163, 40, 28)')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ contextTokens: 150_000 }))
  await expect(arc).toHaveCSS('stroke', 'rgb(163, 90, 72)')
  await page.evaluate(() => (window as any).paneFixture.changeTheme('white'))
  await expect(arc).toHaveCSS('stroke', 'rgb(172, 97, 86)')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ contextTokens: 200_000 }))
  await expect(arc).toHaveCSS('stroke', 'rgb(190, 52, 62)')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ contextTokens: 0 }))
  await expect(percent).toHaveText('0.0%')
  await expect(arc).toHaveCount(0)
  const zeroStroke = await track.evaluate(el => getComputedStyle(el).stroke)
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ contextTokens: undefined }))
  await expect(percent).toHaveText('–')
  await expect(arc).toHaveCount(0)
  await expect(track).not.toHaveCSS('stroke', zeroStroke)
})

test('collapsed context badge shows exact values and distinguishes zero from unknown', async ({ page }) => {
  await page.goto('/pane-tabs.html?usage')
  await page.locator('[data-context-indicator]').hover()
  const tooltip = page.getByRole('tooltip')
  // 悬浮提示与展开卡片同一份数据：上下文明细 + 五项统计
  await expect(tooltip.getByText('Context', { exact: true }).locator('..')).toContainText('4,000 / 200,000')
  await expect(tooltip.getByText('Remaining', { exact: true }).locator('..')).toContainText('196,000')
  // 会话累计口径：8,000 / (8,000 + 10,000 + 500)
  await expect(tooltip.getByText('Cache hit rate', { exact: true }).locator('..')).toContainText('43.2%')
  await expect(tooltip.getByText('Total tokens', { exact: true }).locator('..')).toContainText('20,500')
  await expect(tooltip.getByText('Input/output', { exact: true }).locator('..')).toContainText('10,000 / 2,000')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ contextTokens: 0, compactionCount: 0, compactionCountConfidence: 'exact' }))
  await expect(tooltip.getByText('Context', { exact: true }).locator('..')).toContainText('0 / 200,000')
  await expect(tooltip.getByText('Context compactions', { exact: true }).locator('..')).toContainText('0')
  await page.mouse.move(0, 0)
  await expect(tooltip).toHaveCount(0)
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ contextTokens: undefined }))
  await page.locator('[data-context-indicator]').hover()
  await expect(tooltip.getByText('Context', { exact: true }).locator('..')).toContainText('– / 200,000')
  await expect(tooltip.getByText('Remaining', { exact: true }).locator('..')).toContainText('–')
})

test('one opening exposes usage, live runtime and unknown values without a detail overlay', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-14T02:00:00Z') })
  await page.clock.pauseAt(new Date('2026-10-14T02:00:01Z'))
  await page.goto('/pane-tabs.html?usage')
  await page.getByRole('button', { name: 'Toggle usage panel' }).click()
  const panel = page.getByRole('region', { name: 'Usage', exact: true })
  const card = panel.getByRole('button', { name: /Codex/ })
  await expect(panel).toBeVisible()
  for (const text of ['Context', 'Cache hit rate', 'Cache read', 'Cache write', 'Total tokens', 'Input/output', 'Runtime']) {
    await expect(card).toContainText(text)
  }
  await expect(card).toContainText('43.2%')
  await expect(card).toContainText('8,000')
  await expect(card).toContainText('20,500')
  await expect(card).toContainText('10,000 / 2,000')
  await expect(card).toContainText('0:01:05')
  await page.clock.fastForward(10_000)
  await expect(card).toContainText('0:01:15')
  await card.getByText('Cache read', { exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(panel).not.toContainText('Telemetry status')
  await card.getByText('Context', { exact: true }).hover()
  await page.clock.fastForward(400)
  const tooltip = page.getByRole('tooltip')
  // 悬浮提示内容与展开卡片一致：上下文明细 + 五项统计
  await expect(tooltip.getByText('Context', { exact: true }).locator('..')).toContainText('4,000 / 200,000')
  await expect(tooltip.getByText('Remaining', { exact: true }).locator('..')).toContainText('196,000')
  await expect(tooltip.getByText('Runtime window', { exact: true }).locator('..')).toContainText('200,000')
  await expect(tooltip.getByText('Cache hit rate', { exact: true }).locator('..')).toContainText('43.2%')
  await expect(tooltip.getByText('Cache read', { exact: true }).locator('..')).toContainText('8,000')
  await expect(tooltip.getByText('Input/output', { exact: true }).locator('..')).toContainText('10,000 / 2,000')
  await page.mouse.move(0, 0)
  await expect(tooltip).toHaveCount(0)

  // 明确的零命中仍显示 0.0%，缓存读取缺失才退回「–」。
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ cacheReadTokens: 0 }))
  await expect(card).toContainText('0.0%')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ cacheReadTokens: undefined }))
  await expect(card.getByText('Cache hit rate').locator('..')).toContainText('–')
  await expect(card.getByText('Cache read', { exact: true }).locator('..')).toContainText('–')
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ exitCode: 1 }))
  await page.clock.fastForward(20_000)
  await expect(card).toContainText('0:01:15')
  await panel.getByRole('button', { name: /Shell/ }).first().click()
  // Selecting a terminal moves focus into its pane and dismisses the overlay.
  await expect(page.getByRole('button', { name: 'Toggle usage panel' })).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Toggle usage panel' }).click()
  await expect(panel.getByRole('button', { name: /Shell/ }).first()).toHaveAttribute('aria-current', 'true')
})

test('Chinese usage labels remain readable at narrow widths', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 720 })
  await page.goto('/pane-tabs.html?usage')
  await expect(page.getByRole('button', { name: 'Toggle usage panel' })).toBeVisible()
  await page.evaluate(() => (window as any).paneFixture.changeLanguage('zh-CN'))
  await page.getByRole('button', { name: '切换用量面板' }).click()
  const panel = page.getByRole('region', { name: '用量', exact: true })
  const card = panel.getByRole('button', { name: /Codex/ })
  await expect(panel).toBeVisible()
  for (const text of ['缓存命中率', '运行时间', '缓存读取', '缓存写入', 'Token 总数', '输入/输出']) {
    await expect(card).toContainText(text)
  }
  await expect(panel).not.toContainText('遥测状态')
  await expect(panel).not.toContainText('更新时间')
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  const inputOutput = await card.getByText('输入/输出', { exact: true }).boundingBox()
  const panelBox = await panel.boundingBox()
  expect(inputOutput && panelBox && inputOutput.y + inputOutput.height <= panelBox.y + panelBox.height).toBeTruthy()
  await card.getByText('上下文', { exact: true }).hover()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip.getByText('剩余上下文', { exact: true }).locator('..')).toContainText('196,000')
  await expect(tooltip.getByText('上下文压缩次数', { exact: true }).locator('..')).toContainText('–')
  await expect(tooltip.getByText('Token 总数', { exact: true }).locator('..')).toContainText('20,500')
  const tipBox = await tooltip.boundingBox()
  expect(tipBox && tipBox.x >= 0 && tipBox.x + tipBox.width <= 480).toBeTruthy()
  await page.screenshot({ path: 'artifacts/terminal-usage-narrow.png' })
})

test('subscription quota shows both windows, keeps the tightest on narrow screens and hides on sign-out', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-25T12:00:00Z'))
  await page.goto('/pane-tabs.html?single&usage&quota&nonofficial')
  const indicator = page.locator('[data-codex-quota]')
  await expect.poll(() => page.evaluate(() => (window as any).quotaFixture?.reads.length)).toBeGreaterThan(0)
  await expect(indicator).toHaveCount(0)
  await page.evaluate(() => (window as any).quotaFixture.signIn(true))
  const button = indicator.getByRole('button', { name: /Quota left/ })
  await expect(button).toHaveAccessibleName('Quota left 5h window 72% · resets in 3h 45m 7d window 38% · resets in 2d 5h')
  await page.setViewportSize({ width: 390, height: 720 })
  await expect(button).toHaveAccessibleName('Quota left 7d window 38% · resets in 2d 5h')
  await button.hover()
  const panel = indicator.getByRole('region')
  await expect(panel).toContainText('72% left')
  await expect(panel).toContainText('38% left')
  const bounds = (await panel.boundingBox())!
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390)
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { steps: 12 })
  await panel.getByRole('button', { name: 'Refresh quota' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).quotaFixture.reads.at(-1))).toBe('manual')
  await expect(page.getByRole('button', { name: 'Toggle usage panel' })).toHaveAttribute('aria-expanded', 'false')
  await page.evaluate(() => (window as any).quotaFixture.signIn(false))
  await expect(indicator).toHaveCount(0)
})

test('terminal and conversation share remaining meters with threshold colors and compact to the tightest window', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 760, height: 660 })
  await page.goto('/pane-tabs.html?single&usage&quota&theme=planche')
  const drawer = page.locator('[data-runtime-drawer]')
  const button = drawer.getByRole('button', { name: /Quota left|额度剩余/ })
  const meters = button.locator('[data-level]:visible')
  await expect(meters).toHaveCount(2)
  const track = meters.first().locator('[aria-hidden=true] > span')
  const ratio = () => track.evaluate(fill => fill.getBoundingClientRect().width / fill.parentElement!.getBoundingClientRect().width)
  expect(await ratio()).toBeCloseTo(0.72)
  await expect(button.getByText(/resets in/).first()).toHaveCSS('clip', 'rect(0px, 0px, 0px, 0px)')
  const before = await button.boundingBox()
  await drawer.screenshot({ path: testInfo.outputPath('terminal.png') })
  await page.evaluate(() => (window as any).paneFixture.updateUsage({ conversationEnabled: true, conversationInitialView: 'conversation' }))
  await expect(page.locator('[data-session-canvas="conversation"]')).toBeVisible()
  expect(await button.boundingBox()).toEqual(before)
  await page.evaluate(() => (window as any).paneFixture.changeLanguage('zh-CN'))
  for (const [used, level] of [[80, 'normal'], [81, 'warning'], [95, 'warning'], [96, 'danger'], [100, 'danger']] as const) {
    await page.evaluate(n => (window as any).quotaFixture.publish('a', n), used)
    await expect(meters.first()).toHaveAttribute('data-level', level)
    await expect(meters.first().locator('strong')).toHaveText(`${100 - used}%`)
    expect(await ratio()).toBeCloseTo((100 - used) / 100)
  }
  await page.evaluate(() => (window as any).quotaFixture.publish('a', 92))
  await drawer.screenshot({ path: testInfo.outputPath('conversation-low.png') })
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(meters).toHaveCount(1)
  await expect(button.getByText('5h')).toBeVisible()
  await expect(button.getByText('7d')).toBeHidden()
  await expect(button.getByText('8%', { exact: true })).toBeVisible()
  await expect(drawer.getByRole('button', { name: '切换用量面板' }).getByText('Tabs')).toBeVisible()
  await button.click()
  const panel = drawer.getByRole('region')
  await expect(panel.locator('[data-level]')).toHaveCount(2)
  await expect(panel.getByText('7 天周期')).toBeVisible()
  await drawer.locator('[data-context-indicator]').hover()
  await expect(panel).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('compact-details.png') })
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  expect(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('switching Codex tabs keeps shared pushes without rereading or borrowing an unverified quota', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-25T12:00:00Z'))
  await page.goto('/pane-tabs.html?single&usage&quota&navigation')
  const button = page.getByRole('button', { name: /Quota left/ })
  const select = (id: string) => page.locator(`[data-tab-id="terminal:${id}"]`).click()
  const reads = () => page.evaluate(() => (window as any).quotaFixture.reads)
  await expect(button).toHaveAccessibleName(/72%/)
  await select('b')
  await expect(button).toHaveAccessibleName(/72%/)
  await page.evaluate(() => {
    const quota = (window as any).quotaFixture
    for (const id of ['a', 'b']) quota.publish(id, 41)
  })
  await expect(button).toHaveAccessibleName(/59%/)
  await select('a')
  await expect(button).toHaveAccessibleName(/59%/)
  await button.hover()
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await select('b')
  await expect(button).toHaveAccessibleName(/59%/)
  expect(await reads()).toEqual(['visible', 'visible'])
  await select('c')
  await expect(button).toHaveCount(0)
  await page.evaluate(() => (window as any).quotaFixture.signIn(false))
  await select('a')
  await expect(button).toHaveCount(0)
  expect(await reads()).toEqual(['visible', 'visible', 'visible', 'visible'])
})

test('footer detail panels share a surface and switch on hover or keyboard focus', async ({ page }) => {
  await page.goto('/pane-tabs.html?single&usage&quota')
  const button = page.getByRole('button', { name: /Quota left/ })
  const context = page.locator('[data-context-indicator]')
  const tip = page.getByRole('tooltip')
  await context.hover()
  await expect(tip).toContainText('196,000')
  const surface = (element: Element) => {
    const { width, padding, border, borderRadius, backgroundColor, boxShadow, fontSize } = getComputedStyle(element)
    return { width, padding, border, borderRadius, backgroundColor, boxShadow, fontSize }
  }
  const contextStyle = await tip.evaluate(surface)
  await button.hover()
  const panel = page.locator('[data-codex-quota]').getByRole('region')
  await expect(tip).toHaveCount(0)
  expect(await panel.evaluate(surface)).toEqual(contextStyle)
  const triggerBox = (await button.boundingBox())!
  const panelBox = (await panel.boundingBox())!
  const drawerBox = (await page.locator('[data-runtime-drawer]').boundingBox())!
  expect(panelBox.x + panelBox.width).toBeCloseTo(drawerBox.x + drawerBox.width - 8, 0)
  expect(panelBox.y + panelBox.height).toBeCloseTo(triggerBox.y, 0)
  await panel.hover()
  await expect(panel).toBeVisible()
  await page.mouse.move(0, 0)
  await expect(panel).toHaveCount(0)
  await context.focus()
  await context.press('Tab')
  await expect(button).toBeFocused()
  await expect(panel).toBeVisible()
  await button.press('Tab')
  const refresh = panel.getByRole('button', { name: 'Refresh quota' })
  await expect(refresh).toBeFocused()
  await refresh.press('Escape')
  await expect(button).toBeFocused()
  await expect(panel).toHaveCount(0)
})

test('a single reported window shows the real reset countdown in Chinese at wide and narrow widths', async ({ page }) => {
  const noon = await page.evaluate(() => new Date(2026, 10, 25, 12).getTime())
  await page.clock.setFixedTime(new Date(noon))
  await page.goto('/pane-tabs.html?single&usage&quota&localproxy')
  await expect(page.getByRole('button', { name: /Quota left/ })).toBeVisible()
  await page.evaluate(() => (window as any).paneFixture.changeLanguage('zh-CN'))
  const indicator = page.locator('[data-codex-quota]')
  const button = indicator.getByRole('button', { name: /额度剩余/ })
  await expect(button).toHaveAccessibleName('额度剩余 7 天周期 38% · 2 天 5 小时后刷新')
  await page.setViewportSize({ width: 360, height: 720 })
  await expect(button).toHaveAccessibleName('额度剩余 7 天周期 38% · 2 天 5 小时后刷新')
  const bar = page.locator('[data-runtime-drawer] > div').first()
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button.hover()
  const panel = indicator.getByRole('region', { name: '当前 Codex 会话上报的额度' })
  await expect(panel).toContainText('7 天周期')
  const field = (label: string) => panel.getByText(label, { exact: true }).locator('+ dd')
  await expect(field('刷新日期')).toHaveText('2026年11月27日')
  await expect(field('刷新时刻')).toHaveText('17:30')
  await expect(field('距离刷新')).toHaveText('2 天 5 小时')
  const updated = await panel.getByText(/上次更新于/).innerText()
  await panel.getByRole('button', { name: '刷新额度' }).click()
  await expect(panel.getByRole('status')).toContainText('当前会话暂无新上报')
  await expect(panel).toContainText(updated)
  await expect(button).toHaveAccessibleName('额度剩余 7 天周期 38% · 2 天 5 小时后刷新')
  await page.evaluate(() => (window as any).quotaFixture.setSecondaryReset(null))
  await expect(button).toHaveAccessibleName('额度剩余 7 天周期 38% · 刷新时间未知')
  await expect(field('距离刷新')).toHaveText('刷新时间未知')
  await expect(panel.getByText('刷新日期')).toHaveCount(0)
})

test('expanded quota counts full days, then hours and minutes below one day', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-25T12:00:00Z'))
  await page.goto('/pane-tabs.html?single&usage&quota&localproxy')
  await expect(page.getByRole('button', { name: /Quota left/ })).toBeVisible()
  await page.evaluate(() => (window as any).paneFixture.changeLanguage('zh-CN'))
  await page.getByRole('button', { name: /额度剩余/ }).click()
  const remaining = page.getByText('距离刷新', { exact: true }).locator('+ dd')
  for (const [seconds, expected] of [
    [27 * 3600 + 45 * 60, '1 天 3 小时'],
    [24 * 3600, '1 天 0 小时'],
    [24 * 3600 - 1, '23 小时 59 分钟'],
    [3600, '1 小时 0 分钟'],
    [3600 - 1, '59 分钟'],
    [59, '不到 1 分钟'],
    [0, '等待额度更新'],
  ] as const) {
    await page.evaluate(s => (window as any).quotaFixture.setSecondaryReset(Date.now() + s * 1000), seconds)
    await expect(remaining).toHaveText(expected)
  }
})

test('the collapsed footer does not poll and only visible quota details get a five minute check', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-25T12:00:00Z') })
  await page.clock.pauseAt(new Date('2026-11-25T12:00:01Z'))
  await page.goto('/pane-tabs.html?single&usage&quota')
  const button = page.getByRole('button', { name: /Quota left/ })
  await expect(button).toBeVisible()
  const count = () => page.evaluate(() => (window as any).quotaFixture.reads.length)
  const initial = await count()
  await page.clock.fastForward(600_000)
  expect(await count()).toBe(initial)
  await expect(button).toHaveAccessibleName(/72% · resets in 3h 35m/)
  await button.hover()
  const opened = await count()
  await page.clock.fastForward(300_001)
  expect(await count()).toBe(opened + 1)
  expect(await page.evaluate(() => (window as any).quotaFixture.reads.at(-1))).toBe('details')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.fastForward(600_000)
  expect(await count()).toBe(opened + 1)
  await page.evaluate(() => {
    delete (document as any).hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(count).toBe(opened + 2)
  await button.press('Escape')
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await page.clock.fastForward(600_000)
  expect(await count()).toBe(opened + 2)
})

test('a visible collapsed quota checks the first real reset only once', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-25T12:00:00Z') })
  await page.clock.pauseAt(new Date('2026-11-25T12:00:01Z'))
  await page.goto('/pane-tabs.html?single&usage&quota')
  await expect(page.getByRole('button', { name: /Quota left/ })).toBeVisible()
  const resets = () => page.evaluate(() => (window as any).quotaFixture.reads.filter((reason: string) => reason === 'reset').length)
  await page.clock.fastForward(224 * 60_000)
  await expect(page.getByRole('button', { name: /Quota left/ })).toHaveAccessibleName(/72% · resets in 1m/)
  await page.clock.fastForward(60_000)
  await expect.poll(resets).toBe(1)
  await expect(page.getByRole('button', { name: /Quota left/ })).toHaveAccessibleName(/72% · awaiting quota update/)
  await page.clock.fastForward(300_000)
  expect(await resets()).toBe(1)
})
