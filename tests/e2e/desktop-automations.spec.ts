import { createWorkbenchTestMarket } from '../../scripts/plugins/optional-tools-test-market.mjs'
import type { Page } from '@playwright/test'
import { enableSuperAgentPlugin } from './superagent-plugin'
import { electron as desktop, expect, test, type ElectronApplication } from './fixtures/desktop-test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { dailyReviewTemplate, reminderTemplate, type AutomationsAPI } from '../../src/shared/automations'
import type { WorkspaceAPI } from '../../src/shared/ipc/workspace'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

type Host = Window & { reminderMessages?: string[]; electron: { automations: AutomationsAPI; workspace: WorkspaceAPI; system: { setLanguage(language: string): Promise<void> } } }

let market: Awaited<ReturnType<typeof createWorkbenchTestMarket>>
test.beforeAll(async () => { test.setTimeout(120_000); market = await createWorkbenchTestMarket({ superAgent: true }) })
test.afterAll(async () => { await market?.close() })
const panelFrame = (page: Page) => page.frameLocator('iframe[src="janusx-plugin://official.automations/panel.html"]')
async function launchOptionalDesktop(options: Parameters<typeof desktop.launch>[0]) {
  const profileArg = options?.args?.find(arg => arg.startsWith('--user-data-dir='))
  if (!profileArg) throw new Error('A disposable Electron profile is required')
  const environment = await market.launchEnvironment(profileArg.slice('--user-data-dir='.length))
  const app = await desktop.launch({ ...options, args: [resolve('scripts/plugins/blueprint-dev-entry.mjs'), profileArg], env: { ...options?.env, ...environment } })
  try {
    await seedIntroducedLearning(app.context())
    const page = await app.firstWindow()
    await page.waitForFunction(() => Boolean(window.electron?.plugins))
    await page.evaluate(async () => {
      const manager = window.electron.plugins
      const list = await manager.request({ type: 'list' })
      if (!list.ok) throw Error(list.code)
      const plugins = (list.data as { plugins: Array<{ manifest: { id: string }; enabled: boolean }> }).plugins
      for (const id of ['official.automations', 'official.repository']) {
        const current = plugins.find(record => record.manifest.id === id)
        if (!current) {
          const refresh = await manager.request({ type: 'catalogRefresh' })
          if (!refresh.ok) throw Error(refresh.code)
          const install = await manager.request({ type: 'installOfficial', id })
          if (!install.ok) throw Error(install.code)
        }
        if (!current?.enabled) {
          const enabled = await manager.request({ type: 'enable', id })
          if (!enabled.ok) throw Error(enabled.code)
        }
      }
    })
    return app
  } catch (error) { await app.close(); throw error }
}

async function openToolbox(page: Page) {
  const sidebar = page.locator('.workbench-sidebar-trigger[aria-expanded="false"]')
  if (await sidebar.isVisible()) await sidebar.click()
  await page.locator('[data-id="tool-menu"]:visible').first().press('Enter')
}

async function openAutomations(page: Page) {
  await openToolbox(page)
  await page.getByRole('menuitem', { name: 'Automations', exact: true }).click()
  await expect(page.locator('[data-pane-region="tools"] .automation-panel')).toBeVisible()
}

function automationTab(page: Page) {
  const id = 'extension-pane:extension:official.automations/panel:application'
  return page.locator(`[data-tab-id="${id}"], [data-pane-drag-handle="${id}"]`).filter({ visible: true })
}
async function closeAutomations(page: Page) {
  const tab = automationTab(page)
  if (await tab.getAttribute('data-pane-drag-handle')) {
    await tab.click()
    await page.locator('[role="menu"] [data-tab-close]:visible').click({ delay: 1150 })
  } else {
    await tab.hover()
    await tab.locator('[data-tab-close]').click({ delay: 1150 })
  }
}

test('the global automation editor keeps an unsaved task across workspace switches', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'janusx-automation-navigation-'))
  let application: ElectronApplication | undefined
  try {
    application = await launchOptionalDesktop({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${join(directory, 'profile')}`], env: createDesktopTestEnv(directory) })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 900))
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    for (const project of ['First project', 'Second project']) {
      const path = join(directory, project)
      await mkdir(path)
      await page.evaluate(input => (window as Host).electron.workspace.create(input), { name: project, path })
    }
    await page.reload()
    await openToolbox(page)
    await expect(page.getByRole('menuitem', { name: /Repository/i })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'Automations', exact: true }).click()
    const panel = panelFrame(page).locator('.automation-panel')
    await expect(panel).toBeVisible()
    await page.evaluate(input => window.electron.automations.save(input), { ...reminderTemplate('Initial reminder'), name: 'Global reminder' })
    await panel.getByRole('button', { name: 'Edit task', exact: true }).click()
    const name = panel.getByLabel('Task name', { exact: true })
    await name.fill('Unsaved reminder')
    for (const project of ['First project', 'Second project']) {
      await page.getByText(project, { exact: true }).filter({ visible: true }).first().click()
      await expect(name).toHaveValue('Unsaved reminder')
    }
    await openAutomations(page)
    await expect(automationTab(page)).toHaveCount(1)
    await expect(name).toHaveValue('Unsaved reminder')
    await page.locator('.workbench-dock-trigger').click()
    await expect(page.locator('[id="right-tool-rail-extension:official.repository/panel"]')).toBeVisible()
    await expect(page.locator('#right-tool-rail-automations')).toHaveCount(0)
    await page.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await page.reload()
    await openToolbox(page)
    await expect(page.getByRole('menuitem', { name: '仓库', exact: true })).toHaveCount(0)
    await page.getByRole('menuitem', { name: '自动化', exact: true }).click()
    await expect(automationTab(page)).toContainText('自动化')
  } finally {
    await application?.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('desktop card contains independently editable tasks and persists changes through IPC', async () => {
  test.setTimeout(90_000)
  const directory = await mkdtemp(join(tmpdir(), 'janusx-task-edit-'))
  let application: ElectronApplication | undefined
  try {
    application = await launchOptionalDesktop({
      args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? '.'), `--user-data-dir=${join(directory, 'profile')}`],
      // This fixture exercises automations. Keep the OfficeCLI updater out of its Electron process tree.
      env: { ...createDesktopTestEnv(directory), JANUSX_OFFICECLI_BINARY: join(directory, 'absent-officecli') },
    })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 900))
    await page.waitForFunction(() => Boolean(window.electron?.automations))
    await page.evaluate(() => window.electron.system.setLanguage('en')); await page.reload()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await enableSuperAgentPlugin(application, page)
    await page.locator('.janus-island').dblclick()
    await page.locator('.janus-island-shell').getByRole('button', { name: 'Super Agent', exact: true }).click()
    const superAgent = page.locator('[data-superagent-workspace]')
    await expect(superAgent).toBeVisible()
    await superAgent.locator('.janus-chat-input').fill('Keep this automation conversation draft')
    const card = await page.evaluate(input => window.electron.automations.save(input), { ...reminderTemplate('Original reminder'), name: 'Task editing fixture', intervalMinutes: 30 })
    await openToolbox(page)
    await page.getByRole('menuitem', { name: 'Collapse tools', exact: true }).click()
    await openAutomations(page)
    const panel = panelFrame(page).locator('.automation-panel')
    const eyes = panel.getByRole('button', { name: 'Super Agent', exact: true })
    await expect(panel).toHaveAttribute('data-island-linked', 'false')
    await expect(superAgent).toBeHidden()
    await eyes.click()
    await expect(superAgent).toBeVisible()
    await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-stage', 'collapsed')
    await expect(page.locator('.janus-island-shell .janus-chat')).not.toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toHaveAttribute('data-island-linked', 'true')
    await closeAutomations(page)
    await expect(panel).toBeHidden()
    await expect(superAgent).toBeVisible()
    await openAutomations(page)
    await expect(eyes).toBeEnabled()
    await expect(panel).toHaveAttribute('data-island-linked', 'false')
    await expect(superAgent.locator('.janus-chat-input')).toHaveText('Keep this automation conversation draft')
    await page.screenshot({ path: 'artifacts/automations/superagent-connected-desktop.png' })
    const title = panelFrame(page).getByRole('button', { name: 'Task editing fixture', exact: true })
    await title.click()
    await expect(title).toHaveAttribute('aria-expanded', 'true')
    await title.click()
    await expect(title).toHaveAttribute('aria-expanded', 'false')
    await title.click()
    await panelFrame(page).getByRole('button', { name: 'Edit task', exact: true }).click()
    await expect(panelFrame(page).getByLabel('Task name', { exact: true })).toHaveValue('Task editing fixture')
    await expect(panelFrame(page).getByLabel('Interval (minutes)', { exact: true })).toHaveValue('30')
    await panelFrame(page).getByRole('textbox', { name: 'Notification message', exact: true }).fill('Updated task reminder')
    await page.screenshot({ path: 'artifacts/automations/task-edit-desktop.png' })
    await panelFrame(page).getByRole('button', { name: 'Save task', exact: true }).click()
    await expect(title).toHaveAttribute('aria-expanded', 'true')
    let saved = await page.evaluate(async id => (await window.electron.automations.list()).find(card => card.id === id)!, card.id)
    expect(saved).toMatchObject({ name: card.name, enabled: false, intervalMinutes: 30, tasks: [{ id: 'notify', message: 'Updated task reminder' }] })
    await panelFrame(page).getByRole('button', { name: 'Edit task', exact: true }).click()
    await panelFrame(page).getByLabel('Interval (minutes)', { exact: true }).fill('45')
    await panelFrame(page).getByRole('button', { name: 'Save task', exact: true }).click()
    await expect(panelFrame(page).locator('.automation-card')).toContainText('45 minutes')
    await panelFrame(page).getByRole('button', { name: 'Add task', exact: true }).click()
    await panelFrame(page).getByRole('button', { name: 'Interval reminder', exact: true }).click()
    await panelFrame(page).getByLabel('Task name', { exact: true }).fill('Sibling task')
    await panelFrame(page).getByLabel('Notification message', { exact: true }).fill('Separate reminder')
    await panelFrame(page).getByLabel('Interval (minutes)', { exact: true }).fill('10')
    await panelFrame(page).getByRole('button', { name: 'Save task', exact: true }).click()
    await expect(panelFrame(page).locator('.automation-card')).toHaveCount(1)
    await expect(panelFrame(page).locator('.automation-task-card')).toHaveCount(2)
    await page.reload()
    saved = await page.evaluate(async id => (await window.electron.automations.list()).find(card => card.id === id)!, card.id)
    expect(saved).toMatchObject({ name: card.name, enabled: false, intervalMinutes: 45, tasks: [{ id: 'notify', message: 'Updated task reminder' }] })
    expect(await page.evaluate(async () => (await window.electron.automations.list())[1])).toMatchObject({ cardId: card.cardId, name: 'Sibling task', intervalMinutes: 10, enabled: false })
  } finally {
    await application?.close()
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep)) throw new Error('Unsafe cleanup')
    await rm(directory, { recursive: true, force: true })
  }
})

test('desktop card deletion clears its durable record and Island notification while preserving another card', async () => {
  test.setTimeout(90_000)
  const directory = await mkdtemp(join(tmpdir(), 'janusx-delete-card-'))
  let application: ElectronApplication | undefined
  try {
    application = await launchOptionalDesktop({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${join(directory, 'profile')}`], env: createDesktopTestEnv(directory) })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 900))
    await page.waitForFunction(() => Boolean(window.electron?.automations))
    await page.evaluate(() => window.electron.system.setLanguage('en')); await page.reload()
    const input = { ...reminderTemplate('Delete this reminder'), name: 'Delete card fixture', enabled: true, intervalMinutes: 30 }
    const card = await page.evaluate(input => window.electron.automations.save(input), input)
    const keep = await page.evaluate(input => window.electron.automations.save(input), { ...input, name: 'Keep card fixture', enabled: false })
    await openAutomations(page)
    const target = panelFrame(page).locator('.automation-card').filter({ has: page.getByRole('button', { name: 'Delete card fixture', exact: true }) })
    await target.getByRole('button', { name: 'Run now', exact: true }).click()
    await expect(target.locator('.automation-report')).toContainText('Delete this reminder')
    await expect(page.locator('.janus-speak-body')).toHaveText('Delete this reminder')
    await target.getByRole('button', { name: 'Delete card', exact: true }).click()
    await panelFrame(page).getByRole('dialog', { name: 'Delete “Delete card fixture”?', exact: true }).getByRole('button', { name: 'Delete card', exact: true }).click()
    await expect(target).toHaveCount(0)
    await expect(panelFrame(page).locator('.automation-card')).toHaveCount(1)
    await expect(page.locator('.janus-unread-rim')).toHaveCount(0)
    await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-speaking', 'false')
    expect(await page.evaluate(id => window.electron.automations.history(id), card.id)).toEqual([])
    expect(await page.evaluate(async () => (await window.electron.automations.list()).map(card => card.id))).toEqual([keep.id])
    await page.reload()
    await openAutomations(page)
    await expect(panelFrame(page).locator('.automation-card')).toHaveCount(1)
    await expect(panelFrame(page).locator('.automation-card')).toContainText('Keep card fixture')
    await page.screenshot({ path: 'artifacts/automations/delete-desktop.png' })
  } finally {
    await application?.close()
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep)) throw new Error('Unsafe cleanup')
    await rm(directory, { recursive: true, force: true })
  }
})

test('Island reminder tool result reaches the toolbox through desktop IPC', async () => {
  test.setTimeout(90_000)
  const directory = await mkdtemp(join(tmpdir(), 'janusx-reminder-chat-'))
  let application: ElectronApplication | undefined
  let calls = 0
  const failures: string[] = []
  const server = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!body.stream) {
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify({ id: 'health', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }))
        return
      }
      expect(body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toContain('automation_reminder')
      const first = calls++ === 0
      if (!first) expect(JSON.stringify(body.messages)).toContain('Draft ready')
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const emit = (delta: unknown, finish_reason: string | null) => response.write(`data: ${JSON.stringify({ id: 'reminder', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`)
      emit(first ? { role: 'assistant', tool_calls: [{ index: 0, id: 'reminder-call', type: 'function', function: { name: 'automation_reminder', arguments: JSON.stringify({ action: 'propose', name: 'Check phone', message: 'Check your phone', schedule: 'interval', intervalMinutes: 1 }) } }] } : { role: 'assistant', content: 'Reminder draft ready in the right panel.' }, null)
      emit({}, first ? 'tool_calls' : 'stop')
      response.end('data: [DONE]\n\n')
    } catch (error) { failures.push(String(error)); response.statusCode = 500; response.end('Fixture failed') }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    application = await launchOptionalDesktop({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${join(directory, 'profile')}`], env: createDesktopTestEnv(directory) })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 900))
    await page.waitForFunction(() => Boolean(window.electron?.automations))
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    const address = server.address() as { port: number }
    await page.evaluate(async baseURL => {
      const saved = await window.electron.llm.saveTerminalProvider('janus', { id: 'openai-compatible', name: 'Local reminder fixture', authType: 'api-key' as never,
        enabled: true, apiKey: 'fixture-key', baseURL, modelId: 'fixture-model', models: ['fixture-model'],
        extra: { protocol: 'chat-completions', chatModelLimits: { 'fixture-model': { contextWindow: 128000, maxOutputTokens: 4096 } } } })
      if (!saved.success) throw new Error(saved.error)
      await window.electron.llm.setTerminalDefault('janus', 'openai-compatible')
    }, `http://127.0.0.1:${address.port}/v1`)
    const memo = await page.evaluate(() => window.electron.memo!.create('Reminder context'))
    await page.reload()
    await page.locator('.janus-island').dblclick()
    await page.getByRole('button', { name: 'Open memo on the left', exact: true }).click()
    await expect(page.locator('.memo-panel')).toBeVisible()
    await page.getByRole('button', { name: 'Reminder context', exact: true }).click()
    await page.locator('.janus-chat-input').fill('生成一个自动化流程，每一分钟提醒我检查一下手机，以通知的形式')
    await page.locator('.janus-chat-input').press('Enter')
    await expect(page.locator('.janus-chat')).toContainText('Reminder draft ready', { timeout: 30_000 })
    expect(failures).toEqual([])
    const panel = panelFrame(page).locator('.automation-panel')
    await expect(panel).toBeVisible()
    await expect(panel).toHaveAttribute('data-island-linked', 'true')
    await expect(page.locator('.memo-panel')).toBeHidden()
    await expect(panel.getByRole('textbox', { name: 'Notification message', exact: true })).toHaveValue('Check your phone')
    await expect(panel.getByLabel('Interval (minutes)', { exact: true })).toHaveValue('1')
    expect(await page.evaluate(() => window.electron.automations.list())).toEqual([])
    const linkedChat = page.locator('.janus-island-shell')
    await expect(linkedChat).toHaveAttribute('data-tool-companion', 'parallel')
    await expect(page.locator('[data-global-tools-layout]')).toHaveAttribute('data-moving', 'false')
    await linkedChat.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
    const frame = await linkedChat.boundingBox()
    await page.getByRole('button', { name: 'Open memo on the left', exact: true }).click()
    await expect(page.locator('.memo-panel')).toBeVisible()
    expect(await linkedChat.boundingBox()).toEqual(frame)
    await expect(page.getByRole('button', { name: 'Reminder context', exact: true })).toHaveAttribute('aria-pressed', 'true')
    expect(await page.evaluate(async id => (await window.electron.memo!.list()).find(item => item.id === id), memo.id)).toMatchObject({ id: memo.id, revision: memo.revision })
    await page.locator('.memo-panel').getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.locator('.memo-panel')).toHaveCount(0)
    expect(await linkedChat.boundingBox()).toEqual(frame)
    await page.keyboard.press('Escape')
    await expect(panel.getByRole('button', { name: 'Open Island', exact: true })).toBeEnabled()
    await expect(panel).toHaveAttribute('data-island-linked', 'true')
    await expect(page.locator('.memo-panel')).toBeHidden()
    await panel.getByRole('button', { name: 'Save and enable', exact: true }).click()
    await expect(panel.locator('.automation-card')).toContainText('Check phone')
    await page.screenshot({ path: 'artifacts/automations/chat-reminder-desktop.png' })
  } finally {
    await application?.close()
    await new Promise<void>(resolve => server.close(() => resolve()))
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep)) throw new Error('Unsafe cleanup')
    await rm(directory, { recursive: true, force: true })
  }
})
test('desktop reminder runs on its minute schedule without a project and survives restart disabled', async () => {
  test.setTimeout(180_000)
  const directory = await mkdtemp(join(tmpdir(), 'janusx-reminder-desktop-')), profile = join(directory, 'profile')
  let application: ElectronApplication | undefined
  const launch = async () => {
    application = await launchOptionalDesktop({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${profile}`], env: createDesktopTestEnv(directory) })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow()
    await page.waitForFunction(() => Boolean((window as Host).electron?.automations))
    return page
  }
  try {
    let page = await launch()
    await page.evaluate(() => (window as Host).electron.system.setLanguage('en')); await page.reload()
    await openAutomations(page)
    await panelFrame(page).getByRole('button', { name: 'New card', exact: true }).click()
    await panelFrame(page).getByRole('dialog').getByLabel('Card name', { exact: true }).fill('Personal')
    await panelFrame(page).getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await panelFrame(page).getByRole('button', { name: 'Add task', exact: true }).click()
    await panelFrame(page).getByRole('button', { name: /^Interval reminder/ }).click()
    await expect(panelFrame(page).getByRole('combobox', { name: 'Project', exact: true })).toHaveCount(0)
    await panelFrame(page).getByLabel('Task name', { exact: true }).fill('Check phone')
    await panelFrame(page).getByRole('textbox', { name: 'Notification message', exact: true }).fill('Check your phone')
    await page.evaluate(() => { const host = window as Host; host.reminderMessages = []; host.electron.automations.onCompleted(run => { if (run.message) host.reminderMessages!.push(run.message) }) })
    await panelFrame(page).getByRole('button', { name: 'Save and enable', exact: true }).click()
    await expect(panelFrame(page).locator('.automation-card')).toContainText('Check phone')
    const card = await page.evaluate(async () => (await (window as Host).electron.automations.list())[0])
    expect(card).toMatchObject({ workspaceId: '', enabled: true, intervalMinutes: 1 })
    await closeAutomations(page)
    await expect(panelFrame(page).locator('.automation-panel')).toBeHidden()
    await expect.poll(() => page.evaluate(async id => (await (window as Host).electron.automations.history(id))[0]?.message, card.id), { timeout: 100_000, intervals: [1000] }).toBe('Check your phone')
    await expect.poll(() => page.evaluate(() => (window as Host).reminderMessages)).toEqual(['Check your phone'])
    await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-speaking', 'true')
    await expect(page.locator('.janus-speak-body')).toHaveText('Check your phone')
    await expect.poll(async () => (await page.locator('.janus-speak-strip').boundingBox())!.height).toBeGreaterThan(80)
    await page.screenshot({ path: 'artifacts/automations/reminder-notification-preview.png' })
    await page.getByRole('button', { name: 'Read notification: Check phone', exact: true }).click()
    const reader = page.locator('.janus-notification-center')
    await expect(reader.locator('.janus-notif-body')).toHaveText('Check your phone')
    await page.keyboard.press('Escape')
    await expect(reader).toHaveCount(0)
    await page.getByRole('button', { name: 'Ask Janus', exact: true }).press('Enter')
    await page.getByRole('button', { name: 'Notifications', exact: true }).click()
    await reader.getByRole('button', { name: 'View task', exact: true }).click()
    await expect(panelFrame(page).locator('.automation-report')).toContainText('Check your phone')
    await page.screenshot({ path: 'artifacts/automations/reminder-desktop.png', fullPage: true })
    await panelFrame(page).getByRole('button', { name: 'Edit task', exact: true }).click()
    await panelFrame(page).getByLabel('Interval (minutes)', { exact: true }).fill('30')
    await panelFrame(page).getByRole('button', { name: 'Save task', exact: true }).click()
    await expect(panelFrame(page).locator('.automation-card')).toContainText('30 minutes')
    await panelFrame(page).getByRole('switch', { name: 'Enable Check phone', exact: true }).click()
    await expect(panelFrame(page).locator('.automation-card')).toContainText('Disabled')
    await application!.close(); application = undefined; page = await launch()
    const restored = await page.evaluate(async () => (await (window as Host).electron.automations.list())[0])
    expect(restored).toMatchObject({ enabled: false, intervalMinutes: 30, nextRunAt: null })
    expect(await page.evaluate(async id => (await (window as Host).electron.automations.history(id))[0].message, card.id)).toBe('Check your phone')
  } finally {
    await application?.close()
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep)) throw new Error('Unsafe cleanup')
    await rm(directory, { recursive: true, force: true })
  }
})
test('built desktop saves a card, skips unchanged Git, reopens its panel and restores history after restart', async () => {
  test.setTimeout(120_000)
  const directory = await mkdtemp(join(tmpdir(), 'janusx-automation-desktop-')), repository = join(directory, 'repo'), profile = join(directory, 'profile')
  await mkdir(repository)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, windowsHide: true })
  git('init', '-b', 'main'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid')
  await writeFile(join(repository, 'example.ts'), 'export const value = 1\n'); git('add', '.'); git('commit', '-m', 'fixture')
  let application: ElectronApplication | undefined
  const launch = async () => {
    application = await launchOptionalDesktop({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${profile}`], env: createDesktopTestEnv(directory) })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow(); await page.waitForFunction(() => Boolean((window as Host).electron?.automations))
    return page
  }
  try {
    let page = await launch()
    const workspace = await page.evaluate(path => (window as Host).electron.workspace.create({ name: 'Automation fixture', path }), repository)
    const input = dailyReviewTemplate(workspace.id); input.tasks[1].kind = 'agent.cli'
    const card = await page.evaluate(input => (window as Host).electron.automations.save(input), input)
    await page.evaluate(id => (window as Host).electron.automations.run(id, 'desktop-fixture'), card.id)
    await expect.poll(async () => page.evaluate(async id => (await (window as Host).electron.automations.history(id))[0]?.reason, card.id)).toBe('no_changes')
    await page.evaluate(() => (window as Host).electron.system.setLanguage('en')); await page.reload()
    await page.getByText('Automation fixture', { exact: true }).filter({ visible: true }).first().click()
    await openAutomations(page)
    await expect(panelFrame(page).locator('.automation-card')).toContainText(input.name)
    await panelFrame(page).locator('.automation-task-title').click()
    await expect(panelFrame(page).locator('.automation-report')).toContainText('No new commits')
    await page.screenshot({ path: 'artifacts/automations/desktop.png', fullPage: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(panelFrame(page).locator('.automation-generate')).toHaveCount(0)
    const automation = panelFrame(page).locator('.automation-panel')
    const eye = automation.getByRole('button', { name: 'Open Island', exact: true })
    const island = page.locator('.janus-island-shell')
    await expect(island).toHaveAttribute('data-stage', 'collapsed')
    await expect(automation).toHaveAttribute('data-island-linked', 'false')
    await eye.click()
    await expect(island).toHaveAttribute('data-stage', 'expanded')
    await expect(automation).toHaveAttribute('data-island-linked', 'true')
    await expect(island).toHaveAttribute('data-tool-companion', 'parallel')
    await expect(island.locator('.janus-chat-input')).toHaveValue('')
    await expect(island.getByRole('button', { name: 'Remove Automation fixture', exact: true })).toBeVisible()
    const noOverlap = async () => {
      const main = (await island.boundingBox())!, tool = (await automation.boundingBox())!
      const actions = await island.locator('.janus-island-actions').boundingBox()
      const right = Math.max(main.x + main.width, actions ? actions.x + actions.width : 0)
      const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      return right <= viewport.width && main.y + main.height <= viewport.height && (right <= tool.x || main.y + main.height <= tool.y)
    }
    await expect.poll(noOverlap).toBe(true)
    await automation.getByRole('button', { name: 'Add task', exact: true }).click()
    await expect(island).toHaveAttribute('data-stage', 'expanded')
    await automation.getByLabel('Task name', { exact: true }).fill('Companion draft')
    await automation.locator('.automation-header h2').click()
    await page.screenshot({ path: 'artifacts/automations/island-companion-desktop.png', animations: 'disabled' })
    await page.setViewportSize({ width: 680, height: 780 })
    await expect(island).toHaveAttribute('data-tool-companion', 'stacked')
    await expect.poll(noOverlap).toBe(true)
    await expect(island.locator('.janus-chat-main')).toHaveCSS('grid-column-start', '1')
    await expect(island.locator('.janus-chat-input')).toBeVisible()
    const nameField = automation.getByLabel('Task name', { exact: true })
    await expect(nameField).toHaveValue('Companion draft')
    await expect(nameField).toBeVisible()
    expect(await nameField.evaluate(element => {
      const box = element.getBoundingClientRect()
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === element
    })).toBe(true)
    await page.screenshot({ path: 'artifacts/automations/island-companion-narrow.png', animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(island).toHaveAttribute('data-stage', 'expanded')
    await expect(automation).toHaveAttribute('data-island-linked', 'true')
    await page.mouse.click(8, 85)
    await openToolbox(page)
    await page.getByRole('menuitem', { name: 'Collapse tools', exact: true }).click()
    await expect(island).toHaveAttribute('data-stage', 'collapsed')
    await expect(automation).toHaveAttribute('data-island-linked', 'false')
    await expect(island).not.toHaveAttribute('data-tool-companion')
    await expect(page.locator('#right-tool-panel')).not.toHaveAttribute('data-island-companion')
    await expect(nameField).toHaveValue('Companion draft')
    await expect(automation).toBeHidden()
    await page.setViewportSize({ width: 1400, height: 900 })
    await openAutomations(page)
    await expect(nameField).toHaveValue('Companion draft')
    await expect(automation).toHaveAttribute('data-island-linked', 'false')
    await expect(island).toHaveAttribute('data-stage', 'collapsed')
    await eye.click()
    await expect(automation).toHaveAttribute('data-island-linked', 'true')
    await expect.poll(noOverlap).toBe(true)
    await page.evaluate(() => { document.documentElement.dataset.theme = 'planche' })
    await page.screenshot({ path: 'artifacts/automations/island-companion-planche.png', animations: 'disabled' })
    await page.mouse.click(8, 85)
    await closeAutomations(page)
    await expect(automation).toHaveCount(0)
    await application!.close(); application = undefined; page = await launch()
    expect(await page.evaluate(async id => (await (window as Host).electron.automations.history(id))[0]?.reason, card.id)).toBe('no_changes')
    expect(await page.evaluate(async id => (await (window as Host).electron.automations.run(id, 'desktop-fixture')).reason, card.id)).toBe('no_changes')
  } finally {
    await application?.close()
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep)) throw new Error('Unsafe cleanup')
    await rm(directory, { recursive: true, force: true })
  }
})
