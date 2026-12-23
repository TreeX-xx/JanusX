import { electron, expect, test, type ElectronApplication } from './fixtures/desktop-test'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { reminderTemplate } from '../../src/shared/automations'
import { JANUS_OUTFITS } from '../../src/shared/ipc/theme'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

test('appearance settings dress the live titlebar and restore its backplate after a restart', async ({}, info) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'janus-wardrobe-')))
  const launch = () => electron.launch({
    args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(directory, 'profile')],
    env: createDesktopTestEnv(directory),
  })
  let app: ElectronApplication | undefined
  try {
    app = await launch()
    await seedIntroducedLearning(app.context())
    let page = await app.firstWindow()
    await page.locator('[data-settings-trigger]').waitFor()
    await page.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await page.reload()
    const figure = () => page.locator('.janus-island .janus-face-mini .janus-companion')
    const openSettings = async () => {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-workbench-settings] [data-tab=appearance]').click()
      return page.getByRole('region', { name: 'Janus 形象' })
    }
    await expect(figure()).toHaveAttribute('data-outfit', 'original')
    let wardrobe = await openSettings()
    await expect(wardrobe.getByRole('radio')).toHaveCount(4)
    const preview = await wardrobe.locator('.janus-companion-mark').first().boundingBox()
    const titlebarMark = await figure().locator('.janus-companion-mark').boundingBox()
    expect(preview!.width).toBeGreaterThan(titlebarMark!.width * 2)
    await wardrobe.getByLabel('背板颜色', { exact: true }).fill('#628f93')
    const custom = 'rgb(98, 143, 147)'
    const island = () => page.locator('.janus-island[data-stage=collapsed]')
    const gestures = {
      tree: ['.janus-fir-star', 'fill', 'rgb(117, 122, 114)', 'rgb(255, 227, 155)'],
      kid: ['.janus-outfit-front-surface', 'fill', null, 'rgb(250, 244, 228)'],
      asuka: ['.janus-pilot-sync-line', 'stroke-dashoffset', '22px', '0px'],
    } as const
    for (const outfit of JANUS_OUTFITS) {
      const card = wardrobe.locator('[data-janus-outfit-preview="' + outfit + '"]')
      await card.click()
      await expect(figure()).toHaveAttribute('data-outfit', outfit)
      if (outfit === 'original') {
        await expect(figure().locator('.janus-companion-accent')).toHaveCSS('fill', custom)
        continue
      }
      const rear = figure().locator('.janus-outfit-rear')
      const [selector, property, resting, active] = gestures[outfit]
      const part = figure().locator(selector)
      await expect(figure().locator('.janus-companion-accent')).toHaveCount(0)
      await expect(rear).toHaveCSS('opacity', '0')
      await expect(card.locator('.janus-outfit-rear')).toHaveCSS('opacity', '1')
      await expect(card.locator(selector)).toHaveCSS(property, active)
      await page.keyboard.press('Escape')
      await expect(wardrobe).not.toBeVisible()
      await expect(island()).toBeVisible()
      await island().focus()
      await expect(island()).toHaveAttribute('data-presence', 'active')
      await expect(rear).toHaveCSS('opacity', '1')
      await expect(rear.locator('path, rect').first()).toHaveCSS('fill', custom)
      await expect(part).toHaveCSS(property, active)
      await island().blur()
      await page.mouse.move(95, 500)
      await expect(rear).toHaveCSS('opacity', '0')
      if (resting) await expect(part).toHaveCSS(property, resting)
      else await expect(part).not.toHaveCSS(property, active)
      wardrobe = await openSettings()
    }
    await wardrobe.locator('[data-janus-outfit-preview=asuka]').hover()
    await expect(wardrobe.locator('[data-janus-outfit-preview=asuka] .janus-outfit-rear')).toHaveCSS('opacity', '1')
    await wardrobe.screenshot({ path: info.outputPath('wardrobe-settings.png') })
    await page.evaluate(() => window.electron.theme.update('planche'))
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'planche')
    await app.close()
    app = await launch()
    await seedIntroducedLearning(app.context())
    page = await app.firstWindow()
    await expect(figure()).toHaveAttribute('data-outfit', 'asuka')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await island().focus()
    const rear = figure().locator('.janus-outfit-rear')
    await expect(rear).toHaveCSS('transition-duration', '0s')
    await expect(rear).toHaveCSS('opacity', '1')
    await expect(rear.locator('path').first()).toHaveCSS('fill', custom)
    await island().blur()
    await page.mouse.move(95, 500)
    await expect(rear).toHaveCSS('opacity', '0')
    await island().dblclick()
    await expect(figure().locator('.janus-outfit-front-surface')).toHaveCSS('fill', 'rgb(189, 61, 53)')
    await expect(rear).toHaveCSS('visibility', 'hidden')
    const dock = page.locator('.janus-dock-backplate:enabled')
    await expect(dock).toHaveAttribute('data-outfit', 'asuka')
    await expect(dock.locator('g path').first()).toHaveCSS('fill', custom)
    await dock.click()
    wardrobe = await openSettings()
    await expect(wardrobe.getByRole('radio', { name: 'EVA 明日香' })).toBeChecked()
    await wardrobe.getByRole('button', { name: '恢复默认配色' }).click()
    await expect(wardrobe.getByLabel('背板颜色', { exact: true })).toHaveValue('#492934')
    await expect(wardrobe.getByRole('button', { name: '恢复默认配色' })).toBeDisabled()
    const kid = wardrobe.getByRole('radio', { name: '怪盗基德' })
    await expect(kid).toBeEnabled()
    await kid.focus()
    await expect(wardrobe.locator('[data-janus-outfit-preview=kid] .janus-outfit-rear')).toHaveCSS('opacity', '1')
    await expect.poll(() => page.evaluate(() => window.electron.theme.getPreferences())).toMatchObject({
      janusOutfit: 'asuka', janusBackplateColor: null,
    })
  } finally {
    await app?.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('Janus receives the open Git patch by drag or quick ask and keeps its title-bar anchor', async ({}, info) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'janus-companion-')))
  const project = join(directory, 'workspace-kit')
  const path = 'src/config/readConfig.ts'
  const original = [
    'export interface Config {', '  name: string', '  timeout?: number', '  retries?: number', '}', '',
    'export function readConfig(input: Config) {', '  const defaults = { timeout: 5000, retries: 3 }', '',
    '  return {', '    name: input.name,', '    timeout: input.timeout || defaults.timeout,',
    '    retries: input.retries || defaults.retries,', '  }', '}', '',
  ].join('\n')
  await mkdir(join(project, 'src', 'config'), { recursive: true })
  const git = (...args: string[]) => execFileSync('git', args, { cwd: project, encoding: 'utf8' })
  git('init', '-b', 'main')
  await writeFile(join(project, path), original)
  git('add', '.')
  git('-c', 'user.name=Janus', '-c', 'user.email=janus@example.invalid', 'commit', '-qm', 'Read project defaults')
  await writeFile(join(project, path), original.replaceAll(' || ', ' ?? '))
  git('add', path)
  const diff = git('diff', '--cached', '--', path)
  const questions: { question: string; diff: string; file: string; version: string }[] = []
  const reply = 'timeout 和 retries 改用 ?? 读取默认值。显式传入 0 时会保留 0，只有 null 或 undefined 才会回退到项目默认值。'
  const draft = '保留配置中显式指定的零值'
  let releaseReview!: () => void
  const firstReview = new Promise<void>(resolve => { releaseReview = resolve })
  const provider = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    const message = body.messages?.findLast((item: { role: string }) => item.role === 'user')?.content
    let content = 'OK'
    if (typeof message === 'string' && message.startsWith('{')) {
      const question = JSON.parse(message)
      questions.push(question)
      if (questions.length === 1) await firstReview
      content = question.question === '起草提交说明' ? draft : reply
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ id: 'review', object: 'chat.completion', model: 'fixture-model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] }))
  })
  await new Promise<void>(done => provider.listen(0, '127.0.0.1', done))
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--force-device-scale-factor=2', '--user-data-dir=' + join(directory, 'profile')], env: createDesktopTestEnv(directory) })
    const child = app.process()
    child.once('exit', () => { child.stdout?.destroy(); child.stderr?.destroy() })
    await seedIntroducedLearning(app.context())
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    await page.waitForFunction(() => Boolean(window.electron?.workspace))
    await page.evaluate(async ({ project, baseURL }) => {
      await window.electron.system.setLanguage('zh-CN')
      await window.electron.theme.updatePreferences({ theme: 'white', followSystemTheme: false, memorySaver: false })
      await window.electron.workspace.create({ name: 'workspace-kit', path: project })
      const saved = await window.electron.llm.saveTerminalProvider('janus', { id: 'openai-compatible', name: 'Local fixture',
        authType: 'api-key' as never, enabled: true, apiKey: 'fixture-key', baseURL, modelId: 'fixture-model', models: ['fixture-model'],
        extra: { protocol: 'chat-completions' } })
      if (!saved.success) throw new Error(saved.error)
      await window.electron.llm.setTerminalDefault('janus', 'openai-compatible')
    }, { project, baseURL: `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1` })
    await page.reload()
    await page.locator('.workspace-sidebar .ws').filter({ hasText: 'workspace-kit' }).click()
    const face = page.locator('.janus-island[data-stage="collapsed"]')
    const figure = face.locator('.janus-companion')
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="git"]').click()
    await page.getByRole('button', { name: path, exact: true }).click()
    const reader = page.getByTestId('git-diff-detail')
    const handoff = reader.getByRole('button', { name: '递给 Janus' })
    await expect(handoff).toBeEnabled()
    await expect(reader).toContainText('+    timeout: input.timeout ?? defaults.timeout,')
    await page.mouse.move(95, 500)
    await expect(figure).toHaveAttribute('data-pose', 'idle')
    const eye = figure.locator('.janus-companion-lids i').first()
    const eyeOpenness = () => eye.evaluate(el => {
      const { height, width } = getComputedStyle(el)
      return parseFloat(height) / parseFloat(width)
    })
    await expect(face).toHaveAttribute('data-presence', 'quiet')
    await expect(eye).toBeVisible()
    await expect.poll(eyeOpenness).toBeLessThan(.5)
    await expect(face).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const anchor = (await face.boundingBox())!
    expect(anchor.width).toBe(46)
    expect(anchor.height).toBe(44)
    expect(anchor.x).toBe((await page.locator('.workbench-titlebar-end').boundingBox())!.x)
    expect(anchor.x + anchor.width).toBeLessThan((await page.locator('.workbench-titlebar-tools').boundingBox())!.x)
    const mark = figure.locator('.janus-companion-mark')
    const pane = (await mark.locator('.janus-companion-pane').boundingBox())!
    const run = (await page.locator('.workbench-titlebar-tools [data-id=run-project]').boundingBox())!
    expect(pane.width).toBeLessThan(run.width)
    expect(pane.height).toBeLessThan(run.height)
    for (const theme of ['white', 'planche', 'dark'] as const) {
      await page.evaluate(value => window.electron.theme.update(value), theme)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      // The wordmark has its own color. The active companion uses the shell accent.
      const shellAccent = await page.evaluate(() => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--shell-accent)'
        document.body.append(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        return color
      })
      await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height + 8)
      await expect(mark.locator('.janus-companion-accent')).toHaveCSS('fill', shellAccent)
      await page.mouse.move(95, 500)
      await expect(mark.locator('.janus-companion-accent')).not.toHaveCSS('fill', shellAccent)
      await page.screenshot({ animations: 'disabled', path: info.outputPath(theme === 'white' ? '01-idle.png' : `idle-${theme}.png`) })
    }
    const gazeY = () => figure.locator('.janus-companion-gaze').evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).f)
    await expect(mark.locator('.janus-companion-accent')).toBeVisible()
    // Approach through the workspace without touching the titlebar or the hit target.
    await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height + 8)
    await expect(figure).toHaveAttribute('data-pose', 'listen')
    await expect(face).toHaveAttribute('data-presence', 'active')
    await expect.poll(eyeOpenness).toBeGreaterThan(1.5)
    await expect(mark.locator('.janus-companion-accent')).toHaveCSS('opacity', '1')
    await expect.poll(gazeY).toBeLessThan(-.2)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('listening.png') })
    await page.mouse.move(95, 500)
    await expect(figure).toHaveAttribute('data-pose', 'idle')
    await face.click()
    const ask = page.locator('#janus-quick-ask')
    await expect(ask.getByRole('textbox')).toBeFocused()
    await expect(ask).toContainText('readConfig.ts · 第 12 行')
    await expect(ask).toHaveCSS('opacity', '1')
    await page.screenshot({ animations: 'disabled', path: info.outputPath('02-ask.png') })
    await page.keyboard.press('Escape')
    await expect(face).toBeFocused()
    await expect(reader).toBeVisible()
    await handoff.hover()
    await page.mouse.down()
    try {
      await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2, { steps: 8 })
      await expect(figure).toHaveAttribute('data-pose', 'receive')
      await expect(figure).toHaveAttribute('data-direction', '-1')
    } finally { await page.mouse.up() }
    await expect(figure).toHaveAttribute('data-pose', 'read')
    await expect.poll(gazeY).toBeGreaterThan(0)
    await expect(reader.getByRole('status')).toHaveText('正在阅读这处改动…')
    await page.screenshot({ animations: 'disabled', path: info.outputPath('reading.png') })
    releaseReview()
    await expect(figure).toHaveAttribute('data-pose', 'done')
    await page.screenshot({ animations: 'disabled', path: info.outputPath('done.png') })
    await expect(reader.getByRole('status')).toHaveText(reply)
    expect(questions).toEqual([expect.objectContaining({ question: '解释改动', file: path, version: 'index', diff })])
    await reader.getByRole('button', { name: 'readConfig.ts:12' }).click()
    await expect(reader.locator('[data-janus-reference=true]')).toContainText('timeout')
    await expect(figure).not.toHaveAttribute('data-pose', 'done')
    await page.mouse.move(95, 500)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('03-review.png') })
    await face.press('Enter')
    await ask.getByRole('button', { name: '起草提交说明' }).click()
    await expect(reader.getByRole('status')).toHaveText(draft)
    expect(git('diff', '--cached', '--', path)).toBe(diff)
    expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1')
    await page.keyboard.press('Escape')
    await expect(reader).toHaveCount(0)
    await page.keyboard.press('Escape')
    const reminder = await page.evaluate(input => window.electron.automations.save(input),
      { ...reminderTemplate('请查看配置变更后再提交。'), name: '配置复核', enabled: false })
    await page.evaluate(id => window.electron.automations.run(id, 'companion-preview'), reminder.id)
    const card = face.locator('.janus-speak-strip')
    await expect(card).toContainText('请查看配置变更后再提交。')
    await expect(figure).toHaveAttribute('data-pose', 'attention')
    expect(await face.boundingBox()).toEqual(anchor)
    await page.screenshot({ animations: 'disabled', path: info.outputPath('04-notice.png') })
  } finally {
    releaseReview()
    await app?.close()
    provider.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('desktop placement, quick ask, drag and recall share the real workbench', async ({}, info) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'janus-desktop-pet-')))
  const launch = () => electron.launch({
    args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(directory, 'profile')],
    env: createDesktopTestEnv(directory),
  })
  let app: ElectronApplication | undefined
  try {
    app = await launch()
    await seedIntroducedLearning(app.context())
    let page = await app.firstWindow()
    await page.locator('[data-settings-trigger]').waitFor()
    await page.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await page.reload()
    await page.locator('[data-settings-trigger]').click()
    await page.locator('[data-workbench-settings] [data-tab=appearance]').click()
    const wardrobe = page.getByRole('region', { name: 'Janus 形象' })
    await wardrobe.getByLabel('桌面大小').selectOption('128')
    await wardrobe.locator('[data-janus-outfit-preview=tree]').click()
    await page.keyboard.press('Escape')
    const menu = async () => {
      // Native menus are outside Playwright's DOM. Exercise the actual menu template and command.
      await app!.evaluate(({ Menu }) => {
        Menu.prototype.popup = function () {
          if (this.items.length !== 1 || !['放到桌面', '收回顶栏'].includes(this.items[0].label)) throw new Error('Unexpected menu')
          this.items[0].click()
        }
      })
    }
    await menu()
    const surfaceReady = app.waitForEvent('window')
    await page.locator('.janus-island[data-stage=collapsed]').click({ button: 'right' })
    let surface = await surfaceReady
    const face = () => surface.getByRole('button', { name: '与 Janus 互动' })
    const input = () => surface.getByRole('textbox')
    await expect(face()).toBeVisible()
    await expect(face()).toHaveCSS('width', '128px')
    await expect(face().locator('.janus-companion')).toHaveAttribute('data-outfit', 'tree')
    await expect.poll(() => surface.evaluate(() => window.innerWidth)).toBe(128)
    const rear = face().locator('.janus-outfit-rear')
    const star = face().locator('.janus-fir-star')
    await face().hover()
    await expect(rear).toHaveCSS('opacity', '1')
    await expect(star).toHaveCSS('fill', 'rgb(255, 227, 155)')
    await expect(input()).toHaveCount(0)
    await surface.mouse.move(-40, -40)
    await expect(rear).toHaveCSS('opacity', '0')
    await expect(star).toHaveCSS('fill', 'rgb(117, 122, 114)')
    await face().click()
    await expect(input()).toBeFocused()
    await input().fill('保留这句话')
    await input().press('Escape')
    await expect(input()).toHaveCount(0)
    await face().press('Enter')
    await expect(input()).toHaveValue('保留这句话')
    await input().press('Escape')
    const bounds = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
      .find(win => win.webContents.getURL().includes('janusPet=1'))!.getBounds())
    const before = await bounds()
    // Feed a captured pointer drag. screenX/Y are native desktop coordinates.
    const gesture = { isPrimary: true, pointerId: 1, button: 0, clientX: 50, clientY: 50 }
    await face().evaluate((node, { gesture, before }) => {
      node.setPointerCapture = () => {}
      for (const [event, delta] of [['pointerdown', 0], ['pointermove', -40], ['pointerup', -40]] as const) {
        node.dispatchEvent(new PointerEvent(event, { ...gesture, bubbles: true, screenX: before.x + 50 + delta, screenY: before.y + 50 + delta }))
      }
    }, { gesture, before })
    await expect.poll(bounds).toMatchObject({ x: before.x - 40, y: before.y - 40, width: 128, height: 128 })
    await expect(input()).toHaveCount(0)
    await expect(face().locator('.janus-companion')).toHaveAttribute('data-behavior', 'land')
    await face().click()
    await expect(input()).toHaveValue('保留这句话')
    await input().press('Enter')
    await expect(page.locator('.janus-island[data-stage=expanded]')).toBeVisible()
    await expect(page.locator('.janus-island').getByText('保留这句话', { exact: true }).first()).toBeVisible()
    const saved = await bounds()
    await app.close()
    app = await launch()
    await seedIntroducedLearning(app.context())
    await expect.poll(() => app!.windows().some(w => w.url().includes('janusPet=1'))).toBe(true)
    surface = app.windows().find(w => w.url().includes('janusPet=1'))!
    page = app.windows().find(w => !w.url().includes('janusPet=1'))!
    await expect(face()).toBeVisible()
    await expect.poll(bounds).toEqual(saved)
    await surface.screenshot({ path: info.outputPath('desktop-pet.png') })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('janusPet=1'))!.minimize())
    await menu()
    await face().click({ button: 'right' })
    await expect.poll(() => surface.isClosed()).toBe(true)
    await expect.poll(() => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false)
    await expect(page.locator('.janus-island[data-stage=collapsed]')).toBeVisible()
  } finally {
    await app?.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('a local character restores across windows and keeps each official dock design', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'janus-custom-character-')))
  const launch = () => electron.launch({
    args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(directory, 'profile')],
    env: createDesktopTestEnv(directory),
  })
  let app: ElectronApplication | undefined
  try {
    app = await launch()
    await seedIntroducedLearning(app.context())
    let page = await app.firstWindow()
    await page.locator('[data-settings-trigger]').waitFor()
    await page.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await page.reload()
    const island = () => page.locator('.janus-island[data-stage=collapsed]')
    const dock = () => page.locator('.janus-dock-backplate:enabled')
    const openWardrobe = async () => {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-workbench-settings] [data-tab=appearance]').click()
      return page.getByRole('region', { name: 'Janus 形象' })
    }
    const officialDesigns = async () => {
      const designs = []
      for (const outfit of JANUS_OUTFITS) {
        await page.evaluate(id => window.electron.theme.updatePreferences({ janusOutfit: id }), outfit)
        await expect(dock()).toHaveAttribute('data-outfit', outfit)
        designs.push(await dock().locator('svg').evaluate(el => ({
          artwork: el.outerHTML, fills: [...el.querySelectorAll('path,rect')].map(p => getComputedStyle(p).fill),
        })))
      }
      return designs
    }
    await island().dblclick()
    const official = await officialDesigns()
    expect(new Set(official.map(mark => mark.artwork)).size).toBe(4)
    await dock().click()
    let wardrobe = await openWardrobe()
    const upload = async (button: ReturnType<typeof page.getByRole>, file: Parameters<import('@playwright/test').FileChooser['setFiles']>[0]) => {
      const choice = page.waitForEvent('filechooser')
      await button.click()
      await (await choice).setFiles(file)
    }
    // Two 4×4 WebP frames, 400 ms each, authored for this playback test.
    const animation = Buffer.from('UklGRsAAAABXRUJQVlA4WAoAAAACAAAAAwAAAwAAQU5JTQYAAAAAAAAAAABBTk1GSAAAAAAAAAAAAAMAAAMAAJABAABWUDggMAAAANABAJ0BKgQABAABQCYloAJ0ugH4AAOwAP7y63/82BXNc+/3/9Lg/S4P0uD/0pAAAEFOTUZEAAAAAAAAAAAAAwAAAwAAkAEAAFZQOCAsAAAAkAEAnQEqBAAEAAFAJiWgAnS6AAOYAP7wUx/o+uEWRl/+xm/+ej/89H+oYAA=', 'base64')
    await upload(wardrobe.getByRole('button', { name: '添加形象' }), { name: '我的猫.webp', mimeType: 'image/webp', buffer: animation })
    await expect(wardrobe.getByLabel('形象名称')).toHaveValue('我的猫')
    await wardrobe.getByRole('button', { name: '预览展开后的卡片' }).click()
    await expect(wardrobe.locator('.janus-custom-dock-mark')).toBeVisible()
    await wardrobe.getByRole('button', { name: '保存并使用' }).click()
    const selected = wardrobe.getByRole('radio', { name: '我的猫' })
    await expect(selected).toBeChecked()
    const id = await selected.inputValue()
    await page.keyboard.press('Escape')
    await island().hover()
    await expect(island().locator('[data-janus-image]')).toHaveAttribute('data-janus-image', 'base')
    const displayedFrame = () => island().locator('picture').evaluate(el =>
      el.querySelector('img')!.currentSrc === el.querySelector('source')!.srcset)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(displayedFrame).toBe(true)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect.poll(displayedFrame).toBe(false)
    await island().dblclick()
    await expect(dock().locator('.janus-custom-dock-mark')).toBeVisible()
    const accent = await dock().evaluate(el => getComputedStyle(el).getPropertyValue('--janus-backplate-color').trim())
    expect(accent).toMatch(/^#[a-f0-9]{6}$/)
    await page.evaluate(() => window.electron.theme.updatePreferences({ janusBackplateColor: '#5588aa' }))
    await expect(dock()).toHaveCSS('--janus-backplate-color', '#5588aa')
    await page.evaluate(() => window.electron.theme.updatePreferences({ janusBackplateColor: null }))
    await expect(dock()).toHaveCSS('--janus-backplate-color', accent)
    expect(await officialDesigns()).toEqual(official)
    await dock().click()
    wardrobe = await openWardrobe()
    await wardrobe.getByText('我的猫', { exact: true }).click()
    await wardrobe.getByRole('button', { name: '编辑此形象' }).click()
    await wardrobe.getByText('自定义动作（可选）').click()
    for (const key of ['hover', 'play', 'land', 'request']) {
      const row = wardrobe.locator(`[data-outfit-action="${key}"]`)
      await upload(row.getByRole('button', { name: '上传图片' }), { name: key + '.webp', mimeType: 'image/webp', buffer: animation })
      await row.getByRole('button', { name: '试播' }).click()
      await expect(wardrobe.locator(`[data-janus-image="${key}"]`).first()).toBeVisible()
    }
    await wardrobe.getByRole('button', { name: '保存并使用' }).click()
    await expect(wardrobe.getByRole('button', { name: '编辑此形象' })).toBeVisible()
    await app.close()
    app = await launch()
    await seedIntroducedLearning(app.context())
    page = await app.firstWindow()
    await expect(island().locator('.janus-companion')).toHaveAttribute('data-outfit', id)
    await island().hover()
    await expect(island().locator('[data-janus-image=hover] img')).toBeVisible()
    await island().click()
    await expect(page.locator('.janus-face-mini [data-janus-image=play]')).toBeVisible()
    await expect(page.locator('.janus-face-mini [data-janus-image=play]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    wardrobe = await openWardrobe()
    const surfaceReady = app.waitForEvent('window')
    await wardrobe.getByRole('button', { name: '放到桌面' }).click()
    const surface = await surfaceReady
    const pet = surface.locator('.janus-desktop-face')
    await expect(pet.locator('.janus-companion')).toHaveAttribute('data-outfit', id)
    await pet.getByRole('button').first().press('ArrowRight')
    await expect(pet.locator('[data-janus-image=land] img')).toBeVisible()
    await wardrobe.getByRole('button', { name: '编辑此形象' }).click()
    await wardrobe.getByText('自定义动作（可选）').click()
    await wardrobe.locator('[data-outfit-action=hover]').getByRole('button', { name: '移除' }).click()
    await wardrobe.getByRole('button', { name: '保存并使用' }).click()
    await pet.getByRole('button').first().hover()
    await expect(pet.locator('[data-janus-image=base] img')).toBeVisible()
    await wardrobe.getByRole('button', { name: '编辑此形象' }).click()
    await wardrobe.getByRole('button', { name: '删除形象' }).click()
    await wardrobe.getByRole('button', { name: '确认删除形象' }).click()
    await expect(wardrobe.getByRole('radio', { name: '常用' })).toBeChecked()
    await expect(wardrobe.getByRole('radio', { name: '我的猫' })).toHaveCount(0)
    await expect(pet.locator('.janus-companion')).toHaveAttribute('data-outfit', 'original')
  } finally {
    await app?.close()
    await rm(directory, { recursive: true, force: true })
  }
})
