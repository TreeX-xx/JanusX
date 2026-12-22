import { electron, expect, test, visibleDesktopStep, type ElectronApplication } from './fixtures/desktop-test'
import { mkdtemp, mkdir, realpath, rename, writeFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

test('PowerShell output opens a Windows file at the requested line in the embedded editor', async () => {
  test.skip(process.platform !== 'win32', 'Windows PowerShell PTY and native drive letters')
  const root = await mkdtemp(join(tmpdir(), 'jx-links-'))
  let app: ElectronApplication | undefined
  try {
    const workspacePath = join(root, 'project files')
    await mkdir(workspacePath)
    const filePath = join(workspacePath, 'worker.docker.json')
    await writeFile(filePath, '{\r\n  "first": 1,\r\n  "target": 2\r\n}\r\n')
    app = await electron.launch({
      args: [resolve(process.env.JANUSX_WINDOW_TEST_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'data')],
      env: createDesktopTestEnv(root),
    })
    await seedIntroducedLearning(app.context())
    const main = await app.firstWindow()
    await main.waitForFunction(() => !!window.electron?.workspace)
    await main.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      await window.electron.workspace.create({ path, name: 'Links' })
    }, workspacePath)
    await main.reload()
    await main.locator('.ws').filter({ hasText: 'Links' }).first().click()
    const launcher = main.locator('[data-session-launcher]:visible')
    await launcher.getByRole('combobox', { name: /Choose terminal/i }).click()
    await main.getByRole('option', { name: /PowerShell/i }).first().click()
    await launcher.locator('button[type="submit"]').click()
    const rows = main.locator('.xterm-rows').first()
    await expect(rows).toContainText(/[>$#]\s*$/, { timeout: 25000 })
    const input = main.locator('.xterm-helper-textarea').first()
    const printAndClick = async (path: string) => {
      await input.focus()
      await main.keyboard.insertText("Write-Output '" + path.replaceAll("'", "''") + "'")
      await input.press('Enter')
      const line = rows.locator(':scope > div').filter({ hasText: path }).last()
      await expect(line).toHaveText(path, { timeout: 15_000 })
      // xterm renders its text on a pointer-transparent layer. Click the
      // real screen at the location of the visible path.
      const bounds = (await line.boundingBox())!
      const x = bounds.x + 45
      const y = bounds.y + bounds.height / 2
      await main.mouse.move(x, y)
      await expect(main.locator('.xterm-cursor-pointer').first()).toBeVisible()
      await main.mouse.click(x, y)
    }
    await printAndClick(filePath.replaceAll('\\', '/') + ':3:3')
    const editor = main.locator('[data-editor-host="embedded"]')
    await expect(editor.locator('.cm-content .cm-activeLine')).toContainText('target')
    await expect(editor.locator('[data-editor-tab]')).toHaveCount(1)
    await printAndClick('worker.docker.json:2:3')
    await expect(editor.locator('.cm-content .cm-activeLine')).toContainText('first')
    await expect(editor.locator('[data-editor-tab]')).toHaveCount(1)
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('one file change reads one snapshot and leaves the other tabs cached', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jx-editor-watch-'))
  let app: ElectronApplication | undefined
  try {
    const workspacePath = join(root, 'project')
    const cached = join(workspacePath, 'cached.txt')
    const changed = join(workspacePath, 'changed.txt')
    await mkdir(workspacePath)
    await writeFile(cached, 'cached text')
    await writeFile(changed, 'initial text')
    app = await electron.launch({
      args: [resolve(process.env.JANUSX_WINDOW_TEST_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'data')],
      env: createDesktopTestEnv(root),
    })
    await seedIntroducedLearning(app.context())
    const main = await app.firstWindow()
    await main.waitForFunction(() => !!window.electron?.workspace)
    await main.evaluate(path => window.electron.workspace.create({ path, name: 'Watch' }), workspacePath)
    await main.reload()
    await expect(main.locator('.ws').filter({ hasText: 'Watch' }).first()).toBeVisible()
    const host = main.locator('[data-editor-host="embedded"]')
    const text = host.locator('.cm-content')
    const open = (filePath: string) => main.evaluate(payload => window.electron.window.openEditor(payload), { filePath, workspacePath })
    await open(cached)
    await expect(text).toHaveText('cached text')
    await open(changed)
    await expect(text).toHaveText('initial text')
    const tab = host.locator('[data-editor-tab]').filter({ hasText: 'cached.txt' })
    await tab.hover()
    await tab.locator('.filetab-close').click()
    await expect(tab).toHaveCount(0)

    // Count IPC reads for one synthetic notification without a filesystem's
    // variable number of change and rename events.
    const reads = await app.evaluateHandle(({ ipcMain }) => {
      const paths: string[] = []
      ipcMain.removeHandler('file:read')
      ipcMain.handle('file:read', (_, path: string) => {
        paths.push(path)
        return { content: 'changed text', version: 'a'.repeat(64) }
      })
      return paths
    })
    const windowHandle = await app.browserWindow(main)
    await windowHandle.evaluate((win, change) => win.webContents.send('filetree:changed', change),
      { workspacePath, changedFilePath: changed })
    await expect(text).toHaveText('changed text')
    expect(await reads.jsonValue()).toEqual([changed])
    await open(cached)
    await expect(text).toHaveText('cached text')
    expect(await reads.jsonValue()).toEqual([changed])
    await reads.dispose()
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('linked Markdown images open in the workbench and leave the main window recoverable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-markdown-link-'))
  let app: ElectronApplication | undefined
  try {
    const workspacePath = join(root, 'project')
    await mkdir(join(workspacePath, 'assets'), { recursive: true })
    const filePath = join(workspacePath, 'README.md')
    const imagePath = join(workspacePath, 'assets', 'diagram one.svg')
    await Promise.all([
      writeFile(filePath, '<a href="./assets/diagram%20one.svg"><img src="./assets/diagram%20one.svg" alt="Linked diagram" /></a>'),
      writeFile(imagePath, '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="green"/></svg>'),
    ])
    app = await electron.launch({
      args: [resolve(process.env.JANUSX_WINDOW_TEST_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${join(root, 'data')}`],
      env: createDesktopTestEnv(root),
    })
    await seedIntroducedLearning(app.context())
    const main = await app.firstWindow()
    await main.reload()
    await expect(main.locator('button[data-id="tool-menu"]')).toBeVisible({ timeout: 40_000 })
    const result = await main.evaluate(async ({ workspacePath, filePath }) => {
      await window.electron.workspace.create({ path: workspacePath, name: 'Links' })
      await window.electron.fileTree.load(workspacePath)
      return window.electron.window.openEditor({ filePath, workspacePath })
    }, { workspacePath, filePath })
    expect(result).toMatchObject({ success: true })
    const shellUrl = main.url()
    const editor = main.locator('[data-editor-host="embedded"]')
    const linkedImage = editor.getByRole('img', { name: 'Linked diagram' })
    const imageWidth = () => expect.poll(() => linkedImage.evaluate((image: HTMLImageElement) => image.naturalWidth))
    await imageWidth().toBe(80)
    const replacement = join(workspacePath, 'assets', 'replacement.svg')
    await writeFile(replacement, '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="40"><rect width="144" height="40" fill="blue"/></svg>')
    await rename(replacement, imagePath)
    await imageWidth().toBe(144)
    await linkedImage.click()
    await expect(editor.getByRole('img', { name: 'diagram one.svg' })).toBeVisible()
    await expect(editor.locator('[data-editor-tab]')).toHaveCount(2)
    await expect(main).toHaveURL(shellUrl)

    const native = await app.browserWindow(main)
    await native.evaluate(window => { window.hide() })
    await app.evaluate(({ app }) => { app.emit('activate') })
    await expect.poll(() => native.evaluate(window => window.isVisible())).toBe(true)
    await editor.locator('[data-editor-tab]').filter({ hasText: 'README.md' }).click()
    await expect(editor.getByRole('img', { name: 'Linked diagram' })).toBeVisible()

    // Observe the canceled navigation in Electron since Playwright can wait for a commit that never comes.
    const navigation = await native.evaluate(async window => {
      const contents = window.webContents
      const attempted = new Promise<boolean>(resolve => {
        contents.once('will-navigate', event => resolve(event.defaultPrevented))
      })
      await contents.executeJavaScript(`{
        const link = document.createElement('a')
        link.href = './index.html?unexpected=1'
        document.body.append(link)
        link.click()
        link.remove()
      }`)
      const prevented = await attempted
      return { prevented, url: contents.getURL() }
    })
    expect(navigation).toEqual({ prevented: true, url: shellUrl })
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('default embedded opens, whole-session float and re-embed preserve drafts and subsequent routing', async ({}, testInfo) => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-unified-files-'))
  let app: ElectronApplication | undefined
  try {
    const workspacePath = join(root, 'project')
    await mkdir(workspacePath)
    const first = join(workspacePath, 'first.ts')
    const second = join(workspacePath, 'second.md')
    const third = join(workspacePath, 'third.ts')
    const office = join(workspacePath, 'report.docx')
    await Promise.all([
      writeFile(first, 'export const first = true\n'),
      writeFile(second, '# Preview document\n\nHello file window.\n'),
      writeFile(third, 'export const third = true\n'),
      writeFile(office, 'fixture'),
    ])
    app = await electron.launch({ args: [resolve('out/main/index.js'), `--user-data-dir=${join(root, 'data')}`], env: createDesktopTestEnv(root) })
    const main = await app.firstWindow()
    main.on('pageerror', error => console.log('Main page:', error.message))
    await main.waitForFunction(() => typeof (window as any).electron?.window?.openEditor === 'function')
    await main.evaluate(() => (window as any).electron.system.setLanguage('zh-CN'))
    await seedIntroducedLearning(main)
    await main.reload()
    await expect(main.locator('button[data-id="tool-menu"]')).toBeVisible({ timeout: 40_000 })
    await main.evaluate(async path => { await (window as any).electron.workspace.create({ path, name: 'Files' }) }, workspacePath)
    // Exercise the production Office component and lease handoff without depending on a local OfficeCLI installation.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('office:preview:start')
      ipcMain.handle('office:preview:start', () => ({ ok: false, error: { code: 'UNAVAILABLE', message: 'Fixture Office unavailable' } }))
    })
    const open = (filePath: string) => main.evaluate(payload => (window as any).electron.window.openEditor(payload), { filePath, workspacePath })
    expect(await open(first)).toMatchObject({ success: true })
    const embedded = main.locator('[data-editor-host="embedded"]')
    await expect(embedded).toBeVisible()
    await expect(embedded.getByRole('button', { name: '最小化', exact: true })).toHaveCount(0)
    await expect(embedded.locator('[data-editor-window-drag-strip]')).toHaveCount(0)
    await expect(embedded.locator('.cm-editor')).toBeVisible()
    const retained = await embedded.locator('.cm-editor').elementHandle()
    await embedded.locator('.cm-editor').click()
    await main.keyboard.press('Control+End')
    await main.keyboard.type('// unsaved migration')
    await main.locator('[data-tools-toggle]').click()
    await expect(embedded).toBeHidden()
    expect(await retained!.evaluate(el => el.isConnected)).toBe(true)
    await main.locator('[data-tools-toggle]').click()
    await expect(embedded).toBeVisible()
    await expect(embedded.locator('.cm-content')).toContainText('// unsaved migration')
    // The full-width toolbar is already mounted while the tools pane slides in.
    // Clicking it through the clipping region scrolls the anchor and closes its menu.
    await expect(main.locator('[data-global-tools-layout]')).toHaveAttribute('data-moving', 'false')
    const more = embedded.getByRole('button', { name: '更多文件操作' })
    const menu = main.getByRole('dialog', { name: '更多文件操作' })
    const themeWrites = await main.evaluateHandle(() => {
      const attributes: string[] = []
      const observer = new MutationObserver(records => {
        for (const record of records) attributes.push(record.attributeName!)
      })
      observer.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-plugin-theme'] })
      return () => {
        observer.disconnect()
        return attributes
      }
    })
    await more.click()
    await expect(menu.getByRole('button', { name: '复制绝对路径' })).toBeFocused()
    expect(await themeWrites.evaluate(finish => finish())).toEqual([])
    await themeWrites.dispose()
    await main.keyboard.press('Escape')
    await expect(more).toBeFocused()
    await open(second)
    await expect(embedded.locator('.preview-scroll-viewport')).toContainText('Hello file window')
    await expect(embedded.locator('.cm-editor')).toHaveCount(0)
    await expect(embedded.locator('[data-editor-tab]')).toHaveCount(2)
    await main.screenshot({ path: testInfo.outputPath('embedded.png') })
    await embedded.getByRole('button', { name: '更多文件操作' }).click()
    await main.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: '返回独立浮窗' }).click()
    await expect(embedded).toHaveCount(0)
    await expect.poll(() => app!.windows().filter(page => page.url().includes('editorWindow=1')).length).toBe(1)
    const floating = app.windows().find(page => page.url().includes('editorWindow=1'))!
    await expect(floating.locator('[data-editor-tab]')).toHaveCount(2)
    await floating.locator('[data-editor-tab]').filter({ hasText: 'first.ts' }).click()
    await expect(floating.locator('.cm-content')).toContainText('// unsaved migration')
    await floating.locator('.cm-content').focus()
    await floating.keyboard.press('ControlOrMeta+z')
    await expect(floating.locator('.cm-content')).not.toContainText('// unsaved migration')
    await expect(floating.getByRole('button', { name: '保存', exact: true })).not.toHaveAttribute('data-on', 'true')
    await floating.keyboard.press('ControlOrMeta+Shift+z')
    await expect(floating.locator('.cm-content')).toContainText('// unsaved migration')
    if (process.platform === 'darwin') {
      const restore = main.getByRole('button', { name: /恢复文件浮窗.*first\.ts/ })
      const native = await app.browserWindow(floating)
      await floating.getByRole('button', { name: '最小化', exact: true }).click()
      await expect.poll(() => native.evaluate(win => win.isMinimized())).toBe(true)
      await restore.click()
      await expect.poll(() => native.evaluate(win => win.isMinimized())).toBe(false)
      await visibleDesktopStep('The restored editor takes native focus', async () => {
        await expect.poll(() => native.evaluate(win => win.isFocused())).toBe(true)
      })
      await expect(restore).toHaveCount(0)
      await expect(floating.locator('[data-editor-tab]')).toHaveCount(2)
      await expect(floating.locator('.cm-content')).toContainText('// unsaved migration')
    }
    await open(third)
    await expect(floating.locator('[data-editor-tab]')).toHaveCount(3)
    await open(first)
    await expect(floating.locator('[data-editor-tab]')).toHaveCount(3)
    await expect(floating.locator('.cm-content')).toContainText('// unsaved migration')
    await floating.screenshot({ path: testInfo.outputPath('floating.png') })
    await floating.getByRole('button', { name: '更多文件操作' }).click()
    await floating.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: /嵌入主/ }).click()
    await expect(embedded).toBeVisible()
    await expect(embedded.locator('[data-editor-tab]')).toHaveCount(3)
    await expect(embedded.locator('.cm-content')).toContainText('// unsaved migration')
    await expect.poll(() => app!.windows().filter(page => page.url().includes('editorWindow=1')).length).toBe(0)
    await embedded.locator('.cm-content').focus()
    await main.keyboard.press('ControlOrMeta+z')
    await expect(embedded.locator('.cm-content')).not.toContainText('// unsaved migration')
    await main.keyboard.press('ControlOrMeta+Shift+z')
    await expect(embedded.locator('.cm-content')).toContainText('// unsaved migration')
    await open(office)
    await expect(embedded.locator('[data-editor-tab]')).toHaveCount(4)
    await expect(embedded.getByRole('button', { name: '重试', exact: true })).toBeVisible()
    await expect(embedded.getByRole('button', { name: '保存', exact: true })).toHaveCount(0)
    await main.locator('[data-tools-toggle]').click()
    await expect(embedded).toBeHidden()
    await open(first)
    await expect(embedded.locator('[data-editor-tab]')).toHaveCount(4)
    await expect(embedded.locator('.cm-content')).toContainText('// unsaved migration')
  } finally {
    if (app && process.platform === 'darwin') {
      // The macOS crash reporter inherits the pipes and can outlive the Electron process.
      const child = app.process()
      child.once('exit', () => { child.stdout?.destroy(); child.stderr?.destroy() })
    }
    if (app) await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('native browser yields to preview menus and survives auxiliary collapse in the real workspace', async ({}, testInfo) => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-auxiliary-native-'))
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' })
    response.end('<!doctype html><title>Auxiliary native fixture</title><style>body{background:white;color:#222}</style><h1>Local browser</h1>')
  })
  let app: ElectronApplication | undefined
  try {
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    const address = server.address() as { port: number }
    const workspacePath = join(root, 'project')
    await mkdir(workspacePath)
    const filePath = join(workspacePath, 'preview.html')
    await writeFile(filePath, '<!doctype html><main id="page">Preview</main><script>document.getElementById("page").dataset.ready="yes"</script>')
    app = await electron.launch({ args: [resolve('out/main/index.js'), `--user-data-dir=${join(root, 'data')}`], env: createDesktopTestEnv(root) })
    const main = await app.firstWindow()
    await main.waitForFunction(() => !!(window as any).electron?.system?.setLanguage)
    await main.evaluate(() => (window as any).electron.system.setLanguage('en'))
    await seedIntroducedLearning(main)
    await main.reload()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1800, 1000))
    await expect(main.locator('button[data-id="tool-menu"]')).toBeVisible({ timeout: 40_000 })
    await main.evaluate(path => (window as any).electron.workspace.create({ path, name: 'Panels' }), workspacePath)
    await main.evaluate(payload => (window as any).electron.window.openEditor(payload), { filePath, workspacePath })
    const editor = main.locator('[data-editor-host="embedded"]')
    await expect(editor).toBeVisible()
    await main.locator('button[data-id="tool-menu"]').click()
    await main.locator('[role="menuitem"][data-id="browser"]').click()
    const tab = main.locator('[data-tab-id^="browser:"]')
    await expect(tab).toBeVisible()
    const surfaceId = (await tab.getAttribute('data-tab-id'))!.slice('browser:'.length)
    await main.evaluate(async ({ surfaceId, url }) => {
      const browser = (window as any).electron.browser
      const state = await browser.getState(surfaceId)
      await browser.navigate(surfaceId, state.activeTabId, url)
    }, { surfaceId, url: `http://127.0.0.1:${address.port}/` })
    const nativeViews = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.map(view => view.getBounds()))
    await expect.poll(nativeViews).toHaveLength(1)
    const fileTab = main.locator('[data-tab-id="file-preview"]')
    const panes = main.locator('[data-pane-region="tools"] [data-pane-id]')
    await expect(panes).toHaveCount(1)
    await expect(editor).toBeHidden()
    await fileTab.click()
    await expect(editor).toBeVisible()
    await expect.poll(nativeViews).toHaveLength(0)
    const rect = (await panes.boundingBox())!
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height * .88 }
    await expect.poll(() => main.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, point)).toBe('IFRAME')
    const source = (await tab.boundingBox())!
    await main.mouse.move(source.x + 20, source.y + 12)
    await main.mouse.down()
    await main.mouse.move(source.x + 32, source.y + 12)
    await expect(main.locator('[data-tab-drag-clone]')).toBeVisible()
    await main.mouse.move(point.x, point.y, { steps: 10 })
    await expect(main.locator('[data-tab-drag-hint]')).toHaveAttribute('data-zone', 'bottom')
    await main.mouse.up()
    await expect(panes).toHaveCount(2)
    await expect.poll(nativeViews).toHaveLength(1)
    const frame = editor.frameLocator('iframe')
    await expect(frame.locator('#page')).toHaveAttribute('data-ready', 'yes')
    await editor.getByRole('button', { name: 'Preview options' }).click()
    await expect(main.getByRole('dialog', { name: 'Preview options' })).toBeVisible()
    await expect.poll(nativeViews).toHaveLength(0)
    await main.getByRole('button', { name: 'Disable scripts', exact: true }).click()
    await expect(frame.locator('#page')).not.toHaveAttribute('data-ready', 'yes')
    await expect.poll(nativeViews).toHaveLength(1)
    const toggle = main.locator('[data-tools-toggle]')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(nativeViews).toHaveLength(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect.poll(nativeViews).toHaveLength(1)
    expect(await main.evaluate(id => (window as any).electron.browser.getState(id).then((state: any) => state.surfaceId), surfaceId)).toBe(surfaceId)
    await toggle.click()
    await expect(editor).toBeHidden()
    await toggle.click()
    await expect(editor).toBeVisible()
    await expect(editor.getByRole('radio', { name: 'Preview', exact: true })).toBeChecked()
    await main.screenshot({ path: testInfo.outputPath('native-and-preview.png') })
  } finally {
    if (app) await app.close()
    await new Promise<void>(done => server.close(() => done()))
    await rm(root, { recursive: true, force: true })
  }
})

test('clicking the HTML preview dismisses Island and the toolbox, then restores preview input', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-dismiss-preview-'))
  let app: ElectronApplication | undefined
  try {
    const workspacePath = join(root, 'project')
    const filePath = join(workspacePath, 'preview.html')
    await mkdir(workspacePath)
    await writeFile(filePath, '<!doctype html><body style="margin:0;height:100vh"><main>Preview</main></body>')
    app = await electron.launch({ args: [resolve('out/main/index.js'), `--user-data-dir=${join(root, 'data')}`], env: createDesktopTestEnv(root) })
    const main = await app.firstWindow()
    await main.waitForFunction(() => Boolean(window.electron?.window?.openEditor))
    await seedIntroducedLearning(main)
    await main.reload()
    await expect(main.locator('button[data-id="tool-menu"]')).toBeVisible({ timeout: 40_000 })
    await main.evaluate(async ({ workspacePath, filePath }) => {
      await window.electron.workspace.create({ path: workspacePath, name: 'Preview' })
      await window.electron.window.openEditor({ filePath, workspacePath })
    }, { workspacePath, filePath })
    const preview = main.locator('[data-editor-host="embedded"] iframe')
    const body = preview.contentFrame().locator('body')
    await expect(body).toHaveText('Preview')
    await body.evaluate(el => el.addEventListener('pointerdown', () => { el.dataset.pressed = 'true' }))
    const previewPoint = async (horizontal: number, vertical: number) => {
      const bounds = (await preview.boundingBox())!
      return [Math.floor(bounds.x + bounds.width * horizontal), Math.floor(bounds.y + bounds.height * vertical)] as const
    }
    // Let the embedded renderer finish attaching before testing either dismissal.
    await expect(async () => {
      await main.mouse.click(...await previewPoint(.5, .8))
      await expect(body).toHaveAttribute('data-pressed', 'true', { timeout: 200 })
    }).toPass({ timeout: 5000 })
    await body.evaluate(el => { delete el.dataset.pressed })
    const toolbox = main.locator('button[data-id="tool-menu"]')
    const island = main.locator('.janus-island-shell')
    for (const [trigger, surface, attribute, open, closed] of [
      [() => toolbox.click(), toolbox, 'aria-expanded', 'true', 'false'],
      [() => island.locator('.janus-island').dblclick(), island, 'data-stage', 'expanded', 'collapsed'],
    ] as const) {
      await trigger()
      await expect(surface).toHaveAttribute(attribute, open)
      await expect(preview).toHaveCSS('pointer-events', 'none')
      const point = await previewPoint(.8, .9)
      await expect.poll(() => main.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('[data-html-preview]')), point)).toBe(true)
      await main.mouse.click(...point)
      await expect(surface).toHaveAttribute(attribute, closed)
      await expect(preview).toHaveCSS('pointer-events', 'auto')
    }
    await expect(body).not.toHaveAttribute('data-pressed', 'true')
    const point = await previewPoint(.5, .8)
    await main.mouse.move(...point)
    // Wait for the restored iframe hit region to reach the compositor.
    await main.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await main.mouse.click(...point)
    await expect(body).toHaveAttribute('data-pressed', 'true')
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('conversation HTML follows its workspace and returns to Island with the same running page', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'janusx-chat-html-')))
  let app: ElectronApplication | undefined
  try {
    const paths = [join(root, 'first'), join(root, 'second')]
    for (const [i, path] of paths.entries()) {
      await mkdir(path)
      await writeFile(join(path, 'demo.html'), `<input value="project-${i}"><button onclick="this.textContent='1'">0</button>`)
    }
    app = await electron.launch({
      args: [resolve(process.env.JANUSX_WINDOW_TEST_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${join(root, 'data')}`],
      env: createDesktopTestEnv(root),
    })
    const page = await app.firstWindow()
    await seedIntroducedLearning(page)
    await page.waitForFunction(() => !!window.electron?.workspace)
    await page.locator('.workspace-sidebar').waitFor()
    await page.evaluate(async paths => {
      const api = window.electron
      await api.system.setLanguage('en')
      const first = await api.workspace.create({ name: 'First', path: paths[0] })
      const second = await api.workspace.create({ name: 'Second', path: paths[1] })
      await api.janusChat.save({ version: 1, activeConversationId: 'html', conversations: [{
        id: 'html', title: 'HTML', createdAt: 1, updatedAt: 4, attachedWorkspaceIds: [first.id, second.id], toolTraces: [],
        messages: [
          { id: '1', timestamp: 1, role: 'user', content: 'First project', workspaceId: first.id },
          { id: '2', timestamp: 2, role: 'assistant', content: 'See [first](demo.html).' },
          { id: '3', timestamp: 3, role: 'user', content: 'Second project', workspaceId: second.id },
          { id: '4', timestamp: 4, role: 'assistant', content: 'See [second](demo.html).\n\n[Try](./demo.html)' },
        ],
      }] })
    }, paths)
    await page.reload()
    const island = page.locator('.janus-island')
    await island.dblclick()
    const card = page.locator('.janus-chat-message.assistant [data-interactive-html]:visible')
    const inline = card.frameLocator('iframe').frameLocator('iframe')
    await expect(inline.getByRole('textbox')).toHaveValue('project-1')
    await inline.getByRole('textbox').fill('keep this input')
    await inline.getByRole('button').press('Enter')
    await card.getByRole('button', { name: 'Expand on right' }).click()
    const detail = page.locator('[data-pane-region="tools"] [data-html-detail]')
    const live = detail.frameLocator('iframe').frameLocator('iframe')
    await expect(island).toHaveAttribute('data-stage', 'collapsed')
    await expect(live.getByRole('button')).toHaveText('1')
    await detail.getByRole('button', { name: 'Return to chat' }).click()
    await expect(island).toHaveAttribute('data-stage', 'expanded')
    await expect(inline.getByRole('textbox')).toHaveValue('keep this input')
    await page.getByRole('link', { name: 'first', exact: true }).click()
    await expect(live.getByRole('textbox')).toHaveValue('project-0')
    await expect(island).toHaveAttribute('data-stage', 'collapsed')
    await island.dblclick()
    await page.getByRole('link', { name: 'second', exact: true }).click()
    await expect(live.getByRole('textbox')).toHaveValue('keep this input')
    await expect(live.getByRole('button')).toHaveText('1')
    await expect(page.locator('[data-browser-surface]')).toHaveCount(0)
    await detail.getByRole('button', { name: 'More HTML actions' }).click()
    await page.getByRole('button', { name: 'Open in built-in browser' }).click()
    await expect(page.getByRole('button', { name: 'Edit preview', exact: true })).toBeVisible()
    await expect(page.locator('[data-browser-tab]')).toHaveCount(1)
    await island.dblclick()
    const more = page.locator('.janus-chat-message.assistant').last().getByRole('button', { name: 'More HTML actions' })
    await expect(island).toHaveAttribute('data-stage', 'expanded')
    await island.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true })
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished)))
    await more.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await more.click()
    await expect(page.getByRole('button', { name: 'Open in built-in browser' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
    await expect(island).toHaveAttribute('data-stage', 'expanded')
    await more.click()
    await page.getByRole('button', { name: 'Open in built-in browser' }).click()
    await expect(island).toHaveAttribute('data-stage', 'collapsed')
    await expect(page.locator('[data-browser-tab]')).toHaveCount(1)
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('double-clicking an HTML file opens the native browser and edit preview keeps the draft', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-html-reading-'))
  const workspacePath = join(root, 'site')
  const filePath = join(workspacePath, 'page.html')
  let app: ElectronApplication | undefined
  try {
    await mkdir(workspacePath)
    execFileSync('git', ['init', '-b', 'main'], { cwd: workspacePath })
    await writeFile(filePath, '<title>Reading fixture</title><link rel="stylesheet" href="theme.css"><main>Saved</main><button onclick="document.querySelector(\'main\').textContent = 42">Try</button>')
    await writeFile(join(workspacePath, 'theme.css'), 'main { color: rgb(18, 52, 86) }')
    app = await electron.launch({ args: [resolve(process.env.JANUSX_WINDOW_TEST_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'data')], env: createDesktopTestEnv(root) })
    const page = await app.firstWindow()
    await page.waitForFunction(() => !!window.electron?.workspace)
    await seedIntroducedLearning(page)
    await page.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      await window.electron.workspace.create({ name: 'HTML site', path })
    }, workspacePath)
    await page.reload()
    const row = page.locator('[data-file-path="page.html"]')
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="files"]').click()
    await expect(page.locator('[data-pane-region="tools"] [data-file-path="page.html"]')).toBeVisible()
    await row.locator('[data-git-status]').click()
    const git = page.locator('[data-pane-region="tools"] [data-git-list]')
    await expect(git.getByTestId('git-diff-detail')).toContainText('Reading fixture')
    await git.getByRole('button', { name: 'page.html', exact: true }).click()
    await expect(git.getByTestId('git-diff-detail')).toHaveCount(0)
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="files"]').click()
    await expect(row).toBeVisible()
    await page.locator('[data-tools-toggle]').click()
    await expect(page.locator('[data-tools-toggle]')).toHaveAttribute('aria-expanded', 'false')
    await page.locator('[data-tools-toggle]').click()
    const edit = page.getByRole('button', { name: 'Edit preview', exact: true })
    await row.click()
    await expect(row).toHaveAttribute('data-selected', 'true')
    await expect(edit).toBeHidden()
    await row.dblclick()
    await expect(edit).toBeVisible()
    await expect(page.locator('.cm-editor')).toHaveCount(0)
    const read = () => page.evaluate(payload => window.electron.window.openEditor(payload), { filePath, workspacePath, intent: 'read' as const })
    await read()
    await expect(page.locator('[data-browser-tab]')).toHaveCount(1)
    const state = await page.locator('[data-browser-surface]').evaluate(element =>
      window.electron.browser.getState(element.getAttribute('data-browser-surface')!))
    const tab = state!.tabs[0]
    expect(tab.htmlFile?.filePath).toBe(filePath)
    expect(new URL(tab.url).hostname).toBe('127.0.0.1')
    await expect.poll(() => app!.evaluate(async ({ webContents }, url) => {
      const guest = webContents.getAllWebContents().find(contents => contents.getURL() === url)
      return guest?.executeJavaScript("document.querySelector('main') && getComputedStyle(document.querySelector('main')).color")
    }, tab.url)).toBe('rgb(18, 52, 86)')
    expect(await app.evaluate(async ({ webContents }, url) => {
      const guest = webContents.getAllWebContents().find(contents => contents.getURL() === url)
      return guest?.executeJavaScript("document.querySelector('button').click(); document.querySelector('main').textContent")
    }, tab.url)).toBe('42')
    await edit.click()
    const editor = page.locator('[data-editor-host="embedded"]')
    await expect(editor.getByRole('radio', { name: 'Split', exact: true })).toBeChecked()
    const preview = editor.frameLocator('[data-preview-frame]').locator('main')
    await expect(preview).toHaveCSS('color', 'rgb(18, 52, 86)')
    await editor.locator('.cm-editor').click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a')
    await page.keyboard.insertText('<main>Unsaved</main>')
    await expect(preview).toHaveText('Unsaved')
    await read()
    await edit.click()
    await expect(preview).toHaveText('Unsaved')
    await page.evaluate(({ surface, tab }) => window.electron.browser.closeTab(surface, tab), { surface: state!.surfaceId, tab: tab.tabId })
    expect((await fetch(tab.url)).status).toBe(404)
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})
