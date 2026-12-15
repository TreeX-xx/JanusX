// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { createHash } from 'node:crypto'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const globalStyle = 'src/renderer/src/styles/globals.css'
const content = 'src/renderer/**/*.{html,tsx,ts,css}'

function styleInputs(root, expectedPipeline) {
  const project = createRequire(join(root, 'package.json'))
  const hash = createHash('sha256')
  const files = new Set()
  function add(name, path) {
    files.add(path)
    hash.update(name + '\0').update(createHash('sha256').update(readFileSync(path)).digest())
  }
  for (const name of ['tailwind.config.js', 'postcss.config.js']) add(name, join(root, name))
  for (const name of ['vite', 'tailwindcss', 'postcss']) hash.update(project(name + '/package.json').version + '\0')
  const pipeline = hash.copy().digest('hex')
  if (expectedPipeline && pipeline !== expectedPipeline) return null
  add('package.json', join(root, 'package.json'))
  for (const name of ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']) {
    const path = join(root, name)
    files.add(path)
    if (existsSync(path)) add(name, path)
  }
  add('@janusx/ui/scrollbars.css', project.resolve('@janusx/ui/scrollbars.css'))
  const sources = globSync(content, { cwd: root }).map(file => file.replaceAll('\\', '/')).sort()
  for (const file of sources) add(file, join(root, file))
  return { pipeline, digest: hash.digest('hex'), files }
}

export async function compilePreviewStyles(root, inputs = styleInputs(root)) {
  const project = createRequire(join(root, 'package.json'))
  const configPath = join(root, 'tailwind.config.js')
  const config = project('tailwindcss/loadConfig')(configPath)
  if (config.content?.length !== 1 || config.content[0] !== './' + content || config.plugins?.length || config.presets?.length) return null
  const { preprocessCSS, resolveConfig } = await import(pathToFileURL(project.resolve('vite')).href)
  const file = join(root, globalStyle)
  const vite = await resolveConfig({ root, configFile: false, envFile: false, css: { postcss: { plugins: [project('tailwindcss')(configPath)] } } }, 'serve')
  const style = await preprocessCSS(readFileSync(file, 'utf8'), file, vite)
  // Relative assets and extra configuration dependencies belong to the normal Vite pipeline.
  if ([...style.deps].some(path => !inputs.files.has(resolve(path))) || /url\s*\(/i.test(style.code)) return null
  if (styleInputs(root).digest !== inputs.digest) return null
  return { pipeline: inputs.pipeline, digest: inputs.digest, css: style.code }
}

function readSnapshot(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

export function previewStyles(root, bundledFile, previousFile, remember) {
  let enabled = true
  let files
  let prepared
  const target = join(root, globalStyle).replaceAll('\\', '/')
  async function prepare() {
    try {
      const bundled = readSnapshot(bundledFile)
      if (!bundled?.pipeline) return null
      const inputs = styleInputs(root, bundled.pipeline)
      if (!inputs) return null
      files = inputs.files
      if (inputs.digest === bundled.digest && typeof bundled.css === 'string') return bundled.css
      const previous = readSnapshot(previousFile)
      if (previous?.digest === inputs.digest && typeof previous.css === 'string') return previous.css
      const local = await compilePreviewStyles(root, inputs)
      if (local && enabled) remember(local)
      return local?.css
    } catch { return null }
  }
  return {
    name: 'janus-preview-styles', enforce: 'pre',
    async load(id) {
      if (id !== target || !enabled) return
      prepared ??= prepare()
      const css = await prepared
      if (!enabled || !css) return
      for (const file of files) this.addWatchFile(file)
      return css
    },
    configureServer(server) {
      server.watcher.on('all', (event, path) => {
        if (!files || !['add', 'unlink', 'change'].includes(event)) return
        const file = resolve(path)
        if (!files.has(file) && !(file.startsWith(join(root, 'src/renderer') + sep) && /\.(html|tsx|ts|css)$/.test(file))) return
        // After the first edit PostCSS watches existing files. New candidates still need a refresh.
        if (!enabled && event === 'change') return
        enabled = false
        const module = server.moduleGraph.getModuleById(target)
        if (module) void server.reloadModule(module).catch(error => server.config.logger.error(String(error)))
      })
    },
  }
}
