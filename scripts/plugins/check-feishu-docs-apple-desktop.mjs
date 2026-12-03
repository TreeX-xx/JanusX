// Run against the test-signed archives and trust.json from plugins:package:mac.
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron, expect } from '@playwright/test'

if (!process.argv[2]) throw new Error('Pass the directory containing the test-signed packages and trust.json.')
const packages = resolve(process.argv[2])
const evidence = resolve('artifacts/plugins')
await mkdir(evidence, { recursive: true })
const stage = await mkdtemp(join(evidence, 'desktop-views-')), profile = join(stage, 'profile'), appDirectory = join(stage, 'app')
const env = { ...process.env, HOME: stage, USERPROFILE: stage, XDG_CONFIG_HOME: join(stage, '.config'),
  CODEX_HOME: join(stage, '.codex'), JANUSX_LOCAL_PLUGIN_DIRECTORY: stage, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '' }
delete env.ELECTRON_RUN_AS_NODE
delete env.NODE_OPTIONS
let app
try {
  await cp(join(packages, 'trust.json'), join(stage, 'trust.json'))
  await writeFile(join(stage, 'build.json'), JSON.stringify({ profile, appDirectory }))
  const project = join(stage, 'Apple Project')
  await mkdir(join(project, 'Sources/Demo'), { recursive: true })
  await writeFile(join(project, 'Package.swift'), '// swift-tools-version: 5.9\nimport PackageDescription\nlet package = Package(name: "Demo", platforms: [.iOS(.v17)], products: [.library(name: "Demo", targets: ["Demo"])], targets: [.target(name: "Demo")])\n')
  await writeFile(join(project, 'Sources/Demo/Demo.swift'), 'public struct Demo {}\n')
  const git = (...args) => execFileSync('git', args, { cwd: project, env, stdio: 'pipe' })
  git('init', '-q'); git('add', '.'); git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '--no-gpg-sign', '-qm', 'Add Swift project')
  execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config',
    'scripts/plugins/blueprint-dev.config.ts', '--outDir', appDirectory], { env, stdio: 'pipe' })
  app = await _electron.launch({ args: [resolve('scripts/plugins/blueprint-dev-entry.mjs'), '--user-data-dir=' + profile], env, timeout: 60_000 })
  const page = await app.firstWindow()
  await page.locator('#root > *').first().waitFor()
  await page.evaluate(async path => {
    localStorage.setItem('janusx:learning:v1', JSON.stringify({ version: 1, introduced: true }))
    await window.electron.system.setLanguage('en')
    await window.electron.workspace.create({ name: 'Apple fixture', path })
  }, project)
  await page.reload()
  await page.getByText('Apple fixture', { exact: true }).filter({ visible: true }).first().click()
  async function management(request) {
    const result = await page.evaluate(req => window.electron.plugins.request(req), request)
    expect(result.ok, JSON.stringify(result)).toBe(true)
  }
  await management({ type: 'development', enabled: true })
  const archives = await readdir(packages)
  for (const id of ['official.feishu-docs', 'official.build-apple-apps']) {
    const filename = archives.find(name => name.startsWith(id + '-') && name.endsWith('.jxp'))
    if (!filename) throw new Error('Missing signed archive for ' + id)
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, join(packages, filename))
    await management({ type: 'importPackage' })
    await management({ type: 'enable', id })
  }
  async function open(name, entry) {
    await page.locator('button[data-id="tool-menu"]').click()
    await page.getByRole('menuitem', { name }).click()
    const guest = () => app.context().pages().find(view => view.url().startsWith('janusx-plugin:') && view.url().endsWith('/dist/' + entry + '.html'))
    await expect.poll(() => !!guest(), { timeout: 15000 }).toBe(true)
    return guest()
  }
  const docs = await open(/Feishu Docs/, 'summary')
  await expect(docs.getByRole('textbox', { name: 'Summary', exact: true })).toHaveValue(/Add Swift project/)
  await docs.getByRole('textbox', { name: 'Destination folder link' }).fill('https://team.feishu.cn/drive/folder/fldTest')
  await docs.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(docs.locator('article')).toContainText('Add Swift project')
  await docs.getByRole('button', { name: 'Confirm and publish to Feishu' }).click()
  await expect(docs.getByRole('alert')).toContainText('Connect an authorized app')
  const apple = await open('Build Apple Apps', 'simulator')
  await expect(apple.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue('Package.swift')
  await expect(apple.getByRole('combobox', { name: 'Scheme', exact: true })).toHaveValue('Demo', { timeout: 30000 })
  await apple.getByRole('button', { name: 'Build only' }).click()
  await expect(apple.locator('output')).toHaveText('Build succeeded', { timeout: 100_000 })
  for (const id of ['official.build-apple-apps', 'official.feishu-docs']) {
    await management({ type: 'disable', id })
    await management({ type: 'uninstall', id })
  }
  console.log('Signed Electron install, toolbox, local summary preview, unconnected publish, SwiftPM build and uninstall passed.')
} finally {
  await app?.close()
  await rm(stage, { recursive: true, force: true })
}
