import { execFileSync } from 'node:child_process'
import { execa } from 'execa'
import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { stripVTControlCharacters } from 'node:util'
import { delimiter, dirname, join, resolve } from 'node:path'
import { designPanel, installDesign, test } from './fixtures/design-market'
import { expect, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

const toolsRegion = (page: Page) => page.locator('[data-pane-region="tools"]')
const designTab = (page: Page) => toolsRegion(page).locator('[data-tab-id*="official.design/preview"]')
const toolsDivider = (page: Page) => page.locator('[data-global-tools-layout] > [role="separator"]')

async function closeDesign(page: Page) {
  await designTab(page).click()
  await designTab(page).locator('[data-tab-close]').press('Space', { delay: 1100 })
  await expect(designTab(page)).toHaveCount(0)
}

test('an unmounted JanusX component stays live and can be edited from a new session after restart', async ({ market }) => {
  test.setTimeout(120_000)
  const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-design-test-'))
  const repo = join(root, 'project')
  const cwd = join(root, 'design-checkout')
  const source = 'src/renderer/src/Project Overview.tsx'
  const file = join(cwd, source)
  let app: ElectronApplication | undefined
  const component = (title: string) => [
    "import { Button } from '@janusx/ui'",
    'export default function ProjectOverview() {',
    '  return <section className="p-4" style={{ minHeight: "100vh", background: "#2f6fa0" }}><h1>' + title + '</h1><Button>Open project</Button></section>',
    '}',
  ].join('\n')
  async function launch(first: boolean) {
    app = await market.launch({ args: [resolve(process.env.JANUSX_DESIGN_TEST_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')],
      env: createDesktopTestEnv(root) })
    const page = await app.firstWindow()
    await installDesign(page)
    page.setDefaultTimeout(12000)
    await seedIntroducedLearning(page)
    if (first) await page.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      await window.electron.workspace.create({ name: 'Design checkout', path })
    }, repo)
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Design checkout' }).first().click()
    await page.getByRole('button', { name: 'New session', exact: true }).click()
    const launcher = page.locator('[data-session-launcher]:visible')
    await launcher.getByRole('combobox', { name: 'Switch branch' }).click()
    await page.getByRole('option', { name: 'design-preview', exact: true }).click()
    await launcher.getByRole('combobox', { name: 'Choose terminal' }).click()
    await page.getByRole('option', { name: /Zsh|Bash|PowerShell/i }).first().click()
    await launcher.getByRole('button', { name: 'Start session' }).click()
    await expect(page.locator('.xterm:visible')).toHaveCount(1)
    return page
  }
  async function editFromShell(page: Page, id: string, title: string) {
    // Both shells and AI coding agents write to this same file in the checkout.
    await writeFile(join(cwd, 'revision.txt'), component(title))
    const command = "node -e \"require('fs').copyFileSync('revision.txt','" + source + "')\""
    await page.evaluate(({ id, command }) => window.electron.terminal.input(id, command + '\r'), { id, command })
  }
  async function openDesign(page: Page) {
    await expect(designPanel(page, 'Design')).toHaveCount(0)
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: 'Design', exact: true }).click()
    return designPanel(page, 'Design')
  }
  try {
    await mkdir(repo)
    execFileSync('git', ['init', '-q', repo])
    execFileSync('git', ['-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgSign=false', 'commit', '-q', '--allow-empty', '-m', 'fixture'])
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '-b', 'design-preview', cwd])
    await cp(resolve('src'), join(cwd, 'src'), { recursive: true })
    await Promise.all(['package.json', 'postcss.config.js', 'tailwind.config.js'].map(name => cp(resolve(name), join(cwd, name))))
    await symlink(resolve('node_modules'), join(cwd, 'node_modules'), 'junction')
    await writeFile(file, component('First version'))
    let page = await launch(true)
    const firstTerminal = (await page.locator('[data-sidebar-terminal]').first().getAttribute('data-sidebar-terminal'))!
    let panel = await openDesign(page)
    await app!.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
    }, file)
    await panel.getByRole('button', { name: /Import file/ }).click()

    await panel.getByRole('button', { name: 'Choose file and preview' }).click()
    let frame = panel.frameLocator('iframe')
    await expect(frame.getByRole('heading')).toHaveText('First version', { timeout: 30000 })
    await expect(frame.locator('section.p-4')).toHaveCSS('padding-left', '16px')
    await expect(frame.getByRole('button', { name: 'Open project' })).toHaveAttribute('data-jx-control', 'button')
    const resize = toolsDivider(page)
    const previousRatio = Number(await resize.getAttribute('aria-valuenow'))
    await resize.press('ArrowLeft')
    await expect(resize).toHaveAttribute('aria-valuenow', String(previousRatio - 5))
    const address = await panel.locator('iframe').getAttribute('src')
    await frame.getByRole('heading').evaluate(element => element.setAttribute('data-mounted', 'first'))
    await panel.getByRole('button', { name: 'Design home' }).click()

    await expect(panel.locator('iframe')).toBeHidden()
    const thumbnail = panel.getByRole('button', { name: /Return to preview/ }).locator('img')
    await expect(thumbnail).toBeVisible()
    const firstThumbnail = await thumbnail.getAttribute('src')
    // Check pixels from the component, so a cropped toolbar or empty bitmap cannot pass.
    const sample = await thumbnail.evaluate(async image => {
      const img = image as HTMLImageElement
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const context = canvas.getContext('2d')!
      context.drawImage(img, img.naturalWidth / 2, img.naturalHeight / 2, 1, 1, 0, 0, 1, 1)
      return Array.from(context.getImageData(0, 0, 1, 1).data)
    })
    expect(Math.abs(sample[0] - 47) + Math.abs(sample[1] - 111) + Math.abs(sample[2] - 160)).toBeLessThan(12)
    await panel.getByRole('button', { name: /Return to preview/ }).click()
    await expect(frame.getByRole('heading')).toHaveAttribute('data-mounted', 'first')
    const input = page.locator('.xterm-helper-textarea:visible')
    await input.focus()
    await editFromShell(page, firstTerminal, 'Second version')
    await expect(frame.getByRole('heading')).toHaveText('Second version')
    await editFromShell(page, firstTerminal, 'Third version')
    await expect(frame.getByRole('heading')).toHaveText('Third version')
    await input.pressSequentially('echo Design')
    await writeFile(file, 'export default function ProjectOverview( {')
    await expect(frame.locator('vite-error-overlay')).toBeAttached()
    await expect(input).toBeFocused()
    await writeFile(file, component('Third version'))
    await expect(frame.locator('vite-error-overlay')).toHaveCount(0)
    await expect(frame.getByRole('heading')).toHaveText('Third version')
    await expect(input).toBeFocused()
    await input.pressSequentially('Draft')
    await input.press('Enter')
    await expect.poll(() => page.evaluate(async id => (await window.electron.terminal.replay(id)).data, firstTerminal)).toMatch(/\nDesignDraft\r?\n/)
    expect(await panel.locator('iframe').getAttribute('src')).toBe(address)
    await panel.getByRole('button', { name: 'Save to library' }).click()
    await panel.getByRole('textbox', { name: 'Design name' }).fill('Project overview')
    await panel.getByRole('textbox', { name: 'Design name' }).press('Enter')
    await expect(panel.locator('header strong')).toHaveText('Project overview')
    await closeDesign(page)
    await expect.poll(() => fetch(address!, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false)).toBe(false)
    await page.evaluate(id => window.electron.terminal.kill(id), firstTerminal)
    await app!.close()
    app = undefined

    page = await launch(false)
    const nextTerminal = (await page.locator('[data-sidebar-terminal][aria-current=true]').getAttribute('data-sidebar-terminal'))!
    expect(nextTerminal).not.toBe(firstTerminal)
    panel = await openDesign(page)
    await panel.getByRole('list', { name: 'Design library' }).getByRole('button', { name: /^Project overview/ }).click()
    frame = panel.frameLocator('iframe')
    await expect(frame.getByRole('heading')).toHaveText('Third version', { timeout: 30000 })
    await panel.getByRole('button', { name: 'Attach to session' }).click()
    await expect.poll(async () => stripVTControlCharacters(await page.evaluate(async id =>
      (await window.electron.terminal.replay(id)).data, nextTerminal)).replace(/\s/g, '')).toContain('ProjectOverview.tsx')
    await page.evaluate(id => window.electron.terminal.input(id, '\x03'), nextTerminal)
    await panel.getByRole('button', { name: 'Design', exact: true }).click()
    await expect(panel.getByRole('button', { name: /Precise selection|精确选取/ })).toBeEnabled()
    await frame.getByRole('heading').click()
    await expect(panel.getByRole('status')).toContainText('Third version')
    expect(await page.evaluate(async id => (await window.electron.terminal.replay(id)).data, nextTerminal)).not.toContain('selector')
    await frame.getByRole('heading').evaluate(el => { el.id = 'overview-heading' })
    await expect(panel.getByRole('status')).toHaveAttribute('title', '#overview-heading')
    await frame.getByRole('heading').press('Escape')
    await expect(panel.getByRole('button', { name: 'Attach to session' })).toBeDisabled()
    await expect(panel.getByRole('button', { name: /Precise selection|精确选取/ })).toBeEnabled()
    await frame.getByRole('heading').click()
    await panel.getByRole('button', { name: 'Attach to session' }).click()
    await expect.poll(() => page.evaluate(async id => (await window.electron.terminal.replay(id)).data, nextTerminal)).toContain('selector')
    await page.evaluate(id => window.electron.terminal.input(id, '\x03'), nextTerminal)
    await panel.getByRole('button', { name: 'Interact', exact: true }).click()
    await editFromShell(page, nextTerminal, 'Fourth version')
    await expect(frame.getByRole('heading')).toHaveText('Fourth version')
    await page.screenshot({ path: test.info().outputPath('continued-design.png') })
    await panel.getByRole('button', { name: 'Design home' }).click()

    await panel.getByRole('button', { name: /New design/ }).click()
    await panel.getByRole('textbox', { name: 'Design name' }).fill('Launch <review>')
    await app!.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
    }, file)
    await panel.getByRole('button', { name: 'Choose location and create' }).click()
    await expect(panel.getByRole('alert')).toContainText('already exists')
    expect(await readFile(file, 'utf8')).toContain('Fourth version')
    const blank = join(cwd, 'Blank.tsx')
    await app!.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
    }, blank)
    await panel.getByRole('button', { name: 'Choose location and create' }).click()
    await expect(frame.getByRole('heading')).toHaveText('Launch <review>', { timeout: 30000 })
    await panel.getByRole('button', { name: 'Design home' }).click()

    await expect(panel.getByRole('list', { name: 'Design library' }).getByRole('button', { name: /^Launch <review>/ })).toBeVisible()
    const blankThumbnail = panel.getByRole('button', { name: /Return to preview/ }).locator('img')
    await expect(blankThumbnail).toBeVisible()
    expect(await blankThumbnail.getAttribute('src')).not.toBe(firstThumbnail)
    const external = join(root, 'External.jsx')
    const copied = join(cwd, 'External.jsx')
    await writeFile(external, 'export default function External() { return <h1>Imported</h1> }')
    await app!.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.external] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.copied })
    }, { external, copied })
    await panel.getByRole('button', { name: /Import file/ }).click()

    await panel.getByRole('button', { name: 'Choose file and preview' }).click()
    await expect(frame.getByRole('heading')).toHaveText('Imported', { timeout: 30000 })
    expect(await readFile(copied, 'utf8')).toBe(await readFile(external, 'utf8'))
    await panel.getByRole('button', { name: 'Design home' }).click()

    const recent = panel.getByRole('list', { name: 'Recent previews' })
    await recent.getByRole('button', { name: /^Project overview/ }).click()
    await expect(frame.getByRole('heading')).toHaveText('Fourth version', { timeout: 30000 })
    await frame.getByRole('heading').evaluate(el => el.setAttribute('data-mounted', 'before-removal'))
    await panel.getByRole('button', { name: 'Design home' }).click()

    const library = panel.getByRole('list', { name: 'Design library' })
    await library.getByRole('button', { name: 'Remove Project overview from library' }).click()
    await expect(library.getByRole('listitem')).toHaveCount(1)
    await expect(library).toContainText('Launch <review>')
    expect(await readFile(file, 'utf8')).toContain('Fourth version')
    await panel.getByRole('button', { name: /Return to preview/ }).click()
    await expect(frame.getByRole('heading')).toHaveAttribute('data-mounted', 'before-removal')
    await panel.getByRole('button', { name: 'Design home' }).click()

    await recent.getByRole('button', { name: /External\.jsx/ }).click()
    await expect(frame.getByRole('heading')).toHaveText('Imported', { timeout: 30000 })
    await page.evaluate(id => window.electron.terminal.kill(id), nextTerminal)
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('a managed terminal opens only its own design through the internal interface', async ({ market }) => {
  test.setTimeout(130_000)
  const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-design-session-'))
  const checkout = join(root, 'JanusX')
  const fixture = join(root, 'cli')
  const prefix = join(root, 'npm')
  const source = 'design/Janus形象.tsx'
  const site = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end('<title>Design companion</title><input aria-label="Browser draft">')
  })
  let app: ElectronApplication | undefined
  try {
    await mkdir(join(checkout, 'design'), { recursive: true })
    await cp(resolve('src'), join(checkout, 'src'), { recursive: true })
    await Promise.all(['package.json', 'postcss.config.js', 'tailwind.config.js'].map(name => cp(resolve(name), join(checkout, name))))
    await symlink(resolve('node_modules'), join(checkout, 'node_modules'), 'junction')
    await writeFile(join(checkout, source), [
      "import { useState } from 'react'",
      "import { SettingsSurface } from '@janusx/ui'",
      "import { DEFAULT_APPEARANCE } from '../src/shared/ipc/theme'",
      "import { JanusAppearanceSettings } from '@/components/JanusAppearanceSettings'",
      "import styles from '@/components/AppSettingsModal.module.css'",
      'export default function Preview() {',
      '  const [preferences, set] = useState(DEFAULT_APPEARANCE)',
      '  return <SettingsSurface layout="form" style={{ padding: 16 }}><div className={styles.generalPanel}>',
      '    <JanusAppearanceSettings preferences={preferences} error={false} disabled={false} onChange={patch => set(p => ({ ...p, ...patch }))} />',
      '  </div></SettingsSurface>',
      '}',
    ].join('\n'))
    // A local fixture exercises the production PTY environment and on-demand client without a model account.
    await mkdir(fixture)
    await writeFile(join(fixture, 'package.json'), JSON.stringify({ name: 'design-session-test-cli', version: '1.0.0', bin: { pi: 'agent.cjs' } }))
    await writeFile(join(fixture, 'agent.cjs'), [
      '#!/usr/bin/env node',
      "if (process.argv.includes('--version')) { console.log('1.0.0'); process.exit(0) }",
      "const { spawnSync } = require('node:child_process')",
      "require('node:readline').createInterface({ input: process.stdin }).on('line', line => {",
      "  if (!line.startsWith('OPEN ') && !line.startsWith('OTHER ')) { console.log('SUBMITTED_DRAFT', line); return }",
      "  const other = line.startsWith('OTHER ')",
      "  const env = other ? { ...process.env, JANUSX_HOOK_TERMINAL_ID: line.slice(6) } : process.env",
      "  const args = other ? ['--home'] : JSON.parse(line.slice(5))",
      "  const result = spawnSync(process.execPath, [env.JANUSX_DESIGN_CLIENT, ...args], { encoding: 'utf8', env })",
      "  console.log('DESIGN_REPLY', result.status, result.stdout.trim() || result.stderr.trim())",
      '})',
    ].join('\n'))
    const npm = join(dirname(process.execPath), process.platform === 'win32' ? 'node_modules/npm/bin/npm-cli.js' : '../lib/node_modules/npm/bin/npm-cli.js')
    await execa(process.execPath, [npm, 'install', '-g', fixture, '--prefix', prefix, '--ignore-scripts', '--no-audit', '--no-fund'])
    const bin = process.platform === 'win32' ? prefix : join(prefix, 'bin')
    const env = createDesktopTestEnv(root)
    for (const key of Object.keys(env)) if (key.startsWith('JANUSX_HOOK_')) delete env[key]
    app = await market.launch({
      args: [resolve(process.env.JANUSX_DESIGN_TEST_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')],
      env: { ...env, npm_config_prefix: prefix, PATH: [bin, dirname(process.execPath), env.PATH].join(delimiter),
        CODEX_HOME: join(root, 'codex'), CLAUDE_CONFIG_DIR: join(root, 'claude'), PI_CODING_AGENT_DIR: join(root, 'pi') },
    })
    await seedIntroducedLearning(app.context())
    const page = await app.firstWindow()
    await installDesign(page)
    await page.getByRole('button', { name: /^(设置|Settings)$/i }).first().waitFor()
    const ws = await page.evaluate(async path => {
      await window.electron.system.setLanguage('zh-CN')
      return window.electron.workspace.create({ name: 'JanusX', path })
    }, checkout)
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'JanusX' }).first().click()
    const create = (id: string) => page.evaluate(async ({ id, workspaceId, cwd }) => window.electron.terminal.create({
      id, workspaceId, cwd, preset: 'pi', shell: window.electron.platform === 'win32' ? 'powershell.exe' : '/bin/sh',
    }), { id, workspaceId: ws.id, cwd: checkout })
    const send = (id: string, ...args: string[]) => page.evaluate(({ id, args }) =>
      window.electron.terminal.input(id, 'OPEN ' + JSON.stringify(args) + '\r'), { id, args })
    const replay = (id: string) => page.evaluate(async id => (await window.electron.terminal.replay(id)).data, id)
    const result = async (id: string, ...args: string[]) => {
      const before = (await replay(id)).length
      await send(id, ...args)
      const reply = async () => stripVTControlCharacters((await replay(id)).slice(before)).match(/DESIGN_REPLY (\d+) (.+)\r?\n/)
      await expect.poll(reply).toBeTruthy()
      const [, code, text] = (await reply())!
      expect(code, text).toBe('0')
      return JSON.parse(text)
    }
    expect((await create('design-A')).error).toBeUndefined()
    await page.locator('[data-sidebar-terminal="design-A"]').click()
    expect((await create('design-B')).error).toBeUndefined()
    await page.locator('[data-sidebar-terminal="design-B"]').click()
    const panel = designPanel(page, '设计')
    const themeColor = (token: string) => panel.evaluate((el, name) => {
      const swatch = document.createElement('span')
      swatch.style.color = 'var(--' + name + ')'
      el.append(swatch)
      const color = getComputedStyle(swatch).color
      swatch.remove()
      return color
    }, token)
    const checkHomeColors = async () => {
      await expect(panel.locator('header svg').first()).toHaveCSS('color', await themeColor('shell-muted'))
      await expect(panel.getByRole('button', { name: /返回预览/ }).locator('svg').last())
        .toHaveCSS('color', await themeColor('shell-text'))
      await expect(panel.getByRole('button', { name: /新建设计/ }).locator('svg'))
        .toHaveCSS('color', await themeColor('design-create-mark'))
      await expect(panel.getByRole('button', { name: /导入文件/ }).locator('svg'))
        .toHaveCSS('color', await themeColor('design-import-mark'))
    }
    await expect(panel).toHaveCount(0)
    await page.evaluate(() => window.electron.terminal.input('design-A', 'OTHER design-B\r'))
    await expect.poll(() => page.evaluate(async () => (await window.electron.terminal.replay('design-A')).data)).toContain('Request rejected (403)')
    await writeFile(join(root, 'Outside.html'), '<h1>Outside</h1>')
    await send('design-B', 'save', '../Outside.html', 'Outside')
    await expect.poll(() => replay('design-B')).toContain('Request rejected (400)')
    await send('design-B', 'save', 'https://example.com', 'External site')
    await expect.poll(() => replay('design-B')).toContain('Use a localhost or 127.0.0.1')
    expect(await result('design-B', 'list')).toEqual([])
    expect(await result('design-B', 'sources', 'design/Janus形象')).toEqual([source])
    expect(await result('design-B', 'services')).toEqual([])
    await expect(panel).toHaveCount(0)
    await send('design-A', source)
    await expect.poll(() => page.evaluate(async () => (await window.electron.terminal.replay('design-A')).data)).toContain('Design request accepted for this session.')
    await expect(panel).toHaveCount(0)
    await page.locator('[data-sidebar-terminal="design-A"]').click()
    await expect(panel).toHaveCount(0)
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: '设计', exact: true }).click()
    await expect(designPanel(page, '设计')).toBeVisible()
    await page.locator('[data-sidebar-terminal="design-B"]').click()
    await expect(panel.getByRole('heading', { name: '设计主页' })).toBeVisible()
    await page.locator('[data-sidebar-terminal="design-A"]').click()
    const frame = panel.frameLocator('iframe')
    const tree = frame.getByRole('radio', { name: '圣诞树' })
    await expect(tree).toBeVisible({ timeout: 30000 })
    await expect(frame.getByRole('radio')).toHaveCount(4)
    const modeSwitch = panel.getByRole('group', { name: '预览模式' })
    const designMode = modeSwitch.getByRole('button', { name: '设计', exact: true })
    const interactMode = modeSwitch.getByRole('button', { name: '交互', exact: true })
    await expect(interactMode).toHaveAttribute('aria-pressed', 'true')
    expect(await frame.locator('html').evaluate(() => performance.getEntriesByType('resource')
      .some(entry => entry.name.includes('__janus_design_inspect')))).toBe(false)
    await frame.getByText('怪盗基德', { exact: true }).click()
    const kid = frame.getByRole('radio', { name: '怪盗基德' })
    await expect(kid).toBeChecked()
    await frame.locator('html').evaluate(el => el.setAttribute('data-mount-check', 'same-page'))
    const workbench = await app.browserWindow(page)
    const originalHeight = await workbench.evaluate(win => win.getSize()[1])
    await workbench.evaluate(win => win.setSize(win.getSize()[0], 630))
    await designMode.click()
    const attachElement = panel.getByRole('button', { name: '引用到会话' })
    await expect(attachElement).toBeDisabled()
    await frame.getByText('圣诞树', { exact: true }).click()
    await expect(panel.getByRole('status')).toContainText('圣诞树')
    await expect(tree).not.toBeChecked()
    await expect(kid).toBeChecked()
    await expect(attachElement).toBeEnabled()
    await designMode.hover()
    await panel.screenshot({ path: test.info().outputPath('design-mode.png') })
    await interactMode.click()
    await expect(panel.getByRole('status')).toHaveCount(0)
    await frame.getByText('圣诞树', { exact: true }).click()
    await expect(tree).toBeChecked()
    await page.evaluate(() => window.electron.theme.updatePreferences({ theme: 'white', followSystemTheme: false }))
    await expect(frame.locator('html')).toHaveAttribute('data-theme', 'white')
    await expect(tree).toBeChecked()
    const sharedAddress = await panel.locator('iframe').getAttribute('src')
    await send('design-B', source)
    await page.locator('[data-sidebar-terminal="design-B"]').click()
    await expect(tree).toBeVisible({ timeout: 30000 })
    await expect(tree).not.toBeChecked()
    expect(new URL((await panel.locator('iframe').getAttribute('src'))!).origin).toBe(new URL(sharedAddress!).origin)
    await expect.poll(() => Promise.all(page.frames().filter(frame => frame.url().endsWith('/panel.html')).map(frame => frame.locator('iframe[data-design-lease]').count())).then(counts => counts.reduce((a,b) => a+b,0))).toBe(2)
    const leaseB = await panel.locator('iframe').getAttribute('data-design-lease')
    expect((await create('design-C')).error).toBeUndefined()
    await page.locator('[data-sidebar-terminal="design-C"]').click()
    await expect(panel.getByRole('heading', { name: '设计主页' })).toBeVisible()
    await expect.poll(() => Promise.all(page.frames().filter(frame => frame.url().endsWith('/panel.html')).map(frame => frame.locator('iframe[data-design-lease]').count())).then(counts => counts.reduce((a,b) => a+b,0))).toBe(2)
    await page.locator('[data-sidebar-terminal="design-A"]').click()
    await expect(tree).toBeChecked()
    await expect(frame.locator('html')).toHaveAttribute('data-mount-check', 'same-page')
    const styleProbe = frame.locator('#design-style-probe')
    await frame.locator('body').evaluate(body => {
      const probe = document.createElement('div')
      probe.id = 'design-style-probe'
      probe.className = 'pl-[137px]'
      body.append(probe)
    })
    await expect(styleProbe).toHaveCSS('padding-left', '0px')
    await writeFile(join(checkout, 'src/renderer/src/design-class-probe.ts'), 'export const padding = "pl-[137px]"')
    await expect(styleProbe).toHaveCSS('padding-left', '137px')
    await expect(frame.locator('html')).toHaveAttribute('data-mount-check', 'same-page')
    // An actual third canvas evicts B, the least recently viewed preview.
    await send('design-C', source)
    await page.locator('[data-sidebar-terminal="design-C"]').click()
    await expect(tree).toBeVisible()
    await expect.poll(() => Promise.all(page.frames().filter(frame => frame.url().endsWith('/panel.html')).map(frame => frame.locator('iframe[data-design-lease]').count())).then(counts => counts.reduce((a,b) => a+b,0))).toBe(2)
    await expect.poll(() => page.frames().some(frame => frame.name() === 'janusx-design-' + leaseB)).toBe(false)
    await page.locator('[data-sidebar-terminal="design-A"]').click()
    await expect(frame.locator('html')).toHaveAttribute('data-mount-check', 'same-page')
    await page.evaluate(() => window.electron.terminal.kill('design-C'))
    await expect.poll(() => Promise.all(page.frames().filter(frame => frame.url().endsWith('/panel.html')).map(frame => frame.locator('iframe[data-design-lease]').count())).then(counts => counts.reduce((a,b) => a+b,0))).toBe(1)
    await page.evaluate(() => window.electron.theme.updatePreferences({ theme: 'dark', followSystemTheme: false }))
    await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark')
    await designMode.click()
    await expect(panel.getByRole('status')).toContainText('圣诞树')
    await panel.getByRole('button', { name: '设计主页', exact: true }).click()
    await expect(panel.getByRole('button', { name: /返回预览/ }).locator('img')).toBeVisible()
    await panel.getByRole('button', { name: /返回预览/ }).click()
    await expect(designMode).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.getByRole('status')).toContainText('圣诞树')
    await interactMode.click()
    await expect(frame.locator('html')).toHaveAttribute('data-mount-check', 'same-page')
    await expect(tree).toBeChecked()
    // Saving from the background must refresh A's cached library without navigating or reloading A.
    const entry = await result('design-B', 'save', source, '手机端 Janus')
    expect(entry).toMatchObject({ source, name: '手机端 Janus' })
    await expect(panel.locator('header strong')).toHaveText('手机端 Janus')
    await expect(frame.locator('html')).toHaveAttribute('data-mount-check', 'same-page')
    expect(await result('design-B', 'list', '手机端')).toEqual([entry])
    await panel.getByRole('button', { name: '保存到设计库' }).click()
    await panel.getByRole('textbox', { name: '设计名称' }).fill('Janus 形象')
    await panel.getByRole('textbox', { name: '设计名称' }).press('Enter')
    await expect(panel.locator('header strong')).toHaveText('Janus 形象')
    await expect(panel.getByText(source, { exact: true }).locator('..').locator(':scope > svg'))
      .toHaveCSS('color', await themeColor('shell-muted'))
    await panel.screenshot({ path: test.info().outputPath('preview.png') })
    await workbench.evaluate((win, height) => win.setSize(win.getSize()[0], height), originalHeight)
    await send('design-A', '--home')
    await expect(panel.getByRole('heading', { name: '设计主页' })).toBeVisible()
    const thumbnail = panel.getByRole('button', { name: /返回预览/ }).locator('img')
    await expect(thumbnail).toBeVisible()
    await expect.poll(() => thumbnail.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(320)
    await checkHomeColors()
    await panel.screenshot({ path: test.info().outputPath('home.png') })
    await send('design-A', 'open-name', 'Janus 形象')
    await expect(tree).toBeChecked()
    await panel.getByRole('button', { name: '设计主页' }).click()
    await expect(thumbnail).toBeVisible()
    const latestSnapshot = await thumbnail.getAttribute('src')
    await closeDesign(page)
    await send('design-A', '--home')
    await expect(thumbnail).toHaveAttribute('src', latestSnapshot!)
    await expect(panel.locator('iframe')).toHaveCount(0)
    await panel.getByRole('button', { name: /导入文件/ }).click()
    await panel.screenshot({ path: test.info().outputPath('import.png') })
    await panel.getByRole('button', { name: '取消' }).click()
    await panel.getByRole('button', { name: /新建设计/ }).click()
    await panel.getByRole('textbox', { name: '设计名称' }).fill('项目概览')
    const nameField = panel.getByRole('textbox', { name: '设计名称' })
    const submit = panel.getByRole('button', { name: '选择位置并创建' })
    await expect(nameField).toHaveCSS('outline-color', await themeColor('interaction-accent'))
    await expect(submit).toHaveCSS('background-color', await themeColor('shell-text'))
    await panel.screenshot({ path: test.info().outputPath('create.png') })
    await page.evaluate(() => window.electron.theme.updatePreferences({ theme: 'planche', followSystemTheme: false }))
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'planche')
    await expect(nameField).toBeFocused()
    await expect(nameField).toHaveCSS('outline-color', await themeColor('interaction-accent'))
    await expect(submit).toHaveCSS('background-color', await themeColor('shell-text'))
    await panel.screenshot({ path: test.info().outputPath('create-planche.png') })
    const place = panel.getByRole('combobox', { name: '创建位置' })
    await place.click()
    await expect(place).toHaveAttribute('aria-expanded', 'true')
    await place.press('ArrowDown')
    await place.press('Enter')
    await expect(place).toHaveText('独立设计')
    await expect(panel.getByRole('button', { name: '创建独立设计' })).toBeVisible()
    await place.click()
    await place.press('Home')
    await place.press('Enter')
    await expect(submit).toBeEnabled()
    await send('design-A', source)
    await page.evaluate(() => window.electron.theme.updatePreferences({ theme: 'white', followSystemTheme: false }))
    await expect(frame.locator('html')).toHaveAttribute('data-theme', 'white')
    await expect(tree).toBeVisible()
    await send('design-A', '--home')
    await expect(thumbnail).toBeVisible()
    const homeHeading = panel.getByRole('heading', { name: '设计主页' })
    await checkHomeColors()
    await homeHeading.hover()
    await panel.screenshot({ path: test.info().outputPath('home-light.png') })
    const separator = toolsDivider(page)
    await separator.press('End')
    await expect(separator).toHaveAttribute('aria-valuenow', (await separator.getAttribute('aria-valuemax'))!)
    const createAction = panel.getByRole('button', { name: /新建设计/ })
    const importAction = panel.getByRole('button', { name: /导入文件/ })
    await expect.poll(async () => (await importAction.boundingBox())!.y - (await createAction.boundingBox())!.y).toBeGreaterThan(0)
    const previewTitle = panel.getByRole('button', { name: /返回预览/ }).getByText('Janus 形象', { exact: true })
    expect(await previewTitle.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await homeHeading.click()
    await panel.screenshot({ path: test.info().outputPath('home-narrow.png') })
    await panel.getByRole('button', { name: /返回预览/ }).click()
    await designMode.click()
    await frame.getByText('圣诞树', { exact: true }).click()
    await expect(attachElement).toBeEnabled()
    await expect(designMode).toBeInViewport()
    const modeBounds = (await designMode.boundingBox())!
    const saveBounds = (await panel.getByRole('button', { name: '保存到设计库' }).boundingBox())!
    expect(Math.abs(modeBounds.y + modeBounds.height / 2 - saveBounds.y - saveBounds.height / 2)).toBeLessThan(3)
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await panel.screenshot({ path: test.info().outputPath('design-narrow.png') })
    await panel.getByRole('button', { name: '保存到设计库' }).click()
    await panel.getByRole('textbox', { name: '设计名称' }).fill('Only for A')
    const second = 'design/Second.tsx'
    await writeFile(join(checkout, second), 'export default function Second() { return <h1>Second page</h1> }')
    await send('design-A', second)
    await expect(frame.getByRole('heading')).toHaveText('Second page', { timeout: 30_000 })
    await expect(panel.getByRole('textbox', { name: '设计名称' })).toHaveCount(0)
    const savedEntries = await page.evaluate(scope => window.electron.design!.list(scope), { workspaceId: ws.id, worktree: checkout })
    expect(savedEntries).toMatchObject([{ source, name: 'Janus 形象' }])
    const localPage = 'http://localhost:3000/review?theme=light#details'
    expect(await result('design-B', 'save', localPage, 'Local review')).toMatchObject({ source: localPage, name: 'Local review' })
    expect(await result('design-B', 'save', localPage, 'Updated review')).toMatchObject({ source: localPage, name: 'Updated review' })
    expect(await result('design-B', 'list', 'localhost')).toMatchObject([{ source: localPage, name: 'Updated review' }])

    expect(await result('design-A', 'current')).toMatchObject({ source: second, page: 'preview', active: true })
    expect(await result('design-A', 'status', '--wait')).toMatchObject({ state: 'ready', error: null })
    expect(await result('design-A', 'export', 'panel.png')).toMatchObject({ file: 'panel.png' })
    const panelBounds = (await panel.locator('iframe').boundingBox())!
    await page.evaluate(({ x, y }) => {
      const popup = document.createElement('div')
      popup.id = 'capture-obstruction'
      popup.style.cssText = `position:fixed;left:${x + 36}px;top:${y + 32}px;width:48px;height:20px;background:white;z-index:99999`
      document.body.append(popup)
    }, panelBounds)
    await send('design-A', 'screenshot', 'obscured.png')
    await expect.poll(() => replay('design-A')).toContain('unobstructed')
    await expect(readFile(join(checkout, 'obscured.png'))).rejects.toMatchObject({ code: 'ENOENT' })
    await page.locator('#capture-obstruction').evaluate(el => el.remove())
    expect(await result('design-A', 'selection')).toMatchObject({ selection: null })
    await send('design-B', 'screenshot', 'wrong.png')
    await expect.poll(() => replay('design-B')).toContain('active, ready preview')
    await expect(readFile(join(checkout, 'wrong.png'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await result('design-A', 'viewport', 'tablet')).toMatchObject({ viewport: { width: 768, height: 1024 } })
    expect(await result('design-A', 'viewport', 'desktop')).toMatchObject({ viewport: { width: 1440, height: 900 } })
    expect(await result('design-A', 'viewport', '360x800')).toMatchObject({ viewport: { width: 360, height: 800 } })
    await panel.getByRole('button', { name: '适应面板' }).click()
    expect(await result('design-A', 'status')).toMatchObject({ viewport: { fixed: false } })
    expect(await result('design-A', 'viewport', 'phone')).toMatchObject({ viewport: { width: 390, height: 844, fixed: true } })
    await expect(panel.getByRole('button', { name: '适应面板' })).toBeVisible()
    expect(await frame.locator('body').evaluate(() => [innerWidth, innerHeight])).toEqual([390, 844])
    expect(await result('design-A', 'screenshot', 'before.png')).toMatchObject({ file: 'before.png', width: 390, height: 844 })
    const png = await readFile(join(checkout, 'before.png'))
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([390, 844])
    await writeFile(test.info().outputPath('agent-phone.png'), png)
    expect(await result('design-A', 'compare', 'before.png')).toMatchObject({ changedPixels: 0, bounds: null })
    await frame.locator('body').evaluate(el => { el.style.background = 'rgb(31, 73, 128)' })
    const changed = await result('design-A', 'compare', 'before.png', 'diff.png')
    expect(changed.changedPixels).toBeGreaterThan(0)
    expect(changed.file).toBe('diff.png')
    await send('design-A', 'export', 'before.png')
    await expect.poll(() => replay('design-A')).toContain('Output exists')
    expect(await readFile(join(checkout, 'before.png'))).toEqual(png)
    expect(await result('design-A', 'export', 'preview.pdf')).toMatchObject({ file: 'preview.pdf' })
    const pdf = await readFile(join(checkout, 'preview.pdf'))
    expect(pdf.toString('ascii', 0, 5)).toBe('%PDF-')
    await writeFile(test.info().outputPath('preview.pdf'), pdf)
    expect(await result('design-A', 'viewport', 'auto')).toMatchObject({ viewport: { fixed: false } })
    await frame.locator('body').evaluate(el => { el.style.background = '' })
    await designMode.click()
    await expect(panel.getByRole('button', { name: '精确选取' })).toBeEnabled()
    await frame.getByRole('heading', { name: 'Second page' }).click()
    await expect(panel.getByRole('status')).toContainText('Second page')
    expect(await result('design-A', 'selection')).toMatchObject({
      selection: { tag: 'h1', label: 'Second page', styles: { fontSize: expect.stringMatching(/px$/) } },
    })
    await attachElement.click()
    await expect.poll(() => replay('design-A')).toContain('h1')
    expect(await replay('design-B')).not.toContain('Second page')

    await separator.press('Home')
    const ratio = await separator.getAttribute('aria-valuenow')
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="browser"]').click()
    const region = toolsRegion(page)
    const browser = region.locator('[data-tab-id^="browser:"]')
    const surfaceId = (await browser.getAttribute('data-tab-id'))!.slice('browser:'.length)
    await new Promise<void>(resolve => site.listen(0, '127.0.0.1', resolve))
    const address = site.address()
    if (!address || typeof address === 'string') throw new Error('Missing test browser port')
    const browserUrl = 'http://127.0.0.1:' + address.port + '/'
    const browserTab = await page.evaluate(async ({ surfaceId, url }) => {
      const api = window.electron.browser
      const state = await api.getState(surfaceId)
      await api.navigate(surfaceId, state!.activeTabId!, url)
      return state!.activeTabId
    }, { surfaceId, url: browserUrl })
    const browserPage = () => page.evaluate(async ({ surfaceId, browserTab }) => {
      const state = await window.electron.browser.getState(surfaceId)
      return state?.tabs.find(tab => tab.tabId === browserTab)
    }, { surfaceId, browserTab })
    await expect.poll(browserPage).toMatchObject({ url: browserUrl, title: 'Design companion', isLoading: false })
    await app.evaluate(async ({ webContents }, url) => {
      const guest = webContents.getAllWebContents().find(view => view.getURL() === url)!
      await guest.executeJavaScript('document.querySelector("input").focus()')
      await guest.insertText('Keep this draft')
    }, browserUrl)
    await page.locator('[data-sidebar-terminal="design-B"]').click()
    await expect(browser).toBeVisible()
    await expect(panel).toHaveCount(0)
    await designTab(page).click()
    await expect(designTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(tree).toBeVisible({ timeout: 30_000 })
    await expect(interactMode).toHaveAttribute('aria-pressed', 'true')
    await page.locator('[data-sidebar-terminal="design-A"]').click()
    await expect(panel.getByRole('status')).toContainText('Second page')

    const panes = region.locator('[data-pane-id]')
    const bounds = (await panes.boundingBox())!
    const tabBounds = (await designTab(page).boundingBox())!
    await page.mouse.move(tabBounds.x + tabBounds.width / 2, tabBounds.y + tabBounds.height / 2)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width - 8, bounds.y + bounds.height / 2, { steps: 12 })
    await page.mouse.up()
    await expect(panes).toHaveCount(2)
    await expect(browser).toBeVisible()
    const browserPane = await browser.locator('xpath=ancestor::*[@data-pane-id][1]').getAttribute('data-pane-id')
    await expect(panel.getByRole('status')).toContainText('Second page')
    await page.locator('[data-sidebar-terminal="design-B"]').click()
    await expect(tree).toBeVisible({ timeout: 30_000 })
    await expect(separator).toHaveAttribute('aria-valuenow', ratio!)
    await expect(region.locator('[data-pane-id="' + browserPane + '"] [data-tab-id]')).toHaveAttribute('data-tab-id', 'browser:' + surfaceId)
    await expect.poll(browserPage).toMatchObject({ url: browserUrl, title: 'Design companion', isLoading: false })
    expect(await app.evaluate(({ webContents }, url) =>
      webContents.getAllWebContents().find(view => view.getURL() === url)!.executeJavaScript('document.querySelector("input").value'),
    browserUrl)).toBe('Keep this draft')

    const toggle = page.locator('.workbench-titlebar [data-tools-toggle]')
    const width = (await region.boundingBox())!.width
    const activeInEachPane = () => panes.locator('[data-tab-id][aria-selected="true"]').evaluateAll(tabs =>
      tabs.map(tab => tab.getAttribute('data-tab-id')))
    const active = await activeInEachPane()
    await toggle.click()
    await expect(region).toBeHidden()
    await toggle.click()
    await expect.poll(activeInEachPane).toEqual(active)
    await expect.poll(async () => (await region.boundingBox())!.width).toBeCloseTo(width, 0)
    await expect(panes).toHaveCount(2)
    await designTab(page).locator('xpath=ancestor::*[@data-pane-id][1]').locator('[data-tool-pane-actions]').click()
    await page.getByRole('menuitem', { name: /合并分屏/ }).press('Space', { delay: 1100 })
    await expect(panes).toHaveCount(1)
    await toggle.click()
    await page.locator('[data-sidebar-terminal="design-A"]').click()
    await expect(region).toHaveAttribute('data-visible', 'false')
    await toggle.click()
    await expect(panel.getByRole('status')).toContainText('Second page')
    await expect(region.locator('[data-tab-strip] [role="tab"]')).toHaveCount(2)
    await expect(designTab(page)).toHaveAttribute('aria-selected', 'true')
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    await expect(designTab(page)).toContainText('Design')
    await expect(region.frameLocator('iframe[data-design-panel]:visible').getByRole('complementary', { name: 'Design' }).getByRole('status')).toContainText('Second page')
    expect(await replay('design-A')).not.toContain('SUBMITTED_DRAFT')
    await page.locator('[data-pane-region="project"] .xterm-helper-textarea:visible').press('Enter')
    await expect.poll(() => replay('design-A')).toMatch(/SUBMITTED_DRAFT[^\n]*Second\.tsx[^\n]*h1/)
    expect(await replay('design-B')).not.toContain('SUBMITTED_DRAFT')
    const englishFrame = designPanel(page, 'Design').frameLocator('iframe')
    await writeFile(join(checkout, second), 'export default function Second() { throw new Error("preview render failed") }')
    await expect(englishFrame.locator('[data-design-render-error]')).toContainText('preview render failed')
    expect(await result('design-A', 'status')).toMatchObject({ state: 'error', error: expect.stringContaining('preview render failed') })
    await writeFile(join(checkout, second), 'export default function Second() { return <bad> }')
    await expect(englishFrame.locator('vite-error-overlay')).toBeAttached()
    expect(await result('design-A', 'status')).toMatchObject({ state: 'error', error: expect.stringMatching(/.+/) })
    await send('design-A', browserUrl)
    await expect(englishFrame.getByRole('textbox', { name: 'Browser draft' })).toBeVisible()
    await englishFrame.locator('body').evaluate(() => history.pushState(null, '', '/settings?mode=review#preview'))
    expect(await result('design-A', 'current')).toMatchObject({ source: browserUrl, target: browserUrl + 'settings?mode=review#preview' })

    const cli = (...args: string[]) => result('design-A', ...args)
    const features = await cli('doctor')
    expect(features).toMatchObject({ protocol: 2, updatePlugin: false })
    expect(features.commands).toContain('snapshot')
    const target = 'design/Card/Main.tsx'
    await mkdir(join(checkout,'design/Card'))
    const component = [
      "import { useState } from 'react'",
      "import './main.css'",
      "export default function Card({ initial = 'First' }) {",
      "  const [text, set] = useState(initial)",
      '  return <main><h1>{text}</h1><button aria-label="Next" onClick={() => set("Done")}>Next</button>',
      '    <input aria-label="Name" value={text} onChange={e => set(e.target.value)}/></main>',
      '}',
    ].join('\n')
    await writeFile(join(checkout,target),component)
    await writeFile(join(checkout,'design/Card/main.css'),':root{--tone:red}body{background:var(--tone)}')
    await send('design-A',target)
    await expect(englishFrame.getByRole('heading')).toHaveText('First')
    await cli('status','--wait')
    const refs = (await cli('snapshot')).elements
    const next = refs.find((el: {label:string}) => el.label === 'Next').ref
    const field = refs.find((el: {label:string}) => el.label === 'Name').ref
    expect(await cli('locate',next)).toMatchObject({ location:{file:target,line:5} })
    expect(await cli('measure',next,field)).toMatchObject({rect:{width:expect.any(Number)}})
    expect(await cli('hover',next)).toMatchObject({performed:'hover'})
    await cli('fill',field,'Draft')
    await expect(englishFrame.getByRole('heading')).toHaveText('Draft')
    await cli('click',next)
    expect(await cli('wait','Done')).toMatchObject({found:true})
    await cli('reload')
    await expect(englishFrame.getByRole('heading')).toHaveText('First')
    await cli('snapshot')
    await send('design-A','click',next)
    await expect.poll(()=>replay('design-A')).toContain('run snapshot again')
    expect(await cli('tokens')).toMatchObject({tokens:{'--tone':'red'}})
    expect(await cli('audit','layout')).toMatchObject({issues:expect.any(Array)})
    await cli('board','add',target,'Blue',JSON.stringify({props:{initial:'Second'},viewport:'phone',theme:'light'}))
    await cli('board','add',target,'Original',JSON.stringify({viewport:'360x800'}))
    await cli('board','switch','Blue')
    await expect(englishFrame.getByRole('heading')).toHaveText('Second')
    const tools = designPanel(page,'Design')
    await tools.getByRole('button',{name:'Boards and history'}).click()
    await tools.getByRole('textbox',{name:'Version name'}).fill('Before edit')
    await tools.getByRole('button',{name:'Save version'}).click()
    await expect(tools.getByText('Before edit',{exact:true})).toBeVisible()
    await tools.getByRole('button',{name:'Original'}).click()
    await expect(englishFrame.getByRole('heading')).toHaveText('First')
    const saved = await cli('checkpoint',target,'Red')
    await writeFile(join(checkout,'design/Card/main.css'),'body{background:blue}')
    const latest = await cli('checkpoint',target,'Blue')
    expect((await cli('diff',target,saved.id,latest.id)).changes[0].file).toBe('main.css')
    await cli('restore',target,saved.id,latest.id)
    await expect(englishFrame.locator('body')).toHaveCSS('background-color','rgb(255, 0, 0)')
    await cli('fork',target,'design/Copy',latest.id)
    expect(await readFile(join(checkout,'design/Copy/main.css'),'utf8')).toContain('blue')
    await cli('archive','design/Copy/Main.tsx')
    expect(await readFile(join(checkout,'design/Copy/Main.tsx'),'utf8')).toBe(component)
    const batch = await cli('batch',target,'boards')
    expect(batch.boards.map((row:{width:number})=>row.width)).toEqual([390,360])
    expect((await readFile(join(checkout,'boards/2.png'))).readUInt32BE(20)).toBe(800)
    expect(await readFile(join(checkout,'boards/index.html'),'utf8')).toContain('Original')
    await expect(englishFrame.getByRole('heading')).toHaveText('First')
    await cli('export','card.html')
    expect(await readFile(join(checkout,'card.html'),'utf8')).toContain('data:image/png;base64,')
    const created = await cli('independent','create','Local card')
    expect((await cli('independent','list')).entries).toContainEqual(expect.objectContaining({source:created.source}))
    await send('design-A',created.source)
    await expect(englishFrame.getByRole('heading')).toHaveText('Local card')
    expect(await cli('status','--wait')).toMatchObject({state:'ready'})


  } finally {
    await app?.close()
    site.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})


test('ordinary React projects support component selection, restart and missing-source recovery', async ({ market }) => {
  test.setTimeout(120_000)
  const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-plain-react-'))
  const cwd = join(root, 'project')
  let app: ElectronApplication | undefined
  try {
    await mkdir(cwd)
    await writeFile(join(cwd, 'package.json'), JSON.stringify({ name: 'plain-react', type: 'module' }))
    const source = 'Dashboard.tsx'
    const file = join(cwd, source)
    await writeFile(file, [
      'export const DEFAULT_DENSITY = "small"',
      'export function Dashboard() { return <><h1>Dashboard</h1>',
      '  <button aria-label="Details"><svg id="details-icon" width="24" height="24"><path d="M2 12H22" stroke="black" /></svg></button>',
      '  <label style={{ position: "relative", display: "inline-flex" }}>',
      '    <svg id="theme-icon" width="24" height="24" style={{ pointerEvents: "none" }}><path id="stroke" d="M2 12.75H22" stroke="black" strokeWidth=".5" /></svg>',
      '    <select aria-label="Theme" style={{ position: "absolute", inset: 0, opacity: 0 }}><option>Dark</option></select>',
      '  </label></> }',
    ].join('\n'))
    const pidFile = join(cwd, 'preview-worker.pid')
    await writeFile(join(cwd, 'vite.config.mjs'), "import { writeFileSync } from 'node:fs'; writeFileSync(" + JSON.stringify(pidFile)
      + ", String(process.pid)); export default { resolve: { alias: { '@views': " + JSON.stringify(cwd) + " } } }")
    app = await market.launch({ args: [resolve(process.env.JANUSX_DESIGN_TEST_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')], env: createDesktopTestEnv(root) })
    await seedIntroducedLearning(app.context())
    const page = await app.firstWindow()
    await installDesign(page)
    await page.getByRole('button', { name: /^(设置|Settings)$/i }).first().waitFor()
    const ws = await page.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      return window.electron.workspace.create({ name: 'Plain React', path })
    }, cwd)
    const scope = { workspaceId: ws.id, worktree: cwd }
    await expect(page.evaluate(scope => window.electron.design!.create(scope, 'Missing deps'), scope)).rejects.toThrow('DESIGN_DEPENDENCIES')
    await symlink(resolve('node_modules'), join(cwd, 'node_modules'), 'junction')
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Plain React' }).first().click()
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: 'Design', exact: true }).click()
    const panel = designPanel(page, 'Design')
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, file)
    await panel.getByRole('button', { name: /Import file/ }).click()

    await panel.getByRole('button', { name: 'Choose file and preview' }).click()
    const frame = panel.frameLocator('iframe')
    await expect(frame.getByRole('heading')).toHaveText('Dashboard', { timeout: 30_000 })
    await expect(panel.getByRole('combobox')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Design', exact: true }).click()
    const selection = panel.getByRole('status')
    const precisePick = panel.getByRole('button', { name: 'Precise selection' })
    const pickTheme = async () => {
      const bounds = (await frame.locator('#theme-icon').boundingBox())!
      await page.mouse.click(bounds.x + 12, bounds.y + 12.75)
    }
    await frame.locator('#details-icon').click()
    await expect(selection.locator('code')).toHaveText('button')
    await pickTheme()
    await expect(selection.locator('code')).toHaveText('select')
    await precisePick.click()
    await expect(frame.locator('#theme-icon')).toHaveCSS('pointer-events', 'auto')
    await frame.locator('#details-icon').click()
    await expect(selection).toHaveAttribute('title', '#details-icon')
    await pickTheme()
    await expect(selection).toHaveAttribute('title', '#theme-icon')
    await pickTheme()
    await expect(selection).toHaveAttribute('title', '#stroke')
    await page.keyboard.press('Escape')
    await expect(selection.locator('code')).toHaveCount(0)
    await pickTheme()
    await expect(selection).toHaveAttribute('title', '#theme-icon')
    await precisePick.click()
    await expect(frame.locator('#theme-icon')).toHaveCSS('pointer-events', 'none')
    await pickTheme()
    await expect(selection.locator('code')).toHaveText('select')
    await panel.getByRole('button', { name: 'Interact', exact: true }).click()
    await writeFile(file, (await readFile(file, 'utf8')) + '\nexport function Overview() { return <h1>Overview</h1> }')
    await panel.getByRole('combobox').selectOption('Overview')
    await expect(frame.getByRole('heading')).toHaveText('Overview')
    const address = (await panel.locator('iframe').getAttribute('src'))!.split('?')[0]
    const second = await page.evaluate(async ({ scope, source }) => {
      const lease = crypto.randomUUID()
      return { lease, url: await window.electron.design!.open(scope, source, lease) }
    }, { scope, source })
    expect(second.url).toBe(address)
    await page.evaluate(id => window.electron.design!.close(id), second.lease)
    expect((await fetch(address)).ok).toBe(true)
    const pid = Number(await readFile(pidFile, 'utf8'))
    expect(pid).toBeGreaterThan(1)
    process.kill(pid, 'SIGTERM')
    await expect(panel.getByRole('alert')).toContainText('Preview disconnected')
    await expect(panel.locator('iframe')).toHaveJSProperty('inert', true)
    await panel.getByRole('button', { name: 'Retry' }).click()
    await expect(panel.getByRole('alert')).toHaveCount(0)
    await expect(frame.getByRole('heading')).toHaveText('Dashboard', { timeout: 30_000 })
    await panel.getByRole('button', { name: 'Save to library' }).click()
    const label = panel.getByRole('textbox', { name: 'Design name' })
    await label.fill('My dashboard')
    await label.press('Enter')
    await expect(panel.locator('header strong')).toHaveText('My dashboard')
    await panel.getByRole('button', { name: 'Design home' }).click()
    await expect(panel.getByRole('heading', { name: 'Design home' })).toBeVisible()

    await closeDesign(page)
    const moved = join(cwd, 'Moved.tsx')
    await rename(file, moved)
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: 'Design', exact: true }).click()
    await panel.getByRole('list', { name: 'Design library' }).getByRole('button', { name: /^My dashboard/ }).press('Enter')
    await expect(panel.getByRole('alert')).toContainText('moved or renamed')
    await app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }) })
    await panel.getByRole('button', { name: 'Locate source file' }).click()
    await expect(panel.getByRole('button', { name: 'Locate source file' })).toBeEnabled()
    const other = join(cwd, 'Other.tsx')
    await writeFile(other, 'export default function Other() { return null }')
    await page.evaluate(scope => window.electron.design!.save(scope, 'Other.tsx', 'Existing'), scope)
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, other)
    await panel.getByRole('button', { name: 'Locate source file' }).click()
    await expect(panel.getByText('This file is already in the design library. Choose another file.')).toBeVisible()
    await page.evaluate(scope => window.electron.design!.remove(scope, 'Other.tsx'), scope)
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, moved)
    await panel.getByRole('button', { name: 'Locate source file' }).click()
    await expect(frame.getByRole('heading')).toHaveText('Dashboard', { timeout: 30_000 })
    expect(await page.evaluate(scope => window.electron.design!.list(scope), scope)).toMatchObject([{ name: 'My dashboard', source: 'Moved.tsx' }])
    await closeDesign(page)
    await rename(moved, file)
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: 'Design', exact: true }).click()
    await panel.getByRole('button', { name: 'Remove from library' }).click()
    await expect(panel.getByRole('heading', { name: 'Design home' })).toBeVisible()
    expect(await page.evaluate(scope => window.electron.design!.list(scope), scope)).toEqual([])
    expect(await readFile(file, 'utf8')).toContain('Dashboard')
    await panel.getByRole('button', { name: /New design/ }).click()
    await panel.getByRole('textbox', { name: 'Design name' }).fill('Plain canvas')
    await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, join(cwd, 'Blank.tsx'))
    await panel.getByRole('button', { name: 'Choose location and create' }).click()
    await expect(frame.getByRole('heading')).toHaveText('Plain canvas', { timeout: 30_000 })
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
