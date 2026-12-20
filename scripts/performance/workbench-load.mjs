// Run from the repository root. Build once, then alternate frozen bundles on the same machine.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from '@playwright/test'
import { build } from 'vite'

const scenarios = {
  small:    { sessions: 1,  tools: 0,  files: 0 },
  sessions: { sessions: 24, tools: 0,  files: 0 },
  tools:    { sessions: 1,  tools: 12, files: 500 },
  mixed:    { sessions: 24, tools: 12, files: 500 },
  heavy:    { sessions: 40, tools: 16, files: 1000, theme: 'dark' },
}

const [command, bundle, output, scenario] = process.argv.slice(2)
if (command === 'build' && bundle) {
  await mkdir(resolve(bundle))
  await build({
    configFile: resolve('tests/e2e/island-vite.config.ts'), base: './', logLevel: 'warn',
    build: {
      outDir: resolve(bundle), emptyOutDir: false, reportCompressedSize: false, target: 'esnext',
      rollupOptions: { input: resolve('tests/e2e/island-harness/onboarding.html') },
    },
  })
} else if (command === 'sample' && bundle && output && (!scenario || Object.hasOwn(scenarios, scenario))) {
  await mkdir(resolve(output))
  for (const key of scenario ? [scenario] : Object.keys(scenarios)) await sample(key, scenarios[key])
} else {
  throw Error('Use build <new-bundle-dir> or sample <bundle-dir> <new-output-dir> [small|sessions|tools|mixed|heavy]')
}

async function sample(key, { sessions, tools, files, theme = 'planche' }) {
  const home = await mkdtemp(join(tmpdir(), 'janusx-workbench-'))
  const host = join(home, 'host.cjs')
  const prefix = resolve(output, key)
  const env = { ...process.env, HOME: home, USERPROFILE: home, JANUSX_KNOWLEDGE_ROOT: join(home, 'knowledge') }
  delete env.ELECTRON_RUN_AS_NODE
  let application
  try {
    await writeFile(host, `
      const { app, BrowserWindow } = require('electron')
      if (process.platform === 'darwin') app.setActivationPolicy('prohibited')
      let win
      app.whenReady().then(() => {
        win = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, show: false,
          webPreferences: { backgroundThrottling: false } })
        win.loadFile(${JSON.stringify(resolve(bundle, 'onboarding.html'))},
          { search: 'existing&en&launcher&projectReview&workbenchLoad&theme=${theme}' })
      })
    `)
    application = await electron.launch({ args: [host, '--user-data-dir=' + join(home, 'profile')], env })
    const page = await application.firstWindow()
    const errors = []
    page.on('pageerror', e => errors.push(String(e)))
    // Returning a node from waitForFunction pins its detached subtree in DevTools.
    await page.waitForFunction(() => !!window.workbenchLoad && !!document.querySelector('[data-session-launcher]'))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
    const work = async (before, n = 1) => {
      const after = await metrics()
      return Object.fromEntries(['TaskDuration', 'ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration']
        .map(k => [k, (after[k] - before[k]) * 1000 / n]))
    }
    const memory = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      const { usedSize, embedderHeapUsedSize } = await cdp.send('Runtime.getHeapUsage')
      const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
      const workingSetMiB = await application.evaluate(({ app, BrowserWindow }) => {
        const pid = BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()
        return app.getAppMetrics().find(p => p.pid === pid).memory.workingSetSize / 1024
      })
      const counts = await page.evaluate(() => {
        const count = selector => document.querySelectorAll(selector).length
        return {
          elements: count('*'), rows: count('[data-sidebar-terminal]'), terminals: count('.xterm-screen'),
          tools: count('[data-pane-region="tools"] [data-tab-id]'), files: count('[data-file-path]'),
          cards: count('[data-runtime-card]'), extensions: count('[data-load-tool]'),
        }
      })
      return { workingSetMiB, heapMiB: usedSize / 1048576, blinkMiB: embedderHeapUsedSize / 1048576, nodes, jsEventListeners, ...counts }
    }
    const initial = await memory()
    const start = await metrics()
    const begin = await page.evaluate(args => {
      const now = performance.now()
      window.workbenchLoad.seed(...args)
      return now
    }, [sessions, tools, files])
    await page.waitForFunction(n => !!document.querySelector('[data-session-terminal="load-0"] [data-live-tail]') &&
      (!n || !!document.querySelector(`[data-file-path="sample-${n - 1}.html"]`)), files)
    const loadMs = await page.evaluate(begin => performance.now() - begin, begin)
    const loadWork = await work(start)
    await page.waitForTimeout(700)
    const populated = await memory()
    for (const [k, expected] of Object.entries({ rows: sessions, terminals: sessions, tools, files, extensions: Math.max(0, tools - 2) })) {
      assert.equal(populated[k], expected, k)
    }
    const screenshot = suffix => page.screenshot({ path: prefix + suffix + '.png', animations: 'disabled', caret: 'hide' })
    await screenshot('')
    const interactions = {}
    const measure = async (kind, n) => {
      const before = await metrics()
      const data = await page.evaluate(runInteractions, { kind, n, sessions })
      const averageMs = await work(before, n)
      const times = [...data.times].sort((a, b) => a - b)
      interactions[kind] = { ...data, averageMs, p50: times[Math.ceil(n / 2) - 1], p95: times[Math.ceil(n * .95) - 1] }
    }
    await measure('input', 24)
    await measure('telemetry', 24)
    if (sessions > 1) await measure('switch', 16)
    if (files) await measure('files', 16)
    if (tools) await measure('tools', 12)
    await measure('drawer', 1)
    await page.waitForTimeout(350)
    assert.equal(await page.locator('[data-runtime-card]').count(), sessions)
    await screenshot('-usage')
    await page.evaluate(() => document.querySelector('[data-runtime-drawer] button').click())
    await page.waitForFunction(() => !!document.querySelector('[data-runtime-drawer][data-open="false"]'))
    await page.waitForTimeout(5500)
    const idle = await memory()
    const settled = await metrics()
    await page.waitForTimeout(1200)
    const idleWork = await work(settled)
    const activity = {}
    if (key === 'mixed') {
      // Measure renderer and GPU-process CPU together. A compositor animation
      // can reduce main-thread work at the cost of another process.
      const cpu = () => application.evaluate(({ app, BrowserWindow }) => {
        const pid = BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()
        const processes = app.getAppMetrics()
        return {
          renderer: processes.find(p => p.pid === pid)?.cpu.cumulativeCPUUsage,
          gpu: processes.find(p => p.type === 'GPU')?.cpu.cumulativeCPUUsage,
        }
      })
      for (const status of ['wait', 'running', 'needs-input']) {
        await page.evaluate(state => window.workbenchLoad.statusForAll(state), status)
        await page.waitForTimeout(450)
        const indicators = await page.evaluate(() => document.querySelectorAll('[data-sidebar-terminal] .term-status-orbit').length)
        assert.equal(indicators, status === 'running' ? sessions : 0)
        const startCpu = await cpu()
        const before = await metrics()
        await page.waitForTimeout(3500)
        const endCpu = await cpu()
        const cpuMs = Object.fromEntries(Object.keys(startCpu)
          .filter(k => Number.isFinite(endCpu[k] - startCpu[k]))
          .map(k => [k, (endCpu[k] - startCpu[k]) * 1000]))
        activity[status] = { work: await work(before), cpuMs }
      }
      await page.evaluate(() => window.workbenchLoad.statusForAll('wait'))
    }
    let search
    if (key === 'tools') {
      await page.evaluate(() => window.workbenchLoad.directories(1000))
      await page.waitForFunction(() => !!document.querySelector('[data-file-path="folder-999"]'))
      const collapsed = await memory()
      // Locator.fill retains the last marked element, distorting the post-close heap sample.
      await page.evaluate(() => document.querySelector('[data-pane-region="tools"] input[aria-label="Search files or paths"]').focus())
      const before = await metrics()
      await page.keyboard.insertText('needle')
      await page.waitForFunction(() => !!document.querySelector('[data-file-path="folder-999/needle.html"]'))
      search = { collapsed, work: await work(before), expanded: await memory() }
      assert.equal(search.collapsed.files, 1000)
      assert.equal(search.expanded.files, 2000)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-file-path="folder-999/needle.html"]'))
    }
    await page.evaluate(() => window.workbenchLoad.close())
    await page.waitForFunction(() => !document.querySelector('.xterm-screen, [data-load-tool], [data-file-path]'))
    await page.waitForTimeout(1000)
    const closed = await memory()
    assert.equal(closed.rows + closed.tools + closed.cards, 0)
    const result = { key, bundle, sessions, tools, files, theme, initial, loadMs, loadWork, populated, interactions,
      idle, idleWork, activity, search, closed, errors }
    await writeFile(prefix + '.json', JSON.stringify(result, null, 2) + '\n')
    assert.deepEqual(errors, [])
    console.log(key, { loadMs, workingSetMiB: populated.workingSetMiB, inputTaskMs: interactions.input.averageMs.TaskDuration })
  } finally {
    await application?.close()
    await rm(home, { recursive: true, force: true })
  }
}

// Two animation frames give React a paint opportunity. Check the state after every action.
async function runInteractions({ kind, n, sessions }) {
  const frame = () => new Promise(requestAnimationFrame)
  const times = [], longTasks = []
  const collect = entries => longTasks.push(...entries.map(e => e.duration))
  const observer = new PerformanceObserver(list => collect(list.getEntries()))
  observer.observe({ type: 'longtask' })
  const initial = window.workbenchLoad.renders()
  const find = selector => document.querySelector(selector)
  for (let i = 0; i < n; i++) {
    const index = (i + 1) % Math.min(4, sessions)
    const input = find('[data-session-terminal] [data-conversation-input]')
    const file = `[data-file-path="sample-${i % 10}.html"]`
    const tool = `[data-tab-id*="janusx.${i % 2 ? 'files' : 'git'}/panel"]`
    const start = performance.now()
    if (kind === 'input') {
      input.textContent = 'Testing draft ' + i
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: String(i) }))
    } else if (kind === 'telemetry') window.workbenchLoad.telemetry((i + 1) % sessions, 3000 + i)
    else if (kind === 'files') find(file).click()
    else if (kind === 'switch') find(`[data-sidebar-terminal="load-${index}"]`).click()
    else if (kind === 'tools') find(tool).click()
    else if (kind === 'drawer') find('[data-runtime-drawer] button').click()
    await frame()
    await frame()
    times.push(performance.now() - start)
    if (kind === 'input' && window.activeLauncherTerminal().conversationDraft !== 'Testing draft ' + i) throw Error('Lost draft')
    if (kind === 'switch' && window.activeLauncherTerminal().id !== 'load-' + index) throw Error('Wrong session')
    if (kind === 'files' && find(file).dataset.selected !== 'true') throw Error('Wrong file')
    if (kind === 'tools' && find(tool).getAttribute('aria-selected') !== 'true') throw Error('Wrong tool')
    if (kind === 'drawer' && !find('[data-runtime-drawer][data-open="true"]')) throw Error('Drawer did not open')
  }
  collect(observer.takeRecords())
  observer.disconnect()
  return { times, longTasks, renders: window.workbenchLoad.renders() - initial }
}
