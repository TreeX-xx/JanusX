import { developerPackageButton } from './desktop-development.mjs'
// Exercise the signed marketplace and the real Electron utility process in an isolated profile.
import { generateKeyPairSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { _electron, expect } from '@playwright/test'
import { packagePlugin } from './package-plugin.mjs'
import { buildCatalog } from './build-catalog.mjs'

const root = process.cwd(), id = 'official.personal-profile'
const evidence = resolve('artifacts/plugins/personal-profile')
await mkdir(evidence, { recursive: true })
const stage = await mkdtemp(join(evidence, 'desktop-'))
const appDirectory = join(stage, 'app'), profile = join(stage, 'profile')
const home = join(stage, 'home'), cert = join(stage, 'https.crt')
await mkdir(home)
const env = { ...process.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: stage, HOME: home, USERPROFILE: home,
  XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local/share'), CODEX_HOME: join(home, '.codex'),
  NODE_EXTRA_CA_CERTS: cert, ELECTRON_RENDERER_URL: '', NODE_ENV: 'production' }
delete env.ELECTRON_RUN_AS_NODE
delete env.NODE_OPTIONS
const run = (file, args, extra = {}) => execFileSync(process.execPath, [file, ...args], { cwd: root, env: { ...env, ...extra }, stdio: 'inherit' })
let app
let catalog, archive
await writeFile(join(stage, 'openssl.conf'), '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=server\n[dn]\nCN=localhost\n[server]\nsubjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign,digitalSignature,keyEncipherment\n')
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-config', join(stage, 'openssl.conf'),
  '-keyout', join(stage, 'https.key'), '-out', cert], { stdio: 'ignore' })
const server = createServer({ cert: await readFile(cert), key: await readFile(join(stage, 'https.key')) }, (request, response) => {
  const bytes = request.url === '/catalog.json' ? catalog : request.url === '/profile.jxp' ? archive : undefined
  response.writeHead(bytes ? 200 : 404); response.end(bytes)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'https://127.0.0.1:' + server.address().port
try {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519'), keyId = 'profile-test'
  const keys = { [keyId]: publicKey.export({ type: 'spki', format: 'pem' }) }
  const signing = { keys, keyId, privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) }
  const source = join(stage, 'package')
  run('plugins/personal-profile/build.mjs', [], { JANUSX_PLUGIN_BUILD_ROOT: source })
  await cp('plugins/personal-profile/manifest.json', join(source, 'manifest.json'))
  const pack = () => packagePlugin({ directory: source, output: stage, url: origin + '/profile.jxp',
    publisher: 'JanusX · 本地测试', host: '>=0.9.10 <1', platforms: [process.platform + '-' + process.arch], ...signing })
  const { basename, signed } = await pack()
  archive = await readFile(join(stage, basename + '.jxp'))
  let sequence = 0
  const publish = async releases => { catalog = Buffer.from(JSON.stringify(await buildCatalog({ releases, sequence: ++sequence, ...signing }))) }
  await publish([signed])
  await writeFile(join(stage, 'trust.json'), JSON.stringify({ catalogUrl: origin + '/catalog.json', keys, nativePlugins: { [id]: [keyId] } }))
  await writeFile(join(stage, 'build.json'), JSON.stringify({ profile, appDirectory }))
  run('node_modules/electron-vite/bin/electron-vite.js', ['build', '--config', 'scripts/plugins/blueprint-dev.config.ts', '--outDir', appDirectory])
  await mkdir(join(profile, 'knowledge/profile'), { recursive: true })
  await writeFile(join(profile, 'knowledge/profile/overrides.json'), JSON.stringify({ identity: 'Desktop migration fixture' }))
  const launch = async () => {
    app = await _electron.launch({ args: [resolve('scripts/plugins/blueprint-dev-entry.mjs'), '--user-data-dir=' + profile], env, timeout: 60000 })
    const page = await app.firstWindow()
    page.on('pageerror', cause => console.error('Desktop renderer:', cause.message))
    await page.locator('#root > *').first().waitFor()
    return page
  }
  let page = await launch()
  const manage = async request => {
    const result = await page.evaluate(value => window.electron.plugins.request(value), request)
    if (!result.ok) throw new Error(request.type + ': ' + result.code + ' ' + result.message)
    return result.data
  }
  const processes = () => app.evaluate(({ app }, id) => app.getAppMetrics().filter(item => item.name === 'JanusX plugin: ' + id).length, id)
  expect((await manage({ type: 'list' })).plugins).toEqual([])
  expect(await processes()).toBe(0)
  await page.evaluate(async () => {
    localStorage.setItem('janusx:learning:v1', JSON.stringify({ version: 1, introduced: true }))
    await window.electron.system.setLanguage('zh-CN')
  })
  await page.reload()
  await manage({ type: 'catalogRefresh' })
  async function openDiscovery() {
    await expect.poll(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('janusx:open-plugin-manager')))
      return page.locator('[data-plugin-settings]').count()
    }).toBe(1)
    await page.getByRole('tab', { name: /Discover plugins|发现插件/i }).click()
  }
  await openDiscovery()
  const feature = page.locator('[data-catalog-feature="official.personal-profile"]')
  await page.getByText(/^(Plugin guide|插件使用指南)$/).click()
  await expect(feature).toBeVisible()
  await feature.screenshot({ path: join(evidence, 'featured.jpg') })
  await feature.locator('#plugin-feature-details').click()
  const detail = page.locator('[data-catalog-detail="official.personal-profile"]')
  await expect(detail).toBeVisible()
  await detail.screenshot({ path: join(evidence, 'details.jpg') })
  await detail.getByRole('button', { name: /Download and install|下载安装|^Install$|^安装$/i }).click()
  const review = detail.getByRole('region', { name: /Review permissions|审阅权限/i })
  await expect(review).toBeVisible({ timeout: 15000 })
  expect(await processes()).toBe(0)
  await review.getByRole('button', { name: /grant and enable|confirm and enable|授权并启用|确认.*启用/i }).click()
  await expect.poll(processes).toBe(1)
  const overview = () => page.evaluate(() => window.electron.knowledge.userMemoryOverview())
  expect((await overview()).profile.identity).toBe('Desktop migration fixture')
  await detail.getByRole('button', { name: /open plugin|open workbench|打开插件|打开工作台/i }).click()
  // Read the actual isolated plugin page, whose renderer is separate from the JanusX main window.
  const profileView = () => app.evaluate(async ({ webContents }) => {
    const view = webContents.getAllWebContents().find(view => view.getURL().includes('/dist/ui/profile.html'))
    return view ? view.executeJavaScript('document.body.innerText') : ''
  })
  await expect.poll(profileView, { timeout: 15000 }).toContain('Desktop migration fixture')
  const image = await app.evaluate(async ({ webContents }) => {
    const view = webContents.getAllWebContents().find(view => view.getURL().includes('/dist/ui/profile.html'))
    await view.executeJavaScript(`(async () => {
      await document.fonts.ready
      const panel = document.querySelector('[data-persona]')
      await Promise.all(panel.getAnimations().map(animation => animation.finished))
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })()`)
    const image = await view.capturePage()
    return image.toJPEG(86).toString('base64')
  })
  await writeFile(join(evidence, 'workbench.jpg'), Buffer.from(image, 'base64'))
  await manage({ type: 'disable', id })
  await expect.poll(processes).toBe(0)
  await expect(overview()).rejects.toThrow(/unavailable/)
  await manage({ type: 'enable', id })
  expect((await overview()).profile.identity).toBe('Desktop migration fixture')
  await app.close(); app = undefined
  page = await launch()
  await expect.poll(processes).toBe(1)
  expect((await overview()).profile.identity).toBe('Desktop migration fixture')
  await app.evaluate(({ app }, id) => {
    const child = app.getAppMetrics().find(row => row.name === 'JanusX plugin: ' + id)
    process.kill(child.pid)
  }, id)
  await expect.poll(processes).toBe(0)
  await expect.poll(async () => (await manage({ type: 'list' })).plugins[0].enabled).toBe(false)
  const original = archive
  const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'))
  const newer = manifest.version.replace(/\d+$/, revision => String(Number(revision) + 1))
  await writeFile(join(source, 'manifest.json'), JSON.stringify({ ...manifest, version: newer }))
  const upgrade = await pack()
  archive = await readFile(join(stage, upgrade.basename + '.jxp'))
  await publish([upgrade.signed])
  await manage({ type: 'installOfficial', id })
  expect((await manage({ type: 'list' })).plugins[0].previousVersion).toBe(manifest.version)
  await manage({ type: 'enable', id })
  expect((await overview()).profile.identity).toBe('Desktop migration fixture')
  await manage({ type: 'disable', id })
  await manage({ type: 'rollback', id })
  await manage({ type: 'enable', id })
  expect((await overview()).profile.identity).toBe('Desktop migration fixture')
  await manage({ type: 'uninstall', id })
  await publish([signed])
  archive = original
  await manage({ type: 'installOfficial', id })
  await manage({ type: 'enable', id })
  expect((await overview()).profile.identity).toBe('Desktop migration fixture')
  await manage({ type: 'deleteData', id })
  await manage({ type: 'uninstall', id })
  archive = Buffer.from(original)
  archive[archive.length - 1] ^= 1
  await expect(manage({ type: 'installOfficial', id })).rejects.toThrow()
  expect((await manage({ type: 'list' })).plugins).toEqual([])
  archive = original
  await manage({ type: 'installOfficial', id })
  await manage({ type: 'enable', id })
  expect((await overview()).profile.identity).toBeUndefined()
  expect(JSON.parse(await readFile(join(profile, 'knowledge/profile/overrides.json'), 'utf8')).identity).toBe('Desktop migration fixture')
  await manage({ type: 'uninstall', id })
  await publish([])
  await manage({ type: 'catalogRefresh' })
  expect((await manage({ type: 'list' })).distribution.entries).toEqual([])
  await openDiscovery()
  await expect(page.locator('[data-catalog-id="official.personal-profile"]')).toHaveCount(0)
  await expect(page.locator('[data-catalog-feature="official.personal-profile"]')).toHaveCount(0)
  const packagePath = join(evidence, 'personal-profile-test.jxp')
  await writeFile(packagePath, original)
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, packagePath)
  await (await developerPackageButton(page)).click()
  const importedReview = page.locator('[data-plugin-id="official.personal-profile"]').getByRole('region', { name: /Review permissions|审阅权限/i })
  await expect(importedReview).toBeVisible()
  expect(await processes()).toBe(0)
  await importedReview.getByRole('button', { name: /^(Cancel|取消)$/ }).click()
  expect((await manage({ type: 'list' })).plugins[0].enabled).toBe(false)
  console.log('Verified signed package import and review cancellation.')
  console.log('Verified marketplace download, grant, independent workbench, read-only legacy import, disable, restart, crash, update, rollback, reinstall, data reset, corrupt package and catalog withdrawal.')
  console.log('Evidence: ' + evidence)
} finally {
  await app?.close().catch(() => {})
  server.closeAllConnections()
  server.close()
  await rm(stage, { recursive: true, force: true })
}
