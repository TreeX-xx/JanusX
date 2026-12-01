import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { electron, expect, test, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

test('an unmounted JanusX component stays live and can be edited from a new session after restart', async () => {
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
    '  return <section className="p-4"><h1>' + title + '</h1><Button>Open project</Button></section>',
    '}',
  ].join('\n')
  async function launch(first: boolean) {
    app = await electron.launch({ args: [resolve('out/main/index.js'), '--user-data-dir=' + join(root, 'profile')],
      env: createDesktopTestEnv(root) })
    const page = await app.firstWindow()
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
    await expect(page.getByRole('complementary', { name: 'Design', exact: true })).toHaveCount(0)
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name: 'Design', exact: true }).click()
    return page.getByRole('complementary', { name: 'Design', exact: true })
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
    await panel.getByRole('button', { name: 'Preview component' }).click()
    let frame = panel.frameLocator('iframe')
    await expect(frame.getByRole('heading')).toHaveText('First version', { timeout: 30000 })
    await expect(frame.getByRole('button', { name: 'Open project' })).toHaveAttribute('data-jx-control', 'button')
    const resize = panel.getByRole('separator')
    await resize.press('ArrowLeft')
    await expect(resize).toHaveAttribute('aria-valuenow', '52')
    const address = await panel.locator('iframe').getAttribute('src')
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
    await panel.getByRole('button', { name: 'Close design' }).click()
    await expect.poll(() => fetch(address!, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false)).toBe(false)
    await page.evaluate(id => window.electron.terminal.kill(id), firstTerminal)
    await app!.close()
    app = undefined

    page = await launch(false)
    const nextTerminal = (await page.locator('[data-sidebar-terminal][aria-current=true]').getAttribute('data-sidebar-terminal'))!
    expect(nextTerminal).not.toBe(firstTerminal)
    panel = await openDesign(page)
    await panel.getByRole('button', { name: /Project overview/ }).click()
    frame = panel.frameLocator('iframe')
    await expect(frame.getByRole('heading')).toHaveText('Third version', { timeout: 30000 })
    await panel.getByRole('button', { name: 'Attach to session' }).click()
    await expect.poll(() => page.evaluate(async id => (await window.electron.terminal.replay(id)).data, nextTerminal)).toContain('Project Overview.tsx')
    await page.evaluate(id => window.electron.terminal.input(id, '\x03'), nextTerminal)
    await editFromShell(page, nextTerminal, 'Fourth version')
    await expect(frame.getByRole('heading')).toHaveText('Fourth version')
    await page.screenshot({ path: test.info().outputPath('continued-design.png') })
    await page.evaluate(id => window.electron.terminal.kill(id), nextTerminal)
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
