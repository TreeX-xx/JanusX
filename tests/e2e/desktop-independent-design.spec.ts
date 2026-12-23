import { mkdtemp, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { designPanel, installDesign, test } from './fixtures/design-market'
import { expect, type ElectronApplication } from './fixtures/desktop-test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

test('independent designs open offline without a project, follow terminals, and survive a restart and folder move', async ({ market }) => {
  test.setTimeout(120_000)
  const temp = await mkdtemp(join(await realpath(tmpdir()), 'janus-independent-'))
  const docs = join(temp, 'Documents')
  const project = join(temp, 'workspace')
  await Promise.all([mkdir(docs), mkdir(project)])
  const folder = join(docs, 'JanusX', 'Designs', 'Mobile canvas')
  let app: ElectronApplication | undefined
  async function launch() {
    const executablePath = process.env.JANUSX_DESIGN_TEST_EXECUTABLE
    const args = ['--user-data-dir=' + join(temp, 'profile')]
    if (!executablePath) args.unshift(resolve(process.env.JANUSX_DESIGN_TEST_ENTRY ?? 'out/main/index.js'))
    app = await market.launch({ executablePath, args, env: createDesktopTestEnv(temp) })
    await app.evaluate(({ app }, docs) => app.setPath('documents', docs), docs)
    if (executablePath) expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true)
    await app.context().route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, route => route.abort('internetdisconnected'))
    await seedIntroducedLearning(app.context())
    const page = await app.firstWindow()
    await installDesign(page)
    page.setDefaultTimeout(10000)
    await page.getByRole('button', { name: /^(设置|Settings)$/i }).first().waitFor()
    await page.evaluate(() => window.electron.system.setLanguage('en'))
    await page.reload()
    return page
  }
  try {
    let page = await launch()
    const openTool = async () => {
      await page.locator('button[data-id="tool-menu"]').click()
      await page.getByRole('menuitem', { name: 'Design', exact: true }).click()
    }
    await openTool()
    let panel = designPanel(page, 'Design')
    await panel.getByRole('button', { name: /New design/ }).click()
    await panel.getByRole('textbox', { name: 'Design name' }).fill('Mobile canvas')
    await expect(panel.locator('output')).toHaveText(folder)
    await panel.getByRole('button', { name: 'Create independent design' }).click()
    let frame = panel.frameLocator('iframe')
    await expect(frame.getByRole('heading')).toHaveText('Mobile canvas')
    await app!.evaluate(({ shell }) => { shell.showItemInFolder = path => { process.env.JANUSX_TEST_REVEALED_DESIGN = path } })
    await panel.getByRole('button', { name: 'Show source file' }).click()
    await expect.poll(() => app!.evaluate(() => process.env.JANUSX_TEST_REVEALED_DESIGN)).toBe(folder)
    await panel.getByRole('button', { name: 'Boards and history' }).click()
    await panel.getByRole('textbox', { name: 'Version name' }).fill('Before move')
    await panel.getByRole('button', { name: 'Save version' }).click()
    await expect(panel.getByText('Before move', { exact: true })).toBeVisible()
    await panel.getByRole('button', { name: 'Boards and history' }).click()
    const entry = await readFile(join(folder, 'App.tsx'), 'utf8')
    await writeFile(join(folder, 'App.tsx'), 'import {useState} from "react";import {Label} from "./Label";export default function App(){const [count,setCount]=useState(0);return <button id="increment" aria-label="Increment" onClick={()=>setCount(count+1)}><Label/> {count}</button>}')
    await expect(frame.getByRole('alert')).toContainText('Label')
    await writeFile(join(folder, 'Label.tsx'), 'export function Label(){return <span id="caption">Count</span>}')
    await expect(frame.getByRole('button')).toHaveText('Count 0')
    await frame.getByRole('button').click()
    await expect(frame.getByRole('button')).toHaveText('Count 1')
    await writeFile(join(folder, 'style.css'), 'button{color:rgb(10, 20, 30)}')
    await expect(frame.getByRole('button')).toHaveCSS('color', 'rgb(10, 20, 30)')
    await writeFile(join(folder, 'Label.tsx'), 'export function Label(){return <}')
    await expect(frame.getByRole('alert')).toBeVisible()
    await writeFile(join(folder, 'Label.tsx'), 'export function Label(){return <span id="caption">Saved</span>}')
    await expect(frame.getByRole('button')).toHaveText('Saved 0')
    await panel.getByRole('button', { name: 'Design home' }).click()
    await panel.getByRole('button', { name: /New design/ }).click()
    await panel.getByRole('textbox', { name: 'Design name' }).fill('Mobile canvas')
    await panel.getByRole('button', { name: 'Create independent design' }).click()
    await expect(panel.getByRole('alert')).toBeVisible()
    expect(await readFile(join(folder, 'App.tsx'), 'utf8')).not.toBe(entry)
    await app!.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, temp)
    await panel.getByRole('button', { name: 'Choose parent folder' }).click()
    await expect(panel.locator('output')).toHaveText(join(temp, 'Mobile canvas'))
    await panel.getByRole('button', { name: 'Create independent design' }).click()
    await expect(frame.getByRole('heading')).toHaveText('Mobile canvas')
    expect(await readFile(join(temp, 'Mobile canvas','App.tsx'), 'utf8')).toContain('Mobile canvas')
    await panel.getByRole('button', { name: 'Design home' }).click()
    await panel.getByRole('region', { name: 'Independent designs' }).getByRole('listitem').filter({ hasText: join(temp, 'Mobile canvas') }).getByRole('button', { name: /^Remove/ }).click()
    await app!.close()
    app = undefined
    const moved = join(temp, 'Moved design')
    await rename(folder, moved)
    page = await launch()
    await openTool()
    panel = designPanel(page, 'Design')
    frame = panel.frameLocator('iframe')
    const library = () => panel.getByRole('region', { name: 'Independent designs' })
    await library().getByRole('button', { name: /^Mobile canvas/ }).click()
    await expect(panel.getByRole('button', { name: 'Locate source file' })).toBeVisible()
    await app!.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, moved)
    await panel.getByRole('button', { name: 'Locate source file' }).click()
    await expect(frame.getByRole('button')).toHaveText('Saved 0')
    await panel.getByRole('button', { name: 'Boards and history' }).click()
    await panel.getByRole('button', { name: 'View Before move' }).click()
    await expect(panel.getByRole('img', { name: /Before move/ })).toBeVisible()
    await panel.getByRole('button', { name: 'Return to canvas' }).click()
    await expect(frame.getByRole('button')).toHaveText('Saved 0')
    const workspace = await page.evaluate(path => window.electron.workspace.create({ name: 'Review workspace', path }), project)
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Review workspace' }).first().click()
    if (!await panel.isVisible()) await openTool()
    for (const id of ['ind-a','ind-b']) {
      await page.evaluate(({ id, workspaceId, cwd }) => window.electron.terminal.create({ id, workspaceId, cwd, preset: 'shell', shell: '/bin/sh' }), { id, workspaceId: workspace.id, cwd: project })
      await page.locator('[data-sidebar-terminal="' + id + '"]').click()
      await library().getByRole('button', { name: /^Mobile canvas/ }).click()
      await expect(frame.getByRole('button')).toHaveText('Saved 0')
      await panel.getByRole('group').getByRole('button', { name: 'Design', exact: true }).click()
      await expect(panel.getByRole('button', { name: 'Precise selection' })).toBeEnabled()
      const selector = id === 'ind-a' ? '#increment' : '#caption'
      if (id === 'ind-b') await panel.getByRole('button', { name: 'Precise selection' }).click()
      await frame.locator(selector).click()
      await expect(panel.getByRole('status')).toHaveAttribute('title', selector)
      await panel.getByRole('button', { name: 'Attach to session' }).click()
      await expect.poll(async () => stripVTControlCharacters(await page.evaluate(async id => (await window.electron.terminal.replay(id)).data,id)).replace(/\s/g,'')).toContain('Moveddesign/App.tsx')
    }
    await writeFile(join(moved, 'Label.tsx'),'export function Label(){return <span id="caption">Shared</span>}')
    await expect(frame.getByRole('button')).toHaveText('Shared 0')
    await page.locator('[data-sidebar-terminal="ind-a"]').click()
    await expect(frame.getByRole('button')).toHaveText('Shared 0')
    await expect(panel.getByRole('status')).toHaveAttribute('title','#increment')
    await panel.getByRole('button', { name: 'Design home' }).click()
    await library().getByRole('button', { name: 'Remove Mobile canvas from the library' }).click()
    await expect(library().getByRole('button', { name: /^Mobile canvas/ })).toHaveCount(0)
    expect(await readFile(join(moved,'Label.tsx'),'utf8')).toContain('Shared')
    await library().getByRole('button', { name: 'Open existing design folder' }).click()
    await expect(frame.getByRole('button')).toHaveText('Shared 0')
  } catch (error) {
    const page = app?.windows()[0]
    if (page) console.error((await page.locator('body').innerText()).slice(-2500), await Promise.all(page.frames().slice(1).map(f => f.locator('body').innerText({ timeout: 800 }).catch(() => f.url()))))
    throw error
  } finally {
    await app?.close()
    await rm(temp, { recursive: true, force: true, maxRetries: 3 })
  }
})
