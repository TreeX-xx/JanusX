import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { stripVTControlCharacters } from 'node:util'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { designPanel, installDesign, test } from './fixtures/design-market'
import { expect, type ElectronApplication } from './fixtures/desktop-test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'

test('design files and project routes stay live and attach the selected element to the active terminal', async ({ market }) => {
  test.setTimeout(120_000)
  const temp = await mkdtemp(join(await realpath(tmpdir()), 'janus-formats-'))
  const root = join(temp, 'project')
  await mkdir(root)
  const icon = '<svg aria-label="Menu" width="48" height="48"><path id="stroke" d="M2 22h44v5H2z"/></svg>'
  const html = (label: string) => '<link rel="stylesheet" href="./look.css"><script src="./boot.js"></script><h1>' + label + '</h1><img src="./badge.svg">' + icon
  const vue = (label: string) => '<script setup>import { labelClass } from "@/theme.js"</script><template><h1 :class="labelClass">' + label + '</h1>' + icon + '</template><style scoped>h1{color:teal}</style>'
  const react = (label: string) => 'import React from "react"; export default function Settings(){return <main><h1>' + label + '</h1>' + icon + '</main>}'
  await writeFile(join(root, 'demo.htm'), html('Static page'))
  await writeFile(join(root, 'boot.js'), 'document.documentElement.dataset.script = "loaded"')
  await writeFile(join(root, 'badge.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="5"/></svg>')
  await writeFile(join(root, 'look.css'), 'h1{color:rgb(1, 2, 3)}')
  let app: ElectronApplication | undefined
  try {
    app = await market.launch({ args: [resolve(process.env.JANUSX_DESIGN_TEST_ENTRY ?? 'out/main/index.js'), '--user-data-dir=' + join(temp, 'profile')], env: createDesktopTestEnv(temp) })
    await seedIntroducedLearning(app.context())
    const page = await app.firstWindow()
    await installDesign(page)
    await page.getByRole('button', { name: /^(设置|Settings)$/i }).first().waitFor()
    const workspace = await page.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      return window.electron.workspace.create({ name: 'Design formats', path })
    }, root)
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Design formats' }).first().click()
    const scope = { workspaceId: workspace.id, worktree: root }
    await page.evaluate(scope => window.electron.design!.save(scope, 'demo.htm', 'Older design'), scope)
    await page.evaluate(scope => window.electron.terminal.create({ id: 'format-demo', preset: 'shell', shell: '/bin/sh', cwd: scope.worktree, workspaceId: scope.workspaceId }), scope)
    await page.locator('[data-sidebar-terminal="format-demo"]').click()
    const showTool = async () => {
      await page.locator('button[data-id="tool-menu"]').click()
      await page.getByRole('menuitem', { name: 'Design', exact: true }).click()
    }
    await showTool()
    const panel = designPanel(page, 'Design')
    const frame = panel.frameLocator('iframe')
    async function importFile(path: string) {
      await app!.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }) }, join(root, path))
      await panel.getByRole('button', { name: /Import file/ }).click()
      await panel.getByRole('button', { name: 'Choose file and preview' }).click()
    }
    const goHome = () => panel.getByRole('button', { name: 'Design home', exact: true }).click()
    async function inspect() {
      await panel.getByRole('group').getByRole('button', { name: 'Design', exact: true }).click()
      const precise = panel.getByRole('button', { name: 'Precise selection' })
      await expect(precise).toBeEnabled()
      await precise.click()
      const viewport = await panel.locator('iframe').boundingBox()
      await frame.locator('#stroke').click()
      await expect(panel.getByRole('button', { name: 'Attach to session' })).toBeEnabled()
      expect(await panel.locator('iframe').boundingBox()).toEqual(viewport)
      await frame.locator('#stroke').click()
      await expect(panel.getByRole('status')).toHaveAttribute('title', '#stroke')
      await panel.getByRole('button', { name: 'Attach to session' }).click()
    }
    const library = panel.getByRole('list', { name: 'Design library' })
    const legacy = library.getByRole('button', { name: /^Older design/ })
    await expect(legacy).toBeVisible()
    await expect(legacy.locator('img')).toHaveCount(0)
    await importFile('demo.htm')
    await expect(frame.getByRole('heading')).toHaveText('Static page')
    await expect(frame.locator('html')).toHaveAttribute('data-script', 'loaded')
    await expect.poll(() => frame.locator('img').evaluate(img => img.naturalWidth)).toBe(12)
    await expect(frame.getByRole('heading')).toHaveCSS('color', 'rgb(1, 2, 3)')
    await writeFile(join(root, 'look.css'), 'h1{color:rgb(4, 5, 6)}')
    await expect(frame.getByRole('heading')).toHaveCSS('color', 'rgb(4, 5, 6)')
    await writeFile(join(root, 'demo.htm'), html('Updated HTML'))
    await expect(frame.getByRole('heading')).toHaveText('Updated HTML')
    await inspect()
    const replay = async () => stripVTControlCharacters(await page.evaluate(async () => (await window.electron.terminal.replay('format-demo')).data)).replace(/\s/g, '')
    await expect.poll(replay).toContain('demo.htm')
    await expect.poll(replay).toContain('#stroke')
    await panel.getByRole('button', { name: 'Element comment' }).click()
    await panel.getByRole('textbox', { name: 'Element comment' }).fill('Consider a thicker stroke')
    await panel.getByRole('button', { name: 'Pin comment' }).click()
    await expect(panel.getByRole('button', { name: 'Open comment 1' })).toBeVisible()
    expect(await replay()).not.toContain('thicker stroke')
    await frame.locator('#stroke').evaluate(node => node.remove())
    await expect(panel.getByRole('button', { name: 'Open comment 1' })).toHaveCount(0)
    await panel.getByRole('button', { name: 'Canvas comments' }).click()
    await panel.getByRole('button', { name: /Consider a thicker stroke/ }).click()
    await expect(panel.getByRole('alert')).toHaveText('The element has changed or been removed.')
    await panel.getByRole('button', { name: 'Delete comment' }).click()
    await expect(panel.getByRole('button', { name: 'Canvas comments' })).toHaveCount(0)
    await goHome()
    await expect(legacy.locator('img')).toHaveJSProperty('naturalWidth', 320)
    const bounds = (await legacy.locator('img').boundingBox())!
    expect(bounds.width / bounds.height).toBeCloseTo(1.6, 1)
    await legacy.click()
    await expect(frame.getByRole('heading')).toHaveText('Updated HTML')
    await goHome()

    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'junction')
    await writeFile(join(root, 'package.json'), '{"type":"module"}')
    await writeFile(join(root, 'Settings.vue'), vue('Vue settings'))
    await writeFile(join(root, 'Settings.jsx'), react('React settings'))
    await writeFile(join(root, 'theme.js'), 'export const labelClass = "settings-title"')
    await writeFile(join(root, 'vite.config.mjs'), "import vue from '@vitejs/plugin-vue'; import {fileURLToPath} from 'node:url'; export default {plugins:[vue()],resolve:{alias:{'@':fileURLToPath(new URL('.', import.meta.url))}}}")
    await writeFile(join(root, 'index.html'), '<main id="app"></main><script type="module" src="/app.js"></script>')
    await writeFile(join(root, 'app.js'), [
      'if(location.pathname.startsWith("/vue")) { const {createApp}=await import("vue"); createApp((await import("./Settings.vue")).default).mount("#app") }',
      'else { const {createRoot}=await import("react-dom/client"); const React=await import("react"); const root=createRoot(document.querySelector("#app"));',
      'const render=m=>root.render(React.createElement(m.default)); render(await import("./Settings.jsx")); if(import.meta.hot) import.meta.hot.accept("./Settings.jsx",render) }',
    ].join('\n'))
    await importFile('Settings.vue')
    await expect(frame.getByRole('heading')).toHaveText('Vue settings', { timeout: 30000 })
    await expect(frame.getByRole('heading')).toHaveClass('settings-title')
    await writeFile(join(root, 'Settings.vue'), vue('Updated component'))
    await expect(frame.getByRole('heading')).toHaveText('Updated component')
    await inspect()
    await expect.poll(replay).toContain('Settings.vue')
    await goHome()

    // Use JanusX's real project runner so library restoration must resolve the new port.
    await writeFile(join(root, 'serve.mjs'), [
      "import {createServer} from 'vite'; import {createServer as freePort} from 'node:net';",
      "const slot=freePort(); await new Promise(ok=>slot.listen(0,'127.0.0.1',ok)); const port=slot.address().port; await new Promise(ok=>slot.close(ok));",
      "const server=await createServer({server:{host:'127.0.0.1',port,strictPort:true}}); await server.listen(); server.printUrls()",
    ].join('\n'))
    const config = await page.evaluate(async ({ root, node }) => window.electron.project.writeConfig(root, {
      version: '0.1.0', projectName: 'Design formats', projectType: 'custom',
      configurations: [{ name: 'web', type: 'custom', request: 'launch', program: node, args: ['serve.mjs'] }],
    } as Parameters<typeof window.electron.project.writeConfig>[1]), { root, node: process.execPath })
    expect(config).toMatchObject({ success: true })
    async function run() {
      const started = await page.evaluate(({ root, workspaceId }) => window.electron.project.run(root, 'web', { identity: { workspaceId, scopePath: root } }), { root, workspaceId: workspace.id })
      expect(started).toMatchObject({ success: true })
      await expect.poll(() => page.evaluate(scope => window.electron.design!.services(scope), scope)).toHaveLength(1)
      return (await page.evaluate(scope => window.electron.design!.services(scope), scope))[0].origin
    }
    const origin = await run()
    await panel.getByRole('button', { name: /Open project page/ }).click()
    const service = panel.getByRole('combobox', { name: 'Project service' })
    await service.click()
    await page.frameLocator('iframe[data-design-panel]:visible').getByRole('option', { name: origin }).click()
    await expect(service).toHaveText(`${origin} · web`)
    await panel.getByLabel('Page route').fill('/react/settings?tab=tools#icon')
    await panel.getByRole('button', { name: 'Open project page', exact: true }).click()
    await expect(frame.getByRole('heading')).toHaveText('React settings')
    expect(await frame.locator('body').evaluate(() => location.search + location.hash)).toBe('?tab=tools#icon')
    await writeFile(join(root, 'Settings.jsx'), react('Updated route'))
    await expect(frame.getByRole('heading')).toHaveText('Updated route')
    await frame.locator('body').evaluate(() => history.pushState(null, '', '/react/settings?tab=colors#icon'))
    await inspect()
    await expect.poll(replay).toContain('/react/settings?tab=colors#icon')
    await panel.getByRole('button', { name: 'Save to library' }).click()
    await panel.getByRole('textbox', { name: 'Design name' }).fill('Saved route')
    await panel.getByRole('textbox', { name: 'Design name' }).press('Enter')
    await expect(panel.locator('header strong')).toHaveText('Saved route')
    await page.locator('[data-tab-id*="official.design/preview"] [data-tab-close]').press('Space', { delay: 1100 })
    await expect(panel).toHaveCount(0)
    expect((await fetch(origin + '/react/settings')).ok).toBe(true)
    await page.evaluate(async () => {
      const runs = await window.electron.project.list()
      if (runs.success) await window.electron.project.stop(runs.data[0].id)
    })
    const newOrigin = await run()
    expect(newOrigin).not.toBe(origin)
    await showTool()
    await expect(frame.getByRole('heading')).toHaveText('Updated route')
    await goHome()
    const route = library.getByRole('button', { name: /^Saved route/ })
    await expect(route.locator('img')).toHaveJSProperty('naturalWidth', 320)
    const routeCover = await route.locator('img').getAttribute('src')
    await route.click()
    await expect(frame.locator('body')).toBeVisible()
    await expect.poll(() => frame.locator('body').evaluate(() => location.origin)).toBe(newOrigin)
    expect(await frame.locator('body').evaluate(() => location.search + location.hash)).toBe('?tab=colors#icon')
    await frame.locator('body').evaluate(() => {
      history.pushState(null, '', '/other')
      document.body.style.background = 'red'
    })
    await goHome()
    await expect(route.locator('img')).toHaveAttribute('src', routeCover!)
    await panel.getByRole('button', { name: /Open project page/ }).click()
    await panel.getByLabel('Local page address').fill(newOrigin + '/vue/settings')
    await panel.getByRole('button', { name: 'Open project page', exact: true }).click()
    await expect(frame.getByRole('heading')).toHaveText('Updated component')
    await writeFile(join(root, 'Settings.vue'), vue('Updated Vue route'))
    await expect(frame.getByRole('heading')).toHaveText('Updated Vue route')
    await inspect()
    await expect.poll(replay).toContain('/vue/settings')
  } catch (error) {
    const page = app?.windows()[0]
    if (page) console.error(await page.locator('aside[aria-label="Design"]').allTextContents(), page.frames().map(frame => frame.url()))
    throw error
  } finally {
    await app?.close()
    await rm(temp, { recursive: true, force: true, maxRetries: 3 })
  }
})
