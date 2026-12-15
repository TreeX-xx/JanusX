import { expect, it } from 'vitest'
import { build } from 'esbuild'
import { chromium } from 'playwright'

it('keeps the bound Mermaid file local until a parent is selected and the prepared child page is confirmed', async () => {
  const app = await build({
    entryPoints: ['plugins/notion/src/view.tsx'], bundle: true, write: false, outfile: 'view.js',
    jsx: 'automatic', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' },
  })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.route('https://plugin.test/**', route => {
      const path = new URL(route.request().url()).pathname
      const asset = app.outputFiles.find(file => file.path.endsWith(path))
      const body = asset?.text ?? (path === '/' ? '<iframe src="/pages"></iframe>'
        : '<link rel="stylesheet" href="/view.css"><body data-view="pages"><div id="root"></div><script src="/view.js"></script>')
      return route.fulfill({ contentType: path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html', body })
    })
    await page.goto('https://plugin.test/')
    await page.evaluate(() => {
      const channel = new MessageChannel()
      const calls: string[] = []
      Object.assign(window, { calls })
      const parent = { id: '1234567890abcdef1234567890abcdef', title: 'Project notes', url: 'https://www.notion.so/1234567890abcdef1234567890abcdef' }
      const path = 'docs/flow.mmd'
      channel.port1.onmessage = ({ data: { method, params, requestId } }) => {
        const name = method === 'native.call' ? params.method : method
        calls.push(name)
        const data: Record<string, unknown> = {
          'app.getInfo': { locale: 'en', theme: { id: 'dark', tokens: {} } },
          'workspace.getContext': { active: true, document: { path }, project: { rootId: 'demo' } },
          'context.subscribe': { subscriptionId: 'demo' },
          'account.status': { connected: true, session: 'test' },
          'pages.search': [parent], 'pages.read': { ...parent, text: 'Reference material' },
          'documents.readText': { path, text: 'graph TD\n A-->B' },
          'pages.prepare': { parent, title: params.input?.title, content: params.input?.content, ticket: 'review' },
          'pages.create': { ...parent, title: 'New diagram' },
        }
        channel.port1.postMessage({ protocol: 1, type: 'response', requestId, ok: true, result: data[name] })
      }
      window.frames[0].postMessage({ type: 'janusx:plugin-port', contextRevision: 1 }, '*', [channel.port2])
    })
    const view = page.frameLocator('iframe')
    const calls = () => page.evaluate(() => (window as unknown as { calls: string[] }).calls)
    await view.getByRole('searchbox').fill('Project')
    await view.getByRole('button', { name: 'Find' }).click()
    await view.getByRole('button', { name: 'Project notes' }).click()
    await view.getByText('Reference material').waitFor()
    expect(await calls()).not.toContain('documents.readText')
    await view.getByRole('button', { name: 'Create from diagram' }).click()
    expect(await view.getByLabel('Title').inputValue()).toBe('flow')
    expect(await view.getByLabel('Content').inputValue()).toContain('A-->B')
    expect(await view.getByRole('button', { name: 'Mermaid' }).getAttribute('aria-pressed')).toBe('true')
    await view.getByRole('button', { name: 'Review' }).click()
    await view.getByText(/Create under/).waitFor()
    expect(await calls()).not.toContain('pages.create')
    await view.getByRole('button', { name: 'Confirm creation' }).click()
    await view.getByText('New diagram').waitFor()
    expect((await calls()).filter(name => name === 'pages.create')).toHaveLength(1)
  } finally { await browser.close() }
})
