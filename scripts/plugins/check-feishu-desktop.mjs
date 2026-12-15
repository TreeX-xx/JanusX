// Verify the signed optional plugin in a separate Electron profile with a loopback receiver.
import { generateKeyPairSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron, expect } from '@playwright/test'
import { packagePlugin } from './package-plugin.mjs'

const id = 'official.feishu'
const evidence = resolve('artifacts/plugins/feishu')
await mkdir(evidence, { recursive: true })
const stage = await mkdtemp(join(evidence, 'desktop-'))
const profile = join(stage, 'profile'), appDirectory = join(stage, 'app'), source = join(stage, 'package')
const env = { ...process.env, HOME: stage, USERPROFILE: stage, XDG_CONFIG_HOME: join(stage, '.config'),
  CODEX_HOME: join(stage, '.codex'), JANUSX_LOCAL_PLUGIN_DIRECTORY: stage, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '' }
delete env.ELECTRON_RUN_AS_NODE
delete env.NODE_OPTIONS
let app
const received = []
const server = createServer(async (request, response) => {
  let payload = ''
  for await (const bytes of request) payload += bytes
  received.push(JSON.parse(payload))
  response.writeHead(200, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify({ code: 0 }))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const keyId = 'feishu-fixture', { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const keys = { [keyId]: publicKey.export({ type: 'spki', format: 'pem' }) }
  execFileSync(process.execPath, ['plugins/feishu/build.mjs'], { env: { ...env, JANUSX_PLUGIN_BUILD_ROOT: source } })
  await cp('plugins/feishu/manifest.json', join(source, 'manifest.json'))
  const metadata = JSON.parse(await readFile('plugins/feishu/release.json', 'utf8'))
  const packed = await packagePlugin({ ...metadata, directory: source, output: stage, keys, keyId,
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }), platforms: [process.platform + '-' + process.arch] })
  await writeFile(join(stage, 'trust.json'), JSON.stringify({ keys, catalogUrl: '', nativePlugins: { [id]: [keyId] } }))
  await writeFile(join(stage, 'build.json'), JSON.stringify({ profile, appDirectory }))
  await mkdir(join(profile, 'janusx'), { recursive: true })
  const config = join(profile, 'janusx', 'config.json')
  await writeFile(config, JSON.stringify({ notificationSettings: { remote: { enabled: true,
    providers: { feishu: { enabled: true, mode: 'webhook', webhookUrl: 'http://127.0.0.1:' + server.address().port,
      appSecret: 'old-fixture-secret' } } } } }))
  execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config',
    'scripts/plugins/blueprint-dev.config.ts', '--outDir', appDirectory], { env, stdio: 'ignore' })
  async function launch() {
    app = await _electron.launch({ args: [resolve('scripts/plugins/blueprint-dev-entry.mjs'), '--user-data-dir=' + profile], env, timeout: 60000 })
    const page = await app.firstWindow()
    await page.locator('#root > *').first().waitFor()
    return page
  }
  let page = await launch()
  async function manage(request) {
    const result = await page.evaluate(request => window.electron.plugins.request(request), request)
    expect(result.ok, JSON.stringify(result)).toBe(true)
    return result.data
  }
  const processes = () => app.evaluate(({ app }, name) => app.getAppMetrics().filter(row => row.name === 'JanusX plugin: ' + name).length, id)
  expect(await processes()).toBe(0)
  const desktop = await page.evaluate(() => window.electron.notificationSettings.get())
  expect(desktop.hasRemoteConnection).toBe(true)
  expect(desktop).not.toHaveProperty('remote')
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, join(stage, packed.basename + '.jxp'))
  await manage({ type: 'development', enabled: true })
  await manage({ type: 'importPackage' })
  expect(await processes()).toBe(0)
  await manage({ type: 'enable', id })
  await expect.poll(processes).toBe(1)
  await page.evaluate(() => window.dispatchEvent(new Event('janusx:open-plugin-manager')))
  await page.locator('[data-tab="extension:official.feishu/settings"]').click()
  function evaluateView(expression) {
    return app.evaluate(async ({ webContents }, expression) => {
      const view = webContents.getAllWebContents().find(item => item.getURL().includes('/dist/settings.html'))
      return view ? view.executeJavaScript(expression) : null
    }, expression)
  }
  await expect.poll(() => evaluateView('document.body.innerText'), { timeout: 15000 }).toMatch(/已配置飞书通知|notifications are configured/)
  await evaluateView("document.querySelector('details').open = true; [...document.querySelectorAll('button')].find(b => /测试发送|Send test/.test(b.textContent)).click()")
  await expect.poll(() => received.length).toBe(1)
  expect(received[0].msg_type).toBe('interactive')
  await manage({ type: 'disable', id })
  await expect.poll(processes).toBe(0)
  await manage({ type: 'enable', id })
  await app.close(); app = undefined
  page = await launch()
  await expect.poll(processes).toBe(1)
  await manage({ type: 'deleteData', id })
  await expect.poll(processes).toBe(0)
  expect(JSON.parse(await readFile(config, 'utf8')).notificationSettings.remote.providers.feishu.appSecret).toBe('')
  await manage({ type: 'uninstall', id })
  expect((await manage({ type: 'list' })).plugins).toHaveLength(0)
  console.log('Signed Feishu import, isolated settings, legacy webhook delivery, disable, restart, reset and uninstall passed.')
} finally {
  await app?.close().catch(() => {})
  await new Promise(resolve => server.close(resolve))
  await rm(stage, { recursive: true, force: true })
}
