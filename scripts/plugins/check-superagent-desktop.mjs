// weave:agent-superagent-entry — isolated test trust and real Electron activation.
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, expect } from '@playwright/test'
import { SuperAgentStore } from '@janus-agent/janus-agent/superagent/store'
import { SuperAgentPersistence } from '@janus-agent/janus-agent/superagent/persistence'
import { packagePlugin } from './package-plugin.mjs'
import { buildStandaloneSuperAgent } from './verify-superagent-build.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const cache = join(root, '.cache')
await mkdir(cache, { recursive: true })
const stage = await mkdtemp(join(cache, 'superagent desktop '))
const env = { ...process.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: stage }
delete env.ELECTRON_RUN_AS_NODE
delete env.NODE_OPTIONS
const run = (file, args, extra = {}) => execFileSync(process.execPath, [file, ...args], { cwd: root, env: { ...env, ...extra }, stdio: 'inherit' })
let app
try {
  const manifest = JSON.parse(await readFile(join(root, 'plugins/superagent/manifest.json'), 'utf8'))
  const { id, version } = manifest
  const source = join(stage, 'source')
  const baseline = await buildStandaloneSuperAgent(source)
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const keys = { fixture: publicKey.export({ type: 'spki', format: 'pem' }) }
  const sign = () => packagePlugin({ directory: source, output: stage, url: 'https://local.invalid/superagent.jxp', publisher: 'Desktop test',
    host: '>=0.9.9 <1', platforms: [process.platform + '-' + process.arch], keyId: 'fixture', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }), keys })
  const result = await sign()
  const upgradeVersion = manifest.version.split('.').map((n, i) => i === 2 ? Number(n) + 1 : n).join('.')
  const build = { profile: join(stage, 'profile'), appDirectory: join(stage, 'app'), id, version,
    archive: join(stage, result.basename + '.jxp'), release: join(stage, result.basename + '.release.json') }
  await writeFile(join(stage, 'build.json'), JSON.stringify(build))
  await writeFile(join(stage, 'trust.json'), JSON.stringify({ catalogUrl: '', keys, nativePlugins: { [id]: ['fixture'] } }))
  run('node_modules/electron-vite/bin/electron-vite.js', ['build', '--config', 'scripts/plugins/blueprint-dev.config.ts', '--outDir', build.appDirectory])
  // weave:agent-superagent-independence. Change package behavior only after building the host.
  const candidate = await buildStandaloneSuperAgent(source, { prepare: async project => {
    for (const filename of ['manifest.json', 'package.json']) {
      const path = join(project, filename)
      const data = JSON.parse(await readFile(path, 'utf8'))
      await writeFile(path, JSON.stringify({ ...data, version: upgradeVersion }))
    }
    await appendFile(join(project, 'src/history.ts'), "\nequivalents.push(['登录', '登入'])\n")
    await appendFile(join(project, 'src/recipes.ts'), "\nrecipes[0].label.en = 'Fixture review'\nrecipes[0].followups[0].goal.en = 'Recheck fixture evidence.'\n")
  } })
  expect(candidate.service).not.toBe(baseline.service)
  const upgrade = await sign()
  const entry = resolve(root, 'scripts/plugins/blueprint-dev-entry.mjs')
  const launch = async () => {
    app = await _electron.launch({ args: [entry, '--user-data-dir=' + build.profile], env, timeout: 60000 })
    const page = await app.firstWindow({ timeout: 60000 })
    await page.waitForFunction(() => Boolean(window.electron?.superAgent))
    return page
  }
  let page = await launch()
  const request = async input => {
    const result = await page.evaluate(input => window.electron.plugins.request(input), input)
    if (!result.ok) throw new Error(input.type + ': ' + result.code + ' ' + result.message)
    return result
  }
  expect((await request({ type: 'list' })).data.plugins).toMatchObject([{ enabled: false, manifest: { id } }])
  const workspace = join(stage, 'project 中文')
  await mkdir(workspace)
  execFileSync('git', ['init', '-b', 'main'], { cwd: workspace })
  execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Initial fixture'], { cwd: workspace })
  const workspaceId = await page.evaluate(async path => (await window.electron.workspace.create({ name: 'Signed SuperAgent test', path })).id, workspace)
  const available = () => page.evaluate(id => window.electron.superAgent.available(id), workspaceId)
  expect(await available()).toBe(false)
  expect(await request({ type: 'enable', id, projects: [] })).toMatchObject({ ok: true })
  expect(await available()).toBe(true)
  await page.evaluate(async () => {
    localStorage.setItem('janusx:learning:v1', JSON.stringify({ version: 1, introduced: true }))
    await window.electron.system.setLanguage('en')
  })
  await page.reload()
  await page.waitForFunction(() => document.getElementById('root')?.childElementCount > 0)
  await page.evaluate(() => window.dispatchEvent(new Event('janusx:open-worker-settings')))
  await page.locator('[data-tab="agent"]').click()
  await expect(page.getByRole('region', { name: /Permission defaults|权限默认设置/i })).toBeVisible()
  await expect(page.locator('#worker-model-codex')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('janusx:open-worker-settings')))
  await expect(page.locator('[data-tab="extension:official.superagent/settings"]')).toHaveAttribute('aria-current', 'page')
  await expect.poll(() => app.context().pages().some(p => p.url().includes('settings.html'))).toBe(true)
  const settings = app.context().pages().find(p => p.url().includes('settings.html'))
  const scrollBody = settings.locator('[data-jx-settings-scroll]')
  await expect(scrollBody).toHaveCSS('overflow-y', 'auto')
  expect(await scrollBody.evaluate(el => getComputedStyle(el, '::-webkit-scrollbar').width)).toBe('12px')
  const claude = settings.getByRole('region', { name: 'Claude Code', exact: true })
  const codex = settings.getByRole('region', { name: 'Codex', exact: true })
  const save = settings.getByRole('button', { name: /^(Save|保存)$/ })
  await expect(save).toHaveCount(0)
  await expect(settings.locator('#worker-weave')).toBeDisabled()
  await claude.getByRole('button', { name: /^(Set as default|设为默认)$/ }).click()
  await settings.locator('#worker-idle').fill('45')
  await settings.locator('#worker-capacity').fill('4')
  await codex.getByRole('combobox', { name: /Default model|默认模型/ }).click()
  await settings.getByRole('option', { name: /Custom|自定义/ }).click()
  await codex.getByRole('textbox').fill('fixture-model')
  await codex.getByRole('combobox', { name: /Reasoning effort|推理强度/ }).click()
  await settings.getByRole('option', { name: /^(High|高)$/ }).click()
  await expect.poll(() => page.evaluate(() => window.electron.superAgent.workerPolicy())).toMatchObject({ defaultBackend: 'claude' })
  await expect.poll(() => page.evaluate(() => window.electron.superAgent.workerDefaults('codex'))).toMatchObject({ model: 'fixture-model', effort: 'high' })
  await expect.poll(() => page.evaluate(() => window.electron.superAgent.workerIdleTimeoutMinutes())).toBe(45)
  await expect.poll(() => page.evaluate(id => window.electron.superAgent.schedule(id), workspaceId)).toMatchObject({ maxConcurrentWorkers: 4 })
  await page.locator('[data-tab="agent"]').click()
  // SuperAgent opts into views.settings.retain. Switching tabs detaches the
  // native view, but disabling the plugin must still destroy its page.
  const settingsAttached = () => app.evaluate(({ BrowserWindow }, url) =>
    BrowserWindow.getAllWindows().some(window => window.contentView.children.some(child =>
      child.webContents?.getURL() === url)), settings.url())
  await expect.poll(settingsAttached).toBe(false)
  expect(settings.isClosed()).toBe(false)
  await page.evaluate(() => window.dispatchEvent(new Event('janusx:open-worker-settings')))
  await expect.poll(settingsAttached).toBe(true)
  expect(app.context().pages().find(p => p.url().includes('settings.html'))).toBe(settings)
  await expect(codex.getByRole('textbox')).toHaveValue('fixture-model')
  await expect(settings.getByRole('region', { name: 'Claude Code' }).getByRole('button', { pressed: true })).toBeVisible()
  await settings.getByRole('button', { name: /Restore native defaults|恢复原生默认/ }).click()
  await settings.getByRole('region', { name: 'Codex' }).getByRole('button', { name: /^(Set as default|设为默认)$/ }).click()
  await expect.poll(() => page.evaluate(() => window.electron.superAgent.workerDefaults('codex'))).toMatchObject({ model: null, effort: null })
  await expect.poll(() => page.evaluate(() => window.electron.superAgent.workerIdleTimeoutMinutes())).toBe(30)
  const input = { eventId: randomUUID(), workspaceId, conversationId: 'test-conversation', text: 'Saved by the signed-plugin fixture.' }
  const submit = () => page.evaluate(row => window.electron.superAgent.submitInput(row), input)
  const first = await submit()
  expect((await submit()).duplicate).toBe(true)
  expect(await request({ type: 'disable', id })).toMatchObject({ ok: true })
  await expect.poll(() => settings.isClosed()).toBe(true)
  expect(await available()).toBe(false)
  await expect(submit()).rejects.toThrow()
  const read = () => page.evaluate(([workspace, resource]) => window.electron.superAgent.readResource(workspace, resource), [workspaceId, first.input.resourceId])
  expect((await read()).text).toBe(input.text)
  await app.close(); app = undefined
  // Only seed durable evidence while the host owning this profile is closed.
  const store = new SuperAgentStore(new SuperAgentPersistence(join(build.profile, 'janusx/superagent')))
  const work = await store.createWork(workspaceId, { sourceInputId: first.input.id, creationId: first.input.id,
    title: '登录页面', goal: 'Add a login form' }).finally(() => store.close())
  page = await launch()
  expect(await available()).toBe(false)
  expect((await read()).text).toBe(input.text)
  expect(await request({ type: 'enable', id, projects: [] })).toMatchObject({ ok: true })
  expect((await submit()).duplicate).toBe(true)
  const ref = { workspaceId, workId: work.id }
  const inspect = () => page.evaluate(async ref => (await window.electron.superAgent.inspectHistory(ref)).recipes[0], ref)
  const search = query => page.evaluate(async query => (await window.electron.superAgent.searchHistory(query)).works.map(row => row.workId), { workspaceId, query })
  const preview = recipe => page.evaluate(action => window.electron.superAgent.planHistory(action), {
    ...ref, revision: work.revision, eventId: randomUUID(), conversationId: 'upgrade', action: 'fix', target: 'current',
    instruction: 'Repair the login form', recipe: { id: recipe.id, version: recipe.version, language: 'en' },
  })
  const processId = app.process().pid
  const original = await inspect()
  expect(original.label.en).toBe('Fix and review')
  expect(await search('登陆')).toEqual([work.id])
  expect(await search('登入')).toEqual([])
  expect(await request({ type: 'disable', id })).toMatchObject({ ok: true })
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, join(stage, upgrade.basename + '.jxp'))
  await request({ type: 'development', enabled: true })
  expect(await request({ type: 'importPackage' })).toMatchObject({ ok: true })
  expect((await request({ type: 'list' })).data.plugins[0]).toMatchObject({ previousVersion: version, enabled: false, manifest: { version: upgradeVersion } })
  await request({ type: 'enable', id, projects: [] })
  expect(await search('登入')).toEqual([work.id])
  const changed = await inspect()
  expect(changed.label.en).toBe('Fixture review')
  expect(changed.version).not.toBe(original.version)
  await expect(preview(original)).rejects.toThrow(/Historical action changed/)
  const draft = await preview(changed)
  expect(draft.state).toBe('proposed')
  expect(draft.steps[1].goal).toContain('Recheck fixture evidence.')
  await page.evaluate(row => window.electron.superAgent.controlWorkGroup(row), { id: draft.id, revision: draft.revision, action: 'cancel' })
  await request({ type: 'disable', id })
  expect(await request({ type: 'rollback', id })).toMatchObject({ ok: true })
  expect((await request({ type: 'list' })).data.plugins[0].manifest.version).toBe(version)
  await request({ type: 'enable', id, projects: [] })
  expect(await inspect()).toEqual(original)
  await expect(preview(changed)).rejects.toThrow(/Historical action changed/)
  expect(await search('登入')).toEqual([])
  expect(await search('登陆')).toEqual([work.id])
  expect((await read()).text).toBe(input.text)
  expect(app.process().pid).toBe(processId)
  console.log('Verified standalone signed upgrade and rollback in one Electron process', baseline, candidate)
  await app.evaluate(({ app }, pluginId) => {
    const child = app.getAppMetrics().find(row => row.name === 'JanusX plugin: ' + pluginId)
    if (!child || child.type !== 'Utility') throw new Error('Test-owned plugin process missing')
    process.kill(child.pid)
  }, id)
  await expect.poll(available).toBe(false)
  expect((await read()).text).toBe(input.text)
  expect(await request({ type: 'uninstall', id })).toMatchObject({ ok: true })
  expect((await read()).text).toBe(input.text)
  if (process.argv.includes('--with-worker')) {
    if (!process.env.JANUS_SUPERAGENT_CODEX_BINARY) throw new Error('Set JANUS_SUPERAGENT_CODEX_BINARY to the absolute Codex executable.')
    await app.close(); app = undefined
    for (const scenario of ['failure advice', 'gap advice', 'Island starts', 'one global request', 'reviewed split', 'ordinary chat recalls', 'context budget routes',
      'native board runs', 'native board resumes', 'native named workflow', 'chat changes shared capacity']) {
      await rm(build.profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
      run('node_modules/@playwright/test/cli.js', ['test', 'tests/e2e/desktop-superagent.spec.ts', '--grep', scenario, '--workers=1',
        '--output=' + join(stage, 'results')], { JANUS_DESKTOP_ENTRY: entry, JANUSX_SUPERAGENT_DECISIONS: '1',
        JANUSX_EXPECT_SUPERAGENT_VERSION: version })
    }
  }
  console.log('Verified signed install, opt-in, deactivation, restart, idempotent replay, uninstall and historical text on ' + process.platform + '-' + process.arch)
} finally {
  try { await app?.close() } finally { await rm(stage, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }) }
}
