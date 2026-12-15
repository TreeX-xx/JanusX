// Note: .agents/notes/workbench/appearance/settings-layout.md
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { _electron as electron } from '@playwright/test'
import { createDesktopTestEnv, seedIntroducedLearning } from '../../tests/e2e/desktop-test-env.ts'
import { packagePlugin } from '../plugins/package-plugin.mjs'

const [action, output, trials = '5', language = 'zh-CN'] = process.argv.slice(2)
if (!output || !['build', 'sample'].includes(action)) throw new Error('Use build <new directory> or sample <build directory> [trials] [zh-CN|en]')
const directory = resolve(output)
const read = async path => JSON.parse(await readFile(path, 'utf8'))
const write = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n')
const appDirectory = join(directory, 'app')
if (action === 'build') {
  await mkdir(directory)
  const keyId = 'settings-benchmark', pair = generateKeyPairSync('ed25519')
  const keys = { [keyId]: pair.publicKey.export({ type: 'spki', format: 'pem' }) }
  const privateKey = pair.privateKey.export({ type: 'pkcs8', format: 'pem' })
  const nativePlugins = {}, pages = []
  for (const dir of (await readdir('plugins', { withFileTypes: true })).filter(dir => dir.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const source = resolve('plugins', dir.name)
    if (!(await readdir(source)).includes('manifest.json')) continue
    const manifest = await read(join(source, 'manifest.json'))
    const views = manifest.contributes?.views?.filter(v => v.location === 'settings') ?? []
    if (!views.length) continue
    const destination = join(directory, dir.name)
    await mkdir(destination)
    await copyFile(join(source, 'manifest.json'), join(destination, 'manifest.json'))
    const { scripts } = await read(join(source, 'package.json'))
    const [runner, ...args] = scripts.build.split(' ')
    if (runner !== 'node') throw new Error(`Unsupported build for ${manifest.id}`)
    execFileSync(process.execPath, args, { cwd: source, env: { ...process.env, JANUSX_PLUGIN_BUILD_ROOT: destination }, stdio: 'pipe' })
    const file = await packagePlugin({ directory: destination, output: destination, url: `https://local.invalid/${dir.name}.jxp`,
      publisher: 'Settings benchmark', host: '>=0.9.4 <1.0.0', platforms: [`${process.platform}-${process.arch}`], keyId, privateKey, keys })
    nativePlugins[manifest.id] = [keyId]
    for (const view of views) pages.push({ id: manifest.id, view: view.id, archive: join(destination, file.basename + '.jxp') })
  }
  await write(join(directory, 'trust.json'), { catalogUrl: '', keys, nativePlugins })
  await write(join(directory, 'build.json'), { appDirectory, profile: join(directory, 'profile'), pages })
  await build({ entryPoints: ['src/main/runtime-telemetry/usage-ledger.ts'], outfile: join(directory, 'ledger.mjs'), platform: 'node', format: 'esm', bundle: true })
  execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config', 'scripts/plugins/blueprint-dev.config.ts', '--outDir', appDirectory],
    { env: { ...process.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: directory }, stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 })
  console.log(directory)
} else {
  const { pages } = await read(join(directory, 'build.json'))
  const count = Number(trials)
  if (!['zh-CN', 'en'].includes(language)) throw new Error('Expected zh-CN or en')
  if (!Number.isInteger(count) || count < 1) throw new Error('Expected a positive trial count')
  const { UsageLedger } = await import(pathToFileURL(join(directory, 'ledger.mjs')).href)
  const results = await mkdtemp(join(directory, 'samples-')), timings = []
  const click = locator => locator.evaluate(button => { const at = performance.timeOrigin + performance.now(); button.click(); return at })
  for (let i = 0; i < count; i++) {
    const home = await mkdtemp(join(results, 'trial-')), profile = join(home, 'profile')
    await write(join(home, 'build.json'), { profile, appDirectory })
    const ledger = new UsageLedger(() => join(profile, 'janusx', 'usage-ledger.sqlite'))
    const now = Date.now(), start = new Date(now).setHours(0, 0, 0, 0)
    for (let s = 0; s < 10; s++) ledger.record({ engine: 'claude', namespace: 'fixture', sessionId: `session-${s}`, collectedAt: now, mode: 'events',
      events: Array.from({ length: 250 }, (_, n) => ({ id: `${s}-${n}`, model: 'sample', at: start + Math.floor((now - start) * n / 250), inputTokens: 3, outputTokens: 1, totalTokens: 4 })) })
    for (let day = 1; day <= 350; day++) {
      const at = new Date(start); at.setDate(at.getDate() - day); at.setHours(12)
      ledger.record({ engine: 'codex', namespace: 'archive', sessionId: `day-${day}`, collectedAt: now, mode: 'events',
        events: Array.from({ length: 160 }, (_, n) => ({ id: `${day}-${n}`, at: +at + n, inputTokens: 1, outputTokens: 1, totalTokens: 2 })) })
    }
    ledger.close()
    const project = join(home, 'project')
    await mkdir(project); execFileSync('git', ['init', '--quiet'], { cwd: project })
    const env = createDesktopTestEnv(home)
    delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS
    const args = process.platform === 'linux' ? ['--ozone-platform=headless'] : ['-r', resolve('tests/e2e/fixtures/desktop-background.cjs')]
    const app = await electron.launch({ args: [...args, resolve('scripts/plugins/blueprint-dev-entry.mjs'), `--user-data-dir=${profile}`],
      env: { ...env, CODEX_HOME: join(home, '.codex'), CLAUDE_CONFIG_DIR: join(home, '.claude'), JANUSX_LOCAL_PLUGIN_DIRECTORY: home } })
    let completed = false
    try {
      const page = await app.firstWindow()
      await page.locator('.workspace-sidebar').waitFor()
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 950))
      await page.evaluate(locale => window.electron.system.setLanguage(locale), language)
      await seedIntroducedLearning(page)
      await page.evaluate(path => window.electron.workspace.create({ name: 'Settings project', path }), project)
      const request = input => page.evaluate(async input => { const r = await window.electron.plugins.request(input); if (!r.ok) throw new Error(r.code); return r.data }, input)
      await request({ type: 'development', enabled: true })
      for (const [id, archive] of new Map(pages.map(p => [p.id, p.archive]))) {
        await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }) }, archive)
        await request({ type: 'importPackage' }); await request({ type: 'enable', id, projects: [] })
      }
      await request({ type: 'development', enabled: false })
      await page.reload()
      await page.getByText('Settings project', { exact: true }).filter({ visible: true }).first().click()
      const trigger = page.locator('[data-settings-trigger]')
      await trigger.waitFor()
      const durations = {}
      async function usage(name) {
        const begin = await click(trigger)
        const ready = await page.waitForFunction(() => {
          const total = document.querySelector('[data-testid="usage-total"]'), annual = document.querySelector('[data-testid="usage-heatmap-total"]')
          if (!total?.checkVisibility() || !annual?.textContent.includes('122,000') || !total.textContent.match(/10[,.]?0*\s*K|10,000/i) || !document.querySelector('[data-usage-engine] button:enabled')) return false
          return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(performance.timeOrigin + performance.now()))))
        }, undefined, { timeout: 20000, polling: 'raf' })
        durations[name] = Math.round(await ready.jsonValue() - begin)
      }
      await usage('usage.first')
      const general = page.locator('[data-tab="general"]')
      const detached = () => app.evaluate(({ BrowserWindow }) => !BrowserWindow.getAllWindows()[0].contentView.children.some(child => child.webContents?.getURL().startsWith('janusx-plugin:')))
      const recentGuests = []
      const waitReleased = async expected => {
        const deadline = Date.now() + 5000
        while (Date.now() < deadline) {
          const live = app.context().pages().filter(p => p.url().startsWith('janusx-plugin:'))
          if (live.length === expected.length && expected.every(p => live.includes(p))) return
          await new Promise(done => setTimeout(done, 10))
        }
        throw new Error('Unexpected native settings pages after leaving a tab')
      }
      for (const { id, view, archive } of pages) {
        const manifest = await read(join(dirname(archive), 'manifest.json'))
        const retain = manifest.capabilities.optional.includes('views.settings.retain')
        let first
        const nav = page.locator(`[data-tab="extension:${id}/${view}"]`)
        await nav.waitFor()
        for (const kind of ['first', 'return']) {
          const at = await click(nav)
          const deadline = Date.now() + 15000
          let guest
          while (Date.now() < deadline) {
            const url = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.find(child => child.webContents?.getURL().startsWith('janusx-plugin:') && child.getBounds().width > 200)?.webContents.getURL())
            guest = url && app.context().pages().find(p => p.url() === url)
            if (guest) break
            await new Promise(done => setTimeout(done, 5))
          }
          if (!guest) throw new Error('No attached settings page for ' + id)
          const ready = await guest.waitForFunction(id => {
            const layout = document.querySelector('[data-jx-settings-layout]')
            if (!layout || (id === 'official.workflowx' && !layout.querySelector('#codex-state'))) return false
            const control = [...layout.querySelectorAll('input:enabled,button:enabled,select:enabled,textarea:enabled')].find(el => el.checkVisibility() && el.getBoundingClientRect().height > 0)
            if (!control || control.getBoundingClientRect().top >= innerHeight) return false
            return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(performance.timeOrigin + performance.now()))))
          }, id, { polling: 'raf', timeout: 15000 })
          durations[id + '.' + kind] = Math.round(await ready.jsonValue() - at)
          if (kind === 'first') {
            first = guest
            if (retain) { recentGuests.unshift(guest); recentGuests.splice(2) }
            if (id === 'official.figma') await guest.locator('#token').fill('unsaved benchmark field')
          } else {
            if ((guest === first) !== retain) throw new Error(id + ': unexpected settings instance on return')
            if (id === 'official.figma' && await guest.locator('#token').inputValue() !== (retain ? 'unsaved benchmark field' : '')) throw new Error('Incorrect unsaved field on return')
          }
          await click(general)
          await page.locator('main [data-jx-settings-layout]').filter({ visible: true }).first().waitFor()
          while (!(await detached())) { if (Date.now() > deadline + 10000) throw new Error('Hidden plugin still attached'); await new Promise(done => setTimeout(done, 5)) }
          await waitReleased(recentGuests)
        }
        console.log(id, durations[id + '.first'], durations[id + '.return'])
      }
      if (recentGuests.length === 2) {
        // Exercise direct plugin-to-plugin switches and revoke the hidden page in the isolated profile.
        for (const index of [0, 1]) {
          const target = pages.at(-1 - index)
          await click(page.locator(`[data-tab="extension:${target.id}/${target.view}"]`))
          const url = recentGuests[index].url(), deadline = Date.now() + 5000
          while (!await app.evaluate(({ BrowserWindow }, url) => {
            const views = BrowserWindow.getAllWindows()[0].contentView.children.filter(child => child.webContents?.getURL().startsWith('janusx-plugin:'))
            return views.length === 1 && views[0].webContents.getURL() === url && views[0].getBounds().width > 200
          }, url)) {
            if (Date.now() > deadline) throw new Error('Wrong native page after direct switch')
            await new Promise(done => setTimeout(done, 5))
          }
        }
        await request({ type: 'disable', id: pages.at(-1).id })
        recentGuests.shift()
        await waitReleased(recentGuests)
      }
      await click(trigger)
      await waitReleased([])
      await page.locator('#workbench-settings').waitFor({ state: 'detached' })
      await usage('usage.reopen')
      timings.push(durations); await write(join(results, 'timings.json'), timings)
      console.log('usage', durations['usage.first'], durations['usage.reopen'])
      completed = true
    } finally {
      const timer = setTimeout(() => app.process().kill('SIGKILL'), 5000)
      try { await app.close() } finally { clearTimeout(timer) }
      if (completed) await rm(home, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })
    }
  }
  console.log(join(results, 'timings.json'))
}
