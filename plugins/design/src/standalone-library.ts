// weave:plugins-design-design-preview
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { standalonePrefix, standaloneEntry, designFolderName } from '../../../src/shared/design/standalone'
import { changePages } from '../../../src/shared/design/page-links'
import type { DesignEntry, PageChange } from '../../../src/shared/ipc/design'

const marker = 'janusx.design.json'
const validId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const imports = Object.fromEntries(Object.entries({ react: 'react', 'react-dom': 'dom', 'react-dom/client': 'client', 'react/jsx-runtime': 'jsx' })
  .map(([pkg, file]) => [pkg, './__janus_react/' + file + '.js']))
const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script type="importmap">${JSON.stringify({ imports })}</script><link rel="stylesheet" href="./style.css"></head>
<body><div id="root"></div><script type="module">
function report(error) {
  const message = document.createElement('pre')
  message.setAttribute('role', 'alert')
  message.textContent = error?.message || String(error)
  document.getElementById('root').replaceChildren(message)
}
window.addEventListener('error', event => report(event.error || event.message))
let mounted = false
const ready = () => parent.postMessage({ type: 'janusx:design-ready' }, '*')
window.addEventListener('message', event => {
  if (mounted && event.source === parent && event.data?.type === 'janusx:design-appearance') ready()
})
await import('./main.tsx').catch(report)
mounted = true
ready()
</script></body></html>
`
function template(id: string, name: string) {
  return {
    'index.html': html,
    'main.tsx': "import { createRoot } from 'react-dom/client'\nimport { flushSync } from 'react-dom'\nimport App from './App'\n\nconst root = createRoot(document.getElementById('root')!)\nflushSync(() => root.render(<App />))\n",
    [standaloneEntry]: 'export default function App() {\n  return <main><h1>{' + JSON.stringify(name) + '}</h1></main>\n}\n',
    'style.css': 'html { color-scheme: light dark; font-family: system-ui, sans-serif; }\nbody { margin: 0; }\nmain { min-height: 100vh; box-sizing: border-box; padding: 32px; }\n',
    [marker]: JSON.stringify({ version: 1, id, entry: standaloneEntry }, null, 2) + '\n',
  }
}
type Item = DesignEntry & { folder: string }
export class StandaloneLibrary {
  constructor(private directory: string) {}
  private record(source: string) {
    const id = source.slice(standalonePrefix.length)
    if (source !== standalonePrefix + id || !validId.test(id)) throw new Error('Invalid independent design')
    return join(this.directory, id + '.json')
  }
  private async get(source: string): Promise<Item> {
    const entry = JSON.parse(await readFile(this.record(source), 'utf8')) as Item
    if (entry.source !== source || typeof entry.folder !== 'string' || !isAbsolute(entry.folder) ||
      typeof entry.name !== 'string' || !entry.name || !Number.isFinite(Date.parse(entry.updated))) throw new Error('Invalid independent design record')
    return entry
  }
  async list() {
    const names = await readdir(this.directory).catch((err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT') return []; throw err })
    const entries = await Promise.all(names.filter(name => name.endsWith('.json') && validId.test(name.slice(0,-5)))
      .map(name => this.get(standalonePrefix + name.slice(0,-5)).catch(() => null)))
    return entries.filter((entry): entry is Item => entry !== null).sort((a,b) => b.updated.localeCompare(a.updated))
  }
  private async put(entry: Item) {
    await mkdir(this.directory, { recursive: true })
    const file = this.record(entry.source), temp = file + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temp, JSON.stringify(entry), { flag: 'wx' })
      await rename(temp, file)
    } finally { await rm(temp, { force: true }) }
    return entry
  }
  async create(parent: string, title: string, starter?: string) {
    const name = title.trim()
    if (!name || name.length > 100) throw new Error('Invalid design name')
    const root = await realpath(parent)
    const folder = join(root, designFolderName(name)), id = randomUUID()
    await mkdir(folder)
    const written: string[] = []
    try {
      await mkdir(join(folder,'assets'))
      const files = template(id, name)
      if (starter) files[standaloneEntry] = starter
      for (const [file, content] of Object.entries(files)) {
        const path = join(folder, file)
        await writeFile(path, content, { flag: 'wx' })
        written.push(path)
      }
    } catch (error) {
      for (const path of written) await rm(path, { force: true })
      await rmdir(join(folder,'assets')).catch(() => {})
      await rmdir(folder).catch(() => {})
      throw error
    }
    // A complete folder can be registered again if saving the library record fails.
    return this.put({ source: standalonePrefix + id, folder, name, updated: new Date().toISOString() })
  }
  private async inspect(folder: string) {
    const root = await realpath(folder)
    for (const file of [marker, standaloneEntry, 'index.html']) {
      if (!(await lstat(join(root,file))).isFile()) throw new Error('Invalid design folder')
    }
    const manifest = JSON.parse(await readFile(join(root,marker), 'utf8'))
    if (manifest.version !== 1 || manifest.entry !== standaloneEntry || typeof manifest.id !== 'string' || !validId.test(manifest.id)) throw new Error('Invalid design folder')
    return { root, source: standalonePrefix + manifest.id }
  }
  async resolve(source: string) {
    const entry = await this.get(source)
    try {
      const { root, source: found } = await this.inspect(entry.folder)
      if (found === source && root === entry.folder) return { ...entry, folder: root }
    } catch { /* A moved, replaced or incomplete folder is recoverable from the library. */ }
    throw new Error('DESIGN_SOURCE_MISSING')
  }
  async register(folder: string, original?: string) {
    const { root, source } = await this.inspect(folder).catch(() => { throw new Error('DESIGN_INVALID_FOLDER') })
    if (original && source !== original) throw new Error('DESIGN_WRONG_FOLDER')
    const previous = await this.get(source).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; return null })
    if (previous && previous.folder !== root && await this.resolve(source).then(() => true, () => false)) throw new Error('DESIGN_DUPLICATE_FOLDER')
    return this.put({ ...previous, source, folder: root, name: previous?.name ?? basename(root), updated: new Date().toISOString() })
  }
  async pages(source: string, change: PageChange) {
    if (change.operation === 'add') await this.resolve(change.target)
    return this.put(changePages(await this.list(), source, change))
  }
  async remove(source: string) {
    const items = await this.list()
    const parent = items.find(item => item.pages?.some(page => page.source === source))
    if (parent) await this.put(changePages(items, parent.source, { operation: 'remove', target: source }))
    await rm(this.record(source), { force: true })
  }
  async file(source: string) { return join((await this.resolve(source)).folder, standaloneEntry) }
}
