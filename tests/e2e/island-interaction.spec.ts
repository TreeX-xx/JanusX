import { expect, test, type Locator, type Page } from '@playwright/test'

async function pointer(locator: Locator, type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', options: { x?: number; y?: number; button?: number; pointerId?: number; isPrimary?: boolean } = {}) {
  await locator.dispatchEvent(type, {
    bubbles: true,
    pointerType: 'mouse',
    pointerId: options.pointerId ?? 1,
    isPrimary: options.isPrimary ?? true,
    button: options.button ?? 0,
    clientX: options.x ?? 100,
    clientY: options.y ?? 20,
  })
}

async function tap(island: Locator, point = { x: 100, y: 20 }) {
  await pointer(island, 'pointerdown', point)
  await pointer(island, 'pointerup', point)
}

function harness(page: Page) {
  return page.getByTestId('harness')
}

function islandExpandedRoundtableButton(page: Page) {
  return page.locator('.janus-island .janus-expanded-view-button[data-view="roundtable"]')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.janus-island')).toBeVisible()
})

test('workspace glances follow consecutive steps and settle after the latest switch', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.goto('/?workflowx=detected')
  const island = page.locator('.janus-island')
  const face = island.locator('.janus-face-mini')
  const hint = page.locator('.janus-workspace-hint')
  const eyes = face.locator('.janus-companion-lids')
  const head = face.locator('.janus-companion-gesture')
  const backPane = face.locator('.janus-companion-accent')
  const backOffsetY = () => backPane.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).f)
  const glance = () => island.getAttribute('data-workspace-glance')
  const select = (id: string | null) => page.evaluate(id => {
    (window as Window & { workflowxFixture: { setWorkspace(id: string | null): void } }).workflowxFixture.setWorkspace(id)
  }, id)
  await expect(face).toBeVisible()
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  const anchor = await island.boundingBox()
  expect(await glance()).toBeNull()
  await expect(hint).toBeHidden()

  await select('workspace-2')
  await expect(island).toHaveAttribute('data-workspace-glance', 'down')
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText('Workspace Two')
  await expect(eyes).toHaveCSS('translate', /^-[\d.]+px [\d.]+px$/)
  await expect(head).toHaveCSS('rotate', /^-[\d.]+deg$/)
  await expect.poll(backOffsetY).toBeLessThan(-3)

  await page.clock.runFor(120)
  await page.getByTestId('switch-empty-workspace').dispatchEvent('click')
  expect(await glance()).toBe('down')
  await expect(hint).toHaveText('Workspace Three')
  await expect.poll(backOffsetY).toBeGreaterThan(-2)
  await page.clock.runFor(120)
  await select('workspace-2')
  await expect(island).toHaveAttribute('data-workspace-glance', 'up')
  await expect(eyes).toHaveCSS('translate', /^-[\d.]+px -[\d.]+px$/)
  await expect(head).toHaveCSS('rotate', /^[\d.]+deg$/)
  await expect.poll(backOffsetY).toBeGreaterThan(3)
  await page.clock.runFor(200)
  expect(await glance()).toBe('up')
  expect(await face.evaluate(el => getComputedStyle(el).opacity)).toBe('1')
  expect(await island.boundingBox()).toEqual(anchor)
  await page.clock.runFor(100)
  expect(await glance()).toBeNull()
  await expect(head).toHaveCSS('rotate', 'none')
  await expect(backPane).toHaveCSS('opacity', '0')
  // The name outlasts the glance. Only the most recent switch starts its dismissal.
  await page.clock.runFor(800)
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText('Workspace Two')
  await page.clock.runFor(200)
  await expect(hint).toBeHidden()

  await select('workspace-2')
  expect(await glance()).toBeNull()
  await expect(hint).toBeHidden()
  await select(null)
  await select('workspace-1')
  expect(await glance()).toBeNull()
  await expect(hint).toBeHidden()
  await select('workspace-2')
  await expect(island).toHaveAttribute('data-workspace-glance', 'down')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(glance).toBeNull()
  await select('workspace-3')
  await expect(harness(page)).toHaveAttribute('data-active-workspace', 'workspace-3')
  expect(await glance()).toBeNull()
  await expect(eyes).toHaveCSS('translate', 'none')
  await expect(hint).toBeVisible()
  await expect(hint).toHaveText('Workspace Three')
  await expect(hint).toHaveCSS('transition-duration', '0s')
})

test('the workspace hint stays below the titlebar and yields to Island controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?titlebar=1&workflowx=detected&runOrbs=1')
  const face = page.locator('.janus-island')
  const hint = page.locator('.janus-workspace-hint')
  const dockToggle = page.locator('.workbench-dock-trigger')
  await dockToggle.focus()
  const anchor = (await face.boundingBox())!
  await page.evaluate(() => {
    (window as Window & { workflowxFixture: { setWorkspace(id: string): void } }).workflowxFixture.setWorkspace('workspace-2')
  })
  await expect(hint).toBeVisible()
  const box = (await hint.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height)
  expect(box.x + box.width).toBeCloseTo(anchor.x + anchor.width, 0)
  await expect(hint).toHaveCSS('pointer-events', 'none')
  await expect(dockToggle).toBeFocused()
  expect(await face.boundingBox()).toEqual(anchor)

  await pointer(face, 'pointerdown')
  await pointer(face, 'pointermove', { y: 55 })
  await expect(face).toHaveClass(/is-dragging/)
  await expect(hint).toBeHidden()
  await pointer(face, 'pointercancel')
  await face.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Ask Janus' })).toBeFocused()
  await expect(hint).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(face).toBeFocused()
  await expect(hint).toBeHidden()
  await page.locator('.janus-run-orb[data-workspace-id="workspace-1"]').click()
  await expect(page.getByRole('dialog', { name: 'Workspace One' })).toBeVisible()
  await expect(hint).toBeHidden()
})

test('approval panel is distinct, compact, and exposes explicit decisions', async ({ page }) => {
  await page.goto('/?approval=1')
  await page.getByTestId('reopen-island').click()

  const approval = page.getByRole('region', { name: 'Workspace edit approval' })
  const reject = approval.getByRole('button', { name: 'Reject workspace action' })
  const approve = approval.getByRole('button', { name: 'Approve workspace action' })
  await expect(approval).toBeVisible()
  await expect(approval.getByText('Approval required')).toBeVisible()
  await expect(approval.getByText('workspace.edit / write')).toBeVisible()
  await expect(reject).toBeVisible()
  await expect(approve).toBeVisible()

  await expect.poll(() => approval.evaluate(element => {
    const frame = element.getBoundingClientRect()
    const [reject, approve] = Array.from(element.querySelectorAll('.janus-runtime-approval-actions button')).map(button => button.getBoundingClientRect())
    return !!reject && !!approve && reject.right <= approve.left && approve.right <= frame.right
  })).toBe(true)
  await page.screenshot({ path: test.info().outputPath('approval-panel-desktop.png') })

  await page.setViewportSize({ width: 720, height: 720 })
  await expect(approval).toBeVisible()
  await expect(reject).toBeVisible()
  await expect(approve).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('approval-panel-compact.png') })

  await reject.click()
  await expect(approval).toHaveCount(0)
  await expect(harness(page)).toHaveAttribute('data-approval-decision', 'rejected')
})

test('approaching the right-hand companion wakes it without moving focus or opening a panel', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?titlebar=1')
  const island = page.locator('.janus-island')
  const dockToggle = page.locator('.workbench-dock-trigger')
  await dockToggle.focus()
  const box = (await island.boundingBox())!
  const x = box.x + box.width / 2
  const bottom = box.y + box.height
  expect(box.x).toBe((await page.locator('.workbench-titlebar-end').boundingBox())!.x)
  expect(box.x + box.width).toBeLessThan((await dockToggle.boundingBox())!.x)
  await expect(island).toHaveAttribute('data-presence', 'quiet')
  const accent = island.locator('.janus-companion-accent')
  await expect(accent).toHaveCSS('opacity', '0')

  await page.mouse.move(x, bottom + 10)
  expect(await island.evaluate(el => el.matches(':hover'))).toBe(false)
  await expect(island).toHaveAttribute('data-presence', 'active')
  await expect(accent).toHaveCSS('opacity', '1')
  await expect(accent).toHaveCSS('transition-duration', '0s')
  await expect(dockToggle).toBeFocused()
  await expect(island).toHaveAttribute('aria-expanded', 'false')
  await page.mouse.move(x, bottom + 18)
  await expect(island).toHaveAttribute('data-presence', 'active')
  await page.mouse.move(x, bottom + 32)
  await expect(island).toHaveAttribute('data-presence', 'quiet')
  expect(await island.boundingBox()).toEqual(box)

  await island.focus()
  await expect(island).toHaveAttribute('data-presence', 'active')
  await island.press('Space')
  await expect(page.getByRole('textbox', { name: 'Ask Janus' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(island).toBeFocused()
  await dockToggle.focus()
  await expect(island).toHaveAttribute('data-presence', 'quiet')
})

test('the Janus front pane travels into chat while the original titlebar slot collapses it', async ({ page }) => {
  await page.goto('/?titlebar=1')
  const face = page.locator('.janus-island')
  const backplate = page.getByRole('button', { name: 'Collapse conversation', exact: true })
  const slot = (await face.boundingBox())!
  const front = face.locator('.janus-companion')
  await expect(backplate).toBeHidden()

  await face.dblclick()
  await expect(face).toHaveAttribute('data-stage', 'expanded')
  await expect(backplate).toBeVisible()
  expect(await backplate.boundingBox()).toEqual(slot)
  await expect.poll(async () => (await front.boundingBox())!.x).toBeLessThan(slot.x - 100)
  await expect(front.locator('.janus-companion-accent')).toBeHidden()
  await expect(page.locator('.janus-companion-lids')).toHaveCount(1)
  await expect(face.locator('.janus-chat-input')).toBeFocused()
  await backplate.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Collapse conversation')

  await backplate.click()
  await expect(face).toHaveAttribute('data-stage', 'collapsed')
  await expect(face).toBeFocused()
  await expect.poll(() => face.boundingBox()).toEqual(slot)
  await expect(front.locator('.janus-companion-accent')).toBeVisible()
  await expect(backplate).toBeHidden()
  await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-quick', 'false')
})

test('the compact Windows titlebar reserves its caption buttons and keeps Island panels in view', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'Win32' }))
  await page.setViewportSize({ width: 460, height: 600 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?titlebar=1')
  const face = page.locator('.janus-island')
  const controls = page.locator('.window-controls[data-platform="windows"]')
  const tools = page.locator('.workbench-titlebar-tools')
  const toolsBox = (await tools.boundingBox())!
  const faceBox = (await face.boundingBox())!
  expect(faceBox.x + faceBox.width).toBeLessThan(toolsBox.x)
  expect(toolsBox.x + toolsBox.width).toBeLessThan((await controls.boundingBox())!.x)
  await page.keyboard.press('Control+,')
  await expect(tools).toBeHidden()
  const slot = (await face.boundingBox())!
  expect(slot.x).toBe((await page.locator('.workbench-titlebar-end').boundingBox())!.x)
  expect(slot.x + slot.width).toBeLessThan((await controls.boundingBox())!.x)
  await face.press('Enter')
  const ask = page.locator('.janus-quick-ask')
  await expect(ask.getByRole('textbox')).toBeFocused()
  await ask.getByRole('button', { name: 'Notifications', exact: true }).click()
  const reader = (await page.locator('.janus-notif-sheet').boundingBox())!
  expect(reader.x).toBeGreaterThanOrEqual(12)
  expect(reader.x + reader.width).toBeLessThanOrEqual(448)
  await page.keyboard.press('Escape')
  await face.dblclick()
  await expect(face).toHaveAttribute('data-stage', 'expanded')
  const frame = (await page.locator('.janus-expanded-shell').boundingBox())!
  expect(frame.y).toBeGreaterThanOrEqual(slot.y + slot.height)
  expect(frame.x).toBeGreaterThanOrEqual(0)
  expect(frame.x + frame.width).toBeLessThanOrEqual(460)
  const backplate = page.getByRole('button', { name: 'Collapse conversation', exact: true })
  expect(await backplate.boundingBox()).toEqual(slot)
  await expect(backplate).toHaveCSS('transition-duration', '0s')
  await backplate.press('Space')
  await expect(face).toHaveAttribute('data-stage', 'collapsed')
  await expect(face).toBeFocused()
  await expect(backplate).toBeHidden()

  // The second click lands on the returned face when motion is reduced.
  await page.clock.install()
  await face.dblclick()
  await backplate.dblclick()
  await page.clock.runFor(500)
  await expect(face).toHaveAttribute('data-stage', 'collapsed')
  await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-quick', 'false')
})

test('the companion opens quick ask and keeps notification history reachable', async ({ page }) => {
  const island = page.locator('.janus-island')
  const shell = page.locator('.janus-island-shell')
  const input = page.getByRole('textbox', { name: 'Ask Janus' })
  await tap(island)
  await expect(input).toBeFocused()
  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
  await page.keyboard.press('Escape')
  await expect(island).toBeFocused()
  await expect(input).toBeHidden()
  await island.press('Enter')
  await page.getByRole('button', { name: 'Notifications', exact: true }).click()
  await expect(page.getByText('No notice history')).toBeVisible()
  await nativeDoubleClick(shell.locator('.janus-notif-head strong'))
  await expect(shell).toHaveAttribute('data-stage', 'collapsed')
  await expect(shell).toHaveAttribute('data-notif', 'true')
  await page.mouse.click(30, 500)
  await expect(shell).toHaveAttribute('data-notif', 'false')
  await tap(island)
  await expect(input).toBeFocused()
  await tap(island)
  await expect(input).toBeHidden()
})

test('sending a quick question opens the current chat once', async ({ page }) => {
  await page.getByTestId('toggle-streaming').click()
  const face = page.locator('.janus-island')
  await face.press('Enter')
  const input = page.getByRole('textbox', { name: 'Ask Janus' })
  await input.fill('What was the last change?')
  await input.press('Enter')
  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')
  await expect(harness(page)).toHaveAttribute('data-last-sent-prompt', 'What was the last change?')
  await expect(harness(page)).toHaveAttribute('data-double-count', '1')
})

test('pulling down opens notifications and repeated pulls keep them open', async ({ page }) => {
  const island = page.locator('.janus-island')
  const shell = page.locator('.janus-island-shell')
  const pull = async () => {
    await pointer(island, 'pointerdown')
    await pointer(island, 'pointermove', { y: 80 })
    await expect(page.locator('.pull-hint')).toHaveText(/Release to/)
    await pointer(island, 'pointerup', { y: 80 })
  }
  await pull()
  await expect(shell).toHaveAttribute('data-notif', 'true')
  await expect(page.getByText('No notice history')).toBeVisible()
  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await pull()
  await page.waitForTimeout(500)
  await expect(shell).toHaveAttribute('data-notif', 'true')
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
  await expect(harness(page)).toHaveAttribute('data-double-count', '0')
  await page.keyboard.press('Escape')
  await expect(shell).toHaveAttribute('data-notif', 'false')
})

test('short, reversed and cancelled pulls do not open notifications', async ({ page }) => {
  const island = page.locator('.janus-island')
  const shell = page.locator('.janus-island-shell')
  for (const ending of ['short', 'reversed', 'cancelled']) {
    await pointer(island, 'pointerdown')
    await pointer(island, 'pointermove', { y: ending === 'short' ? 79 : 110 })
    if (ending === 'reversed') await pointer(island, 'pointermove', { y: 10 })
    await pointer(island, ending === 'cancelled' ? 'pointercancel' : 'pointerup', { y: 10 })
    await page.waitForTimeout(450)
    await expect(shell).toHaveAttribute('data-notif', 'false')
    await expect(island).not.toHaveClass(/is-dragging/)
  }
  await tap(island)
  await expect(shell).toHaveAttribute('data-quick', 'true')
})

test('pulling from peek returns to the capsule and opens notifications', async ({ page }) => {
  await page.getByTestId('open-peek').click()
  await expect(harness(page)).toHaveAttribute('data-stage', 'peek')
  const island = page.locator('.janus-island')
  await pointer(island, 'pointerdown')
  await pointer(island, 'pointermove', { y: 100 })
  await pointer(island, 'pointerup', { y: 100 })
  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-notif', 'true')
})

async function nativeDoubleClick(target: Locator) {
  await target.dispatchEvent('click', { detail: 1 })
  await target.dispatchEvent('click', { detail: 2 })
  await target.dispatchEvent('dblclick', { detail: 2 })
}

test('macOS click-only double activation opens chat and respects nested controls', async ({ page }) => {
  const island = page.locator('.janus-island')
  await nativeDoubleClick(island.locator('.janus-eye-group').first())
  await expect(page.locator('.janus-chat')).toBeVisible()
  await nativeDoubleClick(page.locator('.janus-chat-input'))
  await expect(harness(page)).toHaveAttribute('data-double-count', '1')
  await nativeDoubleClick(island)
  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(harness(page)).toHaveAttribute('data-double-count', '2')
})

test('Island double-click opens ordinary chat with or without a SuperAgent tab', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('janus:superagent-view', JSON.stringify({ modeVersion: 1, started: true })))
  await page.goto('/?superAgentPlugin=1')
  const island = page.locator('.janus-island')
  const shell = page.locator('.janus-island-shell')
  await page.waitForFunction(() => Boolean((window as any).superAgentFixture))
  await page.evaluate(() => (window as any).superAgentFixture.open())
  await nativeDoubleClick(island)
  await expect(shell).toHaveAttribute('data-stage', 'expanded')
  await expect(shell.locator('.janus-chat')).toBeVisible()
  await expect(shell).toHaveAttribute('data-notif', 'false')
  await expect(shell.getByRole('combobox', { name: 'Agent mode (next message)' })).toHaveCount(0)
  await expect(shell.locator('[data-selection-trigger="permission"]')).toHaveCount(0)
  await shell.locator('.janus-chat-input').press('Control+f')
  await expect(shell.locator('[data-composer-options]')).toHaveCount(0)

  await nativeDoubleClick(island)
  await expect(shell).toHaveAttribute('data-stage', 'collapsed')
  await page.evaluate(() => (window as any).superAgentFixture.close())
  await expect(shell).toHaveAttribute('data-notif', 'false')
  await island.locator('.janus-eye-group').dblclick()
  await expect(shell).toHaveAttribute('data-stage', 'expanded')
  await expect(shell.locator('.janus-chat')).toBeVisible()

  await page.goto('/')
  await nativeDoubleClick(island)
  await expect(page.locator('.janus-chat')).toBeVisible()
  await expect(shell).toHaveAttribute('data-stage', 'expanded')
})

test('expanded Island SuperAgent launcher responds to hover and keyboard focus', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?superAgentPlugin=1')
  await page.getByTestId('reopen-island').click()
  const shell = page.locator('.janus-island-shell')
  const launch = shell.getByRole('button', { name: 'Super Agent', exact: true })
  await expect(launch).toBeVisible()
  await expect(launch).toHaveCSS('transition-duration', '0s')

  for (const theme of ['dark', 'white', 'planche']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
    const idle = await launch.evaluate(button => getComputedStyle(button).backgroundColor)
    await launch.hover()
    await expect(launch).not.toHaveCSS('background-color', idle)
    await expect(shell).toHaveAttribute('data-stage', 'expanded')
    await page.mouse.move(20, 200)
    await expect(launch).toHaveCSS('background-color', idle)
  }

  const idle = await launch.evaluate(button => getComputedStyle(button).backgroundColor)
  await shell.locator('.janus-notify-badge').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(launch).toBeFocused()
  await expect(launch).toHaveCSS('outline-style', 'solid')
  await expect(launch).not.toHaveCSS('background-color', idle)
})

test('second pointerdown activates expanded exactly once and cancels single activation', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island, { x: 100, y: 20 })
  await page.waitForTimeout(80)
  await pointer(island, 'pointerdown', { x: 108, y: 24, pointerId: 2 })

  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')
  await pointer(island, 'pointerup', { x: 108, y: 24, pointerId: 2 })
  await island.dispatchEvent('click', { detail: 2 })
  await island.dispatchEvent('dblclick', { detail: 2 })
  await page.waitForTimeout(500)
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
  await expect(harness(page)).toHaveAttribute('data-double-count', '1')
  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')
})

test('double activation collapses expanded Island exactly once', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')

  await tap(island, { x: 110, y: 25 })
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 114, y: 27, pointerId: 3 })
  await pointer(island, 'pointerup', { x: 114, y: 27, pointerId: 3 })

  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await page.waitForTimeout(500)
  await expect(harness(page)).toHaveAttribute('data-double-count', '2')
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
})

test('expanded Chat remains clickable while Island background double activation still collapses', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island, { x: 100, y: 20 })
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')

  await page.evaluate(() => {
    document.addEventListener('pointerdown', (event) => {
      const target = event.target as Element | null
      if (!target?.closest('.janus-chat-input')) return
      const islandElement = target.closest('.janus-island')
      ;(window as typeof window & { chatPointerState?: unknown }).chatPointerState = {
        defaultPrevented: event.defaultPrevented,
        pointerCaptured: islandElement?.hasPointerCapture(event.pointerId) ?? false,
      }
    }, { once: true })
  })

  await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-view', 'chat')
  await expect(page.locator('.janus-chat')).toBeVisible()
  await page.locator('.janus-chat-input').click()
  await expect.poll(() => page.evaluate(() => (
    window as typeof window & { chatPointerState?: unknown }
  ).chatPointerState)).toEqual({ defaultPrevented: false, pointerCaptured: false })

  await tap(island, { x: 110, y: 25 })
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 114, y: 27, pointerId: 3 })
  await pointer(island, 'pointerup', { x: 114, y: 27, pointerId: 3 })

  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(harness(page)).toHaveAttribute('data-double-count', '2')
})

// Other view implementations remain dormant while Island is Chat-only.
test.skip('Roundtable keeps parchment above a discussion-only Chat', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
  await islandExpandedRoundtableButton(page).click()

  const discussion = island.locator('.janus-roundtable-center .janus-chat--discussion-only')
  await island.locator('.janus-roundtable-scroll').click({ force: true })
  const auxiliary = page.locator('.janus-auxiliary-island[data-module="roundtable-parchment"]')
  await expect(auxiliary).toBeVisible()
  await expect(auxiliary.locator('.janus-roundtable-parchment[data-detailed="true"]')).toBeVisible()
  const stage = island.locator('.janus-roundtable-stage')
  await expect(stage).toBeVisible()
  await expect(stage.locator('.janus-roundtable-seat')).toHaveCount(4)
  await expect(stage.getByRole('button', { name: '动态' })).toBeVisible()
  await stage.getByRole('button', { name: /JanusX，主持人/ }).click({ force: true })
  await expect(discussion).toBeVisible()
  await expect(discussion.getByRole('button', { name: 'Attach workspace' })).toHaveCount(0)
  await expect(discussion.locator('textarea')).toBeVisible()
  await expect(discussion.locator('.janus-chat-sidebar, .janus-chat-toolbar, .janus-chat-status-bar')).toHaveCount(0)

  for (const viewport of [{ width: 1280, height: 720 }, { width: 720, height: 720 }]) {
    await page.setViewportSize(viewport)
    const parchmentBox = await auxiliary.boundingBox()
    const discussionBox = await discussion.boundingBox()
    expect(parchmentBox).not.toBeNull()
    expect(discussionBox).not.toBeNull()
    expect(parchmentBox!.height).toBeGreaterThan(0)
    expect(discussionBox!.height).toBeGreaterThan(0)
    await page.screenshot({ path: test.info().outputPath(`roundtable-${viewport.width}.png`) })
  }
})

test.skip('Roundtable parchment opens a modular auxiliary Island and returns to stacked layout', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
  await islandExpandedRoundtableButton(page).click()

  const scroll = island.locator('.janus-roundtable-scroll')
  await scroll.click({ force: true })
  const shell = page.locator('.janus-island-shell')
  const auxiliary = page.locator('.janus-auxiliary-island[data-module="roundtable-parchment"]')
  await expect(shell).toHaveAttribute('data-auxiliary-open', 'true')
  await expect(auxiliary).toBeVisible()
  await expect(auxiliary.locator('.janus-roundtable-parchment[data-detailed="true"]')).toBeVisible()

  const mainBox = await island.boundingBox()
  const auxiliaryBox = await auxiliary.boundingBox()
  expect(mainBox).not.toBeNull()
  expect(auxiliaryBox).not.toBeNull()
  expect(Math.abs(mainBox!.height - auxiliaryBox!.height)).toBeLessThanOrEqual(4)

  await page.setViewportSize({ width: 1600, height: 720 })
  await expect(auxiliary).toBeVisible()
  const wideAuxiliaryBox = await auxiliary.boundingBox()
  expect(wideAuxiliaryBox).not.toBeNull()
  expect(wideAuxiliaryBox!.x).toBeGreaterThan(0)
  expect(wideAuxiliaryBox!.x + wideAuxiliaryBox!.width).toBeLessThanOrEqual(1640)

  await page.keyboard.press('Escape')
  await expect(auxiliary).toHaveCount(0)
  await expect(shell).toHaveAttribute('data-stage', 'expanded')

  await scroll.click({ force: true })
  await expect(auxiliary).toBeVisible()
  await auxiliary.getByRole('button', { name: /Collapse parchment/i }).click()
  await expect(auxiliary).toHaveCount(0)
  await expect(shell).toHaveAttribute('data-auxiliary-open', 'false')
})

test('Island Chat action docks the shared presentation', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island, { x: 100, y: 20 })
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')

  const islandChat = page.locator('.janus-island .janus-chat')
  await expect(islandChat.getByText('Shared controller message')).toBeVisible()
  await expect(islandChat.getByText('Shared pending stream')).toBeVisible()
  await expect(islandChat.getByRole('button', { name: 'Attach workspace' })).toBeVisible()
  await expect(islandChat.getByRole('button', { name: /Embed Chat in / })).toHaveCount(0)
  await expect(page.locator('.janus-chat')).toHaveCount(1)

  await page.getByTestId('toggle-streaming').click()
  await page.getByTestId('reopen-island').click()
  await islandChat.locator('textarea').click()
  await expect(islandChat.locator('textarea')).toBeFocused()

  await page.keyboard.press('Control+P')
  await expect(islandChat.locator('[role="listbox"][data-selection-menu="model"]')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(harness(page)).toHaveAttribute('data-active-model', 'model-a2')

  await page.keyboard.press('Tab')
  await expect(islandChat.locator('[role="listbox"][data-selection-menu="provider"]')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(harness(page)).toHaveAttribute('data-active-provider', 'provider-b')
})

test('Chat input recalls sent prompts and restores the current draft', async ({ page }) => {
  await page.getByTestId('toggle-streaming').click()
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })

  const input = page.locator('.janus-island .janus-chat').locator('textarea')
  await input.fill('Unsent draft')
  await page.keyboard.press('ArrowUp')
  await expect(input).toHaveValue('Latest recalled prompt')
  await page.keyboard.press('ArrowUp')
  await expect(input).toHaveValue('First recalled prompt')
  await page.keyboard.press('ArrowDown')
  await expect(input).toHaveValue('Latest recalled prompt')
  await page.keyboard.press('ArrowDown')
  await expect(input).toHaveValue('Unsent draft')
})

test('Chat rewrites a previous turn in place, removes its reply, and clears the visible conversation', async ({ page }) => {
  await page.getByTestId('toggle-streaming').click()
  await page.getByTestId('reopen-island').click()

  const chat = page.locator('.janus-island .janus-chat')
  const composer = chat.locator('.janus-chat-input')
  await chat.getByRole('button', { name: 'Edit and resubmit' }).last().click()
  const editor = chat.getByRole('textbox', { name: 'Edit history question' })
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue('Latest recalled prompt')
  await expect(composer).toHaveValue('')

  await editor.fill('Latest recalled prompt, with more detail')
  await editor.press('Enter')
  await expect(harness(page)).toHaveAttribute('data-last-rewrite-id', 'prompt-two')
  await expect(harness(page)).toHaveAttribute('data-last-rewrite-content', 'Latest recalled prompt, with more detail')
  await expect(harness(page)).toHaveAttribute('data-last-sent-prompt', '')
  await expect(editor).toHaveCount(0)
  await expect(chat.getByText('Latest recalled prompt, with more detail')).toBeVisible()
  await expect(chat.getByText('Latest controller response')).toHaveCount(0)
  await expect(chat.getByText('Shared controller message')).toBeVisible()

  const clear = chat.getByRole('button', { name: 'Clear current conversation' })
  await expect(clear).toBeVisible()
  await clear.click()
  await expect(harness(page)).toHaveAttribute('data-clear-count', '1')
  await expect(composer).toHaveValue('')
})

test('model menu stays visible and keyboard-operable while Chat is streaming', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })

  const chat = page.locator('.janus-island .janus-chat')
  await expect(chat).toBeVisible()
  await chat.locator('[data-selection-trigger="model"]').click()
  const menu = chat.locator('[role="listbox"][data-selection-menu="model"]')
  await expect(menu).toBeVisible()
  await expect(chat.locator('.janus-chat-input-wrapper')).toHaveCSS('overflow', 'visible')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(harness(page)).toHaveAttribute('data-active-model', 'model-a2')
  await expect(menu).toHaveCount(0)
})

test('Island Chat switches conversations while the current thread is streaming', async ({ page }) => {
  await page.goto('/?providerStream=1')
  await page.getByTestId('fail-provider-thread').click()
  await expect(harness(page)).toHaveAttribute('data-provider-error', 'Fixture stream error')
  await page.getByTestId('start-provider-stream').click()
  await expect(harness(page)).toHaveAttribute('data-provider-streaming', 'true')
  await expect(harness(page)).toHaveAttribute('data-provider-stream-count', '2')
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })

  const chat = page.locator('.janus-island .janus-chat')
  const sidebar = chat.locator('.janus-chat-sidebar')
  await expect(sidebar.getByRole('button', { name: /^Streaming thread.*messages$/ })).toBeVisible()
  await sidebar.getByRole('button', { name: /^Other thread.*messages$/ }).click()
  await expect(chat.locator('.janus-chat-messages')).not.toContainText('Provider pending stream')
  await sidebar.getByRole('button', { name: /^Streaming thread.*messages$/ }).click()
  await expect(chat.locator('.janus-chat-messages')).toContainText('Provider pending stream')
  const current = sidebar.getByRole('button', { name: /^Streaming thread.*messages$/ })
  await expect(current).toHaveAttribute('aria-current', 'true')
  await current.focus()
  await page.keyboard.press('Tab')
  await expect(sidebar.getByRole('button', { name: /Rename.*Streaming thread/i })).toBeFocused()
  await expect(sidebar.locator('[data-active="true"] .janus-chat-sidebar-actions')).toHaveCSS('opacity', '1')
  await expect(chat.locator('.janus-chat-message.assistant .conversation-markdown').last()).toHaveCSS('font-size', '15px')
  await expect(harness(page)).toHaveAttribute('data-provider-streaming', 'true')
  await expect(harness(page)).toHaveAttribute('data-provider-abort-count', '0')
})

test('Tab and Ctrl+P menus respond to every arrow key', async ({ page }) => {
  await page.getByTestId('toggle-streaming').click()
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })

  const chat = page.locator('.janus-island .janus-chat')
  const input = chat.locator('textarea')
  await expect(input).toBeFocused()
  await page.keyboard.press('Control+P')
  const modelMenu = chat.locator('[role="listbox"][data-selection-menu="model"]')
  await expect(modelMenu).toBeVisible()
  const selectedModel = modelMenu.locator('[role="option"][data-active="true"]')
  await expect(selectedModel).toContainText('model-a1')
  await page.keyboard.press('ArrowRight')
  await expect(selectedModel).toContainText('model-a2')
  await page.keyboard.press('ArrowLeft')
  await expect(selectedModel).toContainText('model-a1')
  await page.keyboard.press('ArrowDown')
  await expect(selectedModel).toContainText('model-a2')
  await expect(modelMenu.locator('[aria-selected="true"]')).toContainText('model-a1')
  await page.keyboard.press('ArrowUp')
  await expect(selectedModel).toContainText('model-a1')
  await page.keyboard.press('Escape')
  await expect(modelMenu).toHaveCount(0)

  await page.keyboard.press('Tab')
  const providerMenu = chat.locator('[role="listbox"][data-selection-menu="provider"]')
  await expect(providerMenu).toBeVisible()
  const firstProvider = providerMenu.getByRole('option').first()
  await expect(firstProvider.locator('strong')).toHaveText('Provider A')
  await expect(firstProvider.locator('small')).toHaveText('model-a1')
  const providerSearch = chat.getByRole('combobox', { name: 'Search options' })
  await providerSearch.fill('no-such-provider')
  const providerStatus = chat.getByRole('status').filter({ hasText: 'No matching providers' })
  await expect(providerStatus).toBeVisible()
  await expect(providerStatus).toHaveCSS('font-size', '12px')
  await providerSearch.fill('')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(harness(page)).toHaveAttribute('data-active-provider', 'provider-b')

  await chat.locator('[data-selection-trigger="model"]').click()
  await expect(chat.locator('[role="listbox"][data-selection-menu="model"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await chat.locator('[data-selection-trigger="provider"]').click()
  await expect(chat.locator('[role="listbox"][data-selection-menu="provider"]')).toBeVisible()
})

test('Tab and Ctrl+P menus work before any conversation exists', async ({ page }) => {
  await page.goto('/?providerStream=1')
  await page.getByTestId('reopen-island').click()

  const chat = page.locator('.janus-island .janus-chat')
  await expect(chat).toHaveClass(/janus-chat--empty/)
  // The empty-state wrapper must not clip the pop-up menu (visibility checks
  // alone cannot catch overflow clipping).
  await expect(chat.locator('.janus-chat-input-wrapper')).toHaveCSS('overflow', 'visible')
  await page.keyboard.press('Control+P')
  await expect(chat.locator('[role="listbox"][data-selection-menu="model"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await chat.locator('[data-selection-trigger="provider"]').click()
  await expect(chat.locator('[role="listbox"][data-selection-menu="provider"]')).toBeVisible()
})

test('typing while the Chat root is focused does not outline the whole Chat', async ({ page }) => {
  await page.getByTestId('toggle-streaming').click()
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })

  const chat = page.locator('.janus-island .janus-chat')
  const input = chat.locator('textarea')
  await chat.getByText('Shared controller message').click()
  await expect(chat).toBeFocused()
  await page.keyboard.type('outside input')

  await expect(input).toHaveValue('')
  await expect(chat).toHaveCSS('outline-style', 'none')
})

test('cancelled and non-primary pointers do not activate Island', async ({ page }) => {
  const island = page.locator('.janus-island')
  await pointer(island, 'pointerdown')
  await pointer(island, 'pointercancel')
  await pointer(island, 'pointerdown', { pointerId: 2, isPrimary: false })
  await pointer(island, 'pointerup', { pointerId: 2, isPrimary: false })
  await pointer(island, 'pointerdown', { pointerId: 3, button: 2 })
  await pointer(island, 'pointerup', { pointerId: 3, button: 2 })
  await page.waitForTimeout(500)

  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
  await expect(harness(page)).toHaveAttribute('data-double-count', '0')
})

test('cancelled nonmatching second press clears the pending first tap', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 140, y: 22, pointerId: 2 })
  await pointer(island, 'pointercancel', { x: 140, y: 22, pointerId: 2 })
  await page.waitForTimeout(500)

  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
  await expect(harness(page)).toHaveAttribute('data-double-count', '0')
})

test('dragged nonmatching second press clears the pending first tap', async ({ page }) => {
  const island = page.locator('.janus-island')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 140, y: 22, pointerId: 2 })
  await pointer(island, 'pointermove', { x: 140, y: 50, pointerId: 2 })
  await pointer(island, 'pointercancel', { x: 140, y: 50, pointerId: 2 })
  await page.waitForTimeout(500)

  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
  await expect(harness(page)).toHaveAttribute('data-double-count', '0')
})

test('delayed single activation calls the latest callback identity', async ({ page }) => {
  const island = page.locator('.janus-island')
  // 折叠态单击已直通通知中心（不走 onSingleActivate）；延迟单击仲裁的
  // 回调身份契约在 peek→收起 路径上验证。
  await page.getByTestId('open-peek').click()
  await expect(harness(page)).toHaveAttribute('data-stage', 'peek')
  await tap(island)
  // Zero-detail activation changes the fixture without simulating a press outside the Island.
  await page.getByTestId('replace-single').dispatchEvent('click')

  await expect(harness(page)).toHaveAttribute('data-single-count', '1', { timeout: 1_000 })
  await expect(harness(page)).toHaveAttribute('data-called-version', '2')
  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
})

test('dragging does not leave a stale single activation', async ({ page }) => {
  const island = page.locator('.janus-island')
  await pointer(island, 'pointerdown', { x: 100, y: 20 })
  await pointer(island, 'pointermove', { x: 100, y: 100 })
  await pointer(island, 'pointerup', { x: 100, y: 100 })
  await page.waitForTimeout(500)

  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(harness(page)).toHaveAttribute('data-single-count', '0')
  await expect(harness(page)).toHaveAttribute('data-double-count', '0')
})

test('chat header drag preserves the top-right anchor', async ({ page }) => {
  const island = page.locator('.janus-island')
  const shell = page.locator('.janus-island-shell')
  // The harness boots streaming: the collapsed capsule must already expose
  // the loading state without leaving the capsule stage.
  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(shell).toHaveAttribute('data-loading', 'true')

  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')

  const brand = island.locator('.janus-expanded-brand')
  await brand.hover()
  const brandBox = (await brand.boundingBox())!
  const startX = brandBox.x + brandBox.width / 2
  const startY = brandBox.y + brandBox.height / 2
  await page.mouse.down()
  await page.mouse.move(startX + 120, startY + 80, { steps: 8 })
  await page.mouse.up()

  const transform = await shell.evaluate((element) => (element as HTMLElement).style.transform)
  expect(transform).toBe('')

  // Expanded corners paint nothing outside the rounded panel and never
  // intercept clicks: the outer island body is fully pass-through.
  await expect.poll(async () => island.evaluate((element) => getComputedStyle(element).pointerEvents))
    .toBe('none')
  await expect.poll(async () => island.evaluate((element) => getComputedStyle(element).boxShadow))
    .toBe('none')

  // The second gesture returns the capsule to its right-hand slot.
  await tap(island, { x: 110, y: 25 })
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 114, y: 27, pointerId: 3 })
  await pointer(island, 'pointerup', { x: 114, y: 27, pointerId: 3 })
  await expect(harness(page)).toHaveAttribute('data-stage', 'collapsed')
  await expect(shell).toHaveAttribute('data-loading', 'true')
  await expect.poll(async () => Math.round((await shell.boundingBox())!.x + 46)).toBe(page.viewportSize()!.width - 12)
})

test('Chat session rail collapses and expands', async ({ page }) => {
  const island = page.locator('.janus-island')
  const shell = page.locator('.janus-island-shell')
  await tap(island)
  await page.waitForTimeout(50)
  await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
  await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
  await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')
  await expect(shell).toHaveAttribute('data-view', 'chat')
  // Session rail collapse frees the discussion width and restores on expand.
  const chat = island.locator('.janus-chat')
  await expect(chat).toHaveClass(/janus-chat--with-sidebar/)
  await expect.poll(async () => chat.evaluate((element) => getComputedStyle(element).transitionProperty))
    .toContain('grid-template-columns')
  const rail = chat.locator('.janus-chat-sidebar')
  const openWidth = (await rail.boundingBox())!.width
  await chat.getByRole('button', { name: 'Collapse conversation list' }).click()
  await expect.poll(async () => (await rail.boundingBox())!.width).toBeLessThan(openWidth)
  await expect.poll(async () => (await rail.boundingBox())!.width).toBe(34)
  await expect(chat).toHaveClass(/janus-chat--sidebar-collapsed/)
  await expect(chat.locator('.janus-chat-sidebar--collapsed')).toBeVisible()
  await chat.getByRole('button', { name: 'Expand conversation list' }).click()
  await expect(chat).not.toHaveClass(/janus-chat--sidebar-collapsed/)
  await expect(chat.locator('.janus-chat-sidebar-list')).toBeVisible()
})

test('notification sheet and expanded geometry stay inside desktop and compact viewports', async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 720, height: 540 }]) {
    await page.setViewportSize(viewport)
    const island = page.locator('.janus-island')
    const shell = page.locator('.janus-island-shell')
    await tap(island)
    await page.getByRole('button', { name: 'Notifications', exact: true }).click()
    await expect(shell).toHaveAttribute('data-notif', 'true', { timeout: 1_000 })
    await expect(island).toBeInViewport()
    const sheetBox = await shell.locator('.janus-notif-sheet').boundingBox()
    expect(sheetBox).not.toBeNull()
    expect(sheetBox!.x).toBeGreaterThanOrEqual(0)
    expect(sheetBox!.x + sheetBox!.width).toBeLessThanOrEqual(viewport.width)

    await tap(island)
    await expect(shell).toHaveAttribute('data-notif', 'false', { timeout: 2_000 })
    await tap(island)
    await page.waitForTimeout(50)
    await pointer(island, 'pointerdown', { x: 104, y: 22, pointerId: 2 })
    await pointer(island, 'pointerup', { x: 104, y: 22, pointerId: 2 })
    await expect(harness(page)).toHaveAttribute('data-stage', 'expanded')
    await expect(island).toBeInViewport()

    const box = await island.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width)
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)

    await page.reload()
    await expect(page.locator('.janus-island')).toBeVisible()
  }
})

test.describe('run-orb budding', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?runOrbs=1')
    await expect(page.locator('.janus-island')).toBeVisible()
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-1"]')).toBeVisible({ timeout: 5000 })
  })

  async function stopCalls(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as unknown as { __runOrbFixture: { stopCalls: string[] } }).__runOrbFixture.stopCalls)
  }

  test('multiple running workspaces render one orb each without flipping island mode', async ({ page }) => {
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-2"]')).toBeVisible()
    // The island body no longer flips to running; run state lives on the orbs.
    await expect(page.locator('.janus-island')).toHaveAttribute('data-mode', 'order')
    await expect(page.locator('.janus-run-orbs')).toHaveAttribute('aria-label', '2 running workspaces')
  })

  test('clicking a background orb switches workspace and opens its panel', async ({ page }) => {
    await page.locator('.janus-run-orb[data-workspace-id="workspace-2"]').click()
    await expect(harness(page)).toHaveAttribute('data-active-workspace', 'workspace-2')
    const dialog = page.getByRole('dialog', { name: 'Workspace Two' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Switch to this workspace' })).toBeVisible()
  })

  test('holding Island no longer starts a run or charges the island', async ({ page }) => {
    await page.evaluate(() => (window as any).__setRunTarget('C:\\worktrees\\not-running'))
    const island = page.locator('.janus-island')
    await pointer(island, 'pointerdown', { x: 100, y: 20 })
    await page.waitForTimeout(850)
    await pointer(island, 'pointerup', { x: 100, y: 20 })

    expect(await stopCalls(page)).toEqual([])
    expect(await page.evaluate(() => (window as any).__runOrbFixture.startCalls)).toEqual([])
    await expect(island).not.toHaveClass(/is-charging|trigger-snap/)
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-1"]')).toBeVisible()
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-2"]')).toBeVisible()
  })

  test('explicit stop confirmation removes only that indicator', async ({ page }) => {
    await page.locator('.janus-run-orb[data-workspace-id="workspace-2"]').click()
    const dialog = page.getByRole('dialog', { name: 'Workspace Two' })
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: 'Stop all', exact: true }).click()
    expect(await stopCalls(page)).toEqual([])
    await dialog.getByRole('button', { name: 'Confirm stop all?', exact: true }).click()

    expect(await stopCalls(page)).toEqual(['C:\\workspace-two::dev::2'])
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-2"]')).toHaveCount(0)
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-1"]')).toBeVisible()
  })

  test('one run button starts multiple worktrees without multiplying indicators', async ({ page }) => {
    const run = page.locator('[data-id="run-project"]')
    for (const path of ['C:\\worktrees\\feature-a', 'C:\\worktrees\\feature-b']) {
      await page.evaluate(path => (window as any).__setRunTarget(path), path)
      await expect(run).toHaveAttribute('aria-label', new RegExp(path.replace(/\\/g, '\\\\')))
      await run.click()
      await expect(run).toBeEnabled()
    }
    expect(await page.evaluate(() => (window as any).__runOrbFixture.startCalls)).toEqual(['C:\\worktrees\\feature-a', 'C:\\worktrees\\feature-b'])
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-1"]')).toHaveCount(1)
    await expect(page.locator('.janus-run-orb-buds, .janus-run-orb-badge, .janus-run-orb-orbit')).toHaveCount(0)
    await run.click()
    await expect(page.getByRole('status')).toContainText('already running')
    expect(await page.evaluate(() => (window as any).__runOrbFixture.startCalls.length)).toBe(2)
    await page.locator('.janus-run-orb[data-workspace-id="workspace-1"]').click()
    await expect(page.locator('.janus-run-orb-scope-label')).toContainText(['workspace-one', 'feature-a', 'feature-b'])
  })

  test('keyboard activation runs the target and launch failures remain visible', async ({ page }) => {
    await page.evaluate(() => {
      (window as any).__setRunTarget('C:\\worktrees\\failed')
      ;(window as any).__runOrbFixture.failStart = true
    })
    const run = page.locator('[data-id="run-project"]')
    await run.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status')).toContainText('Failed to start')
    await expect(run).toBeEnabled()
    expect(await stopCalls(page)).toEqual([])
  })

  test('missing configuration opens the launcher for the selected worktree', async ({ page }) => {
    await page.evaluate(() => {
      (window as any).__setRunTarget('C:\\worktrees\\unconfigured')
      ;(window as any).__runOrbFixture.noConfig = true
    })
    await page.locator('[data-id="run-project"]').click()
    await expect(page.locator('[data-run-config-target]')).toHaveText('C:\\worktrees\\unconfigured')
    expect(await page.evaluate(() => (window as any).__runOrbFixture.startCalls)).toEqual([])
  })

  test('launch keeps the original target while worktrees switch during config loading', async ({ page }) => {
    await page.evaluate(() => {
      (window as any).__setRunTarget('C:\\worktrees\\original')
      ;(window as any).__runOrbFixture.readDelayMs = 250
    })
    const run = page.locator('[data-id="run-project"]')
    await run.click()
    await expect(run).toBeDisabled()
    await page.evaluate(() => (window as any).__setRunTarget('C:\\worktrees\\other'))
    await expect(run).toBeEnabled()
    expect(await page.evaluate(() => (window as any).__runOrbFixture.startCalls)).toEqual(['C:\\worktrees\\original'])
  })

  test('overflow opens project details and keeps the selected project visible', async ({ page }) => {
    await page.evaluate(() => (window as any).__runOrbFixture.running.push({
      id: 'C:\\workspace-three::dev::3', workspaceId: 'workspace-3', scopePath: 'C:\\workspace-three',
      pid: 333, type: 'vite', name: 'dev', startTime: new Date().toISOString(), uptime: 0,
    }))
    await page.getByRole('button', { name: '1 more running workspaces' }).click()
    await page.locator('.janus-run-orb-overflow-main').click()
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-3"]')).toBeVisible()
    await expect(page.locator('.janus-run-orb-popover-header')).toContainText('Workspace Three')
    expect(await stopCalls(page)).toEqual([])
  })

  test('expanded Island sits below the titlebar and covers overlapping run feedback', async ({ page }) => {
    await page.setViewportSize({ width: 720, height: 720 })
    await page.goto('/?runOrbs=1&titlebar=1')
    const run = page.locator('[data-id="run-project"]')
    const remote = page.locator('[data-mobile-remote]')
    await run.click()
    await expect(page.getByRole('status')).toContainText('already running')
    await page.locator('.janus-island').dblclick()
    const shell = page.locator('.janus-island-shell')
    await expect(shell).toHaveAttribute('data-stage', 'expanded')
    for (const theme of ['dark', 'planche']) {
      await page.evaluate(theme => (window as any).__applyRunTheme(theme), theme)
      for (const target of [run, remote]) {
        await expect.poll(() => target.evaluate(element => {
          const rect = element.getBoundingClientRect()
          const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
          return element.contains(hit)
        })).toBe(true)
      }
      const feedback = page.getByRole('status').filter({ hasText: 'already running' })
      await expect.poll(() => feedback.evaluate(element => {
        const rect = element.getBoundingClientRect()
        return Boolean(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('.janus-island-shell[data-stage="expanded"]'))
      })).toBe(true)
      await page.screenshot({ path: `artifacts/island-expanded-run-layer-${theme}.png`, animations: 'disabled' })
    }
    await page.keyboard.press('Escape')
    await expect(shell).not.toHaveAttribute('data-stage', 'expanded')
    await expect(run).toBeVisible()
    await run.click()
    expect(await page.evaluate(() => (window as any).__runOrbFixture.startCalls)).toEqual([])
    const dock = page.locator('.workbench-dock-trigger')
    const dockState = () => dock.evaluate(element => element.getAttribute('aria-expanded') ?? element.getAttribute('aria-pressed'))
    const before = await dockState()
    await dock.click()
    await expect.poll(dockState).not.toBe(before)
    await dock.click()
    await remote.click()
    await expect(page.getByRole('dialog', { name: /mobile remote/i })).toBeVisible()
  })

  test('actual titlebar keeps the run button and indicators apart in both themes', async ({ page }) => {
    await page.goto('/?runOrbs=1&titlebar=1')
    const run = page.locator('[data-id="run-project"]')
    await expect(page.locator('.janus-run-orb[data-workspace-id="workspace-1"]')).toBeVisible()
    await expect(page.locator('.janus-run-orb-name')).toHaveCount(0)
    const activeMark = page.locator('.janus-run-orb[data-workspace-id="workspace-1"] .janus-run-orb-dot')
    await expect(activeMark).toHaveCSS('width', '3px')
    await expect(activeMark).toHaveCSS('height', '16px')
    await page.locator('.janus-run-orb[data-workspace-id="workspace-2"]').hover()
    await expect(page.getByRole('tooltip')).toContainText('Workspace Two')
    await page.mouse.move(0, 80)
    for (const theme of ['dark', 'planche']) {
      await page.evaluate(theme => (window as any).__applyRunTheme(theme), theme)
      for (const width of [1280, 900, 720]) {
        await page.setViewportSize({ width, height: 720 })
        await expect(run).toBeVisible()
        const runBox = await run.boundingBox()
        const chipsBox = await page.locator('.janus-run-orbs').boundingBox()
        const islandBox = await page.locator('.janus-island-shell').boundingBox()
        expect(islandBox!.x).toBe((await page.locator('.workbench-titlebar-end').boundingBox())!.x)
        expect(islandBox!.x + islandBox!.width).toBeLessThan(chipsBox!.x)
        expect(chipsBox!.x + chipsBox!.width).toBeLessThan(runBox!.x)
        expect(runBox!.x + runBox!.width).toBeLessThanOrEqual(width - 8)
        await page.screenshot({ path: `artifacts/run-controls-${theme}-${width}.png` })
      }
    }
  })
})
