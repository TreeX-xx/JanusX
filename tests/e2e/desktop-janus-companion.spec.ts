import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { reminderTemplate } from '../../src/shared/automations'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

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
    const eyeSize = await eye.evaluate((node: HTMLElement) => [node.offsetWidth, node.offsetHeight])
    expect(eyeSize).toEqual([4, 6])
    await expect(face).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const anchor = await face.boundingBox()
    expect(anchor!.width).toBe(46)
    expect(Math.abs(anchor!.x + anchor!.width / 2 - await page.evaluate(() => innerWidth / 2))).toBeLessThan(1)
    const wordmark = page.locator('[data-settings-trigger] [role="img"]')
    const mark = figure.locator('.janus-companion-mark')
    for (const theme of ['dark', 'planche', 'white'] as const) {
      await page.evaluate(value => window.electron.theme.update(value), theme)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const brandAccent = await wordmark.evaluate(el => getComputedStyle(el, '::after').backgroundColor)
      expect(await mark.evaluate(el => getComputedStyle(el, '::after').backgroundColor)).toBe(brandAccent)
      await page.screenshot({ animations: 'disabled', path: info.outputPath(theme === 'white' ? '01-idle.png' : `idle-${theme}.png`) })
    }
    // A horizontal stroke has two distinct Y coordinates. The accent sits above the eyes.
    const strokeRows = () => mark.evaluate(el => ['::after', '::before'].map(pseudo => {
      const outline = getComputedStyle(el, pseudo).clipPath
      const ys = Array.from(outline.matchAll(/[\d.]+%\s+([\d.]+)%/g), match => Number(match[1]))
      return [...new Set(ys)].sort((a, b) => a - b)
    }))
    const restingRows = await strokeRows()
    expect(restingRows.every(rows => rows.length > 2 && rows[0] < 50 && rows.at(-1)! > 50)).toBe(true)
    await face.hover()
    await expect.poll(async () => {
      const [upper, lower] = await strokeRows()
      return upper.length === 2 && lower.length === 2 && upper[1] < 50 && lower[0] > 50
    }).toBe(true)
    const openEyeInk = await wordmark.evaluate(el => getComputedStyle(el, '::before').backgroundColor)
    await expect(eye).toHaveCSS('background-color', openEyeInk)
    await page.mouse.move(95, 500)
    await expect.poll(strokeRows).toEqual(restingRows)
    await face.click()
    const ask = page.locator('#janus-quick-ask')
    await expect(ask.getByRole('textbox')).toBeFocused()
    await expect(ask).toContainText('readConfig.ts · 第 12 行')
    await expect(ask).toHaveCSS('opacity', '1')
    await page.screenshot({ animations: 'disabled', path: info.outputPath('02-ask.png') })
    await page.keyboard.press('Escape')
    await expect(face).toBeFocused()
    await expect(reader).toBeVisible()
    await handoff.dragTo(face)
    await expect(figure).toHaveAttribute('data-pose', 'read')
    await expect(reader.getByRole('status')).toHaveText('正在阅读这处改动…')
    await page.screenshot({ animations: 'disabled', path: info.outputPath('reading.png') })
    releaseReview()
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
