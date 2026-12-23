import { _electron as electron } from '@playwright/test'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDesktopTestEnv, seedIntroducedLearning } from '../../../tests/e2e/desktop-test-env.ts'

const executable = process.env.EDITOR_EXECUTABLE
const memorySaver = process.env.EDITOR_MEMORY_SAVER === '1'
const dest = resolve('artifacts/editor-migration', executable ? 'packaged' : '.')
await mkdir(dest, { recursive: true })
const builds = {
  migrated: resolve(process.env.EDITOR_OUT ?? 'out'),
  monaco: resolve(process.env.EDITOR_BASELINE ?? 'artifacts/editor-prototype/monaco'),
}
const sample = process.env.EDITOR_SAMPLE
  ? await readFile(process.env.EDITOR_SAMPLE)
  : Buffer.from(JSON.stringify(Object.fromEntries(Array.from({ length: 35 }, (_, i) => ['field' + i, '0123456789'])), null, 2))
const large = JSON.stringify(Array.from({ length: 12000 }, (_, id) => ({ id, name: 'Widget ' + id, enabled: true })), null, 2)
const mode = process.argv[2] ?? 'bench'
const rounds = Number(process.env.ROUNDS ?? 5)
if (!Number.isSafeInteger(rounds) || rounds < 1) throw Error('ROUNDS must be a positive integer')
const rows = []
const study = ['stream', 'pty', 'pty-link', 'pty-absolute', 'pty-input', 'edit', 'stress', 'tabs', 'cycles', 'files', 'watch', 'lock', 'config', 'edges', 'diff'].includes(mode)
if (!study && !['bench', 'checks', 'terminal', 'mounted', 'preload'].includes(mode)) throw Error('Unknown mode: ' + mode)
const engines = process.env.ENGINES?.split(',').map(name => name.trim()) ?? ['migrated']
if (engines.some(name => !Object.hasOwn(builds, name))) throw Error('Unknown engine')
if (engines.includes('monaco') && ['checks', 'cycles', 'lock', 'pty-link', 'pty-absolute', 'pty-input'].includes(mode)) throw Error('This mode requires the migrated app')
if (executable && (engines.some(name => name !== 'migrated') || !(study || mode === 'checks') || process.env.WARMUP === '1')) {
  throw Error('Use EDITOR_EXECUTABLE with migrated interactive or functional scenarios only')
}

// Observe text for this tab under the actual embedded host. Two frames approximate
// the first paint opportunity. Keep collecting renderer long tasks for late setup.
async function measure(page, workspacePath, name) {
  return page.evaluate(async payload => {
    const start = performance.now()
    const elapsed = () => Math.round(performance.now() - start)
    const durations = []
    const observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) if (entry.startTime >= start) durations.push(Math.round(entry.duration))
    })
    observer.observe({ type: 'longtask' })
    const result = window.electron.window.openEditor(payload)
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const host = '[data-editor-host="embedded"]'
    const target = payload.filePath.replaceAll('\\', '/')
    for (;;) {
      const panel = document.querySelector(host)
      const active = panel?.querySelector('[data-editor-tab][data-active=true]')
      const line = panel?.querySelector('.view-lines .view-line, .cm-content .cm-line')
      if (active?.dataset.editorTab.replaceAll('\\', '/') === target && panel.getBoundingClientRect().width &&
          line?.textContent.trim() && line.getBoundingClientRect().width) break
      if (elapsed() > 8000) throw new Error('Editor did not show a line of text')
      await frame()
    }
    const textMs = elapsed()
    await frame()
    await frame()
    const frameMs = elapsed()
    if (!(await result).success) throw new Error('Open failed')
    await new Promise(resolve => setTimeout(resolve, 650))
    observer.disconnect()
    return { textMs, frameMs, longTasks: durations, maxLongMs: Math.max(0, ...durations) }
  }, { workspacePath, filePath: join(workspacePath, name) })
}

async function sampleEngine(engine) {
  const home = await mkdtemp(join(tmpdir(), 'janus-editor-'))
  const workspace = join(home, 'project')
  let app
  try {
    await mkdir(workspace)
    if (memorySaver) {
      const settings = join(home, 'data', 'janusx')
      await mkdir(settings, { recursive: true })
      await writeFile(join(settings, 'config.json'), JSON.stringify({ memorySaver: true }))
    }
    await writeFile(join(workspace, 'sample.docker.json'), sample)
    await writeFile(join(workspace, 'second.json'), '{"test":true}')
    await writeFile(join(workspace, 'large.json'), large)
    const root = builds[engine]
    app = await electron.launch({
      executablePath: executable ? resolve(executable) : undefined,
      args: [
        ...(executable ? [] : ['-r', resolve('tests/e2e/fixtures/desktop-background.cjs'), join(root, 'main/index.js')]),
        '--user-data-dir=' + join(home, 'data'),
      ],
      env: { ...createDesktopTestEnv(home), CODEX_HOME: join(home, '.codex'), APPDATA: join(home, 'appdata'), LOCALAPPDATA: join(home, 'localappdata') },
    })
    if (executable) await app.evaluate(({ app, BrowserWindow }) => {
      if (!app.isPackaged) throw Error('Expected packaged executable')
      const background = win => {
        win.webContents.setBackgroundThrottling(false)
        win.setOpacity(0)
        win.setIgnoreMouseEvents(true)
        win.setFocusable(false)
        win.setSkipTaskbar(true)
        win.show = win.showInactive.bind(win)
        win.focus = () => {}
      }
      app.on('browser-window-created', (_, win) => background(win))
      BrowserWindow.getAllWindows().forEach(background)
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', error => errors.push(error.stack?.split('\n').slice(0, 8).join('\n') ?? error.message))
    await page.waitForFunction(() => !!window.electron?.window?.openEditor)
    await page.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await seedIntroducedLearning(page)
    await page.reload()
    await page.waitForSelector('button[data-id="tool-menu"]')
    if (memorySaver) await page.waitForSelector('html[data-memory-saver]', { state: 'attached' })
    await page.evaluate(path => window.electron.workspace.create({ path, name: 'Bench' }), workspace)
    if (mode === 'mounted') {
      await page.reload()
      await page.locator('button[data-id="tool-menu"]').click()
      await page.locator('[role="menuitem"][data-id="files"]').click()
      await page.waitForSelector('[data-file-path="sample.docker.json"]')
    }
    await page.waitForTimeout(1200)
    if (mode === 'terminal' || mode === 'preload') {
      const files = await readdir(join(root, 'renderer/assets'))
      const chunk = files.find(name => /^TerminalArea-.*\.js$/.test(name))
      if (!chunk) throw Error('Cannot find TerminalArea chunk')
      await page.evaluate(async name => { await import(new URL('assets/' + name, location.href).href) }, chunk)
      await page.waitForTimeout(400)
    }
    const cdp = await page.context().newCDPSession(page)
    if (study) {
      const { run } = await import('./study.mjs')
      const result = await run({ app, page, workspace, root, engine, cdp, mode })
      // Retain renderer exceptions for the verdict even if subsequent samples succeed.
      console.log(engine, mode, 'renderer errors', errors.length)
      rows.push({ engine, ...result, errors })
    } else if (mode === 'checks') {
      const { check } = await import('./checks.mjs')
      page.on('console', message => { if (message.type() === 'error') console.warn(message.text().slice(0, 220)) })
      await check(page, cdp, workspace)
    } else {
      const heap = async () => {
        await cdp.send('HeapProfiler.collectGarbage')
        return (await cdp.send('Runtime.getHeapUsage')).usedSize
      }
      const before = await heap()
      let preload
      if (mode === 'preload' || mode === 'mounted') {
        const files = await readdir(join(root, 'renderer/assets'))
        const chunk = files.find(name => /^StandaloneFileEditor-.*\.js$/.test(name))
        if (!chunk) throw Error('Cannot find editor chunk')
        preload = await page.evaluate(async name => {
          const longTasks = []
          const observer = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) longTasks.push(Math.round(entry.duration))
          })
          observer.observe({ type: 'longtask' })
          const start = performance.now()
          await import(new URL('assets/' + name, location.href).href)
          const ms = Math.round(performance.now() - start)
          await new Promise(resolve => setTimeout(resolve, 300))
          observer.disconnect()
          return { ms, longTasks }
        }, chunk)
      }
      const urls = new Set()
      const workers = []
      page.on('worker', worker => workers.push(basename(worker.url())))
      page.on('request', request => {
        if (/^file:.*\.(js|css)$/.test(request.url())) urls.add(request.url())
      })
      const cold = await measure(page, workspace, 'sample.docker.json')
      const heapMiB = +(((await heap()) - before) / 1048576).toFixed(1)
      const assets = {}
      for (const url of urls) assets[basename(url)] = (await stat(fileURLToPath(url))).size
      const assetKiB = Math.round(Object.values(assets).reduce((sum, x) => sum + x, 0) / 1024)
      const warm = await measure(page, workspace, 'second.json')
      const revisit = await measure(page, workspace, 'sample.docker.json')
      const big = await measure(page, workspace, 'large.json')
      const record = { engine, preload, cold, heapMiB, assetKiB, workers: [...workers], warm, revisit, big }
      console.log(JSON.stringify(record))
      rows.push({ ...record, assets })
    }
    if (errors.length && !study) throw Error(errors.join('\n'))
  } finally {
    await app?.close()
    await rm(home, { recursive: true, force: true, maxRetries: 5 })
  }
  if (rows.some(row => row.errors?.length)) process.exitCode = 1
}

if (mode === 'checks') {
  await sampleEngine('migrated')
} else {
  for (let i = 0; i < rounds; i++) {
    const order = [...engines]
    for (const engine of i % 2 ? order.reverse() : order) {
      await sampleEngine(engine)
      const output = study || ['preload', 'terminal', 'mounted'].includes(mode)
        ? mode + (process.env.WARMUP === '1' ? '-warm' : '') + '.json' : 'measurements.json'
      await writeFile(join(dest, memorySaver ? output.replace('.json', '-saver.json') : output), JSON.stringify({
        sampleBytes: sample.length, largeBytes: Buffer.byteLength(large), memorySaver, rows,
      }, null, 2))
    }
  }
}
