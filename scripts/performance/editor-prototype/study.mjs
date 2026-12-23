import { expect } from '@playwright/test'
import { join } from 'node:path'
import { readdir } from 'node:fs/promises'

const host = '[data-editor-host="embedded"]'
const lines = '.view-lines .view-line, .cm-content .cm-line'
const sampleName = 'sample.docker.json'

// Same session launcher and IPC as the desktop conversation tests. Only the
// transcript producer is synthetic. Never invoke an AI CLI or load credentials.
async function stream({ app, page }) {
  await app.evaluate(({ ipcMain }) => {
    function mock(name, handler) {
      ipcMain.removeHandler(name)
      ipcMain.handle(name, handler)
    }
    mock('external-cli:detect', () => ({ installed: true, runnable: true }))
    mock('terminal:create', () => ({ pid: 123 }))
    mock('terminal:replay', () => ({ data: 'Ready> ', seq: 1 }))
    mock('terminal:conversation-snapshot', ({ sender }, { id }) => {
      const items = []
      for (let i = 0; i < 30; i++) {
        const turnId = 'request-' + i
        items.push({ turnId, id: turnId + '-q', type: 'userMessage', text: 'Check the build', status: 'completed' })
        items.push({ turnId, id: turnId + '-a', type: 'agentMessage', text: 'Build logs\n\n' + 'Task completed. '.repeat(15), status: 'completed' })
      }
      items.push({ id: 'ask', turnId: 'now', type: 'userMessage', text: 'Inspect the JSON', status: 'completed' })
      const answer = { id: 'output', turnId: 'now', type: 'agentMessage', status: 'inProgress' }
      items.push(answer)
      const snapshot = { id, engine: 'codex', revision: 1, controlEpoch: 0, mode: 'conversation', connection: 'ready',
        threadId: 'bench', turnId: 'now', approvals: [], items, capabilities: {}, models: [], truncated: false }
      const update = () => {
        snapshot.revision++
        answer.text = '[sample.docker.json](./sample.docker.json)\n\nProcessing ' + snapshot.revision + ' ' + '.'.repeat(snapshot.revision % 20)
      }
      update()
      clearInterval(globalThis.sampleTimer)
      globalThis.sampleTimer = setInterval(() => {
        if (sender.isDestroyed() || snapshot.revision > 800) return clearInterval(globalThis.sampleTimer)
        update()
        sender.send('terminal:conversation', snapshot)
      }, 50)
      return snapshot
    })
  })
  await page.evaluate(() => window.electron.system.setLanguage('en'))
  await page.reload()
  await page.locator('.ws').filter({ hasText: 'Bench' }).first().click()
  const launcher = page.locator('[data-session-launcher]:visible')
  await launcher.getByRole('combobox', { name: /Choose terminal/i }).click()
  await page.getByRole('option', { name: /Codex/i }).first().click()
  await launcher.getByRole('combobox', { name: 'Starting view' }).click()
  await page.getByRole('option', { name: /Conversation/i }).click()
  await launcher.locator('button[type="submit"]').click()
  const link = page.locator('[data-side-item="output"] a').first()
  await link.waitFor()
  return { target: link, heartbeat: '[data-side-item="output"]' }
}

// The baseline lacks terminal links. Compare file-tree clicks under identical
// PTY load, then sample direct terminal clicks separately on the migrated app.
async function pty({ page, mode, engine }) {
  const absolute = mode === 'pty-absolute' || mode === 'pty-input'
  const links = mode === 'pty-link' || absolute
  if (links && engine !== 'migrated') throw Error('Direct PTY links require the migrated app')
  await page.evaluate(() => window.electron.system.setLanguage('en'))
  await page.reload()
  await page.locator('.ws').filter({ hasText: 'Bench' }).first().click()
  const launcher = page.locator('[data-session-launcher]:visible')
  await launcher.getByRole('combobox', { name: /Choose terminal/i }).click()
  await page.getByRole('option', { name: /PowerShell/i }).first().click()
  await launcher.locator('button[type="submit"]').click()
  const rows = page.locator('.xterm-rows').first()
  await expect(rows).toContainText(/[>$#]\s*$/, { timeout: 25000 })
  let target
  if (links) {
    target = {
      async click() {
        const hasText = absolute ? /^tick-\d+ [A-Za-z]:\// : /^tick-\d+ sample\.docker\.json/
        const line = rows.locator(':scope > div').filter({ hasText }).nth(3)
        const rect = await line.boundingBox()
        if (!rect) throw Error('Missing output row')
        const x = rect.x + 115, y = rect.y + rect.height / 2
        await page.mouse.move(x, y)
        await expect(page.locator('.xterm-cursor-pointer').first()).toBeVisible()
        await page.mouse.click(x, y)
      },
    }
  } else {
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="files"]').click()
    target = page.locator('[data-file-path="sample.docker.json"]').first()
    await target.waitFor()
  }
  const input = page.locator('.xterm-helper-textarea').first()
  await input.focus()
  const command = absolute
    ? "$file = (Join-Path $PWD.Path 'sample.docker.json').Replace('\\','/'); 1..260 | ForEach-Object { Write-Output \"tick-$_ $file\"; Start-Sleep -Milliseconds 40 }"
    : '1..260 | ForEach-Object { Write-Output "tick-$_ sample.docker.json"; Start-Sleep -Milliseconds 40 }'
  await page.keyboard.insertText(command)
  await input.press('Enter')
  await expect(rows).toContainText('tick-5 ')
  return { target, heartbeat: '.xterm-rows' }
}

async function interactive(context) {
  const { page, app, mode, root, engine } = context
  const { target, heartbeat } = await (mode === 'stream' ? stream(context) : pty(context))
  await page.waitForTimeout(750)
  const warmup = process.env.WARMUP === '1'
  if (warmup) {
    const files = await readdir(join(root, 'renderer/assets'))
    const name = files.find(name => (engine === 'migrated' ? /^EditorSurface-.*\.js$/ : /^StandaloneFileEditor-.*\.js$/).test(name))
    if (!name) throw Error('Missing viewer chunk')
    await page.evaluate(async file => { await import(new URL('assets/' + file, location.href).href) }, name)
    await page.waitForTimeout(450)
  }
  await page.evaluate(({ heartbeat, host, lines, probeInput }) => {
    const stamps = []
    const tasks = []
    const observer = new PerformanceObserver(list => {
      for (const e of list.getEntries()) tasks.push([e.startTime, e.duration])
    })
    observer.observe({ type: 'longtask' })
    let prev = ''
    let start = 0
    let pointer = 0
    const result = {}
    let key = 0
    let firstText
    let focusReady
    if (probeInput) window.inputReady = new Promise(resolve => { focusReady = resolve })
    if (probeInput) document.addEventListener('keydown', event => {
      if (event.code === 'Space' && event.target.closest('.cm-content')) key = performance.now()
    }, { capture: true })
    document.addEventListener('pointermove', () => { pointer = performance.now() }, { capture: true, once: true })
    document.addEventListener('click', () => { start = performance.now() }, { capture: true, once: true })
    window.sampleResult = new Promise(resolve => {
      function tick() {
        const now = performance.now()
        const value = document.querySelector(heartbeat)?.textContent
        if (value && value !== prev) { stamps.push(now); prev = value }
        if (start) {
          const panel = document.querySelector(host)
          // The dock expands from zero width. Children can already have intrinsic
          // width while the dock still clips their entire contents.
          if (panel?.getBoundingClientRect().width) {
            result.hostMs ??= Math.round(now - start)
            const first = panel.querySelector(lines + ', [role=status] pre')
            if (first?.textContent.trim() && first.getBoundingClientRect().width) result.previewMs ??= Math.round(now - start)
            const line = panel.querySelector(lines)
            if (line?.textContent.trim() && line.getBoundingClientRect().width) {
              result.textMs ??= Math.round(now - start)
              if (probeInput && firstText === undefined) {
                firstText = line.textContent
                const editor = line.closest('.cm-content[contenteditable=true]')
                editor?.focus({ preventScroll: true })
                result.focusMs = Math.round(performance.now() - start)
                focusReady(document.activeElement === editor)
              }
              if (key && result.keyMs === undefined && line.textContent === ' ' + firstText) {
                result.keyMs = Math.round(now - key)
                result.clickToInputMs = Math.round(now - start)
              }
            }
          }
          if (now - start > 12000 || (result.textMs && now - start > result.textMs + 850)) {
            observer.disconnect()
            const gaps = stamps.slice(1).map((t, i) => t - stamps[i])
            const split = stamps.filter(t => t < start).length
            const intent = pointer && pointer < start ? pointer : start
            const point = stamps.filter(t => t < intent).length
            Object.assign(result, {
              before: split, after: stamps.length - split,
              pointerToClickMs: Math.round(start - intent),
              intentGapMs: Math.round(Math.max(0, ...gaps.slice(point - 1))),
              intentLongMs: tasks.filter(([t]) => t >= intent).map(([, d]) => Math.round(d)),
              baseGapMs: Math.round(Math.max(0, ...gaps.slice(0, point - 1))),
              maxGapMs: Math.round(Math.max(0, ...gaps.slice(split - 1))),
              longMs: tasks.filter(([t]) => t >= start).map(([, d]) => Math.round(d)),
            })
            focusReady?.(false)
            resolve(result)
            return
          }
        }
        requestAnimationFrame(tick)
      }
      tick()
    })
  }, { heartbeat, host, lines, probeInput: mode === 'pty-input' })
  await page.waitForTimeout(650)
  if (process.env.EDITOR_PROFILE) {
    await context.cdp.send('Profiler.enable')
    await context.cdp.send('Profiler.start')
  }
  // File-tree selection and opening are separate in the current workbench.
  if (mode === 'pty') await target.dblclick()
  else await target.click()
  if (mode === 'pty-input') {
    // Measure a real key while output is still flowing. Never log sample text.
    // Focus in the first editable frame to avoid two more automation round trips.
    expect(await page.evaluate(() => window.inputReady)).toBe(true)
    await page.keyboard.press('Space')
  }
  if (process.env.EDITOR_PROFILE) {
    await page.waitForFunction(({ host, lines }) => !!document.querySelector(host)?.querySelector(lines)?.textContent, { host, lines })
    const { endProfile } = await import('./scenarios.mjs')
    await endProfile(context.cdp)
  }
  const result = await page.evaluate(() => window.sampleResult)
  if (mode === 'pty-input') {
    const save = page.locator(host + ' .editor-toolbar button[data-on=true]')
    await expect(save).toHaveCount(1)
    await page.keyboard.press('Control+z')
    await expect(save).toHaveCount(0)
    expect(result.keyMs).toBeGreaterThanOrEqual(0)
    expect(result.focusMs).toBeGreaterThanOrEqual(result.textMs)
    expect(result.clickToInputMs).toBeGreaterThanOrEqual(result.focusMs)
  }
  if (mode === 'stream') await app.evaluate(() => clearInterval(globalThis.sampleTimer))
  expect(result.before).toBeGreaterThan(3)
  expect(result.after).toBeGreaterThan(4)
  expect(result.hostMs).toBeGreaterThanOrEqual(0)
  expect(result.previewMs).toBeGreaterThanOrEqual(result.hostMs)
  expect(result.textMs).toBeGreaterThanOrEqual(result.previewMs)
  await expect(page.locator(host + ' [data-editor-tab][data-active=true]')).toContainText(sampleName)
  await expect(page.locator(host + (engine === 'monaco' ? ' .monaco-editor' : ' .cm-editor')).first()).toBeVisible()
  return { warmup, ...result }
}

export async function run(context) {
  const { page, mode } = context
  page.on('pageerror', error => console.warn(error.message))
  if (mode === 'stream' || mode === 'pty' || mode === 'pty-link' || mode === 'pty-absolute' || mode === 'pty-input') return interactive(context)
  const { probe } = await import('./scenarios.mjs')
  return probe(context)
}
