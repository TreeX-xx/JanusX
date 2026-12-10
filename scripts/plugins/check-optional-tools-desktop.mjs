// Run against an isolated HTTPS catalog, ephemeral signer and disposable Electron profiles.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, writeFile, cp, rm } from 'node:fs/promises'
import { createServer } from 'node:https'
import { join, resolve } from 'node:path'
import { _electron, expect } from '@playwright/test'
import { createDesktopTestEnv, seedIntroducedLearning } from '../../tests/e2e/desktop-test-env.ts'
import { packagePlugin } from './package-plugin.mjs'
import { buildCatalog } from './build-catalog.mjs'

const evidence = resolve('artifacts/optional-tools')
await mkdir(evidence, { recursive: true })
const stage = await mkdtemp(join(evidence, 'desktop-')), appDirectory = join(stage, 'app')
console.log('Desktop evidence', stage)
const cert = join(stage, 'cert.pem'), tlsKey = join(stage, 'tls.key')
const config = join(stage, 'openssl.cnf')
await writeFile(config, '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=server\n[dn]\nCN=localhost\n[server]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign,digitalSignature,keyEncipherment\n')
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-config', config, '-keyout', tlsKey, '-out', cert], { stdio: 'ignore' })
const files = new Map()
let catalogOffline = false
const server = createServer({ cert: await readFile(cert), key: await readFile(tlsKey) }, (req, res) => {
  if (catalogOffline && req.url === '/index.json') { res.writeHead(503); res.end(); return }
  const bytes = files.get(req.url)
  res.writeHead(bytes ? 200 : 404); res.end(bytes)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'https://127.0.0.1:' + server.address().port
const key = generateKeyPairSync('ed25519'), keyId = 'optional-tools-test'
const keys = { [keyId]: key.publicKey.export({ type: 'spki', format: 'pem' }) }
const signing = { keys, keyId, privateKey: key.privateKey.export({ type: 'pkcs8', format: 'pem' }) }
const buildEnv = { ...process.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: stage }
let app, page
try {
  const releases = []
  for (const slug of ['automations', 'repository']) {
    const payload = join(stage, slug)
    execFileSync(process.execPath, [resolve('plugins/shared/workbench-panel/build.mjs')], { cwd: resolve('plugins', slug), env: { ...buildEnv, JANUSX_PLUGIN_BUILD_ROOT: payload } })
    await cp('plugins/' + slug + '/manifest.json', join(payload, 'manifest.json'))
    const meta = JSON.parse(await readFile('plugins/' + slug + '/release.json', 'utf8'))
    const asset = '/official.' + slug + '-0.1.0.jxp'
    const result = await packagePlugin({ ...meta, url: origin + asset, publisher: 'Local integration test', directory: payload, output: stage, ...signing })
    releases.push(result.signed)
    files.set(asset, await readFile(join(stage, result.basename + '.jxp')))
    console.log('Verified test package', result.basename, result.bytes)
  }
  files.set('/index.json', Buffer.from(JSON.stringify(await buildCatalog({ releases, sequence: 1, ...signing }))))
  const trust = { catalogUrl: origin + '/index.json', keys, nativePlugins: {} }
  await writeFile(join(stage, 'trust.json'), JSON.stringify(trust))
  await writeFile(join(stage, 'build.json'), JSON.stringify({ appDirectory, profile: join(stage, 'fresh') }))
  execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config', 'scripts/plugins/blueprint-dev.config.ts', '--outDir', appDirectory], { env: buildEnv, stdio: 'ignore' })

  async function launch(profile) {
    await writeFile(join(stage, 'build.json'), JSON.stringify({ appDirectory, profile }))
    app = await _electron.launch({ args: ['-r', resolve('tests/e2e/fixtures/desktop-background.cjs'), resolve('scripts/plugins/blueprint-dev-entry.mjs'), '--user-data-dir=' + profile],
      env: { ...createDesktopTestEnv(stage), JANUSX_LOCAL_PLUGIN_DIRECTORY: stage, NODE_EXTRA_CA_CERTS: cert }, timeout: 40000 })
    await seedIntroducedLearning(app.context())
    page = await app.firstWindow({ timeout: 30000 })
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => console.error('Renderer', error.message))
    await page.waitForFunction(() => Boolean(window.electron?.plugins))
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    await page.reload()
  }
  async function manage(request) {
    const answer = await page.evaluate(request => window.electron.plugins.request(request), request)
    assert.equal(answer.ok, true, request.type + ': ' + answer.code)
    return answer.data
  }
  async function close() {
    if (app) { const current = app; app = undefined; await current.close() }
  }
  const automation = 'official.automations', repository = 'official.repository'
  const profile = join(stage, 'fresh')
  await launch(profile)
  assert.deepEqual((await manage({ type: 'list' })).plugins, [])
  await expect(page.evaluate(() => window.electron.automations.list())).rejects.toThrow(/Enable the Automations plugin/)
  await close()
  await launch(profile)
  assert.deepEqual((await manage({ type: 'list' })).pendingToolMigration, [])
  await manage({ type: 'catalogRefresh' })
  for (const id of [automation, repository]) {
    await manage({ type: 'installOfficial', id })
    assert.equal(await manage({ type: 'toolAvailable', id }), false)
    await manage({ type: 'enable', id })
    assert.equal(await manage({ type: 'toolAvailable', id }), true)
  }
  const toolbox = page.locator('[data-id="tool-menu"]:visible').first()
  if (!await toolbox.count() && await page.locator('.workbench-sidebar-trigger[aria-expanded="false"]').count()) await page.locator('.workbench-sidebar-trigger').click()
  await toolbox.click()
  await expect(page.getByRole('menuitem', { name: /repository|仓库/i })).toHaveCount(0)
  await page.getByRole('menuitem', { name: /automations|自动化/i }).click()
  const frame = page.frameLocator('iframe[src="janusx-plugin://official.automations/panel.html"]')
  await expect(frame.locator('.automation-panel')).toBeVisible()
  await expect(frame.locator('.automation-add-card, .automation-heading button, .automation-new-card, .automation-panel button').first()).toBeVisible()
  assert.equal(await frame.locator('body').evaluate(() => typeof window.electron), 'undefined')
  const card = await page.evaluate(() => window.electron.automations.saveCard('Scheduled test'))
  await expect(frame.getByText('Scheduled test', { exact: true }).first()).toBeVisible()
  const task = await page.evaluate(async cardId => window.electron.automations.save({
    cardId, name: 'Keep me', workspaceId: '', branch: 'main', enabled: true, timezone: 'UTC', schedule: 'interval',
    intervalMinutes: 60, time: '09:00', weekday: 1, providerId: '', modelId: '', tasks: [{ id: 'notify', kind: 'notification', message: 'Hello' }],
  }), card.id)
  await mkdir(join(stage, 'example'))
  execFileSync('git', ['init', '-q', join(stage, 'example')])
  execFileSync('git', ['-C', join(stage, 'example'), 'remote', 'add', 'origin', 'https://github.com/janusx-fixtures/Example.git'])
  await page.evaluate(async path => { await window.electron.workspace.create({ name: 'Example', path, clis: [] }) }, join(stage, 'example'))
  await page.reload()
  const project = page.getByText('Example', { exact: true }).filter({ visible: true }).first()
  if (!await project.isVisible() && await page.locator('.workbench-sidebar-trigger[aria-expanded="false"]').count()) await page.locator('.workbench-sidebar-trigger').click()
  await project.click()
  const dock = page.locator('.workbench-dock-trigger')
  if (await dock.getAttribute('aria-expanded') !== 'true') await dock.click()
  const repoButton = page.locator('[id="right-tool-rail-extension:official.repository/panel"]')
  await repoButton.click()
  const repo = page.frameLocator('iframe[src="janusx-plugin://official.repository/panel.html"]')
  await expect(repo.locator('body')).toContainText(/Example|repository|仓库/i)
  assert.equal(await repo.locator('body').evaluate(() => typeof window.electron), 'undefined')
  await manage({ type: 'disable', id: automation })
  await expect(page.evaluate(() => window.electron.automations.list())).rejects.toThrow()
  await manage({ type: 'uninstall', id: repository })
  assert.equal(await manage({ type: 'toolAvailable', id: repository }), false)
  await close()

  const legacy = join(stage, 'upgrade')
  await cp(join(profile, 'janusx/automations'), join(legacy, 'janusx/automations'), { recursive: true })
  catalogOffline = true
  await launch(legacy)
  assert.deepEqual([...(await manage({ type: 'list' })).pendingToolMigration].sort(), [automation, repository])
  await expect.poll(async () => (await page.evaluate(() => window.electron.automations.list())).some(item => item.id === task.id && item.enabled)).toBe(true)
  await expect.poll(async () => (await manage({ type: 'list' })).plugins.length).toBe(0)
  catalogOffline = false
  await manage({ type: 'catalogRefresh' })
  await expect.poll(async () => (await manage({ type: 'list' })).plugins.filter(item => item.enabled).length, { timeout: 25000 }).toBe(2)
  const definitions = await page.evaluate(() => window.electron.automations.list())
  assert.equal(definitions.find(item => item.id === task.id)?.enabled, true)
  await manage({ type: 'uninstall', id: automation })
  await close()
  await launch(legacy)
  assert.equal(await manage({ type: 'toolAvailable', id: automation }), false)
  await expect(page.evaluate(() => window.electron.automations.list())).rejects.toThrow()
  console.log('Fresh install, UI isolation, navigation, package lifecycle and legacy schedule verified')
} finally {
  if (app) await app.close()
  server.closeAllConnections(); server.close()
  await rm(tlsKey, { force: true })
}
