// weave:plugins-design-design-preview
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { canvasData, type CanvasState } from '../../shared/design/studio'
import { isStandalone, standaloneEntry } from '../../shared/design/standalone'
import type { DesignEntry } from '../../shared/ipc/design'
import { designCall } from './plugin'
import { DesignCommandError } from './commands'
import { projectDesignSource } from './project'
import { isProjectPage } from '../../shared/design/targets'

export const blankComponent = (name: string) => [
  'export default function Design() {', '  return (',
  '    <main style={{ minHeight: "100vh", padding: 32, background: "var(--shell-canvas, Canvas)", color: "var(--shell-text, CanvasText)" }}>',
  '      <h1>{' + JSON.stringify(name) + '}</h1>', '    </main>', '  )', '}', '',
].join('\n')
export const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')
export const canvasMarker = /^const content = (\{.*\}) \/\/ janusx-studio-v1$/m
export function parseCanvas(source:string): CanvasState | null {
  const value = canvasMarker.exec(source)
  if (!value) return null
  try {
    const data = canvasData.parse(JSON.parse(value[1]))
    return { data, revision:digest(source) }
  } catch { return null }
}

export const assetPattern = /\.(?:png|jpe?g|gif|svg|avif|webp|ico|woff2?|ttf|otf|mp4|webm)$/i
const textPattern = /\.(?:[cm]?[jt]sx?|css|scss|less|vue|html?|json)$/i
export function inside(root: string, path: string) {
  const rel = relative(root, path)
  return !!rel && !isAbsolute(rel) && !rel.split(sep).some(part => part.startsWith('.') || ['node_modules', 'dist', 'out', 'coverage', 'build', 'vendor'].includes(part))
}
export async function resolveIndependent(root: string, source: string) {
  const entry = await designCall<DesignEntry & { folder: string }>('library.resolve', { source })
  if (entry.folder !== root && !inside(root, entry.folder)) throw new DesignCommandError('This independent design is outside the current worktree.')
  return entry
}

export async function designFiles(root: string, source: string) {
  if (isStandalone(source)) {
    const { folder } = await resolveIndependent(root, source)
    return { source, directory: folder, entry: standaloneEntry, owned: true, independent: true }
  }
  if (isProjectPage(source)) throw new DesignCommandError('Choose a local design file for this command.')
  const file = await projectDesignSource(root, source)
  const directory = dirname(join(root, file))
  if (!inside(root, join(root, file))) throw new DesignCommandError('Choose a visible design file in this worktree.')
  return { source: file, directory, entry: basename(file), owned: /^(?:designs?|prototypes|mockups)\/[^/]+\//i.test(file), independent: false }
}
export type Files = Awaited<ReturnType<typeof designFiles>>
export type Snapshot = Map<string, { bytes: Buffer; hash: string }>
const maxBytes = 32 * 1024 * 1024
const tooLarge = () => new DesignCommandError('Design exceeds the limit of 256 files or 32 MiB.')

// Only follow local imports below the entry directory. Never walk unrelated project siblings.
export async function collectFiles(design: Files) {
  const { directory, entry, independent } = design
  const files: Snapshot = new Map()
  const pending = new Set(independent ? [entry, 'index.html', 'style.css', 'main.tsx'] : [entry])
  const external = new Set<string>()
  let total = 0
  for (const name of pending) {
    if (pending.size > 512) throw tooLarge()
    const base = resolve(directory, name)
    if (!inside(directory, base)) { external.add(name); continue }
    const extensions = ['', '.tsx', '.ts', '.jsx', '.js', '.vue', '.json', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']
    let resolved = false
    for (const ext of extensions) {
      const path = base + ext
      if (!assetPattern.test(path) && !textPattern.test(path)) continue
      const stat = await lstat(path).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e
      })
      if (!stat?.isFile() || await realpath(path) !== path) continue
      const key = relative(directory, path).split(sep).join('/')
      resolved = true
      if (files.has(key)) break
      if (files.size >= 256 || (total += stat.size) > maxBytes) throw tooLarge()
      const bytes = await readFile(path)
      files.set(key, { bytes, hash: digest(bytes) })
      if (textPattern.test(key)) {
        const code = bytes.toString()
        if (key === entry) {
          // The studio assembles these local URLs dynamically, outside the static import scan.
          const data = parseCanvas(code)?.data
          if (data?.image && data.format) pending.add('assets/janusx-' + data.image + '.' + data.format)
          if (data?.layout === 'hero') pending.add('assets/janusx-lake.webp')
        }
        for (const match of code.matchAll(/(?:(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*|@import\s*|\b(?:src|href)\s*=\s*)["']|\burl\(\s*["']?)([^'"\s)<>;]{1,512})/g)) {
          const value = match[1].split(/[?#]/)[0]
          if (!value || /^(?:data:|https?:|#)/.test(value)) continue
          if (!value.startsWith('.') && !assetPattern.test(value) && !/\.(?:css|[cm]?js|html?)$/.test(value)) {
            if (/^[a-zA-Z@][\w@/.-]*$/.test(value)) external.add(value)
            continue
          }
          if (isAbsolute(value) || value.includes('\\') || value.includes(':')) { external.add(value); continue }
          const child = relative(directory, resolve(dirname(path), value)).split(sep).join('/')
          if (child && !pending.has(child)) pending.add(child)
          if (pending.size > 512) throw tooLarge()
        }
      }
      break
    }
    if (!resolved) external.add(name)
  }
  if (!files.has(entry)) throw new DesignCommandError('Design entry unavailable.')
  return { files, external: [...external].sort().slice(0, 200) }
}

export async function ensureFolder(root: string, path: string) {
  if (!inside(root, path)) throw new DesignCommandError('Invalid design folder.')
  let current = root
  for (const part of relative(root, path).split(sep)) {
    current = join(current, part)
    await mkdir(current).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST') throw e })
    if (await realpath(current) !== current || !(await lstat(current)).isDirectory()) throw new DesignCommandError('Invalid design folder.')
  }
}
