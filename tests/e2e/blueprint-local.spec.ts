import { createLegacyBlueprintFixture } from '../../scripts/plugins/legacy-blueprint-fixture.mjs'
import { developerPackageButton } from '../../scripts/plugins/desktop-development.mjs'
import { test, expect, electron, visibleDesktopStep, type ElectronApplication } from './fixtures/desktop-test'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { prepareBlueprintDevelopment, prepareBlueprintPair } from '../../scripts/plugins/blueprint-dev.mjs'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import { SUPPORTED_HARNESS_PROFILE } from '@janus-agent/harness-node'
import { randomUUID } from 'node:crypto'
import { CODEX_CONVERSATION_CAPABILITIES, type ConversationSnapshot } from '../../src/shared/conversation-display'
import { TERMINAL_EVENT_CHANNELS, type TerminalCreatedEvent } from '../../src/shared/ipc/terminal'
import { AUTOMATIONS_CHANNELS } from '../../src/shared/ipc/automations'

async function closeTestDesktop(app: ElectronApplication) {
  if (process.platform !== 'darwin') return app.close()
  // Closing the last Mac window keeps JanusX running. Crashpad can retain the test stderr after exit.
  const child = app.process()
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit')
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000)
    try {
      await app.evaluate(({ app }) => { setImmediate(() => app.quit()) }).catch(() => {})
      await exited
    } finally { clearTimeout(timer) }
  }
  child.stdout?.destroy(); child.stderr?.destroy()
}

test('keeps the Blueprint header and native page across worktrees and workspaces, and discovers missing Notes without a backend error', async () => {
  test.setTimeout(180_000)
  const directory = await mkdtemp(join(resolve('.cache'), 'blueprint-scope-'))
  let app: ElectronApplication | undefined
  try {
    execFileSync(process.execPath, ['plugins/blueprint/build.mjs'], { windowsHide: true, stdio: 'pipe' })
    const build = await prepareBlueprintDevelopment(process.cwd(), directory)
    execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config',
      'scripts/plugins/blueprint-dev.config.ts', '--outDir', build.appDirectory], { env: { ...process.env, JANUSX_BLUEPRINT_LOCAL_DIRECTORY: directory }, windowsHide: true, stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 })
    const project = join(directory, 'main-project'), feature = join(directory, 'feature-checkout'), empty = join(directory, 'empty-checkout'), other = join(directory, 'other-project')
    const createNotes = async (root: string, title: string) => {
      await mkdir(join(root, '.agents/notes'), { recursive: true })
      await writeFile(join(root, '.agents/harness.json'), JSON.stringify({ schemaVersion: 1, repoId: randomUUID(), name: title, profile: SUPPORTED_HARNESS_PROFILE }))
      await writeFile(join(root, '.agents/notes/module.md'), `---\n${JSON.stringify({ schema: 'harness-note/2', id: randomUUID(), kind: 'module', lifecycle: 'accepted', created: '2026-10-27',
        updated: '2026-10-27T00:00:00Z', role: 'project', moduleState: 'partial' })}\n---\n# ${title}\n\n## Responsibility\n\n${title} saved content.\n\n## Design\n\nIndependent workspace.\n\n**Review scope** uses *emphasis*, \`scope.name\` and [Design](#design).\n\n\`\`\`text\nplain block\n\`\`\`\n\n- First item\n- Second item\n\n> Scope quote\n\n| Scope | State |\n| --- | ---: |\n| Project | Ready |\n`)
    }
    await createNotes(project, 'Main scope'); await createNotes(other, 'Other workspace')
    const git = (args: string[]) => execFileSync('git', args, { cwd: project, windowsHide: true, stdio: 'pipe' })
    git(['init', '--initial-branch=blueprint-main']); git(['add', '.agents'])
    git(['-c', 'user.name=Scope fixture', '-c', 'user.email=scope@fixture.invalid', 'commit', '-m', 'Fixture Notes'])
    git(['worktree', 'add', '-b', 'blueprint-feature', feature])
    await writeFile(join(feature, '.agents/notes/module.md'), (await readFile(join(feature, '.agents/notes/module.md'), 'utf8')).replaceAll('Main scope', 'Feature scope'))
    git(['worktree', 'add', '-b', 'blueprint-empty', empty]); await rm(join(empty, '.agents'), { recursive: true })
    const { ELECTRON_RUN_AS_NODE: _node, NODE_OPTIONS: _options, ...env } = createDesktopTestEnv(directory)
    app = await electron.launch({ args: [resolve('scripts/plugins/blueprint-dev-entry.mjs'), `--user-data-dir=${build.profile}`], env: { ...env, JANUSX_BLUEPRINT_LOCAL_DIRECTORY: directory } })
    const page = await app.firstWindow()
    app.context().setDefaultTimeout(15_000)
    await page.locator('.workspace-sidebar').waitFor()
    await page.evaluate(() => (window as any).electron.system.setLanguage('en')); await seedIntroducedLearning(page)
    const workspace = await page.evaluate(path => (window as any).electron.workspace.create({ name: 'Scope project', path }), project)
    const otherWorkspace = await page.evaluate(path => (window as any).electron.workspace.create({ name: 'Other scope project', path }), other)
    await page.reload(); await page.getByText('Scope project', { exact: true }).filter({ visible: true }).first().click()
    const terminalId = randomUUID()
    await page.evaluate(({ workspace, terminalId, processPlatformShell }) => (window as any).electron.terminal.create({
      id: terminalId, workspaceId: workspace.id, cwd: workspace.path, shell: processPlatformShell,
    }), { workspace, terminalId, processPlatformShell: process.platform === 'win32' ? 'powershell.exe' : '/bin/sh' })
    expect(await page.evaluate(({ id, projects }) => (window as any).electron.plugins.request({ type: 'enable', id, projects }),
      { id: build.id, projects: [workspace.id, otherWorkspace.id] })).toMatchObject({ ok: true })
    const blueprintEntry = page.locator(`[data-workspace-blueprint="${workspace.id}"]`)
    const otherBlueprintEntry = page.locator(`[data-workspace-blueprint="${otherWorkspace.id}"]`)
    await page.mouse.move(0, 0)
    const idleBlueprintColor = await blueprintEntry.evaluate(element => getComputedStyle(element).color)
    await page.getByRole('button', { name: 'Scope project, drag to reorder or group', exact: true }).hover()
    await expect(blueprintEntry).not.toHaveCSS('color', idleBlueprintColor)
    await expect(otherBlueprintEntry).toHaveCSS('color', idleBlueprintColor)
    const projectName = page.getByRole('button', { name: 'Scope project, drag to reorder or group', exact: true }).getByText('Scope project', { exact: true })
    await blueprintEntry.hover()
    await expect(page.getByRole('tooltip')).toHaveText('Blueprint')
    await projectName.hover({ position: { x: 5, y: 5 } })
    await expect(page.getByRole('tooltip')).toHaveText('Scope project · Drag to reorder or group')
    await blueprintEntry.hover()
    await expect(page.getByRole('tooltip')).toHaveText('Blueprint')
    await blueprintEntry.click()
    const tools = page.locator('[data-pane-region="tools"]')
    const blueprintTab = tools.getByRole('tab', { name: 'Blueprint', exact: true })
    await expect(blueprintTab).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('[data-plugin-workbench]')).toHaveCount(0)
    await expect.poll(() => app!.context().pages().some(candidate => candidate.url().startsWith('janusx-plugin:'))).toBe(true)
    const plugin = app.context().pages().find(candidate => candidate.url().startsWith('janusx-plugin:'))!
    const loaded = async (title: string) => {
      await expect(plugin.getByRole('heading', { name: title, level: 2, exact: true })).toBeVisible({ timeout: 20_000 })
      await expect(plugin.locator('.markdown-preview')).toContainText(`${title} saved content.`)
      await expect(plugin.locator('.bp-node-card').first()).toBeVisible()
    }
    await loaded('Main scope')
    const readIssues = plugin.getByRole('button', { name: 'Note reading issues', exact: true })
    await plugin.getByRole('button', { name: 'More', exact: true }).click()
    await expect(readIssues).toHaveCount(0)
    await plugin.keyboard.press('Escape')
    // Verify the same Note in two native windows, including live updates to the retained plugin page.
    await page.evaluate(project => (window as any).electron.window.openEditor({
      filePath: project + '/.agents/notes/module.md', workspacePath: project, floating: true,
    }), project)
    await expect.poll(() => app!.windows().some(window => window.url().includes('editorWindow=1'))).toBe(true)
    const editor = app.windows().find(window => window.url().includes('editorWindow=1'))!
    const preview = editor.locator('.markdown-preview')
    const editorCode = preview.locator('code').filter({ hasText: /^scope\.name$/ })
    await expect(editorCode).toBeVisible()
    const themeDefault = await editorCode.evaluate(element => getComputedStyle(element).color)
    const reader = plugin.locator('.bp-note-reader .markdown-preview')
    // The reader hides the duplicated document title but preserves its anchor.
    await expect(reader.locator('h1').first()).toHaveClass('bp-note-title-anchor')
    await expect(reader.locator('h1').first()).toHaveCSS('clip-path', 'inset(50%)')
    for (const [selector, properties] of [
      ['h2', ['font-family', 'font-size', 'font-weight', 'line-height', 'border-bottom-width', 'margin-bottom', 'padding-bottom']],
      ['p', ['font-family', 'font-size', 'line-height', 'margin-bottom']],
      ['li', ['font-family', 'line-height', 'margin-bottom']],
      ['blockquote', ['border-left-width', 'padding-left']],
      ['th:last-child', ['font-size', 'padding-left', 'border-right-color', 'text-align']],
      ['pre code', ['font-family', 'font-size', 'line-height', 'white-space']],
    ] as const) {
      const expected = await preview.locator(selector).first().evaluate((element, names) =>
        names.map(name => getComputedStyle(element).getPropertyValue(name)), properties)
      for (const [index, property] of properties.entries()) {
        await expect(reader.locator(selector).first()).toHaveCSS(property, expected[index])
      }
    }
    const block = reader.locator('pre code')
    const blockColor = await block.evaluate(element => getComputedStyle(element).color)
    const checkAccent = async (color: string) => {
      await expect(editorCode).toHaveCSS('color', color)
      for (const selector of ['strong', 'em', ':not(pre) > code', '.bp-note-link']) {
        await expect(reader.locator(selector).first()).toHaveCSS('color', color)
      }
      await expect(plugin.getByRole('tab', { name: 'Body', exact: true })).toHaveCSS('border-bottom-color', color)
      await expect(block).toHaveCSS('color', blockColor)
    }
    await checkAccent(themeDefault)
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-tab="appearance"]').click()
    const setting = page.getByRole('group', { name: 'Content accent color', exact: true })
    const hex = setting.getByRole('textbox', { name: 'Content accent color hex value' })
    await hex.fill('#74c7b8'); await hex.press('Enter')
    await checkAccent('rgb(116, 199, 184)')
    const initialTheme = await plugin.locator('html').getAttribute('data-theme')
    await page.locator('label:has(input[type="radio"][value="planche"])').click()
    await expect(plugin.locator('html')).toHaveAttribute('data-theme', 'planche')
    await expect(editor.locator('html')).toHaveAttribute('data-theme', 'planche')
    const paperAccent = await editorCode.evaluate(element => getComputedStyle(element).color)
    expect(paperAccent).not.toBe('rgb(116, 199, 184)')
    await expect(reader.locator('.bp-note-link')).toHaveCSS('color', paperAccent)
    await page.locator(`label:has(input[type="radio"][value="${initialTheme}"])`).click()
    await checkAccent('rgb(116, 199, 184)')
    await setting.getByRole('button', { name: 'Reset to default' }).click()
    await checkAccent(themeDefault)
    await page.locator('[data-settings-trigger]').click()
    await editor.close()
    await plugin.getByRole('button', { name: 'Filter blueprint', exact: true }).click()
    const filters = plugin.getByRole('region', { name: 'Filter blueprint' })
    await filters.getByRole('button').first().click()
    await filters.getByRole('option').first().click()
    await plugin.keyboard.press('Escape')
    await expect(filters).toBeHidden()
    const identity = await plugin.evaluate(() => {
      ;(window as any).scopeHeader = document.querySelector('.blueprint-workbench-topbar')
      ;(window as any).scopeCard = document.querySelector('.blueprint-workbench-card--canvas')
      return { url: location.href, timeOrigin: performance.timeOrigin }
    })
    const retained = async () => {
      expect(plugin.isClosed()).toBe(false)
      expect(await plugin.evaluate(() => ({ url: location.href, timeOrigin: performance.timeOrigin }))).toEqual(identity)
      expect(await plugin.evaluate(() => (window as any).scopeHeader === document.querySelector('.blueprint-workbench-topbar'))).toBe(true)
      expect(await plugin.evaluate(() => (window as any).scopeCard === document.querySelector('.blueprint-workbench-card--canvas'))).toBe(false)
      await expect(blueprintTab).toHaveAttribute('aria-selected', 'true')
    }
    const worktree = async (branch: string) => {
      await plugin.getByRole('button', { name: 'Switch worktree', exact: true }).click()
      await plugin.getByRole('option', { name: new RegExp(branch) }).click()
    }
    const settled = async () => {
      await expect.poll(() => plugin.locator('.blueprint-workbench-shell').evaluate(element =>
        element.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity).length)).toBe(0)
    }
    await worktree('blueprint-feature'); await loaded('Feature scope'); await retained()
    await expect(plugin.locator('.bp-workspace-project')).toContainText('Scope project')
    await plugin.getByRole('button', { name: 'Janus chat', exact: true }).click()
    const draft = plugin.locator('.discussion textarea')
    await draft.fill('Feature branch draft')
    await page.locator('[data-tools-toggle]').click()
    await expect(tools).toHaveAttribute('aria-hidden', 'true')
    const menuButton = page.locator('button[data-id="tool-menu"]')
    await menuButton.click()
    const menuEntry = page.getByRole('menuitem', { name: 'Blueprint', exact: true })
    await expect(menuEntry).toContainText('Open')
    await menuEntry.click()
    await expect(blueprintTab).toHaveAttribute('aria-selected', 'true')
    await expect(draft).toHaveValue('Feature branch draft')
    await menuButton.click()
    await page.getByRole('menuitem', { name: 'Open a Markdown document' }).click()
    await expect(blueprintTab).toHaveAttribute('aria-selected', 'false')
    await blueprintEntry.click()
    await expect(blueprintTab).toHaveAttribute('aria-selected', 'true')
    await expect(draft).toHaveValue('Feature branch draft')
    const terminal = page.locator(`[data-sidebar-terminal="${terminalId}"]`)
    const branchDisclosure = page.locator(`[data-branch-disclosure="${project}"]`)
    if (await branchDisclosure.getAttribute('aria-expanded') === 'false') await branchDisclosure.click()
    await terminal.click()
    await expect(terminal).toHaveAttribute('aria-current', 'true')
    await loaded('Main scope')
    await expect(blueprintEntry).toHaveAttribute('aria-current', 'true')
    await terminal.hover()
    await expect(blueprintEntry).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await blueprintEntry.hover()
    await expect(blueprintEntry).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(page.getByRole('tooltip')).toHaveText('Blueprint')
    await blueprintEntry.click()
    await expect(blueprintTab).toHaveCount(1)
    await expect(blueprintTab).toHaveAttribute('aria-selected', 'true')
    await expect(terminal).toHaveAttribute('aria-current', 'true')
    await expect(page.locator('main[data-workbench-covered]')).toHaveAttribute('data-workbench-covered', 'false')
    await worktree('blueprint-empty')
    await expect(plugin.getByRole('heading', { name: 'No Blueprint Notes detected', exact: true })).toBeVisible()
    await expect(plugin.getByRole('alert')).toHaveCount(0); await retained()
    await expect(plugin.getByRole('button', { name: 'Preview initialization', exact: true })).toBeVisible()
    await settled(); await expect(plugin.locator('.blueprint-workspace-empty')).toHaveCSS('opacity', '1')
    await plugin.screenshot({ path: 'artifacts/plugins/blueprint-empty-worktree.png' })
    await worktree('blueprint-main'); await loaded('Main scope'); await retained()
    await createNotes(empty, 'Recovered scope')
    const identityFile = join(empty, '.agents/harness.json')
    const savedIdentity = await readFile(identityFile)
    await rm(identityFile)
    await worktree('blueprint-empty')
    await expect(plugin.getByRole('heading', { name: 'Blueprint Notes could not be read' })).toBeVisible()
    await readIssues.click()
    const issuePanel = plugin.getByRole('region', { name: 'Note reading issues' })
    await expect(issuePanel).toContainText('project configuration')
    await expect(issuePanel.getByText('NOT_READY', { exact: true }).first()).toBeHidden()
    await issuePanel.locator('summary').filter({ hasText: 'Technical details' }).first().click()
    await expect(issuePanel).toContainText('.agents/harness.json')
    await plugin.keyboard.press('Escape')
    await writeFile(identityFile, savedIdentity)
    await plugin.getByRole('button', { name: 'Reload', exact: true }).click()
    await loaded('Recovered scope')
    await worktree('blueprint-main'); await loaded('Main scope')
    await page.locator(`[data-workspace-blueprint="${otherWorkspace.id}"]`).click()
    await loaded('Other workspace'); await retained()
    await page.locator(`[data-workspace-blueprint="${workspace.id}"]`).click()
    await loaded('Main scope'); await retained()
    await expect(plugin.getByRole('alert')).toHaveCount(0)
    await settled()
    await plugin.screenshot({ path: 'artifacts/plugins/blueprint-retained-header.png' })
    await page.evaluate(() => (window as any).electron.system.setLanguage('zh-CN'))
    const chineseTab = tools.getByRole('tab', { name: '蓝图', exact: true })
    await expect(chineseTab).toHaveAttribute('aria-selected', 'true')
    await menuButton.click()
    const chineseEntry = page.getByRole('menuitem', { name: '蓝图', exact: true })
    await expect(chineseEntry).toContainText('已打开')
    await chineseEntry.click()
    await expect.poll(() => plugin.evaluate(() => performance.timeOrigin)).toBe(identity.timeOrigin)
    await chineseTab.locator('[data-tab-close]').click({ delay: 1100 })
    await expect.poll(() => plugin.isClosed()).toBe(true)
    await expect(tools.getByRole('tab')).toHaveCount(1)
    await expect(terminal).toHaveAttribute('aria-current', 'true')
  } finally {
    if (app) {
      await closeTestDesktop(app)
    }
    if (process.env.JANUS_BLUEPRINT_KEEP_ARTIFACTS !== '1') await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('local signed build installs disabled, opens in the full desktop and visualizes project Notes without Weave', async ({}, testInfo) => {
  test.setTimeout(180_000)
  const cache = resolve('.cache')
  await mkdir(cache, { recursive: true })
  const directory = await mkdtemp(join(cache, 'blueprint-test-'))
  let app: ElectronApplication | undefined
  try {
    execFileSync(process.execPath, ['plugins/blueprint/build.mjs'], { windowsHide: true, stdio: 'pipe' })
    const build = await prepareBlueprintDevelopment(process.cwd(), directory)
    const compileEnv = { ...process.env, JANUSX_BLUEPRINT_LOCAL_DIRECTORY: directory }
    execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config',
      'scripts/plugins/blueprint-dev.config.ts', '--outDir', build.appDirectory], { env: compileEnv, windowsHide: true, stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 })
    const project = join(directory, 'project')
    await createLegacyBlueprintFixture(project)
    const projectDescription = (await readFile(join(project, '.agents/notes/module.md'), 'utf8')).split('## Responsibility')[1].trim().split('\n')[0]
    expect(projectDescription.length).toBeGreaterThan(10)
    // Two real Git worktrees share Note identities but contain different saved text.
    execFileSync('git', ['init', '--initial-branch=blueprint-main'], { cwd: project, windowsHide: true, stdio: 'pipe' })
    execFileSync('git', ['add', '.agents'], { cwd: project, windowsHide: true, stdio: 'pipe' })
    execFileSync('git', ['-c', 'user.name=Blueprint fixture', '-c', 'user.email=blueprint@fixture.invalid', 'commit', '-m', 'Fixture Notes'], { cwd: project, windowsHide: true, stdio: 'pipe' })
    const feature = join(directory, 'feature-checkout')
    execFileSync('git', ['worktree', 'add', '-b', 'blueprint-feature', feature], { cwd: project, windowsHide: true, stdio: 'pipe' })
    const featureNote = join(feature, '.agents/notes/module.md')
    await writeFile(featureNote, (await readFile(featureNote, 'utf8')).replace(/^# JanusX\s*$/m, '# Worktree fixture') + '\nWorktree-specific saved content.\n')
    await writeFile(join(project, '.agents/notes/broken-fixture.md'), '---\n{"schema":"harness-note/2",oops}\n---\n')
    const { ELECTRON_RUN_AS_NODE: _node, NODE_OPTIONS: _options, ...env } = createDesktopTestEnv(directory)
    app = await electron.launch({ args: [resolve('scripts/plugins/blueprint-dev-entry.mjs'), `--user-data-dir=${build.profile}`],
      env: { ...env, JANUSX_BLUEPRINT_LOCAL_DIRECTORY: directory } })
    const page = await app.firstWindow()
    app.context().setDefaultTimeout(15_000)
    await page.locator('.workspace-sidebar').waitFor()
    await page.evaluate(() => (window as any).electron.system.setLanguage('en'))
    await seedIntroducedLearning(page)
    const listed = await page.evaluate(() => (window as any).electron.plugins.request({ type: 'list' }))
    expect(listed).toMatchObject({ ok: true, data: { developmentMode: false, plugins: [{ enabled: false, source: { kind: 'official' }, manifest: { id: build.id, version: build.version } }] } })
    expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(build.profile)
    expect(await app.evaluate(() => process.env.JANUSX_KNOWLEDGE_ROOT)).toBe(join(build.profile, 'knowledge'))
    await page.evaluate(path => (window as any).electron.workspace.create({ name: 'Local project', path }), project)
    await page.reload()
    await page.getByText('Local project', { exact: true }).filter({ visible: true }).first().click()
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-tab="plugins"]').click()
    const card = page.locator('[data-plugin-id="official.blueprint"]')
    await expect(card).toContainText(build.version)
    // Exercise the real main-window import picker and verifier with no catalog or sidecar JSON.
    await app.evaluate(({ dialog }) => {
      ;(globalThis as any).pluginImportPath = null
      ;(dialog as any).showOpenDialog = async (_window: unknown, options: { filters: { extensions: string[] }[] }) => {
        if (options.filters[0].extensions[0] !== 'jxp') throw new Error('Expected the package picker')
        const path = (globalThis as any).pluginImportPath
        return { canceled: !path, filePaths: path ? [path] : [] }
      }
    })
    await (await developerPackageButton(page)).click()
    await expect(await developerPackageButton(page)).toBeEnabled()
    await page.getByRole('tab', { name: /^Installed/ }).click()
    await expect(card).toContainText(build.version)
    const invalidPackage = join(directory, 'invalid.jxp')
    await writeFile(invalidPackage, 'invalid package')
    await app.evaluate((_electron, path) => { (globalThis as any).pluginImportPath = path }, invalidPackage)
    await (await developerPackageButton(page)).click()
    await expect(page.getByRole('alert')).toContainText('incomplete, corrupt or unsupported')
    await page.getByRole('tab', { name: /^Installed/ }).click()
    await expect(card).toContainText(build.version)
    expect(await page.evaluate(() => (window as any).electron.plugins.request({ type: 'importPackage', path: 'C:/untrusted.jxp' }))).toMatchObject({ ok: false, code: 'INVALID_REQUEST' })
    await page.evaluate(() => (window as any).electron.plugins.request({ type: 'uninstall', id: 'official.blueprint' }))
    await expect(card).toHaveCount(0)
    const standalonePackage = join(directory, 'blueprint.jxp')
    await cp(build.archive, standalonePackage)
    await app.evaluate((_electron, path) => { (globalThis as any).pluginImportPath = path }, standalonePackage)
    await (await developerPackageButton(page)).click()
    await expect(page.getByRole('status')).toContainText('Plugin package installed')
    await expect(page.getByRole('tab', { name: /^Installed/ })).toHaveAttribute('aria-selected', 'true')
    await expect(card).toContainText(build.version)
    expect(await page.evaluate(() => (window as any).electron.plugins.request({ type: 'list' }))).toMatchObject({ ok: true, data: { developmentMode: true, plugins: [{ enabled: false }] } })
    const review = page.getByRole('region', { name: 'Review permissions' })
    if (!await review.isVisible()) await card.getByRole('button', { name: 'Review permissions', exact: true }).click()
    await review.getByRole('button', { name: 'Grant and enable', exact: true }).click()
    await page.locator('[data-tab="extension:official.blueprint/settings"]').click()
    const guest = async () => {
      await expect.poll(() => app!.context().pages().some(candidate => candidate.url().startsWith('janusx-plugin:'))).toBe(true)
      return app!.context().pages().find(candidate => candidate.url().startsWith('janusx-plugin:'))!
    }
    let plugin = await guest()
    await expect(plugin.getByRole('heading', { name: 'Blueprint settings', exact: true })).toBeVisible()
    const title = (await page.locator('[data-workbench-settings] > section > header h2').boundingBox())!
    const nativeView = (await page.locator('[data-plugin-settings-page] [data-plugin-native]').boundingBox())!
    for (const target of ['.jx-settings-hint', 'fieldset h3', '[data-jx-settings-group]']) {
      const element = (await plugin.locator(`.blueprint-settings ${target}`).first().boundingBox())!
      expect(Math.abs(nativeView.x + element.x - title.x), target).toBeLessThanOrEqual(1)
    }
    await plugin.getByLabel('Commits per check', { exact: true }).fill('9')
    await expect(plugin.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible()
    await page.locator('[data-settings-trigger]').click()
    await expect.poll(() => plugin.isClosed()).toBe(true)
    await page.locator('button[data-id="tool-menu"]').click()
    await expect(page.getByRole('menuitem', { name: '蓝图设置', exact: true })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'Blueprint', exact: true }).click()
    const workbench = page.locator('[data-pane-region="tools"] [data-plugin-view="official.blueprint/blueprint"]')
    await expect(page.getByRole('tab', { name: 'Blueprint', exact: true })).toHaveAttribute('aria-selected', 'true')
    plugin = await guest()
    await expect(plugin.getByRole('heading', { name: 'JanusX', level: 2, exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(plugin.locator('.markdown-preview')).toContainText(projectDescription, { timeout: 30_000 })
    await plugin.getByRole('button', { name: 'Switch worktree', exact: true }).click()
    await plugin.getByRole('option', { name: /blueprint-feature/ }).click()
    await expect(plugin.getByRole('heading', { name: 'Worktree fixture', level: 2, exact: true })).toBeVisible({ timeout: 30_000 })
    expect(plugin.isClosed()).toBe(false)
    await expect(plugin.locator('.markdown-preview')).toContainText('Worktree-specific saved content.')
    await expect(workbench).toBeVisible()
    await plugin.getByRole('button', { name: 'Switch worktree', exact: true }).click()
    await plugin.getByRole('option', { name: /blueprint-main/ }).click()
    await expect(plugin.getByRole('heading', { name: 'JanusX', level: 2, exact: true })).toBeVisible({ timeout: 30_000 })
    expect(plugin.isClosed()).toBe(false)
    await expect(plugin.locator('.markdown-preview')).not.toContainText('Worktree-specific saved content.')
    await expect(plugin.locator('.bp-note-review__content')).toBeHidden()
    await plugin.getByRole('tab', { name: /^Related( Notes)?$/ }).click()
    const relation = plugin.locator('.bp-note-relation-card').filter({ has: plugin.locator('.bp-reader-card__toggle:enabled') }).first()
    await relation.getByRole('button', { name: /^Preview Note/ }).click()
    await expect(relation.locator('.markdown-preview')).toBeVisible()
    await expect(relation.locator('.markdown-preview')).not.toBeEmpty()
    await plugin.getByRole('tab', { name: 'Body', exact: true }).click()
    await expect(plugin.locator('.bp-note-relations')).toHaveCount(0)
    await expect(workbench).toBeVisible()
    await expect(page.locator('.plugin-workbench-header')).toHaveCount(0)
    await expect(plugin.locator('.blueprint-workbench-topbar')).toHaveCount(1)
    await expect(plugin.locator('.note-list')).toHaveCount(0)
    await expect(plugin.locator('.discussion')).toHaveCount(0)
    await expect(plugin.locator('.bp-node-card').first()).toBeVisible()
    await expect(plugin.locator('.react-flow__controls')).toHaveCount(0)
    await expect(plugin.locator('.bp-canvas-legend')).toContainText('Pending suggestions')
    expect(await plugin.locator('.blueprint-workbench-toolbar').evaluate(element => {
      const rect = element.getBoundingClientRect()
      return [...element.children].filter(child => child.matches('button, input, select')).every(child => {
        const control = child.getBoundingClientRect()
        return control.top >= rect.top && control.bottom <= rect.bottom
      })
    })).toBe(true)
    expect(await workbench.evaluate(element => {
      const rect = element.getBoundingClientRect()
      const sidebar = document.querySelector('.workspace-sidebar')!.getBoundingClientRect()
      return rect.left >= sidebar.right - 1 && rect.top > 0 && rect.width > 0
    })).toBe(true)
    const diagnostics = plugin.getByRole('button', { name: 'Note reading issues' })
    await expect(diagnostics).toBeHidden()
    const canvasTop = (await plugin.locator('.blueprint-workbench-body').boundingBox())!.y
    await plugin.getByRole('button', { name: 'More', exact: true }).click()
    await diagnostics.click()
    const issuePanel = plugin.getByRole('region', { name: 'Note reading issues' })
    await expect(issuePanel).toBeVisible()
    await expect(issuePanel).toContainText('Some notes or connections may be missing')
    const issue = issuePanel.getByText('.agents/notes/broken-fixture.md', { exact: true }).first()
    await expect(issue).toBeHidden()
    await issuePanel.locator('section').filter({ hasText: '.agents/notes/broken-fixture.md' }).locator('summary').click()
    await expect(issue).toBeVisible()
    expect((await plugin.locator('.blueprint-workbench-body').boundingBox())!.y).toBe(canvasTop)
    await plugin.keyboard.press('Escape')
    await expect(issuePanel).toBeHidden()
    await expect(diagnostics).toBeFocused()
    await plugin.keyboard.press('Escape')
    await plugin.getByRole('button', { name: 'Janus chat', exact: true }).click()
    await expect(plugin.locator('.discussion')).toBeVisible()
    await expect(plugin.locator('.bp-maintenance-composer')).toBeVisible()
    await expect(plugin.locator('.bp-maintenance-greeting')).toBeVisible()
    await expect.poll(() => plugin.locator('.blueprint-workbench-body').evaluate(element =>
      element.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity).length)).toBe(0)
    await expect(plugin.locator('.bp-node-detail')).toBeHidden()
    const inspector = (await plugin.locator('.discussion').boundingBox())!
    const canvas = (await plugin.locator('.blueprint-workbench-card--canvas').boundingBox())!
    expect(inspector.x).toBeGreaterThanOrEqual(canvas.x + canvas.width - 1)
    expect(await plugin.locator('.bp-maintenance-composer').evaluate(element => {
      const rect = element.getBoundingClientRect(), panel = element.closest('.discussion')!.getBoundingClientRect()
      return rect.bottom <= panel.bottom && rect.top > panel.top
    })).toBe(true)
    // Opening the original right card must refit the center after its transition.
    await expect.poll(() => plugin.locator('.react-flow').evaluate(element => {
      const canvas = element.getBoundingClientRect()
      const cards = [...element.querySelectorAll('.bp-node-card')]
      return cards.length > 0 && cards.every(card => {
        const rect = card.getBoundingClientRect()
        return rect.left >= canvas.left - 1 && rect.right <= canvas.right + 1 && rect.top >= canvas.top - 1 && rect.bottom <= canvas.bottom + 1
      })
    })).toBe(true)
    await plugin.screenshot({ path: testInfo.outputPath('blueprint-side-cards.png') })
    await plugin.getByRole('button', { name: 'Node Detail', exact: true }).click()
    await plugin.getByRole('button', { name: 'More', exact: true }).click()
    await plugin.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page.locator('[data-tab="extension:official.blueprint/settings"][aria-current="page"]')).toBeVisible()
    await expect.poll(() => app!.context().pages().some(candidate => candidate.url().startsWith('janusx-plugin:') && candidate !== plugin)).toBe(true)
    const settingsGuest = app.context().pages().find(candidate => candidate.url().startsWith('janusx-plugin:') && candidate !== plugin)!
    await expect(settingsGuest.getByRole('heading', { name: 'Blueprint settings', exact: true })).toBeVisible()
    await expect(settingsGuest.getByLabel('Commits per check', { exact: true })).toHaveValue('9')
    await settingsGuest.getByRole('button', { name: 'View Weave in the marketplace' }).click()
    await expect(page.getByRole('tab', { name: 'Discover plugins', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('searchbox', { name: 'Search plugins, features or publishers…' })).toHaveValue('official.weave')
    await page.locator('[data-settings-trigger]').click()
    await expect(plugin.getByRole('heading', { name: 'JanusX', level: 2, exact: true })).toBeVisible()
    await expect(plugin.locator('.bp-node-card').first()).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('local-blueprint-desktop.png') })
    await plugin.screenshot({ path: testInfo.outputPath('local-blueprint-page.png') })
    await plugin.getByRole('button', { name: 'More', exact: true }).click()
    await plugin.getByRole('button', { name: 'Refresh', exact: true }).click()
    await plugin.getByRole('searchbox', { name: 'Search Notes', exact: true }).fill('JanusX')
    await plugin.locator('.bp-browser-results').getByRole('button', { name: 'JanusX Module', exact: true }).click()
    await expect(plugin.getByRole('heading', { name: 'JanusX', level: 2, exact: true })).toBeVisible()
    await expect(plugin.locator('.markdown-preview')).toContainText(projectDescription)
    await expect(plugin.locator('main > .error')).toHaveCount(0)
    await plugin.getByRole('searchbox', { name: 'Search Notes', exact: true }).fill('')
    await page.screenshot({ path: testInfo.outputPath('repository-blueprint-desktop.png') })
    await plugin.screenshot({ path: testInfo.outputPath('repository-blueprint-page.png') })
    await plugin.locator('.bp-node-detail').screenshot({ path: testInfo.outputPath('node-detail-emphasis.png') })
    await plugin.keyboard.press('Escape')
    await expect.poll(() => plugin.isClosed()).toBe(true)
    await expect(workbench).toHaveCount(0)
    await closeTestDesktop(app); app = undefined
    const registry = JSON.parse(await readFile(join(build.profile, 'janusx/plugins/registry.json'), 'utf8'))
    expect(registry.plugins[0].enabled).toBe(true)
    expect(registry.plugins[0].manifest.native.mcp).toBeUndefined()
    expect(registry.plugins.some((record: { manifest: { id: string } }) => record.manifest.id === 'official.weave')).toBe(false)
  } catch (cause) {
    if (app) {
      console.log('Blueprint host diagnostics:', await (await app.firstWindow()).evaluate(async () => {
        const response = await (window as any).electron.plugins.request({ type: 'list' })
        return response.data?.logs?.slice(-35)
      }).catch(() => 'unavailable'))
      for (const guest of app.context().pages().filter(candidate => candidate.url().startsWith('janusx-plugin:'))) {
        console.log('Blueprint page diagnostics:', await guest.locator('body').innerText().catch(() => 'closed'))
        console.log('Blueprint canvas geometry:', await guest.evaluate(() => {
          const node = document.querySelector('.bp-node-card')
          const elements = [...document.querySelectorAll('.graph, .react-flow, .react-flow__viewport, .react-flow__node')].slice(0, 8)
          for (let parent = node; parent; parent = parent.parentElement) elements.push(parent)
          return elements.map(element => {
            const style = getComputedStyle(element), rect = element.getBoundingClientRect()
            return { className: element.className, width: rect.width, height: rect.height, x: rect.x, y: rect.y,
              display: style.display, visibility: style.visibility, opacity: style.opacity, transform: style.transform }
          })
        }).catch(() => 'closed'))
        await guest.screenshot({ path: testInfo.outputPath('blueprint-failure.png') }).catch(() => {})
      }
    }
    throw cause
  } finally {
    if (app) await closeTestDesktop(app)
    if (!resolve(directory).startsWith(cache + sep)) throw new Error('Local test cleanup escaped the cache directory.')
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('opens Blueprint Plus through the toolbox and initializes only the selected worktree', async () => {
  test.setTimeout(120_000)
  const directory = await mkdtemp(join(resolve('.cache'), 'blueprint-pair-'))
  let app: ElectronApplication | undefined
  try {
    execFileSync(process.execPath, ['plugins/blueprint/build.mjs'], { windowsHide: true, stdio: 'pipe' })
    execFileSync(process.execPath, ['plugins/weave/build.mjs'], { windowsHide: true, stdio: 'pipe' })
    const build = await prepareBlueprintPair(process.cwd(), directory)
    execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config',
      'scripts/plugins/blueprint-dev.config.ts', '--outDir', build.appDirectory], { env: { ...process.env, JANUSX_BLUEPRINT_LOCAL_DIRECTORY: directory }, windowsHide: true, stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 })
    const project = join(directory, 'main'), empty = join(directory, 'empty')
    await mkdir(project)
    const git = (args: string[]) => execFileSync('git', args, { cwd: project, windowsHide: true, stdio: 'pipe' })
    git(['init', '--initial-branch=blueprint-main'])
    git(['-c', 'user.name=Scope fixture', '-c', 'user.email=scope@fixture.invalid', 'commit', '--allow-empty', '-m', 'Fixture'])
    git(['worktree', 'add', '-b', 'blueprint-empty', empty])
    const { ELECTRON_RUN_AS_NODE: _node, NODE_OPTIONS: _options, ...env } = createDesktopTestEnv(directory)
    app = await electron.launch({ args: [resolve('scripts/plugins/blueprint-dev-entry.mjs'), '--user-data-dir=' + build.profile],
      env: { ...env, JANUSX_LOCAL_PLUGIN_DIRECTORY: directory } })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15_000)
    await page.locator('.workspace-sidebar').waitFor()
    await page.evaluate(() => (window as any).electron.system.setLanguage('zh-CN')); await seedIntroducedLearning(page)
    const workspace = await page.evaluate(path => (window as any).electron.workspace.create({ name: 'Scope project', path }), project)
    await page.reload(); await page.getByText('Scope project', { exact: true }).filter({ visible: true }).first().click()
    const tools = page.locator('[data-pane-region="tools"]'), menuButton = page.locator('button[data-id="tool-menu"]')
    const installed = await page.evaluate(() => (window as any).electron.plugins.request({ type: 'list' }))
    for (const id of [build.id, build.weave.id]) {
      expect(installed.data.plugins).toContainEqual(expect.objectContaining({ manifest: expect.objectContaining({ id }), enabled: false }))
    }
    expect(await page.evaluate(({ id, projects }) => (window as any).electron.plugins.request({ type: 'enable', id, projects }),
      { id: build.id, projects: [workspace.id] })).toMatchObject({ ok: true })
    // Use the same signed pair and Vite trust configuration as dev:blueprint.
    await cp(resolve('docs/examples/weave/project'), project, { recursive: true })
    expect(await page.evaluate(({ id, projects }) => (window as any).electron.plugins.request({ type: 'enable', id, projects }),
      { id: build.weave.id, projects: [workspace.id] })).toMatchObject({ ok: true })
    await menuButton.click()
    await page.getByRole('menuitem', { name: '蓝图 Plus', exact: true }).click()
    await expect(tools.getByRole('tab', { name: '蓝图 Plus', exact: true })).toHaveAttribute('aria-selected', 'true')
    const plusPage = () => app!.context().pages().find(p => p.url().startsWith('janusx-plugin:'))
    await expect.poll(() => !!plusPage()).toBe(true)
    const plus = plusPage()!; plus.setDefaultTimeout(15_000)
    await expect(plus.getByRole('heading', { name: '模块总览' })).toBeVisible()
    await expect(plus.locator('.wv-rows').getByText('弱网自动重连')).toBeVisible()
    const moduleCard = plus.locator('.react-flow__node .wv-card').first()
    await moduleCard.locator('header strong').hover()
    await expect(moduleCard).toHaveAttribute('data-related', 'origin')
    expect(await moduleCard.evaluate(el => [...new Set([el, ...el.querySelectorAll('button, strong, span, svg')].map(
      node => getComputedStyle(node).cursor,
    ))])).toEqual(['default'])
    const sidebar = page.locator('[aria-controls="workspace-sidebar-content"]')
    const corner = () => plus.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--jx-workspace-corner'))
    await expect.poll(corner).toBe('16px')
    await sidebar.click()
    await expect.poll(corner).toBe('')
    await sidebar.click()
    await expect.poll(corner).toBe('16px')
    await plus.getByRole('button', { name: '切换工作树' }).click()
    await plus.getByRole('option', { name: /blueprint-empty/ }).click()
    await plus.getByRole('button', { name: '初始化脉络' }).click()
    await plus.getByRole('button', { name: '预览更改' }).click()
    await expect(plus.locator('.wv-editor')).toContainText('.weave/module.md')
    await plus.getByRole('button', { name: '确认写入' }).click()
    await expect(plus.locator('.wv-reading h2')).toHaveText('Scope project')
    expect(await readFile(join(empty, '.weave/module.md'), 'utf8')).toContain('# Scope project')
    await plus.getByRole('button', { name: '切换工作树' }).click()
    await plus.getByRole('option', { name: /blueprint-main/ }).click()
    await expect(plus.locator('.wv-rows').getByText('弱网自动重连')).toBeVisible()
    await expect(readFile(join(project, '.weave/module.md'))).rejects.toMatchObject({ code: 'ENOENT' })
    await plus.screenshot({ path: 'artifacts/plugins/blueprint-plus-local.png' })

    // Opening the launcher puts Plus on the right. A detached WebContentsView
    // still has a live DOM, so check the window's actual child during the drag.
    await page.getByRole('button', { name: '新建会话', exact: true }).click()
    const layout = page.locator('[data-global-tools-layout]')
    const divider = layout.locator(':scope > [role="separator"]')
    await expect(divider).toBeVisible()
    await expect(layout).toHaveAttribute('data-moving', 'false')
    const nativeWidth = () => app!.evaluate(({ BrowserWindow, WebContentsView }) =>
      BrowserWindow.getAllWindows().flatMap(win => win.contentView.children)
        .find(view => view instanceof WebContentsView && view.webContents.getURL().startsWith('janusx-plugin:'))?.getBounds().width ?? 0)
    await expect.poll(nativeWidth).toBeGreaterThan(0)
    const initialWidth = await nativeWidth()
    const frozen = tools.locator('[data-plugin-frozen]')
    const toggle = page.locator('[data-tools-toggle]')
    await toggle.click()
    await expect(tools).toBeHidden()
    await toggle.click()
    await expect(divider).toBeVisible()
    await expect.poll(nativeWidth).toBe(initialWidth)
    await expect(frozen).toHaveCount(0)
    const island = page.locator('.janus-island-shell')
    const host = await app.browserWindow(page)
    await host.evaluate((win, channel) => win.webContents.send(channel, {
      id: 'sample-run', definitionId: 'sample-reminder', state: 'succeeded', startedAt: new Date().toISOString(),
      snapshot: { name: '蓝图提醒', tasks: [{ kind: 'notification' }] }, message: '检查模块总览',
    }), AUTOMATIONS_CHANNELS.completed)
    await expect(island).toHaveAttribute('data-speaking', 'true')
    await expect.poll(nativeWidth).toBe(0)
    await expect(frozen).toBeVisible()
    const reminderFrame = await frozen.elementHandle()
    await island.locator('.janus-speak-read').click()
    await expect(island).toHaveAttribute('data-notif', 'true')
    expect(await reminderFrame!.evaluate(image => image.isConnected)).toBe(true)
    await page.keyboard.press('Escape')
    await expect.poll(nativeWidth).toBe(initialWidth)
    await expect(frozen).toHaveCount(0)
    await page.locator('.janus-island').click()
    await expect(frozen).toBeVisible()
    await island.getByRole('button', { name: '通知中心', exact: true }).click()
    await expect(island).toHaveAttribute('data-notif', 'true')
    await expect.poll(nativeWidth).toBe(0)
    await expect(frozen).toBeVisible()
    await page.keyboard.press('Escape')
    await expect.poll(nativeWidth).toBe(initialWidth)
    await expect(frozen).toHaveCount(0)
    await page.locator('.janus-island').dblclick()
    await expect(island).toHaveAttribute('data-stage', 'expanded')
    await expect.poll(nativeWidth).toBe(0)
    await expect(frozen).toBeVisible()
    await expect(frozen).toHaveCSS('pointer-events', 'none')
    // A successfully decoded but uniformly black capture is still a regression.
    expect(await frozen.evaluate((image: HTMLImageElement) => {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      return new Set(new Uint32Array(pixels.data.buffer)).size
    })).toBeGreaterThan(16)
    await page.keyboard.press('Escape')
    await expect(island).toHaveAttribute('data-stage', 'collapsed')
    await expect.poll(nativeWidth).toBe(initialWidth)
    await expect(frozen).toHaveCount(0)
    // Dismiss without waiting for the capture/paint handoff.
    await page.locator('.janus-island').press('Enter')
    await expect(page.locator('#janus-quick-ask')).toHaveAttribute('data-open', 'true')
    await page.keyboard.press('Escape')
    await expect(page.locator('#janus-quick-ask')).toHaveAttribute('data-open', 'false')
    await expect(plus.locator('.wv-rows').getByText('弱网自动重连')).toBeVisible()
    const box = (await divider.boundingBox())!
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 80, y, { steps: 8 })
    await expect.poll(nativeWidth).toBeGreaterThan(initialWidth + 40)
    await page.mouse.up()
    expect(await nativeWidth()).toBeGreaterThan(initialWidth + 40)

    // Exercise the real composer and native Plus view without launching a CLI.
    const id = randomUUID()
    const terminal: TerminalCreatedEvent = {
      id, workspaceId: workspace.id, cwd: project, preset: 'codex', shell: '', pid: 42, conversationEnabled: true, initialView: 'conversation',
    }
    await host.evaluate((win, { channel, terminal }) => win.webContents.send(channel, terminal), { channel: TERMINAL_EVENT_CHANNELS.created, terminal })
    await page.locator(`[data-sidebar-terminal="${id}"]`).click()
    const session = page.locator(`[data-agent-session="${id}"]`)
    await expect(session).toBeVisible()
    const snapshot: ConversationSnapshot = {
      id, engine: 'codex', capabilities: CODEX_CONVERSATION_CAPABILITIES, revision: 1, mode: 'conversation', controlEpoch: 0,
      connection: 'ready', threadId: id, turnId: null, submitting: false, items: [], approvals: [], needsTerminal: false, truncated: false,
      model: 'fixture', effort: 'medium', modelsLoading: false, settingsUpdating: false, models: [{
        model: 'fixture', displayName: 'Fixture', description: '', defaultEffort: 'medium', efforts: [{ effort: 'medium', description: '' }],
      }],
    }
    await host.evaluate((win, { channel, snapshot }) => win.webContents.send(channel, snapshot), { channel: TERMINAL_EVENT_CHANNELS.conversation, snapshot })
    const effort = session.getByRole('button', { name: '选择推理强度' })
    await expect(effort).toBeEnabled()
    const input = session.getByRole('combobox', { name: /Codex/ })
    await input.fill('手机断网后撤销授权，还能重连吗？ #推')
    await expect(page.getByRole('option', { name: /推演/ })).toBeVisible()
    await input.press('Tab')
    await expect(input.locator('[data-capability=scenario]')).toBeVisible()
    await expect(input).toContainText('手机断网后撤销授权')
    await input.fill('保留这条草稿')
    await expect.poll(nativeWidth).toBeGreaterThan(0)
    // Sample both directions. A blank first paint on restore is invisible to
    // checks that only look at the final width of the native child.
    const splitWidth = await nativeWidth()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const openWidth = await tools.evaluate(region => region.getBoundingClientRect().width)
    const slide = async (reverse = false) => {
      const frames = await tools.evaluate(async (region, { width, reverse }) => {
        const button = document.querySelector<HTMLButtonElement>('[data-tools-toggle]')!
        button.click()
        const samples: boolean[] = []
        do {
          await new Promise(requestAnimationFrame)
          const current = region.getBoundingClientRect().width
          if (current > 1 && current < width - 1) {
            const frame = region.querySelector<HTMLImageElement>('[data-plugin-frozen]')
            samples.push(!!frame?.naturalWidth && Math.abs(frame.getBoundingClientRect().width - width) < 1
              && getComputedStyle(frame).visibility === 'visible')
            if (reverse && current > width / 2) {
              reverse = false
              button.click()
            }
          }
        } while (region.closest('[data-global-tools-layout]')?.getAttribute('data-moving') === 'true')
        return samples
      }, { width: openWidth, reverse })
      expect(frames.length).toBeGreaterThan(0)
      expect(frames).not.toContain(false)
    }
    await slide()
    await expect(tools).toBeHidden()
    await expect.poll(nativeWidth).toBe(0)
    await expect(frozen).toHaveCount(0)
    await slide(true)
    await expect(tools).toBeHidden()
    await expect.poll(nativeWidth).toBe(0)
    await slide()
    await expect.poll(nativeWidth).toBe(splitWidth)
    await expect(frozen).toHaveCount(0)
    // Reverse while the guest capture is still pending.
    await toggle.evaluate(async (button: HTMLButtonElement) => {
      button.click()
      await Promise.resolve()
      button.click()
    })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(layout).toHaveAttribute('data-moving', 'false')
    await expect.poll(nativeWidth).toBe(splitWidth)
    await expect(frozen).toHaveCount(0)
    await expect(input).toHaveText('保留这条草稿')
    await effort.click()
    await expect(session.locator('[data-panel="effort"]')).toBeVisible()
    expect(await nativeWidth()).toBeGreaterThan(0)
    await visibleDesktopStep('Focusing Plus dismisses the picker without clearing the draft', async () => {
      // Playwright emulates focus in both pages. Let Electron move it between native views.
      await host.evaluate(win => { win.focus(); win.webContents.focus() })
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false })
      await expect(effort).toHaveAttribute('aria-expanded', 'true')
      await app!.evaluate(({ webContents }, url) => webContents.getAllWebContents().find(view => view.getURL() === url)!.focus(), plus.url())
      await expect(effort).toHaveAttribute('aria-expanded', 'false')
      await expect(input).toHaveText('保留这条草稿')
    })
    await plus.getByRole('button', { name: '推演', exact: true }).click()
    await plus.getByRole('button', { name: '发起推演', exact: true }).click()
    const handoff = page.getByRole('dialog', { name: '审阅终端任务' })
    await expect(handoff.getByLabel('任务草稿')).toHaveValue(/^#推演/)
    await expect(handoff.getByRole('option')).toHaveCount(2)
    await handoff.getByRole('button', { name: '取消', exact: true }).click()
    await expect(input).toHaveText('保留这条草稿')
    await plus.getByRole('button', { name: '切换工作树' }).click()
    await expect(plus.getByRole('option', { name: /blueprint-empty/ })).toBeVisible()
  } catch (error) {
    for (const page of app?.context().pages() ?? []) if (page.url().startsWith('janusx-plugin:')) {
      console.log(await page.locator('body').innerText().catch(() => 'closed'))
    }
    console.log(String(error))
    throw error
  } finally {
    if (app) await closeTestDesktop(app)
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})
