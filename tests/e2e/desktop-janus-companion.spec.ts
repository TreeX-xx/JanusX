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
    await expect(wardrobe.getByRole('radio')).toHaveCount(6)
    const preview = await wardrobe.locator('.janus-companion-mark').first().boundingBox()
    const titlebarMark = await figure().locator('.janus-companion-mark').boundingBox()
    expect(preview!.width).toBeGreaterThan(titlebarMark!.width * 2)
    await wardrobe.getByLabel('背板颜色', { exact: true }).fill('#628f93')
    const custom = 'rgb(98, 143, 147)'
    const island = () => page.locator('.janus-island[data-stage=collapsed]')
    const gestures = {
      headset: ['.janus-mic-boom', 'transform', 'none', /^matrix\(/],
      bowtie: ['[data-accessory=bowtie]', 'animation-name', 'none', 'janus-tie-settle'],
      satchel: ['.janus-bag-pouch', 'animation-name', 'none', 'janus-bag-sway'],
      record: ['[data-accessory=record]', 'animation-name', 'none', 'janus-record-peek'],
      watchmaker: ['.janus-loupe', 'transform', /^matrix\(/, 'none'],
    } as const
    for (const [index, outfit] of JANUS_OUTFITS.entries()) {
      await wardrobe.getByRole('radio').nth(index).locator('..').click()
      await expect(figure()).toHaveAttribute('data-outfit', outfit)
      const accessory = figure().locator('[data-accessory]')
      if (outfit === 'original') {
        await expect(accessory).toHaveCount(0)
      } else {
        await expect(accessory).toHaveCSS('filter', 'grayscale(0.85)')
        await expect(accessory).toHaveCSS('opacity', '0.65')
        const swatch = wardrobe.locator('[data-accessory="' + outfit + '"]')
        await expect(swatch).toHaveCSS('filter', 'none')
        await expect(swatch).toHaveCSS('opacity', '1')
        const [part, property, resting, active] = gestures[outfit]
        await expect(wardrobe.locator(part)).toHaveCSS(property, active)
        await expect(figure().locator(part)).toHaveCSS(property, resting)
        await page.keyboard.press('Escape')
        await island().hover()
        await expect(island()).toHaveAttribute('data-presence', 'active')
        await expect(figure().locator(part)).toHaveCSS(property, active)
        await page.mouse.move(95, 500)
        await expect(island()).toHaveAttribute('data-presence', 'quiet')
        await expect(figure().locator(part)).toHaveCSS(property, resting)
        wardrobe = await openSettings()
      }
      await expect(figure().locator('.janus-companion-accent')).toHaveCSS('fill', custom)
    }
    await page.screenshot({path: info.outputPath('wardrobe-settings.png')})
    await page.evaluate(() => window.electron.theme.update('planche'))
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'planche')
    await expect(figure().locator('.janus-companion-accent')).toHaveCSS('fill', custom)
    await app.close()
    app = await launch()
    await seedIntroducedLearning(app.context())
    page = await app.firstWindow()
    await expect(figure()).toHaveAttribute('data-outfit', 'watchmaker')
    await expect(figure().locator('.janus-companion-accent')).toHaveCSS('fill', custom)
    const monocle = figure().locator('[data-accessory=watchmaker]')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await island().hover()
    await expect(island()).toHaveAttribute('data-presence', 'active')
    await expect(monocle.locator('.janus-loupe')).toHaveCSS('transition-duration', '0s')
    await expect(monocle.locator('.janus-loupe')).toHaveCSS('transform', 'none')
    await expect(monocle).toHaveCSS('filter', 'none')
    await expect(monocle).toHaveCSS('opacity', '1')
    await page.mouse.move(95, 500)
    await expect(island()).toHaveAttribute('data-presence', 'quiet')
    await expect(monocle).toHaveCSS('filter', 'grayscale(0.85)')
    await expect(monocle).toHaveCSS('opacity', '0.65')
    await island().dblclick()
    await expect(monocle).toBeVisible()
    await expect(monocle).toHaveCSS('filter', 'none')
    await expect(monocle).toHaveCSS('opacity', '1')
    const dock = page.locator('.janus-dock-backplate:enabled')
    await expect(dock.locator('.janus-dock-pane')).toHaveCSS('stroke', custom)
    await dock.click()
    wardrobe = await openSettings()
    await expect(wardrobe.getByRole('radio', { name: '钟表匠' })).toBeChecked()
    await wardrobe.getByRole('button', { name: '恢复主题色' }).click()
    await expect(wardrobe.getByLabel('背板颜色', { exact: true })).toHaveValue('#d43d2a')
    await expect(wardrobe.locator('.janus-companion-accent').first()).toHaveCSS('fill', 'rgb(212, 61, 42)')
    await expect(wardrobe.getByRole('button', { name: '恢复主题色' })).toBeDisabled()
    await expect.poll(() => page.evaluate(() => window.electron.theme.getPreferences())).toMatchObject({
      janusOutfit: 'watchmaker', janusBackplateColor: null,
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
      await window.electron.theme.update('white')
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
    await page.locator('.workbench-dock-trigger').click()
    await page.locator('#right-tool-rail-git').click()
    await page.getByRole('button', { name: path, exact: true }).dblclick()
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
    const wordmark = page.locator('[data-settings-trigger] [role="img"]')
    const mark = figure.locator('.janus-companion-mark')
    const pane = (await mark.locator('.janus-companion-pane').boundingBox())!
    const run = (await page.locator('.workbench-titlebar-tools [data-id=run-project]').boundingBox())!
    expect(pane.width).toBeLessThan(run.width)
    expect(pane.height).toBeLessThan(run.height)
    for (const theme of ['white', 'planche', 'dark'] as const) {
      await page.evaluate(value => window.electron.theme.update(value), theme)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const brandAccent = await wordmark.evaluate(el => getComputedStyle(el, '::after').backgroundColor)
      await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height + 8)
      await expect(mark.locator('.janus-companion-accent')).toHaveCSS('fill', brandAccent)
      await page.mouse.move(95, 500)
      await expect(mark.locator('.janus-companion-accent')).not.toHaveCSS('fill', brandAccent)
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
