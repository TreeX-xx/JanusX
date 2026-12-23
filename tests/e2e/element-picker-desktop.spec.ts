import { electron, test, expect, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import type { ConversationReference } from '../../src/shared/conversation-context'

async function closeTestApp(application: ElectronApplication | undefined) {
  if (!application) return
  const child = application.process()
  const deadline = setTimeout(() => child.kill('SIGKILL'), 10000)
  try {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      await application
        .evaluate(({ app }) => {
          setImmediate(() => app.quit())
        })
        .catch(() => {})
      await exited
    }
  } finally {
    clearTimeout(deadline)
    // macOS Crashpad can keep Playwright's pipes open after the desktop process exits.
    child.stdout?.destroy()
    child.stderr?.destroy()
  }
  expect(child.exitCode).toBe(0)
}

// A real guest, sandboxed editor frame, preload and main-window draft; no model credentials.
test('picks a repeated button into a Janus draft from a browser and sandboxed HTML preview', async () => {
  test.setTimeout(100000)
  const root = await mkdtemp(join(tmpdir(), 'janusx-element-pick-'))
  const workspace = join(root, 'project'),
    file = join(workspace, 'cards.html')
  await mkdir(workspace)
  const content =
    '<!doctype html><meta charset="utf-8"><style>button{width:88px;height:34px}section{padding:6px}</style><!-- 产品 🧪 -->\r\n' +
    '<section id="basic"><button>Buy</button></section>\r\n<section id="pro"><button onclick="this.dataset.clicked=1">Buy</button></section>'
  await writeFile(file, content)
  const server = createServer(async (_req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(await readFile(file))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const url = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/'
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: [resolve(process.env.JANUSX_E2E_ENTRY || 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')],
      env: createDesktopTestEnv(root),
    })
    const main = await app.firstWindow()
    await expect(main.locator('.workspace-sidebar')).toBeVisible()
    await main.evaluate(async (cwd) => {
      await window.electron.system.setLanguage('en')
      await window.electron.workspace.create({ name: 'Picker project', path: cwd })
    }, workspace)
    await seedIntroducedLearning(main)
    await main.reload()
    await main.locator('.ws').filter({ hasText: 'Picker project' }).first().click()
    await main.locator('button[data-id="tool-menu"]').click()
    await main.locator('button[data-id="browser"]').click()
    const address = main.getByRole('textbox', { name: 'Address bar' })
    await address.fill(url)
    await address.press('Enter')
    const deliveries: ConversationReference[] = []
    await main.exposeFunction('recordElement', (reference: ConversationReference) => deliveries.push(reference))
    await main.evaluate(() =>
      window.electron.elementPicker!.onDelivery(({ reference }) => (window as any).recordElement(reference)),
    )
    const selectJanus = async (page: Page) => {
      const select = page.getByRole('combobox', { name: 'Target conversation' })
      await expect(select).toBeVisible()
      await select.click()
      await page.getByRole('option', { name: /Janus/i }).first().click()
    }
    await selectJanus(main)
    const clickNative = async () => {
      await expect
        .poll(() =>
          app!.evaluate(
            ({ webContents }, url) =>
              webContents
                .getAllWebContents()
                .find((w) => w.getURL() === url)
                ?.debugger.isAttached(),
            url,
          ),
        )
        .toBe(true)
      await app!.evaluate(async ({ webContents }, url) => {
        const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
        const { x, y } = await guest.executeJavaScript(
          "(()=>{const r=document.querySelector('#pro button').getBoundingClientRect();return {x:Math.round(r.x+10),y:Math.round(r.y+10)}})()",
        )
        guest.focus()
        guest.sendInputEvent({ type: 'mouseMove', x, y })
        await new Promise((done) => setTimeout(done, 100))
        guest.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
        guest.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
      }, url)
    }
    await main.getByRole('button', { name: 'Pick element', exact: true }).click()
    await clickNative()
    await expect.poll(() => deliveries.length).toBe(1)
    const first = deliveries[0]
    expect(first.kind).toBe('element')
    const metadata = JSON.parse(await readFile(first.path, 'utf8'))
    expect(metadata.selector).toContain('section#pro')
    expect(metadata.ancestors).toEqual(
      expect.arrayContaining([expect.objectContaining({ tag: 'section', id: 'pro' })]),
    )
    expect(metadata.bounds.width).toBe(88)
    expect(metadata.computedStyle.height).toBe('34px')
    expect((await readFile(first.screenshotPath!)).byteLength).toBeGreaterThan(100)
    expect(
      await app.evaluate(
        ({ webContents }, url) =>
          webContents
            .getAllWebContents()
            .find((w) => w.getURL() === url)!
            .executeJavaScript("document.querySelector('#pro button').dataset.clicked"),
        url,
      ),
    ).toBeUndefined()
    await expect(main.locator('[data-reference-id="' + first.id + '"]')).toHaveCount(1)

    // Moving the native guest to another window must keep the target workbench draft.
    const popped = app.waitForEvent('window')
    await main.getByRole('button', { name: 'Pop out to standalone window' }).click()
    const browserWindow = await popped
    await selectJanus(browserWindow)
    await browserWindow.getByRole('button', { name: 'Pick element', exact: true }).click()
    await clickNative()
    await expect.poll(() => deliveries.length).toBe(2)
    await selectJanus(browserWindow)
    await browserWindow.getByRole('button', { name: 'Pick element', exact: true }).click()
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, url) =>
            webContents
              .getAllWebContents()
              .find((w) => w.getURL() === url)
              ?.debugger.isAttached(),
          url,
        ),
      )
      .toBe(true)
    await app.evaluate(({ webContents }, url) => {
      const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      guest.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
      guest.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    }, url)
    await expect(browserWindow.getByRole('button', { name: 'Pick element', exact: true })).toBeVisible()
    expect(deliveries).toHaveLength(2)

    const opened = app.waitForEvent('window')
    await main.evaluate(
      ({ file, workspace }) =>
        window.electron.window.openEditor({ filePath: file, workspacePath: workspace, floating: true }),
      { file, workspace },
    )
    const editor = await opened
    const frame = editor.frameLocator('iframe[data-preview-frame]')
    await expect(frame.locator('#pro button')).toHaveText('Buy')
    await editor.getByRole('radio', { name: 'Split', exact: true }).click()
    await editor.getByRole('button', { name: 'Preview options' }).click()
    await editor.getByRole('combobox', { name: 'Preview zoom' }).click()
    await editor.getByRole('option', { name: '50%', exact: true }).click()
    await editor.getByRole('button', { name: 'Disable scripts' }).click()
    await editor.keyboard.press('Escape')
    await expect(editor.locator('iframe[data-preview-frame]')).not.toHaveAttribute('sandbox', /allow-scripts/)
    await selectJanus(editor)
    await editor.getByRole('button', { name: 'Pick element', exact: true }).click()
    await expect(frame.locator('[popover]:popover-open')).toHaveCount(1)
    await editor.keyboard.press('Escape')
    await expect(frame.locator('[popover]:popover-open')).toHaveCount(0)
    expect(deliveries).toHaveLength(2)
    await selectJanus(editor)
    await editor.getByRole('button', { name: 'Pick element', exact: true }).click()
    await expect(frame.locator('[popover]:popover-open')).toHaveCount(1)
    const local = await frame.locator('#pro button').evaluate((el) => el.getBoundingClientRect().toJSON())
    const view = await editor.locator('iframe[data-preview-frame]').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, sx: r.width / el.offsetWidth, sy: r.height / el.offsetHeight }
    })
    await editor.mouse.click(
      view.x + (local.x + local.width / 2) * view.sx,
      view.y + (local.y + local.height / 2) * view.sy,
    )
    await expect.poll(() => deliveries.length).toBe(3)
    expect(JSON.parse(deliveries[2].quote!).page).toBe(file)
    expect(JSON.parse(deliveries[2].quote!).selector).toContain('section#pro')
    expect(await frame.locator('#pro button').getAttribute('data-clicked')).toBeNull()
    await expect(frame.locator('[popover]:popover-open')).toHaveCount(0)
    await expect(main.locator('[data-reference-id="' + deliveries[2].id + '"]')).toHaveCount(1)
    expect(JSON.parse(deliveries[2].quote!).bounds.width).toBeCloseTo(44)
    await expect(editor.locator('.cm-editor .cm-selectionBackground').first()).toBeVisible()
    await editor.locator('.cm-content').focus()
    await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString()))
      .toBe('<button onclick="this.dataset.clicked=1">Buy</button>')
    await editor.screenshot({ path: test.info().outputPath('picked-html-source.png') })

    // An external HTML document uses srcDoc. Its opaque sandbox still supports selection.
    const loose = join(root, 'loose.html')
    await writeFile(loose, content)
    await main.evaluate(
      ({ loose, workspace }) =>
        window.electron.window.openEditor({ filePath: loose, workspacePath: workspace, floating: true }),
      { loose, workspace },
    )
    const fallback = editor.locator('iframe[data-preview-frame][srcdoc]').last()
    await expect(fallback).toBeVisible()
    const fallbackFrame = fallback.contentFrame()
    await expect(fallbackFrame.locator('#basic button')).toHaveText('Buy')
    await selectJanus(editor)
    await editor.getByRole('button', { name: 'Pick element', exact: true }).click()
    await expect(fallbackFrame.locator('[popover]:popover-open')).toHaveCount(1)
    const handle = await app.browserWindow(editor)
    await handle.evaluate((win) => win.webContents.debugger.detach())
    await handle.dispose()
    await expect(fallbackFrame.locator('[popover]:popover-open')).toHaveCount(0)
    expect(deliveries).toHaveLength(3)
    await selectJanus(editor)
    await editor.getByRole('button', { name: 'Pick element', exact: true }).click()
    await expect(fallbackFrame.locator('[popover]:popover-open')).toHaveCount(1)
    await fallbackFrame.locator('#basic button').click({ force: true })
    await expect.poll(() => deliveries.length).toBe(4)
    expect(JSON.parse(deliveries[3].quote!).selector).toContain('section#basic')
  } finally {
    try {
      await closeTestApp(app)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((done) => server.close(() => done()))
      await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
  }
})

test('a real Codex session edits the picked card and reloads the running page', async () => {
  const bin = process.env.JANUSX_TEST_CODEX_BIN
  test.skip(!bin, 'Requires an explicitly selected local Codex executable')
  test.setTimeout(90000)
  const { hookCliFixture } = await import('../helpers/hook-cli-fixture')
  const fixture = await hookCliFixture({ codexElementEditProbe: true })
  const { realpath } = await import('node:fs/promises')
  const { dirname, delimiter } = await import('node:path')
  const workspace = await realpath(fixture.cwd),
    file = join(workspace, 'cards.html')
  await writeFile(
    file,
    '<!doctype html>\n<section id="basic"><button>Buy</button></section>\n<section id="pro"><button>Buy</button></section>\n',
  )
  const server = createServer(async (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
    res.end(await readFile(file))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const url = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/'
  const profile = join(fixture.root, 'profile')
  await mkdir(join(profile, 'janusx'), { recursive: true })
  await writeFile(
    join(profile, 'janusx', 'config.json'),
    JSON.stringify({ language: 'en', agentApprovalMode: 'auto-run' }),
  )
  await writeFile(
    join(fixture.env.CODEX_HOME!, 'config.toml'),
    [
      'model="gpt-6.2-astra"',
      'model_provider="local"',
      'check_for_update_on_startup=false',
      'approval_policy="never"',
      '[features]',
      'plugins=false',
      '[model_providers.local]',
      'name="Fixture"',
      'base_url="' + fixture.url + '/v1"',
      'wire_api="responses"',
      'requires_openai_auth=false',
      '[projects.' + JSON.stringify(workspace) + ']',
      'trust_level="trusted"',
    ].join('\n'),
  )
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: [resolve(process.env.JANUSX_E2E_ENTRY || 'out/main/index.js'), '--user-data-dir=' + profile],
      env: {
        ...fixture.env,
        PATH: dirname(bin!) + delimiter + fixture.env.PATH,
        NODE_ENV: 'production',
        ELECTRON_RENDERER_URL: '',
        JANUSX_KNOWLEDGE_ROOT: join(fixture.root, 'knowledge'),
      },
    })
    const main = await app.firstWindow()
    await expect(main.locator('.workspace-sidebar')).toBeVisible()
    await seedIntroducedLearning(main)
    await main.evaluate(async (cwd) => {
      localStorage.setItem(
        'janusx-conversation-launch',
        JSON.stringify({ version: 1, state: { initialView: 'conversation' } }),
      )
      await window.electron.system.setLanguage('en')
      await window.electron.workspace.create({ name: 'Live cards', path: cwd })
    }, workspace)
    await main.reload()
    await main.locator('.ws').filter({ hasText: 'Live cards' }).first().click()
    const launcher = main.locator('[data-session-launcher]:visible')
    await launcher.getByRole('combobox', { name: /Choose terminal/i }).click()
    await main.getByRole('option', { name: /Codex/i }).first().click()
    await launcher.getByRole('combobox', { name: 'Starting view' }).click()
    await main.getByRole('option', { name: 'Conversation', exact: true }).click()
    await launcher.locator('button[type=submit]').click()
    const host = main.locator('[data-agent-session]').first()
    await expect(host).toBeVisible()
    await expect(async () => {
      const trust = host.getByRole('button', { name: 'Trust and continue', exact: true })
      if (await trust.isVisible()) await trust.click()
      expect(
        await main.evaluate(
          async (id) => (await window.electron.terminal.conversation(id!))?.connection,
          await host.getAttribute('data-agent-session'),
        ),
      ).toBe('ready')
    }).toPass({ timeout: 25000 })
    const composer = host.locator('[data-conversation-input]')
    await composer.fill('Rename only this button to Subscribe.')
    await main.locator('button[data-id="tool-menu"]').click()
    await main.locator('button[data-id="browser"]').click()
    const address = main.getByRole('textbox', { name: 'Address bar' })
    await address.fill(url)
    await address.press('Enter')
    const dest = main.getByRole('combobox', { name: 'Target conversation' })
    await expect(dest.locator('option:checked')).toHaveText(/Codex/i)
    await main.getByRole('button', { name: 'Pick element', exact: true }).click()
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, url) =>
            webContents
              .getAllWebContents()
              .find((w) => w.getURL() === url)
              ?.debugger.isAttached(),
          url,
        ),
      )
      .toBe(true)
    await app.evaluate(async ({ webContents }, url) => {
      const w = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      const point = await w.executeJavaScript(
        "(()=>{const r=document.querySelector('#pro button').getBoundingClientRect();return {x:r.x+5,y:r.y+5}})()",
      )
      w.focus()
      w.sendInputEvent({ type: 'mouseMove', ...point })
      await new Promise((done) => setTimeout(done, 100))
      w.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point })
      w.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point })
    }, url)
    await expect(composer.locator('[data-reference-id]')).toHaveCount(1)
    await composer.press('Enter')
    await expect
      .poll(
        () => fixture.responseRequests.some((r) => r.input.includes('section#pro') && r.input.includes('input_image')),
        { timeout: 25000 },
      )
      .toBe(true)
    await expect
      .poll(() => readFile(file, 'utf8'), { timeout: 15000 })
      .toContain('<section id="pro"><button>Subscribe</button>')
    await main.getByRole('button', { name: 'Reload', exact: true }).click()
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, url) =>
            webContents
              .getAllWebContents()
              .find((w) => w.getURL() === url)
              ?.executeJavaScript("Array.from(document.querySelectorAll('button'), x=>x.textContent)"),
          url,
        ),
      )
      .toEqual(['Buy', 'Subscribe'])
    const session = (await host.getAttribute('data-agent-session'))!
    await main.evaluate((id) => window.electron.terminal.kill(id), session)
    await expect.poll(() => main.evaluate((id) => window.electron.terminal.conversation(id), session)).toBeNull()
  } finally {
    try {
      await closeTestApp(app)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((done) => server.close(() => done()))
      await fixture.close()
      await rm(fixture.root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
  }
})
