import { expect } from '@playwright/test'
import { join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const size = 1024 * 1024
const jsonRows = n => '[\n' + ('  {"ordinal":1234,"label":"Build unit","active":true,"marker":"ab"},\n').repeat(n) + '  {"end":true}\n]'
const round = n => Math.round(n * 10) / 10
const panel = '[data-editor-host=embedded]'

async function memory({ app, cdp }) {
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  const metrics = await app.evaluate(({ app, BrowserWindow }) => {
    const pid = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes('index.html')).webContents.getOSProcessId()
    return app.getAppMetrics().find(item => item.pid === pid).memory
  })
  return { heap: round(usedSize / size), private: round(metrics.privateBytes / 1024) }
}

function controls({ page, workspace, engine }) {
  const code = engine === 'monaco' ? '.view-lines' : '.cm-content'
  const text = page.locator(panel).locator(code).first()
  const save = page.locator(panel).getByRole('button', { name: '保存', exact: true })
  const path = name => join(workspace, name)
  const write = (name, value) => writeFile(path(name), value)
  const read = name => readFile(path(name), 'utf8')
  const focus = async () => {
    await text.click({ position: { x: 6, y: 6 } })
    await page.keyboard.press('Control+Home')
  }
  const open = name => page.evaluate(async ({ filePath, workspacePath, code, panel }) => {
    const start = performance.now()
    const done = window.electron.window.openEditor({ filePath, workspacePath })
    for (;;) {
      const root = document.querySelector(panel)
      const active = root?.querySelector('[data-editor-tab][data-active=true]')
      const line = root?.querySelector(code + ' > div')
      if (active?.dataset.editorTab === filePath && line?.textContent && line.getBoundingClientRect().width > 0) break
      if (performance.now() - start > 20000) throw Error('Timeout opening ' + filePath)
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
    const ms = Math.round(performance.now() - start)
    if (!(await done).success) throw Error('Delivery failed')
    return ms
  }, { filePath: path(name), workspacePath: workspace, code, panel })
  async function persist() {
    await expect(save).toHaveAttribute('data-on', 'true')
    await page.keyboard.press('Control+s')
    await expect(save).not.toHaveAttribute('data-on', 'true', { timeout: 12000 })
  }
  return { text, save, path, write, read, focus, open, persist }
}

async function startSampling(page) {
  await page.evaluate(() => {
    const tasks = []
    const frames = []
    let last = performance.now()
    const observer = new PerformanceObserver(list => {
      for (const task of list.getEntries()) tasks.push(Math.round(task.duration))
    })
    observer.observe({ type: 'longtask' })
    let id
    function tick() {
      const now = performance.now()
      frames.push(Math.round(now - last))
      last = now
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    window.endSample = () => {
      cancelAnimationFrame(id)
      observer.disconnect()
      return { longest: Math.max(...tasks, 0), longCount: tasks.length, frameGap: Math.max(0, ...frames) }
    }
  })
}
const finish = page => page.evaluate(() => window.endSample())

// Use aggregated samples only. No source code, editor input or profile paths.
export async function endProfile(cdp) {
  const { profile } = await cdp.send('Profiler.stop')
  await cdp.send('Profiler.disable')
  const parent = new Map()
  const byId = new Map()
  for (const node of profile.nodes) {
    byId.set(node.id, node)
    for (const child of node.children ?? []) parent.set(child, node.id)
  }
  const total = profile.samples.length
  const top = profile.nodes.filter(n => n.hitCount).sort((a, b) => b.hitCount - a.hitCount).slice(0, 18)
  console.log(top.map(node => {
    const frames = [] // Script basename plus position identifies minified functions.
    for (let n = node; n && frames.length < 6; n = byId.get(parent.get(n.id))) {
      frames.push((n.callFrame.functionName || 'anonymous') + '@' + n.callFrame.url.split('/').pop().split('-')[0] + ':' + (n.callFrame.lineNumber + 1) + ':' + n.callFrame.columnNumber)
    }
    return round(node.hitCount * 100 / total) + '% ' + frames.join(' < ')
  }).join('\n'))
}

async function edit(context) {
  const { page } = context
  const { write, read, open, focus, persist } = controls(context)
  const result = {}
  await open('second.json')
  await page.waitForTimeout(600)
  for (const [name, original] of context.mode === 'stress' ? [
    ['near-limit.json', jsonRows(480000)],
    ['huge-line.json', JSON.stringify({ value: 'a'.repeat(12 * 1024 * 1024) })],
  ] : [
    ['small.json', jsonRows(12)],
    ['medium.json', jsonRows(15000)],
    ['big.json', jsonRows(76000)],
    ['long.json', JSON.stringify({ value: 'a'.repeat(256 * 1024) })],
  ]) {
    if (process.env.EDITOR_CASE && name !== process.env.EDITOR_CASE) continue
    await write(name, original)
    await startSampling(page)
    const openMs = await open(name)
    await page.waitForTimeout(900)
    const load = await finish(page)
    await focus()
    await page.waitForTimeout(250)
    await startSampling(page)
    if (process.env.EDITOR_PROFILE) {
      await context.cdp.send('Profiler.enable')
      await context.cdp.send('Profiler.start')
    }
    const times = []
    for (let i = 0; i < 30; i++) {
      const start = performance.now()
      await page.keyboard.press('Space')
      times.push(round(performance.now() - start))
    }
    if (process.env.EDITOR_PROFILE) await endProfile(context.cdp)
    await page.waitForTimeout(1100)
    const typing = await finish(page)
    const begin = performance.now()
    await persist()
    const saveMs = Math.round(performance.now() - begin)
    const exact = await read(name) === ' '.repeat(times.length) + original
    result[name] = { bytes: Buffer.byteLength(original), openMs, load, typing, saveMs, exact,
      keyMedian: median(times), keyP95: [...times].sort((a, b) => a - b)[28], burst: Math.round(times.reduce((a, b) => a + b)), times }
    if (!exact) throw Error('Saved text mismatch: ' + name)
  }
  return result
}

async function tabs(context) {
  const { page } = context
  const { open, write, path } = controls(context)
  const names = Array.from({ length: 20 }, (_, i) => 'item' + i + '.json')
  await Promise.all(names.map((name, i) => write(name, jsonRows(500).replace('1234', String(i)))))
  const before = await memory(context)
  await open(names[0])
  await page.waitForTimeout(900)
  const first = await memory(context)
  const batch = async () => {
    const switches = []
    for (const name of names) switches.push(await open(name))
    await page.waitForTimeout(350)
    return { ms: median(switches), memory: await memory(context) }
  }
  const loaded = await batch()
  const repeats = []
  for (let i = 0; i < 3; i++) repeats.push(await batch())
  const rapid = await page.evaluate(async ({ names, workspacePath }) => {
    const results = await Promise.all(names.map(filePath => window.electron.window.openEditor({ workspacePath, filePath })))
    return results.every(result => result.success)
  }, { names: names.slice().reverse().map(path), workspacePath: context.workspace })
  expect(rapid).toBe(true)
  const active = page.locator(panel + ' [data-editor-tab][data-active=true]')
  await expect(active).toHaveAttribute('data-editor-tab', path(names[0]))
  await expect(page.locator(panel + ' [data-editor-tab]')).toHaveCount(names.length)
  await page.evaluate(async () => {
    const buttons = [...document.querySelectorAll('[data-editor-host=embedded] .filetab-close')]
    for (const button of buttons) {
      button.click()
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
  })
  await expect(page.locator(panel)).toHaveCount(0)
  await page.waitForTimeout(1000)
  const closed = await memory(context)
  return { before, first, loaded, repeats, rapid, closed }
}

// Complete close/reopen cycles with the same paths. Watch for views,
// observers or workers retained after their document sessions are gone.
async function cycles(context) {
  const { cdp, page } = context
  const { open, write, focus } = controls(context)
  const names = Array.from({ length: 20 }, (_, i) => 'cycle-' + i + '.json')
  await Promise.all(names.map((name, i) => write(name, jsonRows(i === 0 ? 3200 : 500))))
  const count = Number(process.env.CYCLES ?? 10)
  if (!Number.isSafeInteger(count) || count < 1) throw Error('CYCLES must be a positive integer')
  const sample = async () => ({ ...await memory(context), ...await cdp.send('Memory.getDOMCounters'), workers: page.workers().length })
  const snapshots = []
  for (let round = 0; round < count; round++) {
    for (const name of names) await open(name)
    await focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+f')
    await page.locator(panel + ' input[name=search]').fill('ordinal')
    await page.keyboard.press('Escape')
    await page.evaluate(async () => {
      for (const button of document.querySelectorAll('[data-editor-host=embedded] .filetab-close')) {
        button.click()
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
    })
    await expect(page.locator(panel)).toHaveCount(0)
    await expect(page.locator('.cm-editor')).toHaveCount(0)
    await page.waitForTimeout(650)
    snapshots.push(await sample())
    if ((round + 1) % 10 === 0) console.log('Closed tabs after round', round + 1, JSON.stringify(snapshots.at(-1)))
  }
  await page.waitForTimeout(4500)
  const idle = await sample()
  expect(idle.workers).toBe(0)
  return { snapshots, idle }
}

export async function probe(context) {
  switch (context.mode) {
    case 'stress':
    case 'edit': return edit(context)
    case 'tabs': return tabs(context)
    case 'cycles': return cycles(context)
    case 'files':
    case 'watch': return files(context)
    case 'lock': return lock(context)
    case 'diff': return diff(context)
    case 'edges': return edges(context)
    case 'config': return config(context)
  }
}

// A real Windows handle can allow reads and deny the atomic replacement.
// The child only has a path to a file created for this test.
async function lock(context) {
  if (process.platform !== 'win32' || context.engine !== 'migrated') throw Error('Windows production editor required')
  const { page } = context
  const { write, read, open, focus, save, path, text } = controls(context)
  const name = 'rename-target.txt'
  async function hold() {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      '$file = [IO.File]::Open($env:JX_TEST_FILE, "Open", "Read", "ReadWrite")',
      'try { [Console]::WriteLine("ready"); [void][Console]::ReadLine() } finally { $file.Dispose() }',
    ].join('\n')
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, timeout: 15000, env: { ...process.env, JX_TEST_FILE: path(name) },
    })
    const exited = once(child, 'exit')
    const data = await Promise.race([once(child.stdout, 'data'), exited])
    if (String(data[0]).trim() !== 'ready') throw Error('Could not lock test file')
    return async () => {
      child.stdin.end('release\n')
      const [code] = await exited
      expect(code).toBe(0)
    }
  }
  await write(name, 'original')
  await open(name)
  await focus()
  await page.keyboard.insertText('first-')
  const alert = page.locator(panel + ' [role=alert]')
  const release = await hold()
  let blockedMs
  try {
    const start = performance.now()
    await page.keyboard.press('Control+s')
    await expect(alert).toBeVisible()
    blockedMs = Math.round(performance.now() - start)
    await expect(text).toContainText('first-original')
    await expect(save).toHaveAttribute('data-on', 'true')
    expect(await read(name)).toBe('original')
  } finally { await release() }
  await save.click()
  await expect(save).not.toHaveAttribute('data-on', 'true')
  await expect(alert).toHaveCount(0)
  expect(await read(name)).toBe('first-original')
  await focus()
  await page.keyboard.insertText('second-')
  const restore = await hold()
  const unlocking = new Promise(resolve => setTimeout(resolve, 80)).then(restore)
  await page.keyboard.press('Control+s')
  await unlocking
  await expect(save).not.toHaveAttribute('data-on', 'true')
  await expect(alert).toHaveCount(0)
  expect(await read(name)).toBe('second-first-original')
  return { blockedMs, draftRetained: true, unchangedOnFailure: true, explicitRetry: true, transientRetry: true }
}

// Disk writes are real. Deliver deterministic watcher notifications to avoid
// attributing a platform-specific watch interval to either text engine.
async function files(context) {
  const { app, page, workspace } = context
  const { open, write, read, text, focus, path, save } = controls(context)
  const name = '带 空格-📝.txt'
  const native = context.mode === 'watch'
  const notify = () => native ? undefined : app.evaluate(({ BrowserWindow }, change) => {
    BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes('index.html'))
      .webContents.send('filetree:changed', change)
  }, { workspacePath: workspace, changedFilePath: path(name) })
  await write(name, 'initial')
  if (native) {
    await page.reload()
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="files"]').click()
    await page.locator('[data-file-path="' + name + '"]').click()
  } else await open(name)
  await expect(text).toContainText('initial')
  await write(name, 'disk-two')
  await notify()
  await expect(text).toContainText('disk-two')
  await page.waitForTimeout(350)
  await focus()
  await page.keyboard.insertText('draft-')
  await expect(text).toContainText('draft-disk-two')
  await page.locator(panel + ' .filetab-close').click()
  const dialog = page.locator('dialog[open]')
  await expect(dialog).toContainText(name)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(text).toContainText('draft-disk-two')
  await write(name, 'external-three')
  await notify()
  await expect(page.locator(panel + ' button[title*="changed"], [data-editor-review]')).toBeVisible()
  await expect(text).toContainText('draft-disk-two')
  expect(await read(name)).toBe('external-three')
  await save.click()
  await page.waitForTimeout(650)
  const externalPreserved = await read(name) === 'external-three'
  const draftWritten = await read(name) === 'draft-disk-two'
  const conflictPrompt = await page.locator(panel + ' [role=alert]').isVisible()
  const reviewed = {}
  if (context.engine === 'migrated' && !native) {
    // The external edit may move again between inspection and confirmation.
    // Exercise both resolution paths on the built-in editor including its UI.
    const alert = page.locator(panel + ' [data-editor-conflict]')
    const confirm = alert.getByRole('button', { name: '保存审阅结果' })
    const pane = page.locator(panel + ' .cm-content')
    await expect(save).toBeDisabled()
    await page.locator(panel).getByRole('button', { name: '并排', exact: true }).click()
    await expect(pane.first()).toContainText('external-three')
    await expect(pane.last()).toContainText('draft-disk-two')
    await write(name, '\uFEFFexternal-four')
    await confirm.click()
    await expect(pane.first()).toContainText('external-four')
    await expect(pane.last()).toContainText('draft-disk-two')
    expect(await read(name)).toBe('\uFEFFexternal-four')
    reviewed.staleApprovalBlocked = true
    await pane.last().click()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText('-merged')
    await confirm.click()
    await expect(alert).toHaveCount(0)
    await expect(save).not.toHaveAttribute('data-on', 'true')
    expect(await read(name)).toBe('\uFEFFdraft-disk-two-merged')
    reviewed.savedWithUpdatedBom = true
    await focus()
    await page.keyboard.insertText('temporary-')
    await write(name, 'external-five')
    await notify()
    await page.locator(panel + ' [data-editor-review]').click()
    await expect(pane.first()).toContainText('external-five')
    await expect(pane.last()).toContainText('temporary-draft-disk-two-merged')
    await alert.locator('summary').click()
    expect(await read(name)).toBe('external-five')
    await alert.getByRole('button', { name: '放弃草稿并从磁盘重新加载' }).click()
    await expect(alert).toHaveCount(0)
    await expect(text).toHaveText('external-five')
    await expect(save).not.toHaveAttribute('data-on', 'true')
    await focus()
    await page.keyboard.press('Control+z')
    await expect(text).toHaveText('external-five')
    reviewed.discardConfirmed = true
  }
  if (await save.getAttribute('data-on')) {
    await page.locator(panel + ' .filetab-close').click()
    await dialog.getByRole('button', { name: '不保存', exact: true }).click()
  }

  // Compare cursor and undo after the view has been unmounted and mounted.
  await write('cursor.txt', 'ABCD')
  await open('cursor.txt')
  await focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.insertText('x')
  await expect(text).toContainText('AxBCD')
  await open('second.json')
  await open('cursor.txt')
  await expect(text).toContainText('AxBCD')
  await page.waitForTimeout(150)
  await page.locator(panel + ' .cm-content, ' + panel + ' .monaco-editor textarea, ' + panel + ' .native-edit-context').first().focus()
  await page.keyboard.insertText('y')
  await page.waitForTimeout(200)
  const cursor = (await text.textContent()).includes('AxyBCD')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(150)
  const normalUndo = (await text.textContent()).includes('AxBCD')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(150)
  const crossTabUndo = (await text.textContent()).includes('ABCD')
  if (context.engine === 'migrated') {
    expect({ externalPreserved, draftWritten, conflictPrompt, cursor, normalUndo, crossTabUndo })
      .toEqual({ externalPreserved: true, draftWritten: false, conflictPrompt: true, cursor: true, normalUndo: true, crossTabUndo: true })
  }
  return { cleanRefresh: true, cancelClose: true, dirtyWarning: true, ...reviewed, externalPreserved, draftWritten, conflictPrompt, cursor, normalUndo, crossTabUndo }
}

async function edges(context) {
  const { page } = context
  const { open, focus, write, persist, read, text } = controls(context)
  const result = {}
  for (const [key, sample] of Object.entries({
    utf8: '原文👨‍👩‍👧‍👦·e\u0301\r\nsecond\r\n',
    lf: 'left\nright\n', mixed: 'a\r\nb\nc\r\nd', bom: '\uFEFF正文\r\nnext', rtl: 'العربية\n日本語\nאבג',
  })) {
    const name = key + '.txt'
    await write(name, sample)
    await open(name)
    await focus()
    await page.keyboard.insertText('测试🌳')
    await persist()
    const saved = await read(name)
    result[key] = {
      byteExact: saved === (key === 'bom' ? '\uFEFF测试🌳' + sample.slice(1) : '测试🌳' + sample),
      lines: saved.split(/\r?\n/).length, crlf: saved.split('\r\n').length - 1, bom: saved.startsWith('\uFEFF'),
    }
  }
  await write('invalid.ts', 'export const broken: number = ;')
  await open('invalid.ts')
  await expect(text).toContainText('broken')
  await page.waitForTimeout(2200)
  result.tsError = await page.locator(panel + ' .squiggly-error, ' + panel + ' .cm-lintRange-error').count() > 0
  // This is a non-JSON source file with comments and trailing commas.
  await write('comments.jsonc', '{\n  // sample\n  "key": 1,\n}')
  await open('comments.jsonc')
  await page.waitForTimeout(900)
  result.jsoncColor = await text.evaluate(el => new Set([...el.querySelectorAll('span')].map(s => getComputedStyle(s).color)).size)
  result.jsoncErrors = await page.locator(panel + ' .squiggly-error, ' + panel + ' .cm-lintRange-error').count()
  if (context.engine === 'migrated') {
    for (const key of ['utf8', 'lf', 'mixed', 'bom', 'rtl']) expect(result[key].byteExact).toBe(true)
    expect(result.tsError).toBe(true)
    const grouped = 'mixed-delete.txt'
    const groupSource = 'a\r\n\n\rb'
    await write(grouped, groupSource)
    await open(grouped)
    await focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Delete')
    await page.keyboard.press('Delete')
    await persist()
    expect(await read(grouped)).toBe('a\rb')
    await page.keyboard.press('Control+z')
    await persist()
    expect(await read(grouped)).toBe(groupSource)

    const blank = 'mixed-blank.txt'
    await write(blank, 'a\rb\nc')
    await open(blank)
    await focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Home')
    await page.keyboard.press('Delete')
    await persist()
    expect(await read(blank)).toBe('a\r\r\nc')
    await page.keyboard.press('Control+z')
    await persist()
    expect(await read(blank)).toBe('a\rb\nc')
    result.mixedUndo = true
    expect(result.jsoncColor).toBeGreaterThan(1)
    expect(result.jsoncErrors).toBe(0)
    for (const [name, value] of [
      ['install.CMD', '@echo off\nset "TITLE=Hello"\necho %TITLE%'],
      ['script.PS1', 'Write-Output "hello"'],
      ['schema.prisma', 'model User {\n  id Int @id\n}'],
      ['request.gql', 'query Test { user(id: 2) { name } }'],
      ['settings.cfg', '[app]\nenabled=true'],
    ]) {
      await write(name, value)
      await open(name)
      await expect(text.locator('.cm-line span[class*="tok-"]').first(), name).toBeVisible()
    }
    result.additionalLanguages = true
    await write('worker.json', '{"value":,"data":"' + 'x'.repeat(150000) + '"}')
    await open('worker.json')
    const errors = page.locator(panel + ' .cm-lintRange-error')
    await expect(errors.first()).toBeVisible()
    await expect(text.locator('.tok-property').first()).toContainText('value')
    await focus()
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.insertText('42')
    await expect(text.locator('.tok-literal').first()).toHaveText('42')
    await expect(errors).toHaveCount(0)
    result.jsonWorker = true

    // One minified line used to produce almost 200,000 tiny changes.
    // Save and read back through the real IPC path so a stale buffer cannot pass.
    const item = '{"id":123,"label":"very long field","ok":true,"rows":[1,2,3]}'
    const compact = '[' + (item + ',').repeat(14000) + '{}]'
    const wide = 'compact.json'
    await write(wide, compact)
    await open(wide)
    await focus()
    const start = performance.now()
    await page.keyboard.press('Alt+Shift+f')
    await expect(text.locator('.cm-line').first()).toHaveText('[')
    await expect(text.locator('.cm-line').nth(1)).toHaveText('{')
    const formatMs = Math.round(performance.now() - start)
    await persist()
    const expanded = await read(wide)
    expect(JSON.stringify(JSON.parse(expanded)) === compact).toBe(true)
    await page.keyboard.press('Control+z')
    await expect(text.locator('.cm-line').first()).toContainText('very long field')
    await persist()
    expect(await read(wide) === compact).toBe(true)
    result.format = { bytes: compact.length, formatMs, roundTrip: true }
  }
  return result
}

async function config({ page, workspace, engine }) {
  await page.reload()
  const row = page.locator('.ws').filter({ hasText: 'Bench' }).first()
  await row.hover()
  await row.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('button', { name: '运行配置…', exact: true }).click()
  const view = page.locator('[data-run-config-page]')
  await view.getByRole('button', { name: '高级编辑', exact: true }).click()
  const editor = view.locator(engine === 'monaco' ? '.view-lines' : '.cm-content')
  await expect(editor).toContainText('configurations')
  await editor.click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('{broken')
  await expect(view).toContainText('JSON 无效')
  await expect(view.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  const json = JSON.stringify({ version: '0.1.0', projectName: 'Bench', projectType: 'custom',
    configurations: [{ name: 'demo', type: 'custom', request: 'launch', program: 'demo.exe' }] })
  await page.keyboard.press('Control+a')
  if (engine === 'migrated') {
    // Exercise the real paste handler without touching the system clipboard.
    await editor.evaluate((element, text) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', text)
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, json)
    await expect(editor.locator('.cm-line')).not.toHaveCount(1)
  } else {
    await page.keyboard.insertText(json)
  }
  await expect(view).not.toContainText('JSON 无效')
  await expect(editor).toContainText('demo.exe')
  await view.getByRole('button', { name: '保存', exact: true }).click()
  const confirm = view.getByRole('button', { name: '批准', exact: true })
  await confirm.click()
  await expect.poll(() => page.evaluate(async path => (await window.electron.project.readConfig(path)).data?.configurations?.[0]?.name, workspace)).toBe('demo')
  return { invalidRejected: true, savedAndRead: true }
}

async function diff(context) {
  const { workspace, page, engine } = context
  const { write, open } = controls(context)
  const git = (...args) => execFileSync('git', ['-C', workspace, ...args], { windowsHide: true })
  const name = engine === 'migrated' ? 'nested/compare.txt' : 'compare.txt'
  if (engine === 'migrated') await mkdir(join(workspace, 'nested'))
  const rows = Array.from({ length: 5000 }, (_, i) => 'unchanged line ' + (i + 1))
  const original = [...rows]
  original.splice(1, 0, 'old-first', 'old-second', 'old-third')
  const bom = engine === 'migrated' ? '\uFEFF' : ''
  await write(name, bom + original.join('\n'))
  git('init', '--quiet')
  git('add', name)
  git('-c', 'user.name=Bench', '-c', 'user.email=bench@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture')
  rows.splice(1, 0, 'new-first')
  rows.splice(4990, 1, 'new-last')
  await write(name, bom + rows.join('\n'))
  await open(name)
  if (engine === 'migrated') await expect(page.locator(panel + ' .filetab-name')).toHaveAttribute('title', name)
  const root = page.locator(panel)
  const button = name => root.getByRole('button', { name, exact: true })
  await button('与 HEAD 比较').click()
  await button('合并').click()
  const deletion = engine === 'monaco' ? '.view-lines.line-delete' : '.cm-deletedChunk'
  await expect(root.locator(deletion).first()).toContainText('old-first')
  await page.waitForTimeout(450)
  const deletedNumbers = await root.locator('.diff-deleted-line-number, .cm-original-numbers > span').allTextContents()
  await button('并排').click()
  const views = root.locator(engine === 'monaco' ? '.monaco-editor .view-lines' : '.cm-content')
  await expect(views.first()).toContainText('old-first')
  await expect(views.last()).toContainText('new-first')
  await button('下一处变更').click()
  await button('下一处变更').click()
  await page.waitForTimeout(350)
  const last = (await views.last().textContent()).includes('new-last')
  if (engine === 'migrated') {
    expect(deletedNumbers).toEqual(['2', '3', '4', '4993'])
    expect(last).toBe(true)
  }
  return { inline: true, deletedNumbers, split: true, last }
}
