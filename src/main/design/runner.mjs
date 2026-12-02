// Run in the selected checkout's dependency environment, in its own process.
// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
import process from 'node:process'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { pathToFileURL, URL } from 'node:url'
import { join, resolve } from 'node:path'

const root = process.cwd()
const source = process.argv[2]
const requireProject = createRequire(join(root, 'package.json'))
const load = name => import(pathToFileURL(requireProject.resolve(name)).href)
const { createServer, normalizePath, loadConfigFromFile } = await load('vite')
const renderer = join(root, 'src/renderer/src')
const janus = existsSync(join(root, 'package.json')) && existsSync(join(renderer, 'lib/electron-api-fallback.ts')) &&
  JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).name === 'janusx'
const project = janus ? undefined : (await loadConfigFromFile({ command: 'serve', mode: 'development' }, undefined, root))?.config
let reactPlugin
try { reactPlugin = requireProject.resolve('@vitejs/plugin-react') } catch { /* Vite also supports TSX directly. */ }
const mount = '/__janus_design_entry.jsx'
const mountId = normalizePath(join(root, mount))
const html = '<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>#root{height:100%;overflow:auto}</style></head><body><div id="root"></div><script type="module" src="' + mount + '"></script></body></html>'
const componentFile = normalizePath(resolve(root, source))
const adapter = janus ? `
import { installElectronApiFallback } from '@/lib/electron-api-fallback'
import { initI18n, changeLanguage } from '@/i18n'
import '@/styles/globals.css'
import '@/styles/themes.generated.css'
installElectronApiFallback()
await initI18n()
` : ''
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
${adapter}
let language = ''
async function appearance(theme, lang) {
  document.documentElement.dataset.theme = theme
  if (language !== lang) {
    language = lang
    document.documentElement.lang = lang
    ${janus ? 'await changeLanguage(lang)' : ''}
  }
}
const params = new URLSearchParams(location.search)
await appearance(params.get('theme') || 'dark', params.get('lang') === 'en' ? 'en' : 'zh-CN')
let inspection
window.addEventListener('message', async event => {
  const port = event.ports[0]
  if (parent === window || event.source !== parent || event.data?.type !== 'janusx:inspect-design' || !port) return
  inspection?.abort()
  const controller = new AbortController()
  inspection = controller
  const stop = () => controller.abort()
  controller.signal.addEventListener('abort', () => port.close(), { once: true })
  window.addEventListener('pagehide', stop, { once: true, signal: controller.signal })
  port.onmessage = e => { if (e.data === 'stop') stop() }
  try {
    const { inspectDesign } = await import('/__janus_design_inspect.js')
    if (!controller.signal.aborted) inspectDesign(port, event.data.previous, controller.signal)
  } catch {
    if (!controller.signal.aborted) port.postMessage({ error: true })
    stop()
  }
})
const root = createRoot(document.querySelector('#root'))
class PreviewBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidUpdate(previous) {
    if (this.state.error && previous.revision !== this.props.revision) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    return <pre role="alert" style={{ whiteSpace: 'pre-wrap', padding: 16 }}>{String(this.state.error)}</pre>
  }
}
let rendered = false
let revision = 0
let exportsByName = {}
let chosen = ''
function isComponent(value) {
  return typeof value === 'function' || (value && [Symbol.for('react.memo'), Symbol.for('react.forward_ref'), Symbol.for('react.lazy')].includes(value.$$typeof))
}
function choices() {
  return Object.keys(exportsByName).filter(name => /^[A-Z]/.test(name) && isComponent(exportsByName[name]))
}
function render(mod) {
  exportsByName = mod
  const names = isComponent(mod.default) ? [] : choices()
  if (!names.includes(chosen)) chosen = names[0] || ''
  const component = chosen ? mod[chosen] : mod.default
  const content = isComponent(component)
    ? <PreviewBoundary revision={++revision}>{React.createElement(component)}</PreviewBoundary>
    : language === 'en' ? 'Export a React component to preview it.' : '请导出可预览的 React 组件。'
  // The host restores a selector as soon as this document reports its exports.
  flushSync(() => root.render(content))
  rendered = true
  if (parent !== window) parent.postMessage({ type: 'janusx:design-exports', names, chosen }, '*')
}
window.addEventListener('message', async event => {
  if (parent === window || event.source !== parent) return
  const data = event.data
  if (data?.type === 'janusx:design-appearance' && typeof data.theme === 'string') {
    await appearance(data.theme, data.lang === 'en' ? 'en' : 'zh-CN')
    if (!rendered) return
    const names = isComponent(exportsByName.default) ? [] : choices()
    parent.postMessage({ type: 'janusx:design-exports', names, chosen }, '*')
  }
  if (data?.type === 'janusx:design-export' && choices().includes(data.name)) {
    chosen = data.name
    render(exportsByName)
  }
})
render(await import('virtual:janus-design-component'))
if (import.meta.hot) import.meta.hot.accept('virtual:janus-design-component', mod => { if (mod) render(mod) })
`
const server = await createServer({
  root, configFile: false, envFile: false, publicDir: janus ? false : project?.publicDir, appType: 'custom',
  css: project?.css, define: project?.define, esbuild: { jsx: 'automatic' },
  cacheDir: process.env.JANUSX_DESIGN_CACHE,
  resolve: { ...project?.resolve, alias: janus ? { '@': renderer } : project?.resolve?.alias, dedupe: [...new Set([...(project?.resolve?.dedupe ?? []), 'react', 'react-dom'])] },
  optimizeDeps: { entries: [resolve(root, source)], include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', ...(janus ? ['react-i18next', 'i18next', 'zustand'] : [])] },
  server: { host: '127.0.0.1', port: 0, open: false, cors: false, fs: { strict: true } },
  plugins: [reactPlugin && (await import(pathToFileURL(reactPlugin).href)).default(), {
    name: 'janus-design-entry',
    resolveId(id) {
      if (id === mount) return mountId
      if (id === '/__janus_design_inspect.js') return id
      if (id === 'virtual:janus-design-component') return componentFile
    },
    load(id) {
      if (id === mountId) return entry
      if (id === '/__janus_design_inspect.js') return readFile(new URL('./inspector.mjs', import.meta.url), 'utf8')
    },
    configureServer(host) {
      host.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/__design/') return next()
        host.transformIndexHtml('/__design/', html).then(page => {
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(page)
        }).catch(next)
      })
    },
  }],
})
process.on('disconnect', () => { void server.close().finally(() => process.exit()) })
await server.listen()
const address = server.httpServer.address()
process.send?.({ port: address.port })
