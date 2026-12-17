import { expect, test, type Page } from '@playwright/test'

const preferenceKey = 'janusx-workspace-sidebar'
const collapse = async (page: Page) => {
  await page.getByRole('button', { name: '收起工作区侧栏', exact: true }).click()
  await page.locator('.workbench-sidebar-slot').evaluate(async node => {
    await Promise.all(node.getAnimations({ subtree: true })
      .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => undefined)))
  })
}
const saved = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).state, preferenceKey)

test('expanded sidebar scales with the workbench and floats below 1100px', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/onboarding.html?existing')
  const panel = page.locator('.workspace-sidebar')
  const slot = page.locator('.workbench-sidebar-slot')
  await slot.evaluate(slot => {
    window.addEventListener('resize', () => {
      // Sample the new viewport before a ResizeObserver/React round trip can catch up.
      slot.setAttribute('data-resize-sample', `${innerWidth}:${slot.getBoundingClientRect().width}`)
    })
  })
  for (const [windowWidth, sidebarWidth] of [[1100, 216], [1280, 240], [1440, 270], [1920, 280], [1280, 240]]) {
    await page.setViewportSize({ width: windowWidth, height: 800 })
    await expect(slot).toHaveAttribute('data-resize-sample', `${windowWidth}:${sidebarWidth}`)
    await expect(panel).toHaveCSS('width', `${sidebarWidth}px`)
    await expect(slot).toHaveCSS('width', `${sidebarWidth}px`)
  }

  await page.setViewportSize({ width: 1099, height: 800 })
  await expect(slot).toHaveCSS('width', '0px')
  await page.locator('[aria-controls="workspace-sidebar-content"]').click()
  await expect(panel).not.toHaveAttribute('inert', '')
  await expect(panel).toHaveCSS('width', '198px')
  await expect(panel).toHaveCSS('border-radius', '10px')
  await expect(slot).toHaveCSS('width', '0px')
})

test('the sidebar fades into the workspace along its left edge and both corners', async ({ page }) => {
  await page.goto('/onboarding.html?existing&theme=dark')
  const shell = page.locator('.workbench-shell')
  const slot = (await page.locator('.workbench-sidebar-slot').boundingBox())!
  const edge = slot.x + slot.width
  // A contrasting backdrop makes any gap between the two material layers visible.
  await shell.evaluate(node => {
    node.style.background = 'magenta'
    node.style.setProperty('--workbench-material', 'teal')
  })
  for (const glass of [false, true]) {
    await shell.evaluate((node, glass) => {
      document.documentElement.dataset.sidebarMaterial = 'native'
      node.toggleAttribute('data-sidebar-glass', glass)
      node.style.setProperty('--sidebar-transparency', glass ? '50%' : '0%')
    }, glass)
    const strip = await page.screenshot({ clip: { x: edge - 8, y: 0, width: 16, height: page.viewportSize()!.height } })
    const pixels = await page.evaluate(async png => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + png
      await image.decode()
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      // Teal has more green than the dark canvas or the magenta backdrop.
      const green = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[1]
      return [3, image.height - 4, 30].map(y => {
        const edge = y === 30 ? 8 : 12
        return [green(0, y), green(edge - 3, y), green(edge - 1, y), green(15, y)]
      })
    }, strip.toString('base64'))
    for (const [sidebar, inner, outer, canvas] of pixels) {
      expect(sidebar).toBeGreaterThan(inner)
      expect(inner).toBeGreaterThan(outer)
      expect(outer).toBeGreaterThan(canvas)
    }
  }
})

test('collapsed project children leave the tab order and the sidebar toggle retains focus', async ({ page }) => {
  await page.goto('/sidebar.html')
  await page.locator('.workspace-sidebar__expanded .ws').first().locator('button').first().focus()
  for (let index = 0; index < 10; index++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => !!document.activeElement?.closest('[aria-hidden="true"], [inert]'))).toBe(false)
  }
  await page.getByRole('button', { name: '收起工作区侧栏' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '展开工作区侧栏' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '收起工作区侧栏' })).toBeFocused()
})

test('wide folding moves the material edge and retains working controls and the loaded tree', async ({ page }) => {
  await page.goto('/sidebar.html?grouped')
  const panel = page.locator('aside')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const triggerPosition = await trigger.boundingBox()
  const panelIcon = trigger.locator('.lucide-panel-left')
  const paneFill = panelIcon.locator('.workbench-panel-toggle-fill')
  await expect(paneFill).toBeVisible()
  await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const sample = await panel.evaluate(async panel => {
    const slot = panel.closest('.workbench-sidebar-slot')!
    const shell = panel.closest('.workbench-shell')!
    const main = document.querySelector('[data-terminal-drop-target]')!
    const tree = panel.querySelector('.ws')
    const geometry = () => ({
      width: panel.getBoundingClientRect().width, main: main.getBoundingClientRect().left - slot.getBoundingClientRect().left,
      material: Number.parseFloat(getComputedStyle(shell, '::before').width),
    })
    const initial = geometry()
    document.querySelector<HTMLButtonElement>('[aria-controls="workspace-sidebar-content"]')!.click()
    await new Promise(requestAnimationFrame)
    const fold = slot.getAnimations().find(a => (a as CSSTransition).transitionProperty === '--sidebar-fold')!
    fold.pause()
    fold.currentTime = Number(fold.effect!.getTiming().duration) / 2
    const middle = geometry()
    fold.finish()
    const final = geometry()
    return { initial, middle, final, retained: tree === panel.querySelector('.ws') }
  })
  expect(sample.middle.width).toBeGreaterThan(48)
  expect(sample.middle.width).toBeLessThan(sample.initial.width)
  expect(Math.abs(sample.middle.main - sample.middle.material)).toBeLessThan(.1)
  expect(sample.final).toEqual({ width: 48, main: 48, material: 48 })
  expect(sample.retained).toBe(true)
  expect(await trigger.boundingBox()).toEqual(triggerPosition)
  await expect(panelIcon).toBeVisible()
  await expect(paneFill).toBeHidden()
  await trigger.hover()
  await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(panel).not.toHaveAttribute('inert', '')
  await expect(panel.locator('.workspace-sidebar__expanded')).toHaveAttribute('inert', '')
  await expect(panel.getByRole('button', { name: 'Development', exact: true })).toHaveCount(0)
  const history = panel.getByRole('button', { name: '会话历史', exact: true })
  await history.hover()
  await expect(page.getByRole('tooltip')).toHaveText('会话历史')
  await history.click()
  await expect(history).toHaveAttribute('aria-current', 'page')
  await panel.locator('[data-id="tool-menu"]').click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  const rail = (await panel.boundingBox())!
  expect((await menu.boundingBox())!.x).toBeCloseTo(rail.x + rail.width + 6, 0)
  await page.keyboard.press('Escape')
  await panel.locator('[data-settings-trigger]').click()
  await expect(panel.locator('[data-settings-trigger]')).toHaveAttribute('aria-current', 'page')
  await expect(panel).toHaveAttribute('data-compact', 'true')
})

test('a stalled first fold and reopen settle without another click', async ({ page }) => {
  await page.goto('/sidebar.html?grouped')
  const slot = page.locator('.workbench-sidebar-slot')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const full = await slot.evaluate(node => node.getBoundingClientRect().width)
  for (const collapsed of [true, false]) {
    const stalled = await slot.evaluate(async node => {
      document.querySelector<HTMLButtonElement>('[aria-controls="workspace-sidebar-content"]')!.click()
      await new Promise(requestAnimationFrame)
      const fold = node.getAnimations().find(a => a instanceof CSSTransition && a.transitionProperty === '--sidebar-fold')!
      fold.pause()
      fold.currentTime = Number(fold.effect!.getTiming().duration) * .35
      return node.getBoundingClientRect().width
    })
    expect(stalled).toBeGreaterThan(48)
    expect(stalled).toBeLessThan(full)
    await expect(trigger).toHaveAttribute('aria-expanded', String(!collapsed))
    expect((await saved(page)).sidebarCollapsed).toBe(collapsed)
    const target = collapsed ? 48 : full
    await expect(slot).toHaveCSS('width', `${target}px`, { timeout: 1200 })
    const main = await page.locator('[data-terminal-drop-target]').boundingBox()
    expect(main!.x - (await slot.boundingBox())!.x).toBe(target)
  }
})

test('reversing a moving fold continues from the current width and reduced motion settles immediately', async ({ page }) => {
  await page.goto('/sidebar.html')
  const slot = page.locator('.workbench-sidebar-slot')
  const samples = await slot.evaluate(async slot => {
    const toggle = document.querySelector<HTMLButtonElement>('[aria-controls="workspace-sidebar-content"]')!
    const width = () => slot.getBoundingClientRect().width
    const full = width()
    toggle.click()
    await new Promise(requestAnimationFrame)
    const fold = slot.getAnimations()[0]
    fold.pause()
    fold.currentTime = Number(fold.effect!.getTiming().duration) / 2
    const before = width()
    toggle.click()
    // A layout read observes the reversing transition before its clock advances.
    const after = width()
    await new Promise(requestAnimationFrame)
    await Promise.allSettled(slot.getAnimations().map(a => a.finished))
    return { full, before, after, end: width() }
  })
  expect(samples.before).toBeGreaterThan(48)
  expect(samples.before).toBeLessThan(samples.full)
  expect(Math.abs(samples.before - samples.after)).toBeLessThan(1)
  expect(samples.end).toBe(samples.full)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: '收起工作区侧栏' }).click()
  await expect(slot).toHaveCSS('width', '48px')
  await expect(page.locator('.workspace-sidebar__expanded')).toHaveCSS('transition-property', 'none')
  await expect(page.locator('.workbench-panel-toggle-fill')).toHaveCSS('transition-property', 'none')
})

test('a saved compact sidebar first loads the tree on demand and keeps an in-flight listing across toggles', async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify({ state: {
    sidebarCollapsed: true, expandedWorkspaceIds: ['ws-2'],
  }, version: 0 })), preferenceKey)
  await page.goto('/sidebar.html')
  await expect(page.locator('aside')).toHaveAttribute('data-compact', 'true')
  await expect(page.locator('.workspace-sidebar__expanded .ws')).toHaveCount(0)
  const calls: string[] = []
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.exposeFunction('readColdProject', (id: string) => {
    calls.push(id)
    if (id === 'ws-2') return pending
  })
  await page.evaluate(() => {
    const list = window.electron.worktree.list
    window.electron.worktree.list = async (id, path) => {
      await (window as Window & { readColdProject(id: string): Promise<void> }).readColdProject(id)
      return list(id, path)
    }
  })
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  await trigger.click()
  const project = page.locator('#workspace-terminals-ws-2')
  const placeholder = project.getByRole('status')
  await expect(placeholder).toHaveText('加载中…')
  expect(await placeholder.evaluate(el => getComputedStyle(el, '::after').animationName)).not.toBe('none')
  await trigger.click()
  await trigger.click()
  release()
  await expect(project.getByText('暂无终端')).toBeVisible()
  await expect(project.getByRole('status')).toHaveCount(0)
  expect(calls).toEqual(['ws-2'])
})

test('overflowing workspace lists use neutral scrollbar thumbs in docked and floating sidebars', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 480 })
  for (const theme of ['dark', 'planche', 'white']) {
    await page.goto(`/sidebar.html?many&theme=${theme}`)
    await page.mouse.move(600, 240)
    await expect(page.locator('.workspace-sidebar__expanded .ws')).toHaveCount(24)
    const list = page.locator('.workspace-sidebar__expanded > [data-jx-scroll-area]')
    for (const width of [1100, 1000]) {
      await page.setViewportSize({ width, height: 480 })
      if (width < 1100) await page.locator('[aria-controls="workspace-sidebar-content"]').click()
      const colors = await list.evaluate(node => {
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'color-mix(in srgb, var(--interaction-accent) 42%, transparent)'
        node.append(probe)
        const colors = {
          actual: getComputedStyle(node, '::-webkit-scrollbar-thumb').backgroundColor,
          neutral: getComputedStyle(probe).backgroundColor,
        }
        probe.remove()
        return colors
      })
      expect(colors.actual).toBe(colors.neutral)
      expect(await list.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
    }
    await page.setViewportSize({ width: 1100, height: 480 })
  }
})

test('remembers all three folding levels and prunes removed projects and groups', async ({ page }) => {
  await page.goto('/sidebar.html?grouped')
  await page.locator('.workspace-sidebar__expanded .ws').first().locator('button').first().click()
  await page.getByRole('button', { name: 'Development', exact: true }).click()
  await collapse(page)
  await page.reload()
  await expect(page.locator('aside')).toHaveAttribute('data-collapsed', 'true')
  await page.getByRole('button', { name: '展开工作区侧栏' }).click()
  await expect(page.getByRole('button', { name: 'Development', exact: true })).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Development', exact: true }).click()
  await expect(page.locator('[data-sidebar-terminal="review"]')).toBeVisible()
  await page.getByRole('button', { name: 'Development', exact: true }).click()
  await page.evaluate(() => {
    const fixture = (window as unknown as { sidebarFixture: { removeWorkspace: (id: string) => void } }).sidebarFixture
    fixture.removeWorkspace('ws-0'); fixture.removeWorkspace('ws-1')
  })
  expect(await saved(page)).toMatchObject({ expandedWorkspaceIds: [], collapsedGroupIds: [] })
})

test('the folder stack reverses with its members and releases them when closed', async ({ page }) => {
  await page.goto('/sidebar.html?grouped&many&groupSize=20')
  const group = page.getByRole('button', { name: 'Development', exact: true })
  const members = page.locator('#workspace-group-members-development')
  const flap = group.locator('svg path').last()
  await expect(group).toHaveAttribute('aria-controls', 'workspace-group-members-development')
  await expect(members.locator('.ws')).toHaveCount(20)
  await expect(flap).not.toHaveCSS('transform', 'none')
  await group.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(members).toHaveAttribute('inert', '')
  await expect(group).toHaveAccessibleDescription('包含正在分屏显示的终端')
  const collapsedFolderColor = await group.locator('svg').evaluate(node => getComputedStyle(node).color)
  await page.keyboard.press('ArrowRight')
  await expect(group).toBeFocused()
  await expect(group.locator('svg')).not.toHaveCSS('color', collapsedFolderColor)
  await expect(members).toHaveCSS('opacity', '1')
  await expect(members.locator('.ws')).toHaveCount(20)
  await group.locator('svg').click()
  await expect(flap).toHaveCSS('transform', 'none')
  await expect(members).toHaveCSS('height', '0px')
  await expect(members.locator('.ws')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.keyboard.press('Space')
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await expect(flap).toHaveCSS('transition-property', 'none')
  await expect(members).toHaveCSS('transition-property', 'none')
  await expect(members.locator('.ws[aria-current=true]')).toContainText('JanusX')
})

test('opening a cold group shows members immediately and replaces its loading row when the listing arrives', async ({ page }) => {
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify({ state: {
    collapsedGroupIds: ['development'], expandedWorkspaceIds: ['ws-2'],
  }, version: 0 })), preferenceKey)
  await page.goto('/sidebar.html?grouped&groupSize=3')
  const group = page.getByRole('button', { name: 'Development', exact: true })
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  let finish!: () => void
  const listing = new Promise<void>(resolve => { finish = resolve })
  await page.exposeFunction('waitForListing', () => listing)
  await page.evaluate(() => {
    const list = window.electron.worktree.list
    window.electron.worktree.list = async (id, path) => {
      if (id === 'ws-2') await (window as Window & { waitForListing(): Promise<void> }).waitForListing()
      return list(id, path)
    }
  })
  await group.click()
  const children = page.locator('#workspace-terminals-ws-2')
  await expect(page.locator('#workspace-group-members-development .ws')).toHaveCount(3)
  await expect(children.getByRole('status')).toHaveText('加载中…')
  await expect(children.getByText('暂无终端')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await children.getByRole('status').evaluate(el => getComputedStyle(el, '::after').animationName)).toBe('none')
  finish()
  await expect(children.getByText('暂无终端')).toBeVisible()
  await expect(children.getByRole('status')).toHaveCount(0)
})

test('a closed folder stack accepts a dropped workspace and keeps its rename menu', async ({ page }) => {
  await page.goto('/sidebar.html?grouped&en')
  const group = page.getByRole('button', { name: 'Development', exact: true })
  const members = page.locator('#workspace-group-members-development')
  await group.click()
  await expect(members.locator('.ws')).toHaveCount(0)
  await page.locator('.workspace-sidebar__expanded .ws').filter({ hasText: 'Documentation' }).dragTo(group)
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  await group.click({ button: 'right' })
  await page.getByRole('button', { name: 'Rename group…' }).click()
  const name = page.getByRole('textbox', { name: 'Group name' })
  await name.fill('Projects')
  await name.press('Enter')
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toHaveAttribute('aria-expanded', 'true')
  await expect(members.locator('.ws')).toHaveCount(3)
  await expect(members.locator('.ws[aria-current=true]')).toContainText('JanusX')
})

for (const theme of ['dark', 'planche', 'white']) {
  test(`group rename matches the conversation text selection in ${theme}`, async ({ page }) => {
    await page.goto(`/codex-conversation.html?initialView=conversation&theme=${theme}`)
    const composer = page.getByRole('combobox', { name: 'Message Codex', exact: true })
    const selectionBackground = (el: Element) => getComputedStyle(el, '::selection').backgroundColor
    const expected = await composer.evaluate(selectionBackground)

    await page.goto(`/sidebar.html?grouped&en&theme=${theme}`)
    await page.getByRole('button', { name: 'Development', exact: true }).click({ button: 'right' })
    await page.getByRole('button', { name: 'Rename group…' }).click()
    const name = page.getByRole('textbox', { name: 'Group name' })
    await expect(name).toBeFocused()
    expect(await name.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe('Development')
    expect(await name.evaluate(selectionBackground)).toBe(expected)
  })
}

test('each narrow click toggles the full tree above an unchanged workspace', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 480 })
  await page.goto('/sidebar.html?many')
  const panel = page.locator('aside')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const main = page.locator('[data-terminal-drop-target]')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  const before = await main.boundingBox()
  await trigger.hover()
  await expect(page.getByRole('tooltip')).toHaveText('展开工作区侧栏')
  await expect(panel).toHaveAttribute('inert', '')
  await trigger.click()
  await expect(trigger).toHaveAccessibleName('收起工作区侧栏')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).not.toHaveAttribute('inert', '')
  await panel.locator('.ws').first().hover()
  const add = page.getByRole('button', { name: '添加工作区', exact: true })
  const position = await add.boundingBox()
  const last = panel.locator('.ws').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  expect(await add.boundingBox()).toEqual(position)
  expect(await main.boundingBox()).toEqual(before)
  await page.mouse.move(800, 350)
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toHaveAttribute('inert', '')
  await page.setViewportSize({ width: 1280, height: 480 })
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect((await main.boundingBox())!.x).toBeGreaterThan(0)
})

test('narrow keyboard and outside dismissal preserve the wide-window preference', async ({ page }) => {
  await page.goto('/sidebar.html')
  await collapse(page)
  await page.setViewportSize({ width: 1000, height: 680 })
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const panel = page.locator('aside')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await trigger.focus()
  await trigger.press('Enter')
  await expect(panel.getByRole('button', { name: '新建会话', exact: true })).toBeFocused()
  await expect(panel).toHaveCSS('transition-property', 'none')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(panel).toHaveAttribute('inert', '')
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await page.locator('[data-terminal-drop-target]').click({ position: { x: 600, y: 100 } })
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await page.setViewportSize({ width: 1280, height: 680 })
  await expect(panel).not.toHaveAttribute('data-floating')
  await expect(panel).toHaveAttribute('data-compact', 'true')
  await expect(panel.locator('.workspace-sidebar__expanded')).toHaveAttribute('inert', '')
  expect(await saved(page)).toMatchObject({ sidebarCollapsed: true })
})

test('a floating project menu handles Escape before the sidebar and keyboard focus can leave it', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 580 })
  await page.goto('/sidebar.html')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  const panel = page.locator('aside')
  await trigger.focus()
  await trigger.press('Enter')
  await panel.locator('.ws').first().getByRole('button', { name: '更多操作' }).click()
  const menu = page.getByRole('dialog', { name: '更多操作', exact: true })
  await expect(menu).toBeVisible()
  await menu.hover()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const settings = panel.locator('[data-settings-trigger]')
  await settings.focus()
  await page.keyboard.press('Tab')
  await expect(panel).toHaveAttribute('inert', '')
})

test('selecting a background terminal from the floating tree restores its tab and dismisses the overlay', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 580 })
  await page.goto('/sidebar.html')
  const trigger = page.locator('[aria-controls="workspace-sidebar-content"]')
  await trigger.click()
  await page.locator('.workspace-sidebar__expanded .ws').nth(1).locator('button').first().click()
  const terminal = page.locator('[data-sidebar-terminal="background"]')
  await terminal.click()
  await expect(page.locator('[data-selected-terminal]')).toHaveText('background')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
})

test('adds and activates a workspace from the floating sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 580 })
  await page.goto('/sidebar.html')
  await page.locator('[aria-controls="workspace-sidebar-content"]').click()
  await page.evaluate(() => {
    delete (window.electron as { workspaceRuntime?: unknown }).workspaceRuntime
    window.electron.dialog.openDirectory = async () => ({ canceled: false, filePaths: ['C:/projects/Added'] })
    window.electron.workspace.create = async input => ({ id: 'added', name: input.name, path: input.path, clis: [], layout: { mode: 'tabs', positions: [] }, createdAt: '' })
  })
  await page.getByRole('button', { name: '添加工作区', exact: true }).click()
  await expect(page.locator('.ws[aria-current="true"]')).toContainText('Added')
})
