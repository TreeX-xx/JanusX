import { electron, expect, test, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

const cli = process.env.JANUSX_TEST_AGY_CLI

async function openConversation(page: Page, cwd: string) {
  await page.waitForLoadState('domcontentloaded'); await seedIntroducedLearning(page)
  await page.evaluate(async cwd => {
    const api = (window as any).electron
    await api.system.setLanguage('en')
    localStorage.setItem('janusx-conversation-launch', JSON.stringify({ version: 1, state: { initialView: 'conversation' } }))
    const workspace = await api.workspace.create({ name: 'Antigravity fixture', path: cwd })
    await api.workspace.load(workspace.id)
  }, cwd)
  await page.reload()
  await page.locator('.ws').filter({ hasText: 'Antigravity fixture' }).first().click()
  const launcher = page.locator('[data-session-launcher]:visible')
  await launcher.getByRole('combobox', { name: 'Choose terminal' }).click()
  await page.getByRole('option', { name: /Antigravity/i }).click()
  await launcher.getByRole('button', { name: 'Start session' }).click()
  const host = page.locator('[data-agent-session]')
  await expect(host).toBeVisible()
  return host
}

async function closeDesktop(application: ElectronApplication | undefined) {
  if (application && process.platform === 'darwin') {
    const child = application.process()
    const exited = once(child, 'exit')
    await application.evaluate(({ app }) => { setImmediate(() => app.quit()) })
    await exited
    // Electron's macOS crash reporter can retain the test stderr after app exit.
    child.stdout?.destroy(); child.stderr?.destroy()
  } else await application?.close()
}

test('opens Antigravity from the desktop and displays a streamed turn and its exact session', async () => {
  test.skip(!cli, 'Requires an explicitly selected native Antigravity binary')
  const root = await mkdtemp(join(tmpdir(), 'JanusX agy 桌面-'))
  const cwd = join(root, 'project'), config = join(root, '.gemini', 'antigravity-cli')
  await mkdir(cwd); await mkdir(config, { recursive: true })
  await writeFile(join(config, 'settings.json'), JSON.stringify({ modelProvider: 'gemini' }))
  let release!: () => void, ask = false, submitted = ''
  let releaseQuestion!: () => void
  const questionGate = new Promise<void>(resolve => { releaseQuestion = resolve })
  const generation = new Promise<void>(resolve => { release = resolve })
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    await generation
    for (const message of request.contents ?? []) for (const part of message.parts ?? []) {
      if (part.functionResponse?.name === 'ask_question') submitted = part.functionResponse.response?.output ?? ''
    }
    const question = ask && Boolean(request.tools?.length)
    if (question) { ask = false; await questionGate }
    const part = question ? { functionCall: { name: 'ask_question', args: { questions: [{ question: 'Select an environment', options: ['Production', 'Fixture'] }] } } } :
      { text: 'Antigravity desktop fixture reply.' }
    const payload = { candidates: [{ index: 0, content: { role: 'model', parts: [part] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 40, candidatesTokenCount: 5, thoughtsTokenCount: 7, totalTokenCount: 112 } }
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: ' + JSON.stringify(payload) + '\n\n')
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('Fixture unavailable')
  let application: ElectronApplication | undefined
  try {
    const env = createDesktopTestEnv(root)
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
    env[pathKey] = dirname(cli!) + delimiter + env[pathKey]
    Object.assign(env, { GEMINI_API_KEY: 'local-fixture-only', GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:' + addr.port })
    application = await electron.launch({ args: [resolve(process.env.JANUSX_TEST_APP_ENTRY || 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')], env })
    const page = await application.firstWindow()
    const host = await openConversation(page, cwd)
    const id = await host.getAttribute('data-agent-session')
    const state = () => page.evaluate(id => (window as any).electron.terminal.conversation(id), id)
    await expect.poll(async () => (await state())?.connection, { timeout: 20000 }).toBe('ready')
    const input = host.getByRole('combobox', { name: /message/i })
    await input.fill('桌面 fixture'); await input.press('Enter')
    await expect(page.getByRole('img', { name: 'Terminal status: Running', exact: true }).first()).toBeVisible()
    release()
    await expect(host.getByText('Antigravity desktop fixture reply.', { exact: true }).first()).toBeVisible({ timeout: 15000 })
    await expect.poll(async () => (await state()).turnId).toBeNull()
    const threadId = (await state()).threadId
    expect(threadId).toMatch(/^[a-f0-9-]{36}$/)
    await expect(page.getByRole('img', { name: 'Terminal status: Idle', exact: true }).first()).toBeVisible()
    const openedPet = application.waitForEvent('window')
    await page.evaluate(() => window.electron.theme.updatePreferences({ janusDesktop: true, janusBackplateColor: '#f2eedd' }))
    const pet = await openedPet
    const face = pet.getByRole('button', { name: 'Interact with Janus' })
    await expect(face).toBeVisible()
    await expect(pet.locator('.janus-pet-badge')).toHaveCount(0)
    ask = true
    await input.fill('请询问环境'); await input.press('Enter')
    const questionForm = host.getByRole('form', { name: 'Your response is needed' })
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('janusPet=1'))!.minimize())
    await face.click()
    const quickAsk = pet.getByRole('textbox')
    await quickAsk.fill('Draft in progress')
    releaseQuestion()
    await expect(pet.locator('.janus-pet-badge')).toHaveText('1')
    await expect(pet.locator('.janus-pet-badge')).toHaveCSS('background-color', 'rgb(242, 238, 221)')
    await expect(pet.locator('.janus-pet-badge')).toHaveCSS('color', 'rgb(0, 0, 0)')
    await expect(quickAsk).toBeFocused()
    await expect(quickAsk).toHaveValue('Draft in progress')
    const notice = pet.getByRole('region', { name: 'Awaiting an answer' })
    await expect(notice).toHaveCount(0)
    await quickAsk.press('Escape')
    await expect(notice).toContainText('Select an environment')
    await notice.getByRole('button', { name: 'Later' }).click()
    await expect(notice).toHaveCount(0)
    await pet.locator('.janus-pet-badge').click()
    await notice.getByRole('button', { name: 'Answer' }).click()
    await expect(questionForm).toBeFocused()
    await questionForm.getByRole('radio', { name: 'Fixture', exact: true }).check()
    await questionForm.getByRole('button', { name: 'Submit answer' }).click()
    await expect(pet.locator('.janus-pet-badge')).toHaveCount(0)
    await expect(face.locator('.janus-companion')).toHaveAttribute('data-pose', 'idle')
    await expect.poll(() => submitted).toContain('A1: Fixture')
    await expect(page.getByRole('img', { name: 'Terminal status: Idle', exact: true }).first()).toBeVisible()
    expect((await state()).threadId).toBe(threadId)

    await page.evaluate(() => window.electron.theme.updatePreferences({ janusDesktop: false, janusBackplateColor: '#364a72' }))
    ask = true
    await input.fill('Ask again from the title bar'); await input.press('Enter')
    const titleNotice = page.getByRole('region', { name: 'Awaiting an answer' })
    const badge = page.locator('.janus-pet-badge')
    await expect(titleNotice).toContainText('Select an environment')
    const toastStack = page.locator('.agent-notification-stack')
    await expect(toastStack.getByText('Select an environment', { exact: true }).first()).toBeVisible()
    const noticeBounds = (await titleNotice.boundingBox())!
    expect((await toastStack.boundingBox())!.y).toBeGreaterThanOrEqual(noticeBounds.y + noticeBounds.height)
    const titleFace = page.locator('.janus-island[data-stage=collapsed]')
    const later = titleNotice.getByRole('button', { name: 'Later' })
    const askJanus = titleNotice.getByRole('button', { name: 'Ask Janus' })
    const quickInput = page.locator('#janus-quick-ask input')
    await later.click()
    await expect(titleNotice).toHaveCount(0)
    await expect(badge).toHaveText('1')
    await expect(titleFace).toHaveAccessibleName('View pending requests')
    await titleFace.click()
    await expect(titleNotice).toBeVisible()
    await askJanus.click()
    await expect(quickInput).toBeFocused()
    await expect(titleNotice).toHaveCount(0)
    const quickBounds = (await page.locator('#janus-quick-ask').boundingBox())!
    expect((await toastStack.boundingBox())!.y).toBeGreaterThanOrEqual(quickBounds.y + quickBounds.height)
    await quickInput.fill('Draft while waiting')
    await quickInput.press('Escape')
    await expect(titleNotice).toBeVisible()
    await later.click()
    await titleFace.press('Enter')
    await expect(titleNotice).toBeVisible()
    await later.click()

    // The explicit badge and Ask actions must win over a delayed face tap.
    await titleFace.click()
    await badge.click()
    await askJanus.click()
    // Wait past the 160 ms single-tap delay to catch a card reopening over the input.
    await page.waitForTimeout(220)
    await expect(quickInput).toBeFocused()
    await expect(quickInput).toHaveValue('Draft while waiting')
    await quickInput.press('Escape')
    await later.click()
    await titleFace.dblclick()
    await expect(page.locator('.janus-island[data-stage=expanded]')).toBeVisible()
    await page.locator('.janus-dock-backplate:enabled').click()
    await expect(badge).toBeVisible()
    await expect(titleNotice).toHaveCount(0)
    await page.getByRole('button', { name: 'Session history', exact: true }).click()
    await expect(questionForm).toBeHidden()
    await badge.click()
    const answer = titleNotice.getByRole('button', { name: 'Answer' })
    await expect(badge).toHaveCSS('background-color', 'rgb(54, 74, 114)')
    await expect(badge).toHaveCSS('color', 'rgb(255, 255, 255)')
    await page.evaluate(() => window.electron.theme.updatePreferences({ janusOutfit: 'kid', janusBackplateColor: null }))
    const backplate = page.locator('.janus-face-mini [data-outfit=kid] .janus-outfit-rear rect').first()
    await expect(badge).toHaveCSS('background-color', await backplate.evaluate(el => getComputedStyle(el).fill))
    await expect(answer).toHaveCSS('color', await titleNotice.evaluate(el => getComputedStyle(el).color))
    await expect(answer).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await answer.click()
    await expect(questionForm).toBeFocused()
    await expect(titleNotice).toHaveCount(0)
    await page.evaluate(id => (window as any).electron.terminal.kill(id), id)
    await expect.poll(state).toBeNull()
    await expect(badge).toHaveCount(0)
    await titleFace.click()
    await expect(quickInput).toBeFocused()
  } finally {
    release()
    releaseQuestion()
    await closeDesktop(application)
    server.closeAllConnections(); server.close()
    try {
      if (application) {
        const shutdown = await readFile(join(root, 'profile', 'logs', 'shutdown.log'), 'utf8')
        const diagnostics = await readFile(join(root, 'profile', 'janusx', 'logs', 'terminal.log'), 'utf8').catch(() => '')
        expect(shutdown, diagnostics.split('\n').filter(line => line.includes('cleanup failed')).join('\n')).toMatch(/"event":"exit","code":0/)
      }
    } finally { await rm(root, { recursive: true, force: true }) }
  }
})

test('Antigravity sign-in stays in the conversation through cancellation and reconnect', async () => {
  test.skip(process.platform === 'win32', 'The simulated CLI uses a Unix executable script')
  const root = await mkdtemp(join(tmpdir(), 'JanusX agy sign-in-'))
  const cwd = join(root, 'project'), bin = join(root, 'bin'), approved = join(root, 'approved')
  let application: ElectronApplication | undefined
  try {
    await mkdir(cwd); await mkdir(bin)
    await writeFile(join(bin, 'agy'), `#!/usr/bin/env node
const { existsSync } = require('node:fs');
const { createInterface } = require('node:readline');
if (process.argv.includes('--version')) { console.log('1.5.18'); process.exit(0); }
if (process.argv[2] !== 'acp') process.exit(1);
const approved = ${JSON.stringify(approved)};
const input = createInterface({ input: process.stdin });
input.on('line', line => {
  const { id, method, params } = JSON.parse(line);
  const reply = body => console.log(JSON.stringify({ jsonrpc: '2.0', id, ...body }));
  if (method === 'initialize') reply({ result: { protocolVersion: 1, authMethods: ['oauth-personal', 'oauth-business', 'gemini-api-key'].map(id => ({ id })) } });
  if (method === 'session/new') {
    if (existsSync(approved)) reply({ result: { sessionId: '4c70a9c7-cb91-40f7-9dd8-4c260a4eb797', configOptions: [] } });
    else reply({ error: { code: -32000, message: 'Authentication required' } });
  }
  if (method === 'authenticate') {
    if (params.methodId !== 'oauth-personal') { reply({ error: { code: -32603, message: 'Fixture login failed' } }); return; }
    const wait = setInterval(() => { if (existsSync(approved)) { clearInterval(wait); reply({ result: {} }); } }, 25);
    input.once('close', () => clearInterval(wait));
  }
});
`, { mode: 0o755 })
    const env = createDesktopTestEnv(root)
    env.PATH = [bin, dirname(process.execPath), env.PATH].filter(Boolean).join(delimiter)
    application = await electron.launch({ args: [resolve(process.env.JANUSX_TEST_APP_ENTRY || 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')], env })
    const page = await application.firstWindow()
    const host = await openConversation(page, cwd)
    const card = host.getByRole('region', { name: 'Sign in to Antigravity' })
    const google = card.getByRole('button', { name: 'Sign in with Google' })
    const enterprise = card.getByRole('button', { name: 'Gemini Enterprise' })
    const terminalLogin = card.getByRole('button', { name: 'Sign in from terminal' })
    const cancel = card.getByRole('button', { name: 'Cancel sign-in' })
    await expect(card).toBeVisible()
    const content = (await host.getByRole('region', { name: 'Conversation history' }).boundingBox())!
    const panel = (await card.boundingBox())!
    expect(Math.abs(panel.x + panel.width / 2 - content.x - content.width / 2)).toBeLessThan(2)
    expect(Math.abs(panel.y + panel.height / 2 - content.y - content.height / 2)).toBeLessThan(2)
    const googleBounds = (await google.boundingBox())!
    const enterpriseBounds = (await enterprise.boundingBox())!
    expect(Math.abs(googleBounds.y - enterpriseBounds.y)).toBeLessThan(2)
    expect(Math.abs(googleBounds.width - enterpriseBounds.width)).toBeLessThan(2)
    await expect(host.getByText('Authentication required', { exact: false })).toHaveCount(0)
    await expect(terminalLogin).toBeVisible()
    expect((await terminalLogin.boundingBox())!.y).toBeGreaterThan(googleBounds.y + googleBounds.height)
    await enterprise.click()
    await expect(card.getByRole('alert')).toContainText('Sign-in did not complete')
    await google.click()
    await expect(card.getByRole('status')).toContainText('Complete sign-in in your browser')
    await cancel.click()
    await expect(google).toBeEnabled()
    await google.click()
    await expect(cancel).toBeEnabled()
    await writeFile(approved, '')
    await expect(card).toHaveCount(0)
    await expect(host.getByRole('combobox', { name: /message/i })).toBeEnabled()
    const id = await host.getAttribute('data-agent-session')
    const state = await page.evaluate(id => (window as any).electron.terminal.conversation(id), id)
    expect(state).toMatchObject({ mode: 'conversation', connection: 'ready', threadId: '4c70a9c7-cb91-40f7-9dd8-4c260a4eb797' })
  } finally {
    try { await closeDesktop(application) }
    finally { await rm(root, { recursive: true, force: true }) }
  }
})
