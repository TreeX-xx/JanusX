// Run in the selected checkout's dependency environment, in its own process.
// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
import process from 'node:process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'

const root = process.cwd()
const source = process.argv[2]
const requireProject = createRequire(join(root, 'package.json'))
const load = name => import(pathToFileURL(requireProject.resolve(name)).href)
const { createServer, normalizePath } = await load('vite')
const react = (await load('@vitejs/plugin-react')).default
const renderer = join(root, 'src/renderer/src')
const mount = '/__janus_design_entry.jsx'
const mountId = normalizePath(join(root, mount))
const html = '<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>#root{height:100%;overflow:auto}</style></head><body><div id="root"></div><script type="module" src="' + mount + '"></script></body></html>'
const componentFile = normalizePath(resolve(root, source))
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { installElectronApiFallback } from '@/lib/electron-api-fallback'
import { initI18n, changeLanguage } from '@/i18n'
import '@/styles/globals.css'
import '@/styles/themes.generated.css'
installElectronApiFallback()
const params = new URLSearchParams(location.search)
document.documentElement.dataset.theme = params.get('theme') || 'dark'
await initI18n()
await changeLanguage(params.get('lang') === 'en' ? 'en' : 'zh-CN')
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
let revision = 0
function render(mod) {
  const candidates = Object.keys(mod).filter(name => /^[A-Z]/.test(name))
  const component = mod.default ?? (candidates.length === 1 && mod[candidates[0]])
  if (!component) { root.render(params.get('lang') === 'en' ? 'Export a default component or a single named React component.' : '请默认导出组件，或只导出一个具名组件。'); return }
  root.render(<PreviewBoundary revision={++revision}>{React.createElement(component)}</PreviewBoundary>)
}
render(await import('virtual:janus-design-component'))
if (import.meta.hot) import.meta.hot.accept('virtual:janus-design-component', mod => { if (mod) render(mod) })
`
const server = await createServer({
  root, configFile: false, envFile: false, publicDir: false, appType: 'custom',
  cacheDir: process.env.JANUSX_DESIGN_CACHE,
  resolve: { alias: { '@': renderer }, dedupe: ['react', 'react-dom'] },
  optimizeDeps: { entries: [resolve(root, source)], include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-i18next', 'i18next', 'zustand'] },
  server: { host: '127.0.0.1', port: 0, open: false, cors: false, fs: { strict: true } },
  plugins: [react(), {
    name: 'janus-design-entry',
    resolveId(id) {
      if (id === mount) return mountId
      if (id === 'virtual:janus-design-component') return componentFile
    },
    load(id) { if (id === mountId) return entry },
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
