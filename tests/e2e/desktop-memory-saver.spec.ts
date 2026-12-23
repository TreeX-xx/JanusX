import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { electron, expect, test, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import type { JanusChatStorageSnapshot } from '../../src/shared/ipc/janus-chat'

// Optional macOS physical footprint for the app's own Electron processes.
// Each mode gets a fresh profile. Keep hardware-dependent numbers out of test assertions.
async function sampleFootprint(application: ElectronApplication, stage: string) {
  if (process.platform !== 'darwin' || !process.env.JANUSX_MEASURE_MEMORY) return
  await delay(5000)
  for (let i = 0; i < 3; i++) {
    const processes = await application.evaluate(({ app }) => app.getAppMetrics().map(p => p.pid))
    const output = test.info().outputPath(`${stage}-${i}.json`)
    execFileSync('/usr/bin/footprint', ['--noCategories', '-f', 'bytes', '-j', output, ...processes.map(String)], { stdio: 'ignore' })
    const sample = JSON.parse(await readFile(output, 'utf8'))
    expect(sample.processes.map((p: { pid: number }) => p.pid).sort()).toEqual(processes.sort())
    await delay(500)
  }
}

async function withProfile(
  memorySaver: boolean,
  run: (app: ElectronApplication, page: Page, root: string) => Promise<void>,
  chat?: JanusChatStorageSnapshot,
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'janusx-memory-saver-')))
  let application: ElectronApplication | undefined
  try {
    const profile = join(root, 'profile')
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(join(profile, 'janusx', 'config.json'), JSON.stringify({
      memorySaver, language: 'en', updaterSettings: { autoCheck: false },
    }))
    if (chat) {
      const entry = { type: 'snapshot', version: 1, id: 'seed', parentId: null, createdAt: 1, snapshot: chat }
      await writeFile(join(profile, 'janusx', 'chat-conversations.jsonl'), JSON.stringify(entry) + '\n')
    }
    application = await electron.launch({
      args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${profile}`],
      env: createDesktopTestEnv(root),
    })
    const page = await application.firstWindow()
    await seedIntroducedLearning(page)
    await page.waitForFunction(() => typeof window.electron?.workspace?.create === 'function')
    await run(application, page, root)
  } finally {
    await application?.close()
    await rm(root, { recursive: true, force: true })
  }
}

function compilerWorkerCount(page: Page) {
  return page.workers().filter(worker => /\/ts\.worker[-.]/.test(worker.url())).length
}

function tableConversation(): JanusChatStorageSnapshot {
  return {
    version: 1, activeConversationId: 'review', conversations: [{
      id: 'review', title: 'Source review', createdAt: 1, updatedAt: 16, attachedWorkspaceIds: [], toolTraces: [],
      messages: Array.from({ length: 16 }, (_, i) => ({
        id: String(i), timestamp: i + 1, role: i % 2 ? 'assistant' : 'user',
        content: i % 2 ? [
          '## Review ' + i, '', '| File | Status | Duration |', '| --- | --- | --- |',
          ...Array.from({ length: 50 }, (_, j) => `| Source ${j} | Passed | ${i + j} ms |`),
          '', 'Summary for review ' + i,
        ].join('\n') : 'Please review the checks for component ' + i,
      })),
    }],
  }
}

for (const memorySaver of [false, true]) {
  const mode = memorySaver ? 'on' : 'off'
  test(`file selection and editing with memory saver ${mode}`, () => withProfile(memorySaver, async (application, page, root) => {
    const project = join(root, 'project')
    await mkdir(project)
    await writeFile(join(project, 'example.ts'), 'export const sample = 42\n')
    await page.evaluate(path => window.electron.workspace.create({ path, name: 'Project' }), project)
    await page.reload()
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="files"]').click()
    const row = page.locator('[data-file-path="example.ts"]')
    await expect(row).toBeVisible()
    expect(await page.locator('html').evaluate(el => el.hasAttribute('data-memory-saver'))).toBe(memorySaver)
    // Chromium omits local file:// modules from its resource timing entries.
    const debuggerSession = await page.context().newCDPSession(page)
    let loaded = false
    debuggerSession.on('Debugger.scriptParsed', ({ url }) => { if (/\/EditorSurface-.*\.js/.test(url)) loaded = true })
    await debuggerSession.send('Debugger.enable')
    expect(loaded).toBe(false)
    await sampleFootprint(application, 'files')
    await row.click()
    await expect(row).toHaveAttribute('data-selected', 'true')
    if (!memorySaver) await expect.poll(() => loaded).toBe(true)
    await sampleFootprint(application, 'selected')
    expect(loaded).toBe(!memorySaver)
    await expect(page.locator('[data-editor-tab]')).toHaveCount(0)

    await row.dblclick()
    const editor = page.locator('[data-editor-host="embedded"] .cm-editor')
    await expect(editor).toBeVisible()
    await expect.poll(() => loaded).toBe(true)
    await debuggerSession.detach()
    await expect(page.locator('[data-editor-tab][data-active="true"]')).toContainText('example.ts')
    await page.mouse.move(24, 80)
    const lines = editor.locator('.cm-content')
    await expect(lines).toContainText('sample')
    const compilerWorkers = () => compilerWorkerCount(page)
    const tokenColors = () => lines.locator('.cm-line').first().locator('span[class*="tok-"]').evaluateAll(
      tokens => new Set(tokens.map(token => getComputedStyle(token).color)).size,
    )
    await expect.poll(compilerWorkers).toBe(0)
    await expect.poll(tokenColors).toBeGreaterThan(1)
    await lines.locator('.cm-line span[class*="tok-"]').first().click({ timeout: 5000 })
    await page.keyboard.press('End')
    await page.keyboard.insertText(' // pending')
    await expect(lines).toContainText('pending')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('const broken = ;')
    const markers = editor.locator('.cm-lintRange-error')
    if (!memorySaver) await expect(markers.first()).toBeVisible()
    else await expect(markers).toHaveCount(0)
    await sampleFootprint(application, 'editing')
    await page.evaluate(value => window.electron.theme.updatePreferences({ memorySaver: value }), !memorySaver)
    await expect.poll(() => page.locator('html').evaluate(el => el.hasAttribute('data-memory-saver'))).toBe(!memorySaver)
    await expect.poll(compilerWorkers).toBe(0)
    await expect.poll(tokenColors).toBeGreaterThan(1)
    await expect(lines).toContainText('pending')
    if (memorySaver) await expect(markers.first()).toBeVisible()
    else await expect(markers).toHaveCount(0)
    await sampleFootprint(application, 'toggled-while-editing')
    expect(compilerWorkers()).toBe(0)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    await expect(lines).not.toContainText('broken')
    // Enter is a separate undo event on some platforms.
    for (let i = 0; i < 2 && (await lines.textContent())?.includes('pending'); i++) {
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    }
    await expect(lines).not.toContainText('pending')
    await expect(lines).toContainText('sample')
    await page.reload()
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    expect(await page.locator('html').evaluate(el => el.hasAttribute('data-memory-saver'))).toBe(!memorySaver)
  }))

  test(`reading a table-heavy chat with memory saver ${mode}`, () => withProfile(memorySaver, async (application, page) => {
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    await page.reload()
    await page.locator('.janus-island').dblclick()
    const chat = page.locator('.janus-chat-view:visible')
    await expect(chat.locator('[data-live-tail]')).toContainText('Summary for review 15')
    const messages = chat.locator('[data-history-key]')
    if (memorySaver) await expect.poll(() => messages.count()).toBeLessThan(12)
    else await expect(messages).toHaveCount(16)
    await sampleFootprint(application, 'chat')
    await test.info().attach('chat-rendering', {
      body: JSON.stringify({ mountedMessages: await messages.count(), elements: await chat.locator('*').count() }),
      contentType: 'application/json',
    })
  }, tableConversation()))
}

test('lightweight JavaScript diffs preserve find, edits and saving when memory saver changes', () => withProfile(true, async (application, main, root) => {
  const project = join(root, 'scripts')
  const filePath = join(project, 'sample.jsx')
  await mkdir(project)
  await writeFile(filePath, 'export const before = 1\n')
  execFileSync('git', ['init', '-q', project])
  execFileSync('git', ['-C', project, 'add', 'sample.jsx'])
  execFileSync('git', ['-C', project, '-c', 'user.name=JanusX', '-c', 'user.email=test@localhost', 'commit', '-qm', 'Baseline'])
  await writeFile(filePath, 'export const after = 2\n')
  await main.evaluate(path => window.electron.workspace.create({ path, name: 'Scripts' }), project)
  const opened = await main.evaluate(params => window.electron.window.openEditor(params), { filePath, workspacePath: project, floating: true })
  expect(opened.success).toBe(true)
  const editorWindows = () => application.windows().filter(window => window.url().includes('editorWindow=1'))
  await expect.poll(() => editorWindows().length).toBe(1)
  const page = editorWindows()[0]
  const host = page.locator('[data-editor-host="floating"]')
  await expect(host.locator('.cm-content')).toContainText('after')
  const compare = page.getByRole('button', { name: 'Compare with HEAD', exact: true })
  if (!await compare.isVisible()) await host.getByRole('button', { name: 'More file actions' }).click()
  await compare.click({ timeout: 5000 })
  const modified = host.locator('.cm-merge-b .cm-content')
  await expect(modified).toContainText('after')
  const token = modified.locator('.cm-line span[class*="tok-"]').first()
  await token.click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f')
  const find = host.locator('.cm-search:visible')
  await expect(find).toBeVisible()
  await page.keyboard.press('Escape')
  await token.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' // saved')
  await expect(modified).toContainText('saved')
  expect(compilerWorkerCount(page)).toBe(0)
  await main.evaluate(() => window.electron.theme.updatePreferences({ memorySaver: false }))
  await expect.poll(() => compilerWorkerCount(page)).toBe(0)
  await expect(modified).toContainText('saved')
  await host.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => readFile(filePath, 'utf8')).toContain('saved')
}))
