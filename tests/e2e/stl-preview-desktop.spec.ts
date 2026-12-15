import { mkdtemp, mkdir, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import { electron, expect, test, type ElectronApplication } from './fixtures/desktop-test'

function largeBinaryStl() {
  const width = 1024, height = 512
  const count = width * height * 2
  const bytes = Buffer.alloc(84 + count * 50)
  bytes.write('solid binary fixture')
  bytes.writeUInt32LE(count, 80)
  let offset = 84
  const vertex = (x: number, y: number) => {
    bytes.writeFloatLE(x, offset)
    bytes.writeFloatLE(y, offset + 4)
    bytes.writeFloatLE(90 * Math.sin(x / 150) * Math.cos(y / 130), offset + 8)
    offset += 12
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      offset += 12
      vertex(x, y); vertex(x + 1, y); vertex(x, y + 1)
      offset += 14
      vertex(x + 1, y); vertex(x + 1, y + 1); vertex(x, y + 1)
      offset += 2
    }
  }
  return bytes
}

const asciiStl = `solid triangle
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 1 0 0
      vertex 0 1 0
    endloop
  endfacet
endsolid triangle
`

test('Electron renders a 50 MiB STL in both preview hosts and handles invalid and oversized files', async ({}, testInfo) => {
  test.setTimeout(90_000)
  const root = await mkdtemp(join(tmpdir(), 'janusx-stl-'))
  let app: ElectronApplication | undefined
  try {
    const workspacePath = join(root, 'project')
    await mkdir(workspacePath)
    const large = join(workspacePath, 'large.STL')
    const ascii = join(workspacePath, 'ascii.stl')
    const invalid = join(workspacePath, 'invalid.stl')
    const oversized = join(workspacePath, 'oversized.stl')
    await Promise.all([
      writeFile(large, largeBinaryStl()), writeFile(ascii, asciiStl),
      writeFile(invalid, Buffer.alloc(128, 0xff)), writeFile(oversized, ''),
    ])
    await truncate(oversized, 64 * 1024 * 1024 + 1)
    app = await electron.launch({
      args: [resolve(process.env.JANUS_STL_TEST_ENTRY ?? 'out/main/index.js'), `--user-data-dir=${join(root, 'data')}`, '--enable-unsafe-swiftshader'],
      env: createDesktopTestEnv(root),
    })
    const main = await app.firstWindow()
    await main.waitForFunction(() => typeof window.electron?.window?.openEditor === 'function')
    await main.evaluate(() => window.electron.system.setLanguage('zh-CN'))
    await seedIntroducedLearning(main)
    await main.reload()
    await expect(main.locator('button[data-id="tool-menu"]')).toBeVisible({ timeout: 40_000 })
    await main.evaluate(path => window.electron.workspace.create({ path, name: 'STL' }), workspacePath)
    await main.route(/^https?:/, route => route.abort())
    const openFile = (filePath: string) => main.evaluate(payload => window.electron.window.openEditor(payload), { filePath, workspacePath })
    await openFile(large)
    const embedded = main.locator('[data-editor-host="embedded"]')
    const canvas = embedded.locator('canvas[aria-label="STL 模型"][aria-hidden="false"]')
    const reset = embedded.getByRole('button', { name: '重置视角', exact: true })
    await expect(canvas).toBeVisible({ timeout: 25_000 })
    await expect(reset).toBeEnabled()
    const original = await canvas.screenshot({ path: testInfo.outputPath('stl-model.png') })
    const bounds = (await canvas.boundingBox())!
    await main.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await main.mouse.down()
    await main.mouse.move(bounds.x + bounds.width * 0.68, bounds.y + bounds.height * 0.62, { steps: 4 })
    await main.mouse.up()
    await expect.poll(async () => (await canvas.screenshot()).equals(original)).toBe(false)
    await reset.click()
    await expect.poll(async () => (await canvas.screenshot()).equals(original)).toBe(true)
    await expect(embedded.getByRole('button', { name: '保存', exact: true })).toHaveCount(0)

    await openFile(invalid)
    await expect(embedded.getByRole('alert')).toHaveText('STL 文件已损坏或没有可显示的几何形状。')
    await openFile(oversized)
    await expect(embedded.getByRole('alert')).toHaveText('此 STL 超出 64 MiB 的预览上限。')
    await openFile(ascii)
    await expect(canvas).toBeVisible()
    await openFile(large)
    await expect(canvas).toBeVisible()
    await embedded.getByRole('button', { name: '更多文件操作' }).click()
    const [floating] = await Promise.all([
      app.waitForEvent('window'),
      main.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: '返回独立浮窗' }).click(),
    ])
    await expect(floating).toHaveURL(/editorWindow=1/)
    await expect(floating.locator('canvas[aria-label="STL 模型"][aria-hidden="false"]')).toBeVisible({ timeout: 25_000 })
  } finally {
    await app?.close()
    await rm(root, { recursive: true, force: true })
  }
})
