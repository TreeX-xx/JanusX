import { electron, expect, test, visibleDesktopStep, type ElectronApplication, type Locator, type Page } from './fixtures/desktop-test'
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, truncate, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import type { ProjectAPI } from '../../src/shared/ipc/project'
import type { TerminalAPI } from '../../src/shared/ipc/terminal'
import type { WorkspaceAPI } from '../../src/shared/ipc/workspace'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import { verifyWindowsCompositedGlass } from './fixtures/win32-composited-glass'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import type { BrowserAPI } from '../../src/shared/ipc/browser'

interface DesktopAPI {
  browser: BrowserAPI
  system: { setLanguage(language: string): Promise<void> }
  project: ProjectAPI
  terminal: TerminalAPI
  workspace: WorkspaceAPI
}

type DesktopWindow = Window & { electron: DesktopAPI }
type ElectronProcess = ReturnType<ElectronApplication['process']>

const PROCESS_EXIT_TIMEOUT = 5_000

async function clickAndSampleSessionEntry(button: Locator, selector: string) {
  const sample = await button.evaluate(async (row, selector) => {
    (row as HTMLElement).click()
    await new Promise<number>(resolve => requestAnimationFrame(resolve))
    const animations = document.getAnimations().filter(animation => animation.id === 'session-navigation')
    if (!animations.length) return null
    const animation = animations[0]
    const effect = animation.effect as KeyframeEffect
    const target = effect.target
    if (animations.length !== 1 || !target?.matches(selector)) throw new Error('Unexpected navigation animation target')
    const duration = Number(effect.getTiming().duration)
    animation.currentTime = duration * 0.2 // Sample while the blur is at its peak.
    const filter = getComputedStyle(target).filter
    animation.finish()
    return { filter, duration }
  }, selector)
  if (!sample) return null
  expect(sample.duration).toBe(240)
  return sample.filter
}

test('first-run learning uses the workspace picker, real shells and embedded preview in a short window', async ({}, info) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'janusx-learning-')))
  const project = join(root, 'Demo')
  let app: ElectronApplication | undefined
  try {
    await mkdir(project)
    await writeFile(join(project, 'README.md'), '# Demo\n\nA file for the getting started guide.\n')
    app = await electron.launch({
      args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')],
      env: createDesktopTestEnv(root),
    })
    const page = await app.firstWindow()
    await page.locator('[data-session-launcher] [data-onboarding=learning]').waitFor()
    await page.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await (await app.browserWindow(page)).evaluate(win => win.setSize(1100, 600))
    // Only replace the OS-specific folder dialog. WorkspaceImport and the IPC bridge are real.
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, project)
    await page.reload()
    const tour = page.locator('[data-onboarding-step]')
    const press = (name: string) => tour.getByRole('button', { name, exact: true }).click()
    const launch = () => page.locator('[data-session-launcher]:visible').getByRole('button', { name: '启动会话', exact: true }).click()
    await page.locator('[data-session-launcher] [data-onboarding=learning]').click()
    await page.getByRole('button', { name: '开始学习', exact: true }).click()
    await press('选择项目文件夹')
    await page.getByRole('button', { name: '选择文件夹', exact: true }).click()
    await press('下一步')
    await launch()
    await press('下一步')
    await press('新建会话')
    await launch()
    await expect(tour.getByRole('button', { name: '并排显示' })).toBeVisible()
    const sessions = page.locator('.workspace-sidebar [data-sidebar-terminal]')
    const panes = page.locator('[data-pane-region=project] [data-pane-id]:visible')
    await expect(sessions).toHaveCount(2)
    await expect(page.locator('[data-guide-target]')).toBeVisible()
    await page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().filter(a => a.id === 'session-navigation').map(a => a.finished))
    })
    await page.screenshot({ path: info.outputPath('learning-split.png') })
    await sessions.last().dragTo(panes.first(), { targetPosition: { x: 10, y: 110 } })
    await expect(panes).toHaveCount(2)
    await press('下一步')
    await press('打开文件工具')
    await page.getByText('README.md', { exact: true }).dblclick()
    await expect(page.locator('[data-editor-host=embedded]')).toContainText('A file for the getting started guide.')
    await expect(tour.getByRole('button', { name: '下一步' })).toBeEnabled()
    await expect(page.locator('[data-onboarding=file-tree]')).toBeHidden()
    await page.screenshot({ path: info.outputPath('learning-preview.png') })
    await press('下一步')
    await press('打开会话历史')
    await expect(page.locator('.workbench-history input')).toBeVisible()
    await press('结束学习')
    await expect(page.getByText('本轮已验证 5 项，跳过 0 项。')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1')
    await page.screenshot({ path: info.outputPath('learning-complete.png') })
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('the session launcher starts in the selected checkout and preserves it across settings', async ({}, info) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'janusx-workbench-ui-')))
  const project = join(root, 'JanusX')
  const checkout = join(root, 'preview')
  const profile = join(root, 'profile')
  let app: ElectronApplication | undefined
  try {
    await mkdir(project)
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(join(profile, 'janusx', 'config.json'), JSON.stringify({ theme: 'dark', themeMigratedToSlate: true }))
    execFileSync('git', ['init', '-b', 'main', project])
    execFileSync('git', ['-C', project, '-c', 'user.name=JanusX', '-c', 'user.email=ui@example.invalid', 'commit', '--allow-empty', '-m', 'Workspace'])
    execFileSync('git', ['-C', project, 'worktree', 'add', '-b', 'dev', checkout])
    app = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + profile], env: createDesktopTestEnv(root) })
    const page = await app.firstWindow()
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    // First use must keep the real sidebar available before a workspace exists.
    const footer = page.locator('[data-settings-trigger]')
    await footer.click()
    await expect(page.locator('[data-workbench-settings]')).toBeVisible()
    await footer.click()
    await expect(page.locator('[data-workbench-settings]')).toHaveCount(0)
    await page.evaluate(async path => {
      await window.electron.system.setLanguage('zh-CN')
      await window.electron.workspace.create({ name: 'JanusX', path })
    }, project)
    await page.reload()
    const sidebar = page.locator('.workspace-sidebar')
    await sidebar.locator('.ws').filter({ hasText: 'JanusX' }).click()
    const launcher = page.locator('[data-session-launcher]:visible')
    await expect(page.locator('.workbench-location')).toBeEmpty()
    const branch = launcher.getByRole('combobox', { name: '切换分支' })
    await expect(branch.locator('svg')).toHaveCount(1)
    const fork = branch.locator('svg > g')
    const foldedPose = await fork.evaluate(element => getComputedStyle(element).transform)
    await branch.press('ArrowDown')
    await expect(branch).toHaveAttribute('aria-expanded', 'true')
    await expect(fork).not.toHaveCSS('transform', foldedPose)
    await page.getByRole('option', { name: 'dev', exact: true }).click()
    await expect(fork).toHaveCSS('transform', foldedPose)
    await expect(branch).toContainText('dev')
    const start = launcher.getByRole('button', { name: '启动会话', exact: true })
    await expect(launcher.getByRole('textbox')).toHaveCount(0)
    const view = launcher.getByRole('combobox', { name: '启动视图' })
    await expect(view.locator('.jx-select-arrow')).toBeVisible()
    await view.click()
    await page.getByRole('option', { name: '对话', exact: true }).click()
    await expect(launcher.getByRole('textbox')).toHaveCount(0)
    await expect(sidebar.locator('[data-sidebar-terminal]')).toHaveCount(0)
    await expect(start).toBeEnabled()
    const settings = page.locator('[data-workbench-settings]')
    const trigger = sidebar.locator('[data-settings-trigger]')
    const settleMark = () => trigger.evaluate(async element => {
      await Promise.allSettled(element.getAnimations({ subtree: true }).map(animation => animation.finished))
    })
    await trigger.click()
    await expect(settings).toBeVisible()
    await expect(settings.locator('[data-tab=usage]')).toHaveAttribute('aria-current', 'page')
    await expect(sidebar).toBeVisible()
    await expect(page.locator('[aria-modal=true]:visible')).toHaveCount(0)
    await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const island = page.locator('.janus-island-cluster')
    await expect(island).toBeVisible()
    await expect.poll(() => island.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.left / innerWidth
    })).toBeGreaterThan(.75)
    await expect(island.locator('.janus-island[data-mode=order] .janus-companion')).toHaveCSS('width', '32px')
    await settleMark()
    await page.screenshot({ path: info.outputPath('settings.png') })
    await settings.locator('[data-tab=general]').click()
    await settings.getByRole('button', { name: '界面语言', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(settings).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings).toHaveCount(0)
    await expect(branch).toContainText('dev')
    await expect(view).toContainText('对话')
    await launcher.getByRole('combobox', { name: '选择终端' }).click()
    const icons = page.getByRole('listbox').locator('[data-preset]')
    expect(await icons.count()).toBeGreaterThan(1)
    for (const size of await icons.evaluateAll(elements => elements.map(el => {
      const icon = el.getBoundingClientRect()
      const row = el.closest('[role=option]')!.getBoundingClientRect()
      return { width: icon.width, height: icon.height, offset: Math.abs(icon.y + icon.height / 2 - row.y - row.height / 2) }
    }))) {
      expect(size.width).toBe(14)
      expect(size.height).toBe(14)
      expect(size.offset).toBeLessThanOrEqual(1)
    }
    await settleMark()
    await page.screenshot({ path: info.outputPath('terminal-picker.png') })
    await page.getByRole('option', { name: /Zsh|Bash|PowerShell/i }).first().click()
    await expect(view).toHaveCount(0)
    const createdPath = page.evaluate(() => new Promise<string>(resolve => {
      const unsubscribe = window.electron.terminal.onCreated(event => { unsubscribe(); resolve(event.cwd) })
    }))
    await start.press('Enter')
    expect(await createdPath).toBe(checkout)
    await expect(sidebar.locator('[data-sidebar-terminal]')).toHaveCount(1)
    await expect(page.locator('#right-tool-rail-sessions')).toHaveCount(0)
    const terminal = sidebar.locator('[data-sidebar-terminal]').first()
    await expect(terminal).toBeVisible()
    const terminalId = await terminal.getAttribute('data-sidebar-terminal')
    await expect(terminal.locator('[data-preset=shell]')).toBeVisible()
    await trigger.click()
    await terminal.click()
    await expect(settings).toHaveCount(0)
    await expect(terminal).toHaveAttribute('data-sidebar-terminal', terminalId!)
    await expect(terminal).toHaveAttribute('aria-current', 'true')
    const projectPane = page.locator('[data-pane-region="project"] [data-pane-id]:visible')
    await expect(projectPane).toHaveCSS('background-color', 'rgb(0, 0, 0)')
    await expect(projectPane.locator('.xterm-scrollable-element')).toHaveCSS('background-color', 'rgb(0, 0, 0)')
    const strips = projectPane.locator('[data-tab-strip]')
    const endSession = page.locator('.workbench-location').getByRole('button', { name: '结束当前会话，长按确认' })
    const sidebarToggle = page.locator('.workbench-titlebar [aria-controls="workspace-sidebar-content"]')
    await expect(strips).toHaveCount(0)
    await expect(endSession).toBeVisible()
    const original = await projectPane.locator('.xterm-screen').elementHandle()
    if (!original) throw new Error('Expected the running terminal screen')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const sessionTarget = `[data-session-terminal="${terminalId}"]`
    const newSession = sidebar.getByRole('button', { name: '新建会话', exact: true })
    expect(await clickAndSampleSessionEntry(newSession, '[data-session-launcher]')).toBeNull()
    await expect(launcher).toHaveAttribute('data-session-launcher', 'compact')
    await page.keyboard.press('Escape')
    await expect(projectPane.locator('.xterm-helper-textarea')).toBeFocused()
    const historyRow = sidebar.getByRole('button', { name: '会话历史', exact: true })
    await historyRow.click()
    await expect(page.locator('.workbench-history [data-refresh-content]')).toBeVisible()
    const historyBack = page.getByRole('button', { name: '返回工作区', exact: true })
    await historyBack.click()
    await expect(projectPane.locator('.xterm-helper-textarea')).toBeFocused()
    const entries = [
      [historyRow, '.workbench-history [data-refresh-content]'],
      [terminal, sessionTarget],
    ] as const
    for (const [row, target] of entries) {
      expect(await clickAndSampleSessionEntry(row, target)).toContain('blur(7px)')
      expect(await clickAndSampleSessionEntry(row, target)).toContain('blur(7px)')
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-memory-saver', '')
    expect(await clickAndSampleSessionEntry(terminal, sessionTarget)).toBeNull()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(page.locator('html')).not.toHaveAttribute('data-memory-saver', '')
    await trigger.click()
    await settings.locator('[data-tab=appearance]').click()
    const memorySaver = settings.getByRole('switch', { name: '轻量模式' })
    await memorySaver.check()
    await expect(page.locator('html')).toHaveAttribute('data-memory-saver', '')
    await expect(memorySaver).toBeEnabled()
    await expect(memorySaver).toBeChecked()
    await page.screenshot({ path: info.outputPath('memory-saver-settings.png'), animations: 'disabled' })
    await trigger.click()
    for (const [row, target] of entries) expect(await clickAndSampleSessionEntry(row, target)).toBeNull()
    expect(await original.evaluate(el => el.isConnected)).toBe(true)
    await page.evaluate(() => window.electron.theme.updatePreferences({ memorySaver: false }))
    expect(await clickAndSampleSessionEntry(terminal, sessionTarget)).toContain('blur(7px)')
    const contentOffset = () => projectPane.evaluate(pane => {
      const content = Array.from(pane.children).find(el => el.querySelector('.xterm-screen'))!
      return content.getBoundingClientRect().top - pane.getBoundingClientRect().top
    })
    await expect.poll(contentOffset).toBe(0)
    await endSession.press('Enter')
    await expect(endSession).toBeFocused()
    await expect(page.getByRole('menu', { name: '会话操作' })).toHaveCount(0)
    await newSession.click()
    await start.click()
    const sessions = sidebar.locator('[data-sidebar-terminal]')
    await expect(sessions).toHaveCount(2)
    await expect(strips).toHaveCount(0)
    const firstSession = sidebar.locator(`[data-sidebar-terminal="${terminalId}"]`)
    const other = sessions.and(sidebar.locator(`:not([data-sidebar-terminal="${terminalId}"])`))
    await firstSession.click()
    await expect(firstSession).toHaveAttribute('aria-current', 'true')
    await sidebarToggle.click()
    await expect(strips).toHaveCount(0)
    await projectPane.locator('[data-pane-drag-handle]').click()
    const choices = page.getByRole('menuitemradio')
    await expect(choices).toHaveCount(2)
    await page.getByRole('menuitemradio', { checked: true }).click()
    await expect(endSession).toHaveCount(0)
    await expect.poll(contentOffset).toBe(28)
    await sidebarToggle.click()
    await expect(strips).toHaveCount(0)
    expect(await original.evaluate(el => el.isConnected && el.checkVisibility({ checkVisibilityCSS: true }))).toBe(true)
    await other.dragTo(projectPane, { targetPosition: { x: 10, y: 160 } })
    const headings = projectPane.locator('[data-pane-heading]')
    await expect(headings).toHaveCount(2)
    await expect(strips).toHaveCount(0)
    await expect(headings.first()).toHaveCSS('height', '28px')
    await expect(page.locator('[data-session-name]')).toBeHidden()
    await expect(endSession).toHaveCount(0)
    expect(await clickAndSampleSessionEntry(firstSession, sessionTarget)).toContain('blur(7px)')
    await historyRow.click()
    await historyBack.press('Enter')
    await expect(headings).toHaveCount(2)
    await expect(page.locator(sessionTarget).locator('.xterm-helper-textarea')).toBeFocused()
    const firstHeading = projectPane.locator(`[data-pane-drag-handle="terminal:${terminalId}"]`)
    await firstHeading.press('Enter')
    const paneMenu = page.getByRole('menu', { name: '窗格操作' })
    await expect(paneMenu.getByRole('menuitem', { name: 'Codex Live' })).toHaveCount(0)
    await expect(paneMenu.getByRole('menuitemradio')).toHaveCount(0)
    const firstPane = firstHeading.locator('xpath=ancestor::section[@data-pane-id]')
    await expect(firstPane).toHaveAttribute('data-focused', 'true')
    await expect(firstSession).toHaveAttribute('aria-current', 'true')
    const targetPaneId = await firstPane.getAttribute('data-pane-id')
    await paneMenu.getByRole('menuitem', { name: '在此窗格新建会话…' }).click()
    await expect(launcher).toHaveAttribute('data-session-launcher', 'compact')
    await expect(branch).toContainText('dev')
    await start.click()
    await expect(sessions).toHaveCount(3)
    const addedId = await sessions.and(sidebar.locator('[aria-current="true"]')).getAttribute('data-sidebar-terminal')
    const newHeading = projectPane.locator(`[data-pane-drag-handle="terminal:${addedId}"]`)
    await expect(projectPane.and(page.locator(`[data-pane-id="${targetPaneId}"]`)).locator('[data-pane-drag-handle]')).toHaveAttribute('data-pane-drag-handle', 'terminal:' + addedId)
    await newHeading.click()
    await expect(paneMenu.getByRole('menuitemradio')).toHaveCount(2)
    await paneMenu.getByRole('menuitemradio', { checked: false }).click()
    await expect(firstSession).toHaveAttribute('aria-current', 'true')
    await sidebarToggle.click()
    await expect(headings).toHaveCount(2)
    await expect(strips).toHaveCount(0)
    await sidebarToggle.click()
    await sidebar.locator(`[data-sidebar-terminal="${addedId}"]`).click()
    await newHeading.click()
    const closeAdded = paneMenu.getByRole('menuitem', { name: /结束当前终端/ })
    await closeAdded.click()
    await expect(sessions).toHaveCount(3)
    await closeAdded.press('Space', { delay: 1150 })
    await expect(sessions).toHaveCount(2)
    await firstHeading.click()
    const merge = paneMenu.getByRole('menuitem', { name: /合并分屏/ })
    await merge.click()
    await expect(headings).toHaveCount(2)
    await merge.press('Space', { delay: 1150 })
    await expect(headings).toHaveCount(0)
    await expect(strips).toHaveCount(0)
    await expect(sessions).toHaveCount(2)
    await other.click()
    await endSession.click()
    await expect(sessions).toHaveCount(2)
    await endSession.focus()
    await page.keyboard.down('Space')
    try { await expect(sessions).toHaveCount(1) } finally { await page.keyboard.up('Space') }
    await expect(firstSession).toHaveAttribute('aria-current', 'true')
    await expect(strips).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('workspace-session.png') })
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: '打开 Markdown 文稿', exact: true }).click()
    const markdownTab = page.locator('[data-pane-region="tools"] [data-tab-id^="markdown:"]:visible')
    await expect(markdownTab).toHaveCount(1)
    await expect(headings).toHaveCount(1)
    await expect(strips).toHaveCount(0)
    await expect(endSession).toHaveCount(0)
    await page.getByRole('button', { name: '收起工具区', exact: true }).click()
    await expect(strips).toHaveCount(0)
    await expect(endSession).toBeVisible()
    // Close the temporary tab so the titlebar toggle controls the inspector again.
    await page.getByRole('button', { name: '展开工具区', exact: true }).click()
    await markdownTab.locator('[data-tab-close]').press('Space', { delay: 1100 })
    await expect(endSession).toBeVisible()
    const activeBranch = sidebar.getByRole('button', { name: checkout, exact: true })
    const selectedFill = await terminal.evaluate(row => getComputedStyle(row).backgroundColor)
    const clear = 'rgba(0, 0, 0, 0)'
    expect(selectedFill).not.toBe(clear)
    await activeBranch.getByText('dev', { exact: true }).hover()
    await expect(activeBranch).toHaveCSS('background-color', clear)
    await expect(terminal).toHaveCSS('background-color', selectedFill)
    await sidebar.locator('[id^="branch-terminals-"]').locator('..').screenshot({ path: info.outputPath('branch-hover.png') })
    await sidebar.getByRole('button', { name: '新建会话', exact: true }).click()
    await expect(launcher).toBeVisible()
    await expect(terminal).toHaveAttribute('aria-current', 'true')
    await branch.click()
    await expect(page.getByRole('option', { name: 'dev', exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('branches.png') })
    await page.keyboard.press('Escape')
    await launcher.getByRole('heading').click()
    await page.screenshot({ path: info.outputPath('workspace.png') })
    await sidebar.getByRole('button', { name: '会话历史', exact: true }).click()
    await expect(page.getByRole('region', { name: '会话历史' })).toBeVisible()
    await trigger.click()
    await page.getByRole('button', { name: '返回会话历史', exact: true }).click()
    await expect(page.getByRole('region', { name: '会话历史' })).toBeVisible()
    await historyBack.click()
    await expect(launcher).toHaveAttribute('data-session-launcher', 'compact')
    await historyRow.click()
    const toggle = page.locator('.workbench-titlebar [aria-controls="workspace-sidebar-content"]')
    await toggle.click()
    await expect(sidebar.locator('.workspace-sidebar__expanded')).toHaveAttribute('inert', '')
    await expect(page.locator('.workbench-history')).toHaveJSProperty('offsetLeft', 48)
    await trigger.click()
    await expect(settings).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      window.setContentSize(1000, window.getContentSize()[1])
    })
    await expect(sidebar).toHaveAttribute('data-floating', 'true')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    const before = await settings.boundingBox()
    await toggle.click()
    await trigger.hover()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await settings.boundingBox()).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(settings).toBeVisible()
    await toggle.click()
    await sidebar.getByRole('button', { name: '会话历史', exact: true }).click()
    await expect(page.getByRole('region', { name: '会话历史' }).getByRole('textbox')).toBeVisible()
    await expect(sidebar).toHaveAttribute('inert', '')
    const dockToggle = page.locator('[data-tools-toggle]')
    const dock = page.getByTestId('file-explorer-content')
    await dockToggle.click()
    await expect(dockToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(dock).toBeVisible()
    await dockToggle.click()
    await expect(dockToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(dock).toBeHidden()
  } finally {
    await closeApplication(app)
    await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })
  }
})

test('large disk and clipboard files cross the real conversation attachment bridge', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'janusx-desktop-reference-')))
  const size = 11 * 1024 * 1024 + 7
  const diskPath = join(root, 'large.log')
  const userDataDir = join(root, 'profile')
  let application: ElectronApplication | undefined
  try {
    await writeFile(diskPath, '')
    await truncate(diskPath, size)
    application = await electron.launch({
      args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${userDataDir}`],
      env: createDesktopTestEnv(root),
    })
    const page = await application.firstWindow()
    await expect(page.locator('#root')).not.toBeEmpty({ timeout: 20000 })
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.id = 'reference-test-picker'
      document.body.append(input)
    })
    await page.locator('#reference-test-picker').setInputFiles(diskPath)
    const original = await page.locator('#reference-test-picker').evaluate(node =>
      window.electron.file.importConversationAttachment((node as HTMLInputElement).files![0]))
    expect(original).toMatchObject({ path: diskPath, size, kind: 'file' })
    const rootFiles = join(userDataDir, 'conversation-attachments')
    await expect(readdir(rootFiles)).rejects.toMatchObject({ code: 'ENOENT' })
    const clipboard = await page.evaluate(bytes => window.electron.file.importConversationAttachment(
      new File([new Uint8Array(bytes)], 'clipboard.png', { type: 'image/png' })), size)
    expect(clipboard).toMatchObject({ name: 'clipboard.png', size, kind: 'image' })
    expect(clipboard.path).toBe(join(rootFiles, clipboard.id, clipboard.name))
    expect((await stat(clipboard.path)).size).toBe(size)
  } finally {
    try { await application?.close() } finally { await rm(root, { recursive: true, force: true }) }
  }
})

for (const [theme, background, rgb] of [
  ['dark', '#0f0f0f', 'rgb(15, 15, 15)'],
  ['planche', '#EFE4C5', 'rgb(239, 228, 197)'],
  ['white', '#FFFFFF', 'rgb(255, 255, 255)'],
]) {
  test(`startup theme ${theme} matches the persisted profile from the native background onward`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'janusx-startup-theme-'))
    let application: ElectronApplication | undefined
    try {
      const userDataDir = join(root, 'profile')
      await mkdir(join(userDataDir, 'janusx'), { recursive: true })
      await writeFile(join(userDataDir, 'janusx', 'config.json'), JSON.stringify({ theme, themeMigratedToSlate: true }))
      application = await electron.launch({
        args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${userDataDir}`],
        env: createDesktopTestEnv(root),
      })
      const page = await application.firstWindow()
      const mac = process.platform === 'darwin'
      const transparent = mac || process.platform === 'win32'
      if (mac) expect(await application.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe(theme === 'dark' ? 'dark' : 'light')
      // Electron exposes only the RGB part of a BrowserWindow background.
      expect(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor())).toBe(transparent ? '#000000' : background)
      await page.waitForLoadState('domcontentloaded')
      expect(new URL(page.url()).searchParams.get('initialTheme')).toBe(theme)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(page.locator('#root')).not.toBeEmpty()

      await seedIntroducedLearning(page)
      // Replay navigation with instrumentation installed before the HTML script,
      // sampling every frame, including the empty page before React mounts.
      await page.addInitScript(() => {
        const frames: Array<{ theme: string | undefined; background: string; sidebar: boolean }> = []
        ;(window as any).startupFrames = frames
        const sample = () => {
          frames.push({ theme: document.documentElement.dataset.theme, background: getComputedStyle(document.documentElement).backgroundColor, sidebar: Boolean(document.querySelector('.workspace-sidebar')) })
          if (frames.length < 30) requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
      await page.reload()
      await expect(page.locator('#root')).not.toBeEmpty()
      await expect.poll(() => page.evaluate(() => (window as any).startupFrames.length)).toBeGreaterThan(5)
      const frames = await page.evaluate(() => (window as any).startupFrames as Array<{ theme: string; background: string; sidebar: boolean }>)
      expect(frames.every(frame => frame.theme === theme)).toBe(true)
      const glass = mac && await page.evaluate(() => matchMedia('(prefers-reduced-transparency: no-preference) and (forced-colors: none)').matches)
      expect(frames.every(frame => frame.background === (glass && frame.sidebar ? 'rgba(0, 0, 0, 0)' : rgb))).toBe(true)
      const sidebar = page.locator('.workspace-sidebar')
      await expect(sidebar).toBeVisible()
      const alpha = () => page.locator('.workbench-shell').evaluate(element => Math.round(Number(getComputedStyle(element, '::before').opacity) * 255))
      expect(await alpha()).toBe(255)
      await expect(page.locator('main').first()).toHaveCSS('background-color', rgb)
      if (transparent) {
        const session = await page.context().newCDPSession(page)
        await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] })
        await expect.poll(alpha).toBe(255)
        await expect(page.locator('html')).toHaveCSS('background-color', rgb)
        await session.send('Emulation.setEmulatedMedia', { features: [] })
        await session.detach()
      }
      const titlebar = page.locator('.workbench-titlebar')
      const frame = await titlebar.evaluate(el => {
        const style = getComputedStyle(el, '::after')
        return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth, style.pointerEvents]
      })
      const edge = process.platform === 'win32' && await page.evaluate(() => matchMedia('(forced-colors: none)').matches) ? '0px' : '1px'
      expect(frame).toEqual([edge, edge, edge, edge, 'none'])
      await page.screenshot({ path: test.info().outputPath(`startup-${theme}.png`) })
      // The session launcher paints moving dots across this edge. Settings exposes the solid window canvas.
      await page.locator('[data-settings-trigger]').click()
      await expect(page.locator('[data-workbench-settings]')).toBeVisible()
      const toggle = page.locator('.workbench-titlebar button[aria-controls="workspace-sidebar-content"]')
      await toggle.click()
      await expect(sidebar).toHaveAttribute('data-collapsed', 'true')
      await expect(sidebar).not.toHaveAttribute('inert', '')
      await expect(sidebar.locator('.workspace-sidebar__expanded')).toHaveAttribute('inert', '')
      await expect(sidebar).toHaveCSS('width', '48px')
      expect(await sidebar.evaluate(panel => {
        const shell = panel.closest('.workbench-shell')!
        const left = panel.getBoundingClientRect().left
        return { edge: panel.getBoundingClientRect().right - left, material: getComputedStyle(shell, '::before').width,
          workspace: shell.querySelector('main')!.getBoundingClientRect().left - left }
      })).toEqual({ edge: 48, material: '48px', workspace: 48 })
      // This blank patch straddles both the titlebar boundary and the compact rail's right edge.
      const bounds = (await sidebar.boundingBox())!
      const window = await application.browserWindow(page)
      try {
        const sample = () => window.evaluate(async (win, rect) => {
          const bytes = (await win.webContents.capturePage(rect)).toBitmap()
          const argb = new Set<number>()
          for (let offset = 0; offset < bytes.length; offset += 4) argb.add(bytes.readUInt32LE(offset))
          return [...argb].map(value => value.toString(16))
        }, { x: Math.round(bounds.x + bounds.width) - 4, y: Math.round(bounds.y) - 4, width: 8, height: 8 })
        await expect.poll(sample).toEqual(['ff' + background.slice(1).toLowerCase()])
      } finally { await window.dispose() }
      await toggle.click()
      await expect(sidebar).not.toHaveAttribute('inert', '')
      expect(await alpha()).toBe(255)
    } finally {
      await closeApplication(application)
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  })
}

test('terminal and conversation canvases share the wallpaper and independently adjustable alpha', async () => {
  test.skip(process.platform !== 'darwin' && process.platform !== 'win32')
  const root = await mkdtemp(join(tmpdir(), 'janusx-conversation-canvas-'))
  let app: ElectronApplication | undefined
  try {
    const project = join(root, 'Canvas')
    await mkdir(project)
    app = await electron.launch({
      args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')],
      env: createDesktopTestEnv(root),
    })
    const page = await app.firstWindow()
    await seedIntroducedLearning(page)
    // Supply the terminal transport in this test profile. The workbench, settings and native compositor are real.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('external-cli:detect')
      ipcMain.handle('external-cli:detect', () => ({ installed: true, runnable: true }))
      ipcMain.removeHandler('terminal:create')
      ipcMain.handle('terminal:create', () => ({ pid: 123 }))
      ipcMain.removeHandler('terminal:replay')
      ipcMain.handle('terminal:replay', () => ({ data: '\x1b[44mReady\x1b[0m> ', seq: 1 }))
    })
    await page.evaluate(async projectPath => {
      await window.electron.system.setLanguage('en')
      await window.electron.workspace.create({ name: 'Canvas', path: projectPath })
    }, project)
    await page.reload()
    await page.locator('.workspace-sidebar .ws').filter({ hasText: 'Canvas' }).first().click()
    const launcher = page.locator('[data-session-launcher]:visible')
    const preset = launcher.getByRole('combobox', { name: /Choose terminal/i })
    await preset.click()
    await page.getByRole('option', { name: /Codex/i }).first().click()
    const initialView = launcher.getByRole('combobox', { name: 'Starting view', exact: true })
    await initialView.click()
    await page.getByRole('option', { name: /Conversation/i }).click()
    await launcher.locator('button[type="submit"]').click()
    const canvas = page.locator('main [data-session-canvas="conversation"]')
    await expect(canvas).toBeVisible()
    await expect(page.locator('.workbench-location [data-preset="codex"]')).toBeVisible()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const sidebar = page.locator('.workspace-sidebar')
    await sidebar.getByRole('button', { name: /^new session$/i }).click()
    expect(await clickAndSampleSessionEntry(sidebar.locator('[data-sidebar-terminal]'), '[data-session-canvas="conversation"] [data-refresh-content]:has([role=region])')).toContain('blur(7px)')
    const win = await app.browserWindow(page)
    const cdp = await page.context().newCDPSession(page)
    const systemMaterial = (value: string) => cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value }, { name: 'forced-colors', value: 'none' }],
    })
    const pane = page.locator('main [data-pane-id]:visible')
    const pixel = async () => {
      const box = (await pane.boundingBox())!
      return win.evaluate(async (window, rect) => [...(await window.webContents.capturePage(rect)).toBitmap().subarray(0, 4)], {
        x: Math.floor(box.x + 18), y: Math.floor(box.y + box.height * 0.32), width: 1, height: 1,
      })
    }
    const alpha = async () => (await pixel())[3]
    await systemMaterial('no-preference')
    await expect.poll(alpha).toBe(255)
    const chatId = await page.locator('main [data-session-terminal]').getAttribute('data-session-terminal')
    const chatRow = sidebar.locator(`[data-sidebar-terminal="${chatId}"]`)
    await sidebar.getByRole('button', { name: /^new session$/i }).click()
    await preset.click()
    await page.getByRole('option', { name: /Codex/i }).first().click()
    await launcher.getByRole('radio', { name: 'Terminal', exact: true }).check()
    await launcher.locator('button[type="submit"]').click()
    const terminal = page.locator('main [data-session-canvas="terminal"]')
    const coloredCell = terminal.locator('.xterm-bg-4').first()
    await expect(coloredCell).toContainText('Ready')
    await expect(terminal).toHaveCSS('opacity', '1')
    await expect.poll(pixel).toEqual([0, 0, 0, 255])
    // xterm may replace the span during a redraw. Locate it and read its color in the same frame.
    const cellBackground = await terminal.evaluate(el => getComputedStyle(el.querySelector('.xterm-bg-4')!).backgroundColor)
    const terminalId = await page.locator('main [data-session-terminal]').getAttribute('data-session-terminal')
    const terminalRow = sidebar.locator(`[data-sidebar-terminal="${terminalId}"]`)
    const checkTerminalBackground = async () => {
      const expected = await pixel()
      await terminalRow.click()
      await expect(terminal).toBeVisible()
      await expect.poll(pixel).toEqual(expected)
      await expect(coloredCell).toHaveCSS('background-color', cellBackground)
      await chatRow.click()
    }
    await chatRow.click()
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-tab=appearance]').click()
    await page.locator('#conversation-transparency').fill('35')
    await page.locator('.workbench-location button').click()
    await expect.poll(alpha).toBe(202)
    await checkTerminalBackground()
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-tab=appearance]').click()
    await page.locator('#conversation-transparency').fill('0')
    const background = page.getByRole('group', { name: 'Terminal and conversation background', exact: true })
    const upload = background.locator('#conversation-wallpaper-file')
    const importColor = async (color: string) => {
      const data = await page.evaluate(color => {
        const sample = document.createElement('canvas')
        sample.width = sample.height = 4
        const ctx = sample.getContext('2d')!
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 4, 4)
        return sample.toDataURL('image/png').split(',')[1]
      }, color)
      await upload.setInputFiles({ name: 'background.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })
      await expect(page.getByRole('button', { name: 'Replace image' })).toBeEnabled()
    }
    await importColor('blue')
    await importColor('red')
    await upload.setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('invalid') })
    await expect(page.getByRole('alert').filter({ hasText: 'Could not save' })).toBeVisible()
    await page.locator('.workbench-location button').click()
    await expect.poll(async () => {
      const [blue, , red] = await pixel()
      return red - blue
    }).toBeGreaterThan(40)
    await expect.poll(alpha).toBe(255)
    await checkTerminalBackground()
    for (const [value, previous, expectedAlpha] of [[5, 0, 252], [35, 5, 202], [100, 35, 0]]) {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-tab=appearance]').click()
      const slider = background.getByRole('slider', { name: 'Background transparency', exact: true })
      if (value === 5) await page.locator('#sidebar-transparency').fill('80')
      await expect(slider).toHaveValue(String(previous))
      await slider.fill(String(value))
      const preview = background.locator('[data-transparency-preview="conversation"]')
      await expect(preview).toBeVisible()
      expect(await preview.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toContain('blob:')
      await expect.poll(() => preview.evaluate(el => Math.round(Number(getComputedStyle(el, '::before').opacity) * 255))).toBe(expectedAlpha)
      await expect(page.locator('#sidebar-transparency')).toHaveValue('80')
      await page.locator('.workbench-location button').click()
      await expect.poll(alpha).toBe(expectedAlpha)
      await checkTerminalBackground()
    }
    if (!await app.evaluate(({ nativeTheme }) => nativeTheme.prefersReducedTransparency || nativeTheme.shouldUseHighContrastColors)) {
      await visibleDesktopStep('Conversation glass composites with the system desktop', async () => {
        if (process.platform === 'win32') await verifyWindowsCompositedGlass(app!, page)
        else await verifyCompositedGlass(app!, page, root, 'conversation')
      })
    }
    await systemMaterial('reduce')
    await expect.poll(alpha).toBe(255)
    await terminalRow.click()
    await expect.poll(pixel).toEqual([0, 0, 0, 255])
    await page.evaluate(() => window.electron.theme.update('white'))
    await expect.poll(pixel).toEqual([255, 255, 255, 255])
    await expect(coloredCell).toContainText('Ready')
    await page.reload()
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-tab=appearance]').click()
    await expect(background.getByText('background.png', { exact: true })).toBeVisible()
    const remove = background.getByRole('button', { name: 'Remove image' })
    await expect(remove).toBeEnabled()
    await remove.click()
    await expect(background.getByRole('button', { name: 'Import image' })).toBeFocused()
    await expect(background.getByText('Theme color', { exact: true })).toBeVisible()
    await expect(page.locator('#conversation-transparency')).toHaveValue('100')
    await expect(page.locator('#sidebar-transparency')).toHaveValue('80')
    await expect(page.locator('.workbench-shell')).not.toHaveAttribute('data-conversation-wallpaper')
    await win.dispose()
    await cdp.detach()
  } finally {
    await closeApplication(app)
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

test('sidebar transparency changes the painted pixels and both surface preferences survive restart', async () => {
  test.skip(process.platform !== 'darwin' && process.platform !== 'win32')
  const root = await mkdtemp(join(tmpdir(), 'janusx-sidebar-glass-'))
  const profile = join(root, 'profile')
  const launch = () => electron.launch({
    args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${profile}`], env: createDesktopTestEnv(root),
  })
  let application: ElectronApplication | undefined
  try {
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(join(profile, 'janusx', 'config.json'), JSON.stringify({ theme: 'white', themeMigratedToSlate: true, language: 'en' }))
    application = await launch()
    const page = await application.firstWindow()
    await seedIntroducedLearning(page)
    await page.reload()
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setEmulatedMedia', { features: [
      { name: 'prefers-reduced-transparency', value: 'no-preference' }, { name: 'forced-colors', value: 'none' },
    ] })
    const openAppearance = async () => {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-tab="appearance"]').click()
    }
    const closeSettings = async () => {
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-tab="appearance"]')).toHaveCount(0)
    }
    const paintedAlpha = async (app: ElectronApplication, view: Page) => {
      const sidebar = view.locator('.workspace-sidebar')
      await expect(sidebar).toBeVisible()
      const bounds = (await sidebar.boundingBox())!
      const window = await app.browserWindow(view)
      try {
        return await window.evaluate(async (win, rect) => {
          const image = await win.webContents.capturePage(rect)
          return image.toBitmap()[3]
        }, { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height * 0.7), width: 2, height: 2 })
      } finally { await window.dispose() }
    }
    const slider = page.locator('#sidebar-transparency')
    const conversation = page.locator('#conversation-transparency')
    await openAppearance()
    await expect(slider).toHaveValue('0')
    await expect(conversation).toHaveValue('0')
    if (process.platform === 'win32') await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    const preview = page.locator('[data-transparency-preview="sidebar"]')
    await expect(preview).toBeVisible()
    const previewAlpha = () => preview.evaluate(el => Math.round(Number(getComputedStyle(el, '::before').opacity) * 255))
    await slider.fill('5')
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(slider).toHaveAttribute('aria-valuetext', '5%')
    await expect.poll(previewAlpha).toBe(252)
    await expect.poll(() => paintedAlpha(application!, page)).toBe(252)
    await slider.fill('37')
    await expect.poll(previewAlpha).toBe(198)
    await closeSettings()
    // Read a blank pixel from the renderer. Two translucent fills would compound the alpha.
    await expect.poll(() => paintedAlpha(application!, page)).toBe(198)
    await openAppearance()
    await slider.focus()
    await slider.press('Home')
    await expect(slider).toHaveAttribute('aria-valuetext', '0%')
    await closeSettings()
    await expect.poll(() => paintedAlpha(application!, page)).toBe(255)
    if (process.platform === 'win32') await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await openAppearance()
    await conversation.fill('43')
    await expect(slider).toHaveValue('0')
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await page.locator('input[value="dark"]').locator('..').click()
    if (process.platform === 'darwin') await expect.poll(() => application!.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('dark')
    await slider.press('End')
    await expect(slider).toHaveValue('100')
    await closeSettings()
    await expect.poll(() => paintedAlpha(application!, page)).toBe(0)
    const toggle = page.locator('.workbench-titlebar button[aria-controls="workspace-sidebar-content"]')
    await toggle.click()
    await expect(page.locator('.workspace-sidebar')).toHaveCSS('width', '48px')
    await expect.poll(() => paintedAlpha(application!, page)).toBe(255)
    await toggle.click()
    await expect.poll(() => paintedAlpha(application!, page)).toBe(0)
    if (process.platform === 'darwin' && !await application.evaluate(({ nativeTheme }) => nativeTheme.prefersReducedTransparency)) {
      await visibleDesktopStep('Sidebar glass composites with the system desktop', () =>
        verifyCompositedGlass(application!, page, root, 'sidebar'))
    }
    await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] })
    await expect.poll(() => paintedAlpha(application!, page)).toBe(255)
    if (process.platform === 'win32') await expect(page.locator('.workbench-shell')).toHaveCSS('padding-top', '1px')
    await openAppearance()
    await expect.poll(previewAlpha).toBe(255)
    await session.detach()
    await closeApplication(application)
    application = await launch()
    const reopened = await application.firstWindow()
    await reopened.locator('[data-settings-trigger]').click()
    await reopened.locator('[data-tab="appearance"]').click()
    await expect(reopened.locator('#sidebar-transparency')).toHaveValue('100')
    await expect(reopened.locator('#conversation-transparency')).toHaveValue('43')
  } finally {
    await closeApplication(application)
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

// Chromium's capturePage returns a transparent pixel even when AppKit composites solid gray below it.
async function verifyCompositedGlass(app: ElectronApplication, page: Page, root: string, surface: 'conversation' | 'sidebar'): Promise<void> {
  const addon = join(root, 'capture.node')
  const image = test.info().outputPath('composited-' + surface + '.png')
  const headers = join(process.env.npm_config_nodedir ?? resolve(dirname(await realpath(process.execPath)), '..'), 'include/node')
  execFileSync('xcrun', ['clang', '-bundle', '-fobjc-arc', '-undefined', 'dynamic_lookup', '-framework', 'AppKit',
    '-framework', 'ScreenCaptureKit', '-I', headers, resolve('tests/e2e/fixtures/macos-composited-windows.m'), '-o', addon])
  const main = await app.browserWindow(page)
  const mainId = await main.evaluate(win => win.id)
  const { backId, bounds, backing } = await app.evaluate(async ({ BrowserWindow, screen }, id) => {
    const front = BrowserWindow.fromId(id)!
    const area = screen.getDisplayMatching(front.getBounds()).workArea
    const margin = 24
    front.setBounds({ x: area.x + margin, y: area.y + margin,
      width: Math.min(front.getBounds().width, area.width - 2 * margin),
      height: Math.min(front.getBounds().height, area.height - 2 * margin) })
    const bounds = front.getBounds()
    const back = new BrowserWindow({ x: bounds.x - margin, y: bounds.y - margin,
      width: bounds.width + 2 * margin, height: bounds.height + 2 * margin,
      frame: false, roundedCorners: false, hasShadow: false, show: false, focusable: false,
      webPreferences: { sandbox: true, backgroundThrottling: false } })
    await back.loadURL('data:text/html,' + encodeURIComponent(`
      <style>
        body { margin: 0; height: 100vh; background: linear-gradient(to bottom,
          #f0eef2 0% 35%, #15191d 35% 60%, #ae267b 60% 78%, #207da5 78% 100%); }
        body::after { content: ''; position: absolute; inset: 45% 0 auto; height: 32px;
          background: repeating-linear-gradient(#edf0f4 0 2px, #2b3040 2px 6px); }
      </style>`))
    back.showInactive()
    front.moveTop()
    await back.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    return { backId: back.id, bounds, backing: back.getBounds() }
  }, mainId)
  try {
    // ScreenCaptureKit can report the backing window partway through its macOS reveal animation.
    await expect(async () => {
      await rm(image, { force: true })
      await app.evaluate(({ BrowserWindow }, { mainId, backId, image, addon }) => {
        const loader = process.getBuiltinModule('node:module') as typeof import('node:module')
        const captureId = (id: number) => Number(BrowserWindow.fromId(id)!.getMediaSourceId().split(':')[1])
        loader.createRequire(addon)(addon).capture(captureId(mainId), captureId(backId), image)
      }, { mainId, backId, image, addon })
      await expect.poll(async () => {
        const error = await readFile(image + '.error', 'utf8').catch(() => '')
        return error || await access(image).then(() => 'ready', () => 'pending')
      }).toBe('ready')
      const size = await app.evaluate(({ nativeImage }, path) => nativeImage.createFromPath(path).getSize(), image)
      expect(size).toEqual({ width: backing.width, height: backing.height })
    }).toPass({ intervals: [80, 160], timeout: 8_000 })
    const target = surface === 'sidebar' ? page.locator('.workspace-sidebar') : page.locator('main [data-session-canvas="conversation"]')
    const rect = (await target.boundingBox())!
    const xs = surface === 'sidebar' ? [2, 3, Math.floor(rect.width) - 4] : [Math.ceil(rect.x) + 12, Math.ceil(rect.x) + 42]
    const edges = surface === 'sidebar' ? [12, bounds.height - 13] : []
    const pixels = await app.evaluate(({ nativeImage }, { image, xs, edges, bounds, backing }) => {
      const left = bounds.x - backing.x
      const top = bounds.y - backing.y
      const screenshot = nativeImage.createFromPath(image)
      const { width, height } = screenshot.getSize()
      const bytes = screenshot.toBitmap()
      const rgb = (x: number, y: number) => {
        const first = (Math.round(y) * width + Math.round(x)) * 4
        return [bytes[first + 2], bytes[first + 1], bytes[first]]
      }
      const samples = [...edges,
        ...[.23, .41, .68, .82].map(fraction => Math.round(height * fraction) - top),
        ...Array.from({ length: 20 }, (_, i) => Math.ceil(height * .45) - top + i + 3)]
      let worst = 0
      for (const y of samples) {
        const reference = rgb(3, top + y)
        for (const x of xs) {
          const inside = rgb(left + x, top + y)
          worst = Math.max(worst, ...inside.map((channel, i) => Math.abs(channel - reference[i])))
        }
      }
      const stripe = Math.ceil(height * .45) + 9
      const midX = left + Math.floor(bounds.width / 2)
      const midY = top + Math.floor(bounds.height / 2)
      const outline = [rgb(left, midY), rgb(left + bounds.width - 1, midY), rgb(midX, top), rgb(midX, top + bounds.height - 1)]
      return { outline, worst, light: rgb(3, height * .23), dark: rgb(3, height * .41),
        stripes: Array.from({ length: 10 }, (_, i) => rgb(3, stripe + i)[0]) }
    }, { image, xs, edges, bounds, backing })
    expect(Math.min(...pixels.light)).toBeGreaterThan(220)
    expect(Math.max(...pixels.dark)).toBeLessThan(40)
    expect(Math.max(...pixels.stripes) - Math.min(...pixels.stripes)).toBeGreaterThan(140)
    if (surface === 'conversation') {
      expect(pixels.worst, 'the conversation must reveal the desktop while the sidebar is frosted').toBeLessThanOrEqual(3)
      return
    }
    for (const color of pixels.outline) {
      expect(Math.max(...color.map((channel, i) => Math.abs(channel - pixels.outline[0][i])))).toBeLessThanOrEqual(3)
    }
    expect(Math.min(...pixels.outline[0])).toBeGreaterThan(65)
    expect(pixels.worst, 'the transparent interior must preserve the backdrop up to the outline').toBeLessThanOrEqual(3)

    const close = page.locator('.workbench-titlebar [data-window-action="close"]')
    const dialog = page.getByRole('dialog', { name: 'Confirm close', exact: true })
    await expect(dialog).toHaveCount(0)
    const point = await close.evaluate(button => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    })
    await main.evaluate(win => win.blur())
    await expect.poll(() => main.evaluate(win => win.isFocused())).toBe(false)
    await app.evaluate(({ BrowserWindow }, { mainId, point, addon }) => {
      const loader = process.getBuiltinModule('node:module') as typeof import('node:module')
      const id = Number(BrowserWindow.fromId(mainId)!.getMediaSourceId().split(':')[1])
      loader.createRequire(addon)(addon).click(id, point.x, point.y)
    }, { mainId, point, addon })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.destroy(), backId)
    await main.dispose()
  }
}

async function cleanupRendererFixtures(
  page: Page | undefined,
  terminalId: string | undefined,
  workspaceId: string | undefined,
): Promise<void> {
  if (!page || page.isClosed()) return
  await page.evaluate(
    async ({ terminalId, workspaceId }) => {
      const api = (window as DesktopWindow).electron
      if (terminalId) await api.terminal.kill(terminalId).catch(() => undefined)
      if (workspaceId) await api.workspace.delete(workspaceId).catch(() => undefined)
    },
    { terminalId, workspaceId },
  ).catch(() => undefined)
}

async function closeApplication(application: ElectronApplication | undefined): Promise<void> {
  if (!application) return
  const child = application.process()
  // macOS helpers can inherit these pipes. Playwright waits for their close after Electron exits.
  const releaseLogPipes = () => {
    child.stdout?.destroy()
    child.stderr?.destroy()
  }
  if (!isProcessRunning(child)) {
    releaseLogPipes()
    return
  }
  child.once('exit', releaseLogPipes)
  const closedGracefully = await settlesWithin(application.close(), PROCESS_EXIT_TIMEOUT)
  if (closedGracefully || !isProcessRunning(child)) return

  child.kill('SIGKILL')
  if (!(await waitForProcessExit(child, PROCESS_EXIT_TIMEOUT))) {
    throw new Error('Electron process did not exit after forced termination')
  }
}

function isProcessRunning(process: ElectronProcess): boolean {
  return process.exitCode === null && process.signalCode === null
}

async function settlesWithin(promise: Promise<unknown>, timeout: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      promise.then(() => true, () => false),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeout)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function waitForProcessExit(process: ElectronProcess, timeout: number): Promise<boolean> {
  if (!isProcessRunning(process)) return true
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout | undefined
    const finish = (exited: boolean): void => {
      if (timer) clearTimeout(timer)
      process.removeListener('exit', onExit)
      resolve(exited)
    }
    const onExit = (): void => finish(true)
    process.once('exit', onExit)
    timer = setTimeout(() => finish(false), timeout)
    if (!isProcessRunning(process)) finish(true)
  })
}

test('built desktop exposes typed Workspace, Terminal, and Project critical paths', async () => {
  const entry = resolve('out/main/index.js')
  let fixtureRoot: string | undefined
  let application: ElectronApplication | undefined
  let page: Page | undefined
  let workspaceId: string | undefined
  let terminalId: string | undefined

  try {
    await access(entry)
    fixtureRoot = await mkdtemp(join(tmpdir(), 'janusx-desktop-smoke-'))
    const userDataDir = join(fixtureRoot, 'user-data')
    const workspacePath = join(fixtureRoot, 'workspace')
    const secondWorkspacePath = join(fixtureRoot, 'workspace-two')
    const projectPath = join(fixtureRoot, 'vite-project')
    await Promise.all([
      mkdir(userDataDir, { recursive: true }),
      mkdir(workspacePath, { recursive: true }),
      mkdir(secondWorkspacePath, { recursive: true }),
      mkdir(join(projectPath, 'src'), { recursive: true }),
    ])
    await Promise.all([
      writeFile(join(workspacePath, 'dock-file.txt'), 'dock fixture\n'),
      writeFile(
        join(projectPath, 'package.json'),
        JSON.stringify({ name: 'desktop-smoke-vite', scripts: { dev: 'vite' }, devDependencies: { vite: '^6.0.0' } }),
      ),
      writeFile(join(projectPath, 'vite.config.ts'), 'export default {}\n'),
    ])
    execFileSync('git', ['init', '-b', 'main'], { cwd: workspacePath })
    execFileSync('git', ['-c', 'user.name=Desktop Test', '-c', 'user.email=desktop-test@example.invalid', 'commit', '--allow-empty', '-m', 'fixture'], { cwd: workspacePath })

    application = await electron.launch({
      args: [entry, `--user-data-dir=${userDataDir}`],
      env: {
        ...createDesktopTestEnv(fixtureRoot),
      },
    })
    page = await application.firstWindow({ timeout: 30_000 })
    await page.waitForLoadState('domcontentloaded')
    await page.waitForFunction(() => {
      const api = (window as DesktopWindow).electron
      return Boolean(api?.workspace?.create && api?.terminal?.create && api?.project?.detect)
    })
    await expect(page.locator('body')).toBeVisible()
    await page.evaluate(() => (window as DesktopWindow).electron.system.setLanguage('zh-CN'))

    const workspace = await page.evaluate(
      ({ workspacePath }) =>
        (window as DesktopWindow).electron.workspace.create({
          name: 'Desktop smoke workspace',
          path: workspacePath,
        }),
      { workspacePath },
    )
    workspaceId = workspace.id
    expect(workspace).toMatchObject({
      id: expect.any(String),
      name: 'Desktop smoke workspace',
      path: workspacePath,
      clis: [],
      layout: { mode: 'grid', positions: [] },
    })

    const secondWorkspace = await page.evaluate(
      ({ workspacePath }) =>
        (window as DesktopWindow).electron.workspace.create({
          name: 'Desktop smoke workspace two',
          path: workspacePath,
        }),
      { workspacePath: secondWorkspacePath },
    )

    const listed = await page.evaluate(() => (window as DesktopWindow).electron.workspace.list())
    expect(listed).toContainEqual(workspace)
    expect(listed).toContainEqual(secondWorkspace)
    const loaded = await page.evaluate(
      (id) => (window as DesktopWindow).electron.workspace.load(id),
      workspace.id,
    )
    expect(loaded).toEqual(workspace)

    await page.setViewportSize({ width: 1200, height: 800 })
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    // 团队登录挡板仅在 teamCollab 实验开关开启时自动弹出（默认关闭）；
    // 开关关闭时工作区行直接可见，无需跳过。
    const skipGate = page.getByRole('button', { name: '稍后再说，先用本地功能' })
    await skipGate.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined)
    if (await skipGate.count()) await skipGate.click()

    const workspaceRow = page.locator('.ws').filter({ hasText: 'Desktop smoke workspace' }).first()
    await expect(workspaceRow).toBeVisible()
    const sidebarHeader = page.locator('[data-workspace-sidebar-header]')
    await expect(sidebarHeader).toHaveCSS('border-bottom-width', '0px')
    await expect(sidebarHeader).toHaveCSS('height', '30px')
    await page.screenshot({ path: test.info().outputPath('sidebar-heading.png') })
    const secondWorkspaceRow = page.locator('.ws').filter({ hasText: 'Desktop smoke workspace two' }).first()
    await expect(secondWorkspaceRow).toBeVisible()
    const secondWorkspaceRowBox = await secondWorkspaceRow.boundingBox()
    const workspaceRowBox = await workspaceRow.boundingBox()
    if (!workspaceRowBox || !secondWorkspaceRowBox) throw new Error('Workspace rows have no layout box')
    await page.mouse.move(secondWorkspaceRowBox.x + secondWorkspaceRowBox.width / 2, secondWorkspaceRowBox.y + secondWorkspaceRowBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(secondWorkspaceRowBox.x + secondWorkspaceRowBox.width / 2, secondWorkspaceRowBox.y + 4)
    await page.mouse.move(workspaceRowBox.x + workspaceRowBox.width / 2, workspaceRowBox.y + workspaceRowBox.height / 2, { steps: 6 })
    await page.waitForTimeout(360)
    await page.mouse.up()
    const groupNameInput = page.getByRole('textbox', { name: '分组名称' })
    await expect(groupNameInput).toBeVisible()
    await groupNameInput.fill('Desktop smoke group')
    await groupNameInput.press('Enter')
    await expect(page.getByText('Desktop smoke group', { exact: true })).toBeVisible()
    await expect.poll(async () => page.evaluate(async ({ firstId, secondId }) => {
      const workspaces = await (window as DesktopWindow).electron.workspace.list()
      const first = workspaces.find((item) => item.id === firstId)
      const second = workspaces.find((item) => item.id === secondId)
      return {
        sameGroup: Boolean(first?.sidebarGroup?.id && first.sidebarGroup.id === second?.sidebarGroup?.id),
        groupName: first?.sidebarGroup?.name,
      }
    }, { firstId: workspace.id, secondId: secondWorkspace.id })).toEqual({
      sameGroup: true,
      groupName: 'Desktop smoke group',
    })

    // the row's ⋯ button is hover-revealed, so the row must be hovered before it has a hit box — see weave:workbench-navigation
    await secondWorkspaceRow.hover()
    await secondWorkspaceRow.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('button', { name: '移出分组', exact: true }).click()
    await expect(page.getByText('Desktop smoke group', { exact: true })).toHaveCount(0)
    await expect.poll(async () => page.evaluate(async ({ firstId, secondId }) => {
      const workspaces = await (window as DesktopWindow).electron.workspace.list()
      return workspaces
        .filter((item) => item.id === firstId || item.id === secondId)
        .every((item) => !item.sidebarGroup)
    }, { firstId: workspace.id, secondId: secondWorkspace.id })).toBe(true)
    await secondWorkspaceRow.click()
    await expect(secondWorkspaceRow).toHaveAttribute('aria-current', 'true')
    await workspaceRow.click()
    await expect(workspaceRow).toHaveAttribute('aria-current', 'true')
    await expect(page.evaluate(
      (id) => (window as DesktopWindow).electron.workspace.delete(id),
      secondWorkspace.id,
    )).resolves.toEqual({ success: true })

    await page.mouse.move(workspaceRowBox.x + workspaceRowBox.width / 2, workspaceRowBox.y + workspaceRowBox.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(650)
    await page.mouse.up()
    const launchPage = page.locator('[data-run-config-page]')
    await expect(launchPage).toHaveCount(0)
    await workspaceRow.hover()
    await workspaceRow.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('button', { name: '运行配置…', exact: true }).click()
    await expect(launchPage).toBeVisible()
    await expect(launchPage.getByRole('button', { name: /分析/ })).toHaveCount(1)
    await expect(launchPage.getByRole('button', { name: '分析', exact: true })).toBeVisible()
    await expect(launchPage.getByRole('button', { name: '测试', exact: true })).toBeVisible()
    await expect(launchPage.getByRole('button', { name: '启动', exact: true })).toBeVisible()
    await expect(launchPage.locator('textarea[placeholder*="生成"]')).toBeVisible()
    const modalBox = await launchPage.boundingBox()
    expect(modalBox?.width).toBeGreaterThan(900)
    expect(modalBox!.x).toBeGreaterThan(0)
    await page.screenshot({ path: test.info().outputPath('workspace-launch-window.png') })
    await page.getByRole('button', { name: '返回工作区', exact: true }).click()
    await expect(launchPage).toHaveCount(0)

    const openProjectTool = async (name: 'files' | 'git') => {
      await page.locator('button[data-id="tool-menu"]').click()
      await page.locator('[role="menuitem"][data-id="' + name + '"]').click()
    }
    const toolsToggle = page.locator('[data-tools-toggle]')
    await openProjectTool('files')
    const filesPanel = page.getByTestId('file-explorer-content')
    const fileRow = filesPanel.locator('[data-file-path="dock-file.txt"]')
    await expect(fileRow).toBeVisible()
    await toolsToggle.click()
    await expect(toolsToggle).toHaveAttribute('aria-expanded', 'false')
    await toolsToggle.click()
    await expect(fileRow).toBeVisible()
    await filesPanel.click({ button: 'right', position: { x: 16, y: 16 } })
    await expect(page.getByRole('button', { name: '新建文件', exact: true })).toBeVisible()
    await openProjectTool('git')
    await expect(page.getByRole('button', { name: '新建文件', exact: true })).toHaveCount(0)
    const git = page.locator('[data-pane-region="tools"] [data-git-list]')
    await expect(git).toBeVisible()
    await git.getByRole('button', { name: 'dock-file.txt', exact: true }).click()
    await expect(git.getByTestId('git-diff-detail')).toContainText('dock fixture')
    await openProjectTool('files')
    await expect(fileRow).toBeVisible()
    await fileRow.dblclick()
    const embeddedEditor = page.locator('[data-pane-region="tools"] [data-editor-host="embedded"]')
    await expect(embeddedEditor).toBeVisible()
    const initialEditorWindowPromise = application.waitForEvent('window')
    await embeddedEditor.getByRole('button', { name: '更多文件操作' }).click()
    await page.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: '返回独立浮窗' }).click()
    const initialEditorWindow = await initialEditorWindowPromise
    await initialEditorWindow.waitForLoadState('domcontentloaded')
    await initialEditorWindow.getByRole('button', { name: '更多文件操作' }).click()
    const initialPinButton = initialEditorWindow.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: '锁定窗口置顶' })
    await expect(initialPinButton).toBeVisible()
    await initialPinButton.click()
    await initialEditorWindow.getByRole('button', { name: '更多文件操作' }).click()
    await expect(initialEditorWindow.getByRole('button', { name: '取消窗口置顶' })).toHaveAttribute('aria-pressed', 'true')
    await initialEditorWindow.getByRole('button', { name: '嵌入主窗口工作区' }).click()

    await expect(embeddedEditor).toBeVisible()
    await expect(page.locator('#right-tool-panel')).toHaveAttribute('aria-hidden', 'true')
    await expect(toolsToggle).toHaveAttribute('aria-expanded', 'true')
    expect((await page.getByRole('main').boundingBox())?.width).toBeGreaterThanOrEqual(320)
    const editorSeparator = page.locator('[data-global-tools-layout] > [role="separator"]')
    await editorSeparator.focus()
    await editorSeparator.press('End')
    await expect(editorSeparator).toHaveAttribute('aria-valuenow', (await editorSeparator.getAttribute('aria-valuemax'))!)
    await page.screenshot({ path: test.info().outputPath('embedded-file-editor.png') })

    const restoredEditorWindowPromise = application.waitForEvent('window')
    await embeddedEditor.getByRole('button', { name: '更多文件操作' }).click()
    await page.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: '返回独立浮窗' }).click()
    const restoredEditorWindow = await restoredEditorWindowPromise
    await restoredEditorWindow.waitForLoadState('domcontentloaded')
    await restoredEditorWindow.getByRole('button', { name: '更多文件操作' }).click()
    await expect(restoredEditorWindow.getByRole('button', { name: '锁定窗口置顶' })).toBeVisible()
    await restoredEditorWindow.getByRole('button', { name: '嵌入主窗口工作区' }).click()

    await expect(embeddedEditor).toBeVisible()
    await page.locator('[data-tools-toggle]').click()
    await expect(embeddedEditor).toBeHidden()
    await expect(toolsToggle).toHaveAttribute('aria-expanded', 'false')
    expect((await page.getByRole('main').boundingBox())?.width).toBeGreaterThanOrEqual(320)
    const launchShell = async () => {
      const launcher = page!.locator('[data-session-launcher]:visible')
      if (!await launcher.isVisible()) {
        await page!.locator('.workspace-sidebar').getByRole('button', { name: '新建会话', exact: true }).click()
      }
      await launcher.getByRole('combobox', { name: '选择终端' }).click()
      await page!.getByRole('option', { name: /Zsh|Bash|PowerShell/i }).first().click()
      await launcher.getByRole('button', { name: '启动会话', exact: true }).click()
    }
    await launchShell()
    const terminalInput = page.locator('.xterm-helper-textarea').first()
    await expect(terminalInput).toBeAttached({ timeout: 15_000 })
    const terminalScreen = page.locator('.xterm-screen').first()
    await expect(terminalScreen).toBeVisible()
    const terminalBox = await terminalScreen.boundingBox()
    const centerBox = await page.getByRole('main').boundingBox()
    expect(terminalBox?.width).toBeGreaterThan(0)
    expect(terminalBox?.width).toBeLessThanOrEqual(centerBox?.width ?? 0)
    // wait for the shell, not only xterm's DOM — see weave:desktop-release-build-inputs
    await expect(page.locator('.xterm-rows').first()).toContainText(/[>%$#]\s*$/, { timeout: 30_000 })
    await terminalInput.focus()
    await terminalInput.pressSequentially('echo JANUSX_DOCK_FIT')
    await terminalInput.press('Enter')
    await expect(page.locator('.xterm-rows')).toContainText('JANUSX_DOCK_FIT', { timeout: 10_000 })
    await page.screenshot({ path: test.info().outputPath('continuous-workspace.png') })

    const firstTerminalView = terminalScreen.locator('xpath=ancestor::*[@aria-hidden][1]')
    const firstTerminalElement = await terminalScreen.elementHandle()
    if (!firstTerminalElement) throw new Error('First terminal did not expose an xterm screen')

    await launchShell()
    await expect(page.locator('.xterm-screen')).toHaveCount(2, { timeout: 15_000 })
    await page.locator('.workbench-titlebar [aria-controls="workspace-sidebar-content"]').click()
    const heading = page.locator('[data-pane-region="project"] [data-pane-drag-handle^="terminal:"]')
    await expect(heading).toHaveCount(1)
    await page.screenshot({ path: test.info().outputPath('terminal-pane-heading.png') })
    await expect(firstTerminalView).toHaveAttribute('aria-hidden', 'true')
    expect(await firstTerminalElement.evaluate((element) => element.isConnected)).toBe(true)

    const secondTerminalInput = page.locator('.xterm-helper-textarea').nth(1)
    const secondTerminalScreen = page.locator('.xterm-screen').nth(1)
    await expect(secondTerminalScreen).toBeVisible()
    await expect(page.locator('.xterm-rows').nth(1)).toContainText(/[>%$#]\s*$/, { timeout: 30_000 })
    await secondTerminalInput.focus()
    await secondTerminalInput.pressSequentially('echo JANUSX_SECOND_TAB')
    await secondTerminalInput.press('Enter')
    await expect(page.locator('.xterm-rows').nth(1)).toContainText('JANUSX_SECOND_TAB', { timeout: 10_000 })

    await heading.click()
    await page.getByRole('menuitemradio', { checked: false }).click()
    await expect(firstTerminalView).toHaveAttribute('aria-hidden', 'false')
    await expect(terminalScreen).toBeVisible()
    await expect(secondTerminalScreen).toBeHidden()
    expect(await firstTerminalElement.evaluate((element) => element.isConnected)).toBe(true)
    const recoveredTerminalBox = await terminalScreen.boundingBox()
    expect(recoveredTerminalBox?.width).toBeGreaterThan(0)
    expect(recoveredTerminalBox?.height).toBeGreaterThan(0)
    await expect(page.locator('.xterm-rows').first()).toContainText('JANUSX_DOCK_FIT')
    await terminalInput.focus()
    await terminalInput.pressSequentially('echo JANUSX_TAB_RECOVERED')
    await terminalInput.press('Enter')
    await expect(page.locator('.xterm-rows').first()).toContainText('JANUSX_TAB_RECOVERED', { timeout: 10_000 })

    const shell = process.platform === 'win32' ? process.env.ComSpec ?? 'cmd.exe' : process.env.SHELL ?? '/bin/sh'
    terminalId = `desktop-smoke-${process.pid}`
    await expect(
      page.evaluate(() => (window as DesktopWindow).electron.terminal.warmup({ engines: [] })),
    ).resolves.toEqual({ ok: true })
    const createdTerminal = await page.evaluate(
      ({ cwd, id, shell, workspaceId }) =>
        (window as DesktopWindow).electron.terminal.create({
          id,
          workspaceId,
          cwd,
          shell,
          preset: 'shell',
          cols: 80,
          rows: 24,
        }),
      { cwd: workspacePath, id: terminalId, shell, workspaceId: workspace.id },
    )
    expect(createdTerminal.pid).toBeGreaterThan(0)
    const replay = await page.evaluate(
      (id) => (window as DesktopWindow).electron.terminal.replay(id),
      terminalId,
    )
    expect(replay).toEqual({ data: expect.any(String), seq: expect.any(Number) })
    await expect(
      page.evaluate(
        (id) => (window as DesktopWindow).electron.terminal.kill(id),
        terminalId,
      ),
    ).resolves.toEqual({ success: true })
    terminalId = undefined

    const detected = await page.evaluate(
      (path) => (window as DesktopWindow).electron.project.detect(path),
      projectPath,
    )
    expect(detected).toEqual({ success: true, data: { type: 'vite' } })
    const details = await page.evaluate(
      (path) => (window as DesktopWindow).electron.project.detectWithDetails(path),
      projectPath,
    )
    expect(details).toMatchObject({
      success: true,
      data: {
        type: 'vite',
        confidence: expect.any(Number),
        detectedFeatures: ['package.json', 'vite.config.ts'],
        recommendedConfig: { type: 'vite', packageManager: 'npm' },
      },
    })

    await expect(
      page.evaluate(
        (id) => (window as DesktopWindow).electron.workspace.delete(id),
        workspace.id,
      ),
    ).resolves.toEqual({ success: true })
    workspaceId = undefined
    const afterDelete = await page.evaluate(() => (window as DesktopWindow).electron.workspace.list())
    expect(afterDelete.some((item) => item.id === workspace.id)).toBe(false)
  } finally {
    await cleanupRendererFixtures(page, terminalId, workspaceId)
    await closeApplication(application)
    if (fixtureRoot) {
      await rm(fixtureRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
})

test('Browser start page stays visible in an independent window', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-browser-start-'))
  let application: ElectronApplication | undefined
  try {
    application = await electron.launch({
      args: [resolve(process.env.JANUSX_E2E_ENTRY || 'out/main/index.js'), `--user-data-dir=${join(root, 'user-data')}`],
      env: createDesktopTestEnv(root),
    })
    const page = await application.firstWindow()
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    await page.evaluate(() => (window as DesktopWindow).electron.system.setLanguage('en'))
    await seedIntroducedLearning(page)
    await page.reload()
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('button[data-id="browser"]').click()
    await expect(page.locator('[data-browser-start-page]')).toBeVisible()
    const [standalone] = await Promise.all([
      application.waitForEvent('window'),
      page.getByRole('button', { name: 'Pop out to standalone window', exact: true }).click(),
    ])
    await standalone.waitForLoadState('domcontentloaded')
    await expect(standalone.locator('[data-browser-start-page]')).toBeVisible()
    await expect(standalone.getByRole('button', { name: 'Close tab, hold to confirm', exact: true })).toBeInViewport()
    await expect.poll(() => application!.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((window) => window.contentView.children.length),
    )).toEqual([0, 0])
    await standalone.getByRole('button', { name: 'Enter a URL', exact: true }).click()
    await expect(standalone.getByRole('textbox', { name: 'Address bar', exact: true })).toBeFocused()
    await standalone.screenshot({ path: test.info().outputPath('browser-standalone-start.png') })
    await standalone.getByRole('button', { name: 'Embed into main window' }).click()
    await expect(page.locator('[data-browser-start-page]')).toBeVisible()
    const filePath = join(root, 'saved.html')
    await writeFile(filePath, '<title>Saved preview</title><input value="untouched">')
    await page.evaluate(({ filePath, workspacePath }) =>
      window.electron.window.openEditor({ filePath, workspacePath, intent: 'read' }), { filePath, workspacePath: root })
    const tab = page.getByRole('tab', { name: 'Saved preview', exact: true })
    await expect(tab).toBeVisible()
    const preview = () => application!.evaluate(({ webContents }) =>
      webContents.getAllWebContents().find(contents => contents.getTitle() === 'Saved preview')?.getURL())
    const initialUrl = await preview()
    await page.getByRole('button', { name: 'Bookmark this page' }).click()
    await expect(page.getByRole('textbox', { name: 'HTML file' })).toHaveValue(filePath)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Bookmarks' })).toHaveCount(0)
    await tab.locator('..').getByRole('button', { name: /Close tab/ }).click({ delay: 1100 })
    await expect.poll(preview).toBeUndefined()
    const [popup] = await Promise.all([
      application.waitForEvent('window'),
      page.getByRole('button', { name: 'Pop out to standalone window' }).click(),
    ])
    await popup.locator('[data-browser-start-page]').getByRole('button', { name: /Saved preview/ }).click()
    await expect(popup.getByRole('tab', { name: 'Saved preview' })).toBeVisible()
    await expect.poll(preview).not.toBe(initialUrl)
    await expect(popup.getByRole('button', { name: 'Edit bookmark' })).toBeVisible()
  } finally {
    await closeApplication(application)
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

test('Browser load failure, retry, dialogs and close release native browser views', async () => {
  const entry = resolve(process.env.JANUSX_E2E_ENTRY || 'out/main/index.js')
  const fixtureRoot = await mkdtemp(join(tmpdir(), 'janusx-browser-smoke-'))
  let application: ElectronApplication | undefined
  let applicationClosed = false
  let failRequests = true
  const server = createServer((_request, response) => {
    if (failRequests) {
      response.destroy()
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/html' })
    response.end('<!doctype html><title>Browser fixture</title><h1>Workspace browser</h1><input>')
  })
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing fixture port')
    const url = `http://127.0.0.1:${address.port}/`
    application = await electron.launch({
      args: [entry, `--user-data-dir=${join(fixtureRoot, 'user-data')}`],
      env: createDesktopTestEnv(fixtureRoot),
    })
    application.on('close', () => { applicationClosed = true })
    const page = await application.firstWindow()
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    await page.evaluate(async () => {
      const api = (window as DesktopWindow).electron
      await api.system.setLanguage('en')
    })
    await seedIntroducedLearning(page)
    await page.reload()

    const nativeViews = () => application!.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.map((view) => ({ bounds: view.getBounds() })),
    )
    // 工作区浏览器入口收在侧栏工具菜单里（展开 → 选浏览器），每次开的是一个新 surface
    // （id 由渲染层随机生成），且开着时菜单条目置灰，所以"重新打开失败页"=
    // 关掉标签 → 再从菜单点入口 → 重新导航到 fixture 地址。
    const toolTrigger = page.locator('button[data-id="tool-menu"]')
    const browserItem = page.locator('button[data-id="browser"]')
    const expectBrowserEntryAvailable = async () => {
      await expect(toolTrigger).toBeEnabled()
      await toolTrigger.click()
      await expect(browserItem).toBeEnabled()
      // 断言完收起菜单，让"入口恢复可点"与后续"再打开"各测各的，也避免二次点击把菜单切回去。
      await page.keyboard.press('Escape')
      await expect(toolTrigger).toHaveAttribute('aria-expanded', 'false')
    }
    const addressBar = page.getByRole('textbox', { name: 'Address bar' })
    const openFixturePage = async () => {
      await expectBrowserEntryAvailable()
      await toolTrigger.click()
      await browserItem.click()
      await expect(page.locator('[data-browser-start-page]')).toBeVisible()
      await expect.poll(nativeViews).toHaveLength(0)
      await page.getByRole('button', { name: 'Enter a URL', exact: true }).click()
      await expect(addressBar).toBeFocused()
      await addressBar.fill(url)
      await addressBar.press('Enter')
      const tabId = await page.locator('[data-tab-id]').first().getAttribute('data-tab-id')
      expect(tabId).toMatch(/^browser:/)
      return tabId!.slice('browser:'.length)
    }
    const surfaceId = await openFixturePage()
    const error = page.getByRole('alert').filter({ hasText: 'ERR_EMPTY_RESPONSE' })
    await expect(error).toBeVisible()
    await expect(error).toContainText(url)
    await expect(addressBar).toHaveValue(url)
    await expect.poll(nativeViews).toHaveLength(0)

    const closeBrowser = page.locator('[data-pane-region="tools"] [data-tab-id^="browser:"] [data-tab-close]')
    await closeBrowser.click({ delay: 1100 })
    await expect(error).toHaveCount(0)
    await expectBrowserEntryAvailable()
    expect(await page.evaluate((id) => (window as DesktopWindow).electron.browser.getState(id), surfaceId)).toBeNull()
    await openFixturePage()
    await expect(error).toBeVisible()

    failRequests = false
    await error.getByRole('button', { name: 'Retry' }).click()
    await expect(error).toHaveCount(0)
    await expect.poll(nativeViews).toHaveLength(1)
    await expect.poll(() => application!.evaluate(({ webContents }) =>
      webContents.getAllWebContents().some((contents) => contents.getTitle() === 'Browser fixture'),
    )).toBe(true)

    const original = await nativeViews()
    const guest = await application.evaluate(({ webContents }) =>
      webContents.getAllWebContents().find(contents => contents.getTitle() === 'Browser fixture')!.id)
    await application.evaluate(({ webContents }, id) =>
      webContents.fromId(id)!.executeJavaScript('document.querySelector("input").value = "unsent draft"'), guest)
    await page.getByRole('button', { name: 'Expand browser' }).click()
    await expect.poll(async () => (await nativeViews())[0]?.bounds.width ?? 0).toBeGreaterThan(original[0].bounds.width)
    await application.evaluate(({ webContents }, id) => {
      const contents = webContents.fromId(id)!
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'D', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] })
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'D' })
    }, guest)
    const bookmarks = page.getByRole('dialog', { name: 'Bookmarks' })
    await expect(bookmarks).toBeVisible()
    await expect.poll(nativeViews).toHaveLength(0)
    await bookmarks.getByRole('button', { name: 'Save' }).click()
    await expect.poll(nativeViews).toHaveLength(1)
    await application.evaluate(({ webContents }, id) => {
      const contents = webContents.fromId(id)!
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    }, guest)
    await expect.poll(nativeViews).toEqual(original)
    expect(await application.evaluate(({ webContents }, id) =>
      webContents.fromId(id)!.executeJavaScript('document.querySelector("input").value'), guest)).toBe('unsent draft')
    await expect(page.getByRole('button', { name: 'Edit bookmark' })).toBeVisible()

    // Blank tabs must detach the native page, then restore it on activation.
    await page.getByRole('button', { name: 'New tab', exact: true }).click()
    await expect(page.locator('[data-browser-start-page]')).toBeVisible()
    await expect(addressBar).toHaveValue('')
    await expect.poll(nativeViews).toHaveLength(0)
    await page.getByRole('tab', { name: 'Browser fixture', exact: true }).click()
    await expect(page.locator('[data-browser-start-page]')).toHaveCount(0)
    await expect.poll(nativeViews).toHaveLength(1)

    // A DOM visibility assertion alone cannot detect a WebContentsView covering a dialog.
    // Check Electron's native child tree as well, then click the real cancel button.
    const closeButton = page.locator('[data-window-action="close"]')
    await closeButton.click()
    const confirmation = page.getByRole('dialog', { name: 'Confirm close', exact: true })
    await expect(confirmation).toBeVisible()
    await expect.poll(nativeViews).toHaveLength(0)
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(confirmation).toHaveCount(0)
    await expect.poll(nativeViews).toHaveLength(1)

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page.locator('[data-workbench-settings]')).toBeVisible()
    await expect.poll(nativeViews).toHaveLength(0)
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-workbench-settings]')).toHaveCount(0)
    await expect.poll(nativeViews).toHaveLength(1)

    await closeBrowser.click({ delay: 1100 })
    await expect.poll(nativeViews).toHaveLength(0)
    await expectBrowserEntryAvailable()
    expect(await page.evaluate((id) => (window as DesktopWindow).electron.browser.getState(id), surfaceId)).toBeNull()

    // The main window closes on every platform. macOS keeps the app running until an explicit quit.
    await openFixturePage()
    await expect.poll(nativeViews).toHaveLength(1)
    await closeButton.click()
    await expect.poll(nativeViews).toHaveLength(0)
    await Promise.all([
      process.platform === 'darwin' ? page.waitForEvent('close') : application.waitForEvent('close'),
      confirmation.getByRole('button', { name: 'Quit', exact: true }).click(),
    ])
    if (process.platform === 'darwin') await expect.poll(() => application!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0)
  } finally {
    if (!applicationClosed) await closeApplication(application)
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(fixtureRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
