// Run in the selected checkout's dependency environment, in its own process.
// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import process from 'node:process'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { pathToFileURL, URL } from 'node:url'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { previewStyles } from './preview-styles.mjs'

// The packaged Electron host runs in production. Vite and React's JSX runtime
// must agree on development mode for source locations and hot refresh.
process.env.NODE_ENV = 'development'
const root = process.cwd()
const source = process.argv[2]
const requireProject = createRequire(join(root, 'package.json'))
const load = name => import(pathToFileURL(requireProject.resolve(name)).href)
const { createServer, normalizePath, loadConfigFromFile } = await load('vite')
const vue = /\.vue$/i.test(source)
const renderer = join(root, 'src/renderer/src')
const janus = !vue && existsSync(join(root, 'package.json')) && existsSync(join(renderer, 'lib/electron-api-fallback.ts')) &&
  JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).name === 'janusx'
const project = janus ? undefined : (await loadConfigFromFile({ command: 'serve', mode: 'development' }, undefined, root))?.config
let reactPlugin
try { reactPlugin = requireProject.resolve('@vitejs/plugin-react') } catch { /* Vite also supports TSX directly. */ }
const mount = '/__janus_design_entry.jsx'
const mountId = normalizePath(join(root, mount))
const html = '<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script>window.__janusDesignErrors=[];const record=t=>{const a=window.__janusDesignErrors;if(a.length===20)a.shift();a.push(String(t).slice(0,512))};window.addEventListener("error",e=>record(e.message));window.addEventListener("unhandledrejection",e=>record(e.reason));const log=console.error.bind(console);console.error=(...args)=>{record(args[0]);log(...args)}</script><style>#root{height:100%;overflow:auto}</style></head><body><div id="root"></div><script type="module" src="' + mount + '"></script></body></html>'
const snapshot = process.env.JANUSX_DESIGN_SNAPSHOT
const componentFile = normalizePath(snapshot ? join(snapshot, basename(source)) : resolve(root, source))
// Snapshot-local modules and assets live outside the checkout. Resolve shared imports
// as if their importer were still in the original component directory.
const snapshotImports = snapshot && {
  name: 'janus-design-snapshot', enforce: 'pre',
  resolveId(id, importer) {
    if (!importer?.startsWith(normalizePath(snapshot) + '/') || id.startsWith('/') || id.startsWith('\0')) return
    if (id.startsWith('.') && normalizePath(resolve(dirname(importer), id)).startsWith(normalizePath(snapshot) + '/')) return
    const original = join(dirname(resolve(root, source)), relative(snapshot, importer))
    return this.resolve(id, original, { skipSelf: true })
  },
}
const adapter = janus ? `
import { installElectronApiFallback } from '@/lib/electron-api-fallback'
import { initI18n, changeLanguage } from '@/i18n'
import '@/styles/globals.css'
import '@/styles/themes.generated.css'
installElectronApiFallback()
await initI18n()
` : ''
const inspectionBridge = `let inspection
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
`
const reactEntry = `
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
${inspectionBridge}
const root = createRoot(document.querySelector('#root'))
class PreviewBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidUpdate(previous) {
    if (this.state.error && previous.revision !== this.props.revision) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    return <pre role="alert" data-design-render-error="" style={{ whiteSpace: 'pre-wrap', padding: 16 }}>{String(this.state.error)}</pre>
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
function reportReady(names) {
  document.documentElement.dataset.janusRendered = 'true'
  if (parent === window) return
  parent.postMessage({ type: 'janusx:design-exports', names, chosen }, '*')
  parent.postMessage({ type: 'janusx:design-ready' }, '*')
}
let settings = {}, generation = 0
let hostTheme = document.documentElement.dataset.theme, hostLanguage = language
window.__janusApply = async next => {
  if (next.variant && !choices().includes(next.variant)) throw new Error('Unknown component')
  if (next.variant || next.replace) chosen = next.variant || ''
  settings = window.__janusSettings = { ...(next.replace ? {} : settings), ...next }
  if (next.theme || next.locale || next.replace) await appearance(settings.theme || hostTheme, settings.locale || hostLanguage)
  if (next.props || next.variant || next.replace) { generation++; render(exportsByName) }
}
function render(mod) {
  exportsByName = mod
  const names = isComponent(mod.default) ? [] : choices()
  if (!names.includes(chosen)) chosen = names[0] || ''
  window.__janusVariants = names
  if (chosen) window.__janusSettings = { ...settings, variant: chosen }
  const component = chosen ? mod[chosen] : mod.default
  const content = isComponent(component)
    ? <PreviewBoundary revision={++revision}>{React.createElement(component, { ...settings.props, key: generation })}</PreviewBoundary>
    : <p data-design-render-error="">{language === 'en' ? 'Export a React component to preview it.' : '请导出可预览的 React 组件。'}</p>
  // The host can restore the selected DOM node after the component has mounted.
  flushSync(() => root.render(content))
  rendered = true
  reportReady(names)
}
window.addEventListener('message', async event => {
  if (parent === window || event.source !== parent) return
  const data = event.data
  if (data?.type === 'janusx:design-appearance' && typeof data.theme === 'string') {
    hostTheme = data.theme
    hostLanguage = data.lang === 'en' ? 'en' : 'zh-CN'
    await appearance(settings.theme || hostTheme, settings.locale || hostLanguage)
    if (!rendered) return
    const names = isComponent(exportsByName.default) ? [] : choices()
    reportReady(names)
  }
  if (data?.type === 'janusx:design-export' && choices().includes(data.name)) {
    chosen = data.name
    render(exportsByName)
  }
})
render(await import('virtual:janus-design-component'))
if (import.meta.hot) import.meta.hot.accept('virtual:janus-design-component', mod => { if (mod) render(mod) })
`
const vueEntry = `
import { createApp, nextTick } from 'vue'
import Component from 'virtual:janus-design-component'
${inspectionBridge}
let app = createApp(Component)
app.mount('#root')
window.__janusApply = async next => {
  if (next.variant) throw new Error('Unknown component')
  window.__janusSettings = { ...(next.replace ? {} : window.__janusSettings), ...next }
  if (next.theme) document.documentElement.dataset.theme = next.theme
  if (next.locale) document.documentElement.lang = next.locale
  if (next.props || next.replace) {
    app.unmount()
    app = createApp(Component, next.props)
    app.mount('#root')
  }
  await nextTick()
}
await nextTick()
function ready() { document.documentElement.dataset.janusRendered = 'true'; parent.postMessage({ type: 'janusx:design-ready' }, '*') }
window.addEventListener('message', event => {
  if (event.source === parent && event.data?.type === 'janusx:design-appearance') ready()
})
ready()
`
const projectPlugins = vue ? (await Promise.all([project?.plugins ?? []].flat(Infinity))).filter(Boolean) : []
const frameworkPlugins = vue
  ? projectPlugins.some(plugin => plugin.name === 'vite:vue') ? projectPlugins : [...projectPlugins, (await load('@vitejs/plugin-vue')).default()]
  : [reactPlugin && (await import(pathToFileURL(reactPlugin).href)).default()]
const server = await createServer({
  root, configFile: false, envFile: false, publicDir: janus ? false : project?.publicDir, appType: 'custom',
  css: project?.css, define: project?.define, esbuild: { jsx: 'automatic' },
  cacheDir: process.env.JANUSX_DESIGN_CACHE,
  resolve: { ...project?.resolve, alias: janus ? { '@': renderer } : project?.resolve?.alias, dedupe: [...new Set([...(project?.resolve?.dedupe ?? []), ...(vue ? ['vue'] : ['react', 'react-dom'])])] },
  optimizeDeps: { entries: [componentFile], include: vue ? ['vue'] : ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', ...(janus ? ['react-i18next', 'i18next', 'zustand'] : [])] },
  server: { host: '127.0.0.1', port: 0, open: false, cors: false, fs: { strict: true, ...(snapshot ? { allow: [root, snapshot] } : {}) } },
  plugins: [snapshotImports, ...frameworkPlugins, janus && previewStyles(root, new URL('./bundled-styles.json', import.meta.url), new URL('./worktree-styles.json', import.meta.url),
    styles => { if (process.connected) process.send({ styles: JSON.stringify(styles) }) }), {
    name: 'janus-design-entry',
    resolveId(id) {
      if (id === mount) return mountId
      if (id === '/__janus_design_inspect.js') return id
      if (id === 'virtual:janus-design-component') return componentFile
    },
    load(id) {
      if (id === mountId) return vue ? vueEntry : reactEntry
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
