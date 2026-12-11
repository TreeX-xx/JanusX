import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { electron, expect, test, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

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

async function withProfile(memorySaver: boolean, run: (app: ElectronApplication, page: Page, root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'janusx-memory-saver-'))
  let application: ElectronApplication | undefined
  try {
    const profile = join(root, 'profile')
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(join(profile, 'janusx', 'config.json'), JSON.stringify({
      ...(memorySaver && { memorySaver }), language: 'en', updaterSettings: { autoCheck: false },
    }))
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

for (const memorySaver of [false, true]) {
  const mode = memorySaver ? 'on' : 'off'
  test(`file selection and editing with memory saver ${mode}`, () => withProfile(memorySaver, async (application, page, root) => {
    const project = join(root, 'project')
    await mkdir(project)
    await writeFile(join(project, 'example.ts'), 'export const sample = 42\n')
    await page.evaluate(path => window.electron.workspace.create({ path, name: 'Project' }), project)
    await page.reload()
    await page.getByRole('button', { name: 'Expand right tool panel' }).click()
    const files = page.locator('[data-rail-tool="files"]')
    await expect(files).toBeVisible()
    if (await files.getAttribute('data-visual-active') !== 'true') await files.click()
    const row = page.locator('[data-file-path="example.ts"]')
    await expect(row).toBeVisible()
    expect(await page.locator('html').evaluate(el => el.hasAttribute('data-memory-saver'))).toBe(memorySaver)
    const editorLoaded = () => page.evaluate(() => typeof self.MonacoEnvironment?.getWorker === 'function')
    expect(await editorLoaded()).toBe(false)
    await sampleFootprint(application, 'files')
    await row.click()
    await expect(row).toHaveAttribute('data-selected', 'true')
    if (!memorySaver) await expect.poll(editorLoaded).toBe(true)
    await sampleFootprint(application, 'selected')
    expect(await editorLoaded()).toBe(!memorySaver)

    await row.dblclick()
    const editor = page.locator('[data-editor-host="embedded"] .monaco-editor')
    await expect(editor).toBeVisible()
    await expect(editor.locator('.view-lines')).toContainText('sample')
    await sampleFootprint(application, 'editing')
    await page.evaluate(value => window.electron.theme.updatePreferences({ memorySaver: value }), !memorySaver)
    await expect.poll(() => page.locator('html').evaluate(el => el.hasAttribute('data-memory-saver'))).toBe(!memorySaver)
    await expect(editor.locator('.view-lines')).toContainText('sample')
    await page.reload()
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    expect(await page.locator('html').evaluate(el => el.hasAttribute('data-memory-saver'))).toBe(!memorySaver)
  }))

  test(`reading a table-heavy chat with memory saver ${mode}`, () => withProfile(memorySaver, async (application, page) => {
    await expect(page.locator('.workspace-sidebar')).toBeVisible()
    await page.evaluate(() => window.electron.janusChat.save({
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
    }))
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
  }))
}
