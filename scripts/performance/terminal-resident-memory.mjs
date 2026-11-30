// Compare fresh Electron renderers using the same PTY stream and terminal pane fixture.
import { _electron as electron } from '@playwright/test'
import { build } from 'vite'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'

async function measureBlinkHeap(page, pid) {
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Tracing.start', { categories: '-*,disabled-by-default-memory-infra',
      transferMode: 'ReturnAsStream', streamFormat: 'json', streamCompression: 'gzip' })
    const complete = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve))
    try {
      await cdp.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' })
    } finally {
      await cdp.send('Tracing.end')
    }
    const { stream } = await complete
    const chunks = []
    try {
      for (;;) {
        const part = await cdp.send('IO.read', { handle: stream })
        chunks.push(Buffer.from(part.data, 'base64'))
        if (part.eof) break
      }
    } finally {
      await cdp.send('IO.close', { handle: stream })
    }
    const { traceEvents } = JSON.parse(gunzipSync(Buffer.concat(chunks)).toString('utf8'))
    const heap = traceEvents.find(event => event.pid === pid && event.args?.dumps?.allocators?.['blink_gc/main/heap'])
      ?.args.dumps.allocators['blink_gc/main/heap'].attrs
    assert.ok(heap?.committed_size && heap?.allocated_objects_size && heap?.pooled_size, 'Missing Blink heap counters')
    return Object.fromEntries(['committed_size', 'allocated_objects_size', 'pooled_size']
      .map(key => [key, Number.parseInt(heap[key].value, 16) / 2 ** 20]))
  } finally {
    await cdp.detach()
  }
}

const label = process.argv[2]
if (process.platform !== 'win32' || !/^(baseline|candidate)$/.test(label ?? '')) {
  throw Error('Run on Windows with baseline or candidate, optionally followed by --reuse')
}
const root = resolve(process.env.JANUSX_PERF_DIRECTORY ?? 'artifacts/terminal-resident-memory')
const fixture = join(root, label + '-fixture')
if (!process.argv.includes('--reuse')) {
  await build({ configFile: resolve('tests/e2e/island-vite.config.ts'), base: './', logLevel: 'error',
    build: { outDir: fixture, emptyOutDir: false, reportCompressedSize: false, target: 'esnext',
      rollupOptions: { input: resolve('tests/e2e/island-harness/pane-tabs.html') } } })
}
const run = join(root, label + '-' + randomUUID())
await mkdir(run, { recursive: true })
const host = join(run, 'host.cjs')
await writeFile(host, `
  const {app, BrowserWindow} = require('electron')
  let win
  app.whenReady().then(() => {
    win = new BrowserWindow({width:1360,height:900,show:false,
      webPreferences:{offscreen:true,backgroundThrottling:false}})
    win.webContents.setFrameRate(60)
    win.webContents.on('paint', () => {})
    win.loadFile(${JSON.stringify(join(fixture, 'pane-tabs.html'))}, {query:{single:'1',navigation:'1'}})
  })
`)
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: [host, '--user-data-dir=' + join(run, 'profile')], env })
try {
  const page = await app.firstWindow()
  await page.waitForFunction(() => window.paneFixture?.buffersReady())
  const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId())
  assert.ok(Number.isSafeInteger(pid) && pid > 0)
  const sample = async () => {
    const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter 'IDProcess=${pid}' | Select-Object WorkingSetPrivate,PrivateBytes | ConvertTo-Json -Compress`],
    { windowsHide: true })
    const mem = JSON.parse(stdout)
    assert.ok(Number(mem.WorkingSetPrivate) > 0 && Number(mem.PrivateBytes) > 0)
    return { privateResidentMiB: Number(mem.WorkingSetPrivate) / 2 ** 20, privateCommitMiB: Number(mem.PrivateBytes) / 2 ** 20 }
  }
  const before = await sample()
  const workload = await page.evaluate(async () => {
    const pane = window.paneFixture
    const ids = ['b', 'c']
    for (const id of ids) pane.output(id, '\x1b[?1049h\x1b[?25l')
    const frames = 160
    const geometry = pane.terminalState('b')
    const rows = Math.min(32, geometry.rows - 1)
    const blocks = Math.min(32, Math.floor((geometry.cols - 1) / 3))
    const started = performance.now()
    for (let frame = 0; frame < frames; frame++) {
      let data = ''
      for (let row = 0; row < rows; row++) {
        data += `\x1b[${row + 1};1H`
        for (let col = 0; col < blocks; col++) {
          data += `\x1b[38;5;${16 + (row + col + frame) % 216}m${String((frame + col) % 1000).padStart(3, '0')}`
        }
      }
      for (const id of ids) pane.output(id, data)
      await new Promise(resolve => setTimeout(resolve, 32))
    }
    for (const id of ids) pane.output(id, '\x1b[0m\x1b[1;1HFINAL-' + id + '\x1b[6n')
    return { rows, blocks, frames, elapsedMs: performance.now() - started }
  })
  await page.waitForFunction(() => ['b', 'c'].every(id => window.paneFixture.navigationInputs()
    .some(event => event.id === id && event.data === '\x1b[1;8R')))
  const afterOutput = await sample()
  await page.waitForTimeout(5000)
  const idle = await sample()
  const spans = await page.locator('.cli-terminal .xterm-rows').evaluateAll(nodes => nodes.map(n => n.querySelectorAll('span').length))
  // Sample Blink after the OS counters so tracing overhead stays out of the working set comparison.
  const blinkMiB = await measureBlinkHeap(page, pid)
  for (const [index, id] of ['b', 'c'].entries()) {
    await page.locator('[data-tab-id="terminal:' + id + '"]').click()
    await page.locator('.cli-terminal').nth(index + 1).locator('.xterm-rows').getByText('FINAL-' + id, { exact: false }).first().waitFor()
  }
  const result = { label, before, afterOutput, idle, blinkMiB, spans, workload, confirmedRepliesAndScreens: 2 }
  console.log(JSON.stringify(result))
  await writeFile(join(run, 'sample.json'), JSON.stringify(result, null, 2))
} finally {
  await app.close()
}
