// Local browser modules for the offline React template. No project code runs in the main process.
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { app } from 'electron'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'

let runtimeDirectory: string | undefined
export function designRuntimeDirectory() {
  if (!runtimeDirectory) {
    const root = app.getAppPath()
    const candidates = [join(root, 'out/main'), root]
    if (!app.isPackaged && process.env.JANUSX_DEV_BUILD_ROOT) candidates.unshift(join(process.env.JANUSX_DEV_BUILD_ROOT, 'main'))
    runtimeDirectory = candidates.map(dir => join(dir, 'design-runtime')).find(dir => existsSync(join(dir, 'compiler.cjs')))
  }
  return runtimeDirectory
}
function runtimeFile(name: string) {
  const dir = designRuntimeDirectory()
  if (!dir) throw new Error('Independent design runtime is missing')
  return join(dir, name)
}
const requireAsset = createRequire(import.meta.url)

export async function standaloneModule(root: string, parts: string[], observe: (file: string) => void): Promise<Buffer | string | { location: string }> {
  if (parts[0] === '__janus_react' && parts.length === 2 && /^(?:react|dom|client|jsx|chunk-[A-Z0-9]+)\.js$/.test(parts[1])) {
    return readFile(runtimeFile(parts[1]))
  }
  const requested = join(root, ...parts)
  const candidates = extname(requested) ? [requested] : ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js'].map(suffix => requested + suffix)
  for (const candidate of candidates) {
    const file = await realpath(candidate).catch(() => null)
    if (!file) continue
    const path = relative(root, file)
    if (isAbsolute(path) || path.split(sep).some(part => part.startsWith('.'))) throw new Error('Invalid design module')
    const info = await stat(file)
    if (!info.isFile()) continue
    observe(file)
    if (candidate !== requested) {
      // Redirect so the browser resolves nested imports from the actual source file.
      const url = './' + relative(dirname(requested), candidate).split(sep).map(encodeURIComponent).join('/')
      return { location: url }
    }
    const ext = extname(file).toLowerCase()
    if (ext === '.css') return 'const l=document.createElement("link");l.rel="stylesheet";l.href=import.meta.url;document.head.append(l);export default l.href;'
    if (!['.tsx','.jsx','.ts','.js','.mjs','.json'].includes(ext)) return 'export default import.meta.url;'
    if (info.size > 4 * 1024 * 1024) throw new Error('Design module exceeds 4 MiB')
    const source = await readFile(file, 'utf8')
    if (ext === '.json') return 'export default ' + JSON.stringify(JSON.parse(source))
    const { transform } = requireAsset(runtimeFile('compiler.cjs')) as typeof import('sucrase')
    return transform(source, { transforms: ['typescript','jsx'], jsxRuntime: 'automatic', production: true, filePath: path }).code
  }
  // A missing import may be created after the component that imports it was saved.
  for (const candidate of candidates) {
    let file = candidate
    while (file !== root) {
      const parent = dirname(file)
      const actual = await realpath(parent).catch(() => null)
      if (actual) {
        const path = relative(root, actual)
        if (!isAbsolute(path) && !path.split(sep).some(part => part.startsWith('.'))) observe(join(actual, basename(file)))
        break
      }
      file = parent
    }
  }
  throw new Error('Design module not found: ' + parts.join('/'))
}
