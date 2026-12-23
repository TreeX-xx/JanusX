import { electron, expect, test, type ElectronApplication } from './fixtures/desktop-test'
import { dirname, join, resolve } from 'node:path'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { claudeConversationFixture } from '../helpers/claude-conversation-fixture'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

const binary = process.env.JANUSX_TEST_CLAUDE_BIN

test('macOS Claude terminal starts with background updates disabled', async () => {
  test.skip(process.platform !== 'darwin', 'macOS Claude update protection')
  const root = await mkdtemp(join(tmpdir(), 'janusx-claude-update-'))
  const profile = join(root, 'profile')
  const command = join(root, 'claude')
  let application: ElectronApplication | undefined
  try {
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(join(profile, 'janusx', 'config.json'), JSON.stringify({ registeredCLIs: [{ id: 'claude-code', command }] }))
    await writeFile(command, '#!/bin/sh\nprintf "%s" "$DISABLE_AUTOUPDATER" > update-guard\n', { mode: 0o755 })
    application = await electron.launch({
      args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${profile}`],
      env: { ...createDesktopTestEnv(root), CLAUDE_CONFIG_DIR: join(root, 'config'), DISABLE_AUTOUPDATER: '0' },
    })
    const page = await application.firstWindow()
    await page.waitForFunction(() => Boolean(window.electron?.terminal))
    const created = await page.evaluate(async cwd => {
      const workspace = await window.electron.workspace.create({ name: 'Claude update fixture', path: cwd })
      return window.electron.terminal.create({ id: 'claude-update', workspaceId: workspace.id, cwd, preset: 'claude', shell: '/bin/sh' })
    }, root)
    expect(created.pid).toBeGreaterThan(0)
    await expect.poll(() => readFile(join(root, 'update-guard'), 'utf8').catch(() => '')).toBe('1')
  } finally {
    await application?.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('Claude conversation-first startup confirms native folder trust entirely inline', async () => {
  test.skip(!binary || process.platform !== 'win32', 'Requires the explicitly selected native Windows Claude binary')
  const fixture = await claudeConversationFixture()
  let application: ElectronApplication | undefined
  try {
    const file = join(fixture.config, '.claude.json')
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')),
      customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] } }))
    const env = { ...fixture.env, ANTHROPIC_MODEL: 'claude-sonnet-4-6', NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', JANUSX_KNOWLEDGE_ROOT: join(fixture.root, 'knowledge') }
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
    env[pathKey] = `${dirname(binary!)};${env[pathKey] ?? ''}`
    application = await electron.launch({ args: [resolve('out/main/index.js'), `--user-data-dir=${join(fixture.root, 'profile')}`], env })
    const page = await application.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await seedIntroducedLearning(page)
    await page.evaluate(async cwd => {
      const api = (window as any).electron
      await api.system.setLanguage('en')
      const workspace = await api.workspace.create({ name: 'Claude trust fixture', path: cwd })
      await api.workspace.load(workspace.id)
    }, fixture.cwd)
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Claude trust fixture' }).first().click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Default view for new sessions', exact: true }).click()
    await page.getByRole('option', { name: 'Conversation', exact: true }).click()
    await page.locator('[data-settings-trigger]').click()
    await expect(page.locator('[data-workbench-settings]')).toBeHidden()
    await page.getByRole('button', { name: 'Claude', exact: true }).click()
    const host = page.locator('[data-agent-session]')
    const card = host.getByRole('region', { name: 'Trust this folder?' })
    await expect(card).toBeVisible({ timeout: 30000 })
    await expect(card.getByText('Claude', { exact: true })).toBeVisible()
    await expect(card.getByText(fixture.cwd.replaceAll('\\', '/'), { exact: true })).toBeVisible()
    expect(Object.keys(JSON.parse(await readFile(file, 'utf8')).projects ?? {})).toHaveLength(0)
    await expect(host.locator('.xterm')).toBeHidden()
    await card.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(host.getByText('Conversation startup is paused.')).toBeVisible()
    await host.getByRole('button', { name: 'Continue setup', exact: true }).click()
    await expect(card).toBeVisible()
    await expect(card).toHaveCSS('opacity', '1')
    await mkdir('artifacts/claude-startup', { recursive: true })
    await page.screenshot({ path: 'artifacts/claude-startup/desktop-trust-inline.png' })
    await card.getByRole('button', { name: 'Trust and continue', exact: true }).click()
    await expect(card).toHaveCount(0)
    await expect(host.getByRole('button', { name: 'Switch to terminal view', exact: true })).toBeEnabled({ timeout: 30000 })
    await expect(host.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
    const input = host.locator('[data-conversation-input]')
    await input.fill('CC_AFTER_TRUST')
    await expect(host.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
    await input.press('Enter')
    await expect(host.getByRole('region', { name: 'Conversation history', exact: true }).getByText('First CC_AFTER_TRUST final', { exact: true })).toBeVisible({ timeout: 30000 })
    await expect(host.locator('.xterm')).toBeHidden()
    expect(JSON.parse(await readFile(file, 'utf8')).projects[fixture.cwd.replaceAll('\\', '/')].hasTrustDialogAccepted).toBe(true)
  } finally {
    await application?.close()
    await promisify(execFile)(binary!, ['daemon', 'stop', '--any'], { env: fixture.env, cwd: fixture.cwd, windowsHide: true, timeout: 10000 }).catch(() => {})
    await fixture.close()
  }
})

for (const initialView of ['conversation', 'terminal'] as const) test(`history reopens a closed Claude worker in ${initialView} view with the original conversation`, async () => {
  test.skip(!binary || !['darwin', 'win32'].includes(process.platform), 'Requires a native Claude binary')
  test.setTimeout(120_000)
  const fixture = await claudeConversationFixture()
  let application: ElectronApplication | undefined
  const cwd = await realpath(fixture.cwd)
  try {
    const profile = join(fixture.root, 'profile')
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(join(profile, 'janusx', 'config.json'), JSON.stringify({ registeredCLIs: [{ id: 'claude-code', command: binary }] }))
    const settings = join(fixture.config, '.claude.json')
    await writeFile(settings, JSON.stringify({ ...JSON.parse(await readFile(settings, 'utf8')),
      customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] }, projects: { [cwd.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }))
    application = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + profile],
      env: { ...fixture.env, ELECTRON_RENDERER_URL: '', NODE_ENV: 'production', ANTHROPIC_MODEL: 'claude-sonnet-4-6', JANUSX_KNOWLEDGE_ROOT: join(fixture.root, 'knowledge') } })
    const page = await application.firstWindow()
    await page.locator('.workspace-sidebar').waitFor()
    await seedIntroducedLearning(page)
    await page.addInitScript(initialView => localStorage.setItem('janusx-conversation-launch', JSON.stringify({ version: 1, state: { initialView } })), initialView)
    const workspace = await page.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      return window.electron.workspace.create({ name: 'Claude history', path })
    }, cwd)
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Claude history' }).first().click()
    const original = await page.evaluate(async ({ cwd, workspaceId }) => {
      const terminal = window.electron.terminal
      const id = crypto.randomUUID()
      await terminal.create({ id, cwd, workspaceId, shell: window.electron.platform === 'darwin' ? '/bin/sh' : 'powershell.exe',
        preset: 'claude', initialView: 'conversation', conversationEnabled: true })
      const snapshot = (await terminal.conversation(id))!
      await terminal.conversationCommand(id, { type: 'send', controlEpoch: snapshot.controlEpoch, commandId: crypto.randomUUID(), text: 'CC_BEFORE_RESUME' })
      return { id, threadId: snapshot.threadId }
    }, { cwd, workspaceId: workspace.id })
    await expect.poll(() => page.evaluate(async id => (await window.electron.terminal.conversation(id))?.items.some(item =>
      item.type === 'agentMessage' && item.status === 'completed' && item.text.includes('CC_BEFORE_RESUME')), original.id), { timeout: 20000 }).toBe(true)
    const sessionId = await page.evaluate(async ({ cwd, threadId }) => (await window.electron.session.list({ cwd })).find(s => s.providerSessionId === threadId)!.id, { cwd, threadId: original.threadId })
    await page.evaluate(id => window.electron.terminal.kill(id), original.id)
    await page.getByRole('button', { name: 'Session history', exact: true }).click()
    const card = page.locator('[data-session-id="' + sessionId + '"]')
    await card.click()
    await page.getByRole('region', { name: 'Session reader' }).getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByRole('button', { name: 'Continue in New Session', exact: true }).click()
    await page.getByRole('button', { name: 'Resume conversation', exact: true }).click()
    const initialPane = page.locator(`[data-session-terminal] [data-session-canvas="${initialView}"]`)
    await expect(initialPane).toBeVisible()
    if (initialView === 'terminal') await page.locator('[data-session-terminal]').getByRole('button', { name: 'Switch to conversation view' }).click()
    const pane = page.locator('[data-session-terminal] [data-session-canvas="conversation"]')
    await expect(pane.getByText('CC_BEFORE_RESUME', { exact: true })).toBeVisible({ timeout: 20000 })
    const restored = (await pane.getAttribute('data-agent-session'))!
    const snapshot = () => page.evaluate(id => window.electron.terminal.conversation(id), restored)
    await expect.poll(async () => {
      const s = await snapshot()
      return [s?.connection, s?.threadId]
    }, { timeout: 25000 }).toEqual(['ready', original.threadId])
    await pane.getByRole('button', { name: 'Switch to terminal view' }).click()
    await page.getByRole('button', { name: 'Switch to conversation view' }).click()
    const input = pane.locator('[data-conversation-input]')
    await input.fill('CC_AFTER_RESUME')
    await input.press('Enter')
    await expect(pane.getByText('First CC_AFTER_RESUME final', { exact: true })).toBeVisible({ timeout: 20000 })
    const request = fixture.requests.find(row => row.marker === 'CC_AFTER_RESUME')
    expect(JSON.stringify(request?.messages)).toContain('CC_BEFORE_RESUME')
    expect((await snapshot())?.threadId).toBe(original.threadId)
  } finally {
    await application?.close()
    await promisify(execFile)(binary!, ['daemon', 'stop', '--any'], { env: fixture.env, cwd, windowsHide: true, timeout: 10000 }).catch(() => {})
    await fixture.close()
    await rm(fixture.root, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('Claude launches with both views by default and keeps one native session across both views', async () => {
  test.skip(!binary || process.platform !== 'win32', 'Requires the explicitly selected native Windows Claude binary')
  const fixture = await claudeConversationFixture()
  let application: ElectronApplication | undefined
  try {
    const env = { ...fixture.env, ANTHROPIC_MODEL: 'claude-sonnet-4-6', NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', JANUSX_KNOWLEDGE_ROOT: join(fixture.root, 'knowledge') }
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
    env[pathKey] = `${dirname(binary!)};${env[pathKey] ?? ''}`
    application = await electron.launch({ args: [resolve('out/main/index.js'), `--user-data-dir=${join(fixture.root, 'profile')}`], env })
    const page = await application.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await seedIntroducedLearning(page)
    await page.evaluate(async cwd => {
      const api = (window as any).electron
      await api.system.setLanguage('en')
      const workspace = await api.workspace.create({ name: 'Claude dual mode fixture', path: cwd })
      await api.workspace.load(workspace.id)
      await api.terminal.create({ id: 'claude-setup', workspaceId: workspace.id, cwd, preset: 'claude', shell: 'powershell' })
    }, fixture.cwd)
    const setupReplay = async () => (await page.evaluate(async () => (await (window as any).electron.terminal.replay('claude-setup')).data as string)).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\s/g, '')
    const key = (data: string) => page.evaluate(data => (window as any).electron.terminal.input('claude-setup', data), data)
    await expect.poll(setupReplay, { timeout: 20000 }).toContain('trust')
    await page.waitForTimeout(1200); await key('\x1b[B'); await page.waitForTimeout(200); await key('\r')
    await expect.poll(setupReplay).toContain('DoyouwanttousethisAPIkey')
    // The native key dialog ignores early navigation while mounting. Confirm
    // its persisted fixture-only choice before closing the setup terminal.
    await page.waitForTimeout(1500); await key('\x1b[A'); await page.waitForTimeout(200); await key('\r')
    await expect.poll(async () => JSON.parse(await readFile(join(fixture.config, '.claude.json'), 'utf8')).customApiKeyResponses?.approved ?? []).toContain('local-fixture-only')
    await expect.poll(setupReplay).toContain('forshortcuts')
    await page.evaluate(() => (window as any).electron.terminal.kill('claude-setup'))
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Claude dual mode fixture' }).first().click()
    await expect(page.getByRole('switch', { name: 'Conversation mode', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Default view for new sessions', exact: true }).click()
    await page.getByRole('option', { name: 'Conversation', exact: true }).click()
    await page.locator('[data-settings-trigger]').click()
    await expect(page.locator('[data-workbench-settings]')).toBeHidden()
    await page.getByRole('button', { name: 'Claude', exact: true }).click()
    const host = page.locator('[data-agent-session]')
    await expect(host).toBeVisible({ timeout: 30000 })
    const id = await host.getAttribute('data-agent-session')
    const state = () => page.evaluate(async id => (window as any).electron.terminal.conversation(id), id)
    await expect.poll(async () => (await state())?.connection, { timeout: 25000 }).toBe('ready')
    await expect(host.getByRole('combobox', { name: 'Message Claude' })).toBeFocused()
    expect((await state()).mode).toBe('conversation')
    await host.getByRole('button', { name: 'Switch to terminal view', exact: true }).click()
    const threadId = (await state()).threadId
    await expect.poll(async () => (await page.evaluate(async id => (await (window as any).electron.terminal.replay(id)).data as string, id)).replace(/\s/g, ''), { timeout: 15000 }).toContain('forshortcuts')
    await page.waitForTimeout(700)
    const native = host.locator('.xterm-helper-textarea')
    await native.focus(); await page.keyboard.type('CC_FIRST', { delay: 40 }); await page.keyboard.press('Enter')
    await expect.poll(async () => (await state()).items.filter((item: any) => item.type === 'agentMessage' && item.status === 'completed').length).toBe(1)
    await host.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
    const input = host.getByRole('combobox', { name: 'Message Claude' })
    await expect(input).toBeFocused()
    await expect(host.locator('.xterm')).toBeHidden()
    await expect.poll(async () => (await state()).models.length).toBeGreaterThan(0)
    const chosen = (await state()).models.find((model: any) => model.displayName === 'Sonnet')
    await input.fill('/model Sonnet')
    await host.getByRole('option').filter({ has: page.getByText(chosen.displayName, { exact: true }) }).click()
    await expect(input).toHaveValue('')
    await input.fill('/effort high')
    await host.getByRole('option', { name: 'High', exact: true }).click()
    await expect(input).toHaveValue('')
    await expect(host.getByRole('button', { name: 'Choose reasoning effort' })).toHaveText('High')
    expect(fixture.requests.filter(request => request.stream)).toHaveLength(1)
    await input.fill('CC_SECOND')
    await expect(host.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
    await input.press('Enter')
    await expect(host.getByLabel('Conversation history').getByText('First CC_SECOND final', { exact: true })).toBeVisible()
    await expect.poll(async () => (await state()).turnId).toBeNull()
    await host.getByRole('button', { name: 'Switch to terminal view', exact: true }).click()
    await expect(native).toBeFocused()
    await page.keyboard.type('CC_THIRD', { delay: 40 }); await page.keyboard.press('Enter')
    await expect.poll(async () => (await state()).items.filter((item: any) => item.type === 'agentMessage' && item.status === 'completed').length).toBe(3)
    await host.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
    await expect(input).toBeFocused()
    expect((await state()).threadId).toBe(threadId)
    for (const marker of ['CC_SECOND', 'CC_THIRD']) expect(fixture.requests.find(request => request.marker === marker && request.stream)).toMatchObject({ model: chosen.model, effort: 'high' })
    expect((await state()).items.filter((item: any) => item.type === 'userMessage').map((item: any) => item.text)).toEqual(['CC_FIRST', 'CC_SECOND', 'CC_THIRD'])
    await mkdir('artifacts/claude-dual-mode', { recursive: true })
    await page.screenshot({ path: 'artifacts/claude-dual-mode/desktop.png' })
    await host.getByRole('button', { name: 'Choose model' }).click()
    await page.screenshot({ path: 'artifacts/claude-dual-mode/desktop-model-picker.png' })
    await page.keyboard.press('Escape')
    await host.getByRole('button', { name: 'Choose reasoning effort' }).click()
    await page.screenshot({ path: 'artifacts/claude-dual-mode/desktop-effort.png' })
    await page.keyboard.press('Escape')
    for (const marker of ['CC_PLAN_CREATE', 'CC_PLAN_PROGRESS']) {
      await input.fill(marker); await input.press('Enter')
      await expect(host.getByLabel('Conversation history').getByText(`First ${marker} final`, { exact: true })).toBeVisible()
      await expect.poll(async () => (await state()).turnId).toBeNull()
    }
    const plan = host.getByRole('region', { name: 'Execution plan', exact: true }).last()
    await expect(plan).toContainText('0 / 1 completed')
    await expect(plan).toContainText('Turn ended · unfinished steps remain')
    await plan.getByRole('button').click()
    await expect(plan.getByText('Verify native todo', { exact: true })).toBeVisible()
    await expect(plan.locator('[data-state="inProgress"]')).toHaveCount(1)
    await page.screenshot({ path: 'artifacts/claude-dual-mode/desktop-plan.png' })
    await input.fill('CC_PLAN_COMPLETE'); await input.press('Enter')
    await expect.poll(async () => (await state()).plans?.at(-1)?.steps[0]?.status).toBe('completed')
    await expect.poll(async () => (await state()).turnId).toBeNull()
    await expect(plan).toContainText('1 / 1 completed')
    expect((await state()).threadId).toBe(threadId)
    await writeFile('artifacts/claude-dual-mode/desktop.json', JSON.stringify({ state: await state(), requests: fixture.requests }, null, 2))
    await page.evaluate(id => (window as any).electron.terminal.kill(id), id)
    await expect.poll(() => state()).toBeNull()
  } catch (error) {
    const page = application?.windows()[0]
    if (page && !page.isClosed()) {
      await mkdir('artifacts/claude-dual-mode', { recursive: true })
      await page.screenshot({ path: 'artifacts/claude-dual-mode/desktop-failure.png' })
      await writeFile('artifacts/claude-dual-mode/desktop-failure.txt', await page.locator('body').innerText())
      await writeFile('artifacts/claude-dual-mode/desktop-failure-requests.json', JSON.stringify(fixture.requests, null, 2))
    }
    throw error
  } finally {
    await application?.close()
    await promisify(execFile)(binary!, ['daemon', 'stop', '--any'], { env: fixture.env, cwd: fixture.cwd, windowsHide: true, timeout: 10000 }).catch(() => {})
    await fixture.close()
  }
})
