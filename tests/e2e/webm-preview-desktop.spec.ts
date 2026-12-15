import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import { electron, expect, test, type ElectronApplication, type Locator } from './fixtures/desktop-test'

async function createClip(root: string, target: string) {
  if (process.env.JANUS_WEBM_TEST_VIDEO) return copyFile(process.env.JANUS_WEBM_TEST_VIDEO, target)
  // Playwright finalizes the WebM duration and seek index when the recording closes.
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ recordVideo: { dir: root, size: { width: 640, height: 360 } } })
    const page = await context.newPage()
    const clip = page.video()!
    await page.evaluate(async () => {
      await document.body.animate([{ background: 'navy' }, { background: 'coral' }], 1800).finished
    })
    await context.close()
    await clip.saveAs(target)
  } finally {
    await browser.close()
  }
}

async function expectPosition(player: Locator, seconds: number) {
  await expect.poll(() => player.evaluate((video: HTMLVideoElement) =>
    video.paused && !video.seeking && video.readyState >= 2 ? video.currentTime : -1)).toBeCloseTo(seconds, 1)
}

test('WebM plays, seeks and keeps its position between the embedded and standalone editors', async ({}, testInfo) => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-webm-'))
  let app: ElectronApplication | undefined
  try {
    const workspacePath = join(root, 'project')
    await mkdir(workspacePath)
    const videoPath = join(workspacePath, basename(process.env.JANUS_WEBM_TEST_VIDEO ?? '录屏 #1.WEBM'))
    const invalid = join(workspacePath, 'invalid.webm')
    await createClip(root, videoPath)
    await writeFile(invalid, 'invalid container')
    app = await electron.launch({
      args: [resolve(process.env.JANUS_WEBM_TEST_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${join(root, 'data')}`],
      env: createDesktopTestEnv(root),
    })
    const main = await app.firstWindow()
    await main.waitForFunction(() => typeof window.electron?.window?.openEditor === 'function')
    await main.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await seedIntroducedLearning(main)
    await main.reload()
    await expect(main.locator('button[data-id="tool-menu"]')).toBeVisible({ timeout: 40_000 })
    await main.evaluate(path => window.electron.workspace.create({ path, name: 'WebM' }), workspacePath)
    const open = (filePath: string) => main.evaluate(payload => window.electron.window.openEditor(payload), { filePath, workspacePath })
    await open(videoPath)
    const embedded = main.locator('[data-editor-host="embedded"]')
    const player = embedded.locator('video[controls]')
    await expect(player).toBeVisible()
    await expect(embedded.getByRole('button', { name: '保存', exact: true })).toHaveCount(0)
    await expectPosition(player, 0)
    const { duration, width, height, url } = await player.evaluate((video: HTMLVideoElement) => ({
      duration: video.duration, width: video.videoWidth, height: video.videoHeight, url: video.currentSrc,
    }))
    expect(duration).toBeGreaterThan(1)
    expect(Number.isFinite(duration)).toBe(true)
    expect(width * height).toBeGreaterThan(0)
    await player.evaluate((video: HTMLVideoElement) => video.play())
    await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0.1)
    const target = duration * 0.6
    await player.evaluate((video: HTMLVideoElement, time) => { video.pause(); video.currentTime = time }, target)
    await expectPosition(player, target)
    await embedded.screenshot({ path: testInfo.outputPath('embedded.png') })
    await open(invalid)
    await expect(embedded.getByRole('alert')).toContainText('无法播放此 WebM 视频')
    await expect.poll(async () => (await fetch(url)).status).toBe(404)
    await open(videoPath)
    await expectPosition(player, target)
    await embedded.getByRole('button', { name: '更多文件操作' }).click()
    const [floating] = await Promise.all([
      app.waitForEvent('window'),
      main.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: '返回独立浮窗' }).click(),
    ])
    await expect(floating).toHaveURL(/editorWindow=1/)
    const detached = floating.locator('video[controls]')
    await expect(detached).toBeVisible()
    await expectPosition(detached, target)
    await floating.screenshot({ path: testInfo.outputPath('standalone.png') })
    await detached.evaluate((video: HTMLVideoElement) => video.play())
    await expect.poll(() => detached.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(target)
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})
