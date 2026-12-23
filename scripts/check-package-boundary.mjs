import { existsSync, globSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { buildSync } from 'esbuild'
import runtime from './runtime-dependencies.cjs'
import { fileURLToPath } from 'node:url'

// A closed list keeps scratch files, workspace sources and unrelated out/
// directories out of the app even if they appear after a clean CI build.
const APP_FILES = [
  'package.json', 'LICENSE', 'NOTICE', 'TRADEMARKS.md', 'scripts/design-preview.mjs',
  'out/main/**/*', 'out/preload/**/*', 'out/renderer/**/*',
  '!resources/officecli{,/**/*}', '!**/*.map', '!**/*.jxp', '!**/bundled-plugins{,/**/*}',
]

const REQUIRED_OUTPUTS = [
  'out/preload/index.cjs',
  'out/renderer/index.html',
]

export function parseFilesList(yaml) {
  const lines = yaml.split(/\r?\n/)
  let foundFiles = false
  let inFiles = false
  const values = []

  for (const [index, line] of lines.entries()) {
    if (line.includes('\t')) throw new Error(`Tabs are unsupported in electron-builder.yml at line ${index + 1}`)

    const topLevelFiles = line.match(/^files\s*:(.*)$/)
    if (topLevelFiles) {
      if (foundFiles) throw new Error('Duplicate top-level files key')
      if (topLevelFiles[1].trim() && !topLevelFiles[1].trim().startsWith('#')) {
        throw new Error('The top-level files value must be a block sequence')
      }
      foundFiles = true
      inFiles = true
      continue
    }

    if (!inFiles) continue
    if (!line.trim() || /^\s*#/.test(line)) continue
    if (!/^\s/.test(line)) {
      if (!/^[A-Za-z0-9_-]+\s*:/.test(line)) {
        throw new Error(`Unsupported content after files sequence at line ${index + 1}`)
      }
      inFiles = false
      continue
    }

    const item = line.match(/^  -\s+(\S+)\s*$/)
    if (!item) throw new Error(`Unsupported files sequence content at line ${index + 1}`)
    // YAML scalars: patterns are quoted when they carry minimatch punctuation.
    const raw = item[1]
    const quoted = raw.length > 1 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
    values.push(quoted ? raw.slice(1, -1) : raw)
  }

  if (!foundFiles) throw new Error('Missing top-level files list')
  return values
}

export function validateFilePatterns(patterns) {
  const unique = new Set(patterns)
  if (unique.size !== patterns.length) throw new Error('Package files allowlist contains duplicate entries')
  const missing = APP_FILES.filter(pattern => !unique.has(pattern))
  if (missing.length) throw new Error('Missing desktop file patterns: ' + missing.join(', '))
  // exclusions:check checks the exact installed graph. Here require literal
  // package names so a wildcard cannot silently re-include the working tree.
  const runtime = /^node_modules\/(?:@[\w.-]+\/)?[\w-][\w.-]*\/\*\*\/\*$/
  const nested = /^!(?:node_modules\/(?:@[\w.-]+\/)?[\w-][\w.-]*\/)+node_modules\/(?:@[\w.-]+\/)?[\w-][\w.-]*\{,\/\*\*\/\*\}$/
  const unexpected = patterns.filter(p => !APP_FILES.includes(p) && !runtime.test(p) && !nested.test(p))
  if (unexpected.length) throw new Error('Unexpected desktop file patterns: ' + unexpected.join(', '))
  if (!patterns.some(p => runtime.test(p))) throw new Error('Missing runtime packages')
}

// Check the assembled archive as well as the builder configuration. This does
// not prove the host bundles are free of legacy Blueprint business imports.
export function validatePackagedPluginEntries(entries) {
  const leaked = [...entries].map((entry) => entry.replaceAll('\\', '/').replace(/^\/+/, '')).filter((entry) =>
    /^(?:plugins|node_modules\/(?:@janusx\/blueprint|@xyflow))(?:\/|$)/.test(entry))
  if (leaked.length) throw new Error(`Downloadable plugin files must not ship in the application: ${leaked.slice(0, 5).join(', ')}`)
}

export function validateDependencyContract(root) {
  const appPackage = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'))
  const corePackage = JSON.parse(readFileSync(`${root}/packages/llm-core/package.json`, 'utf8'))
  const appAiVersion = appPackage.dependencies?.ai
  const corePeerVersion = corePackage.peerDependencies?.ai
  const coreDevVersion = corePackage.devDependencies?.ai

  if (!appPackage.dependencies?.['@janusx/llm-core']) {
    throw new Error('Root package must declare @janusx/llm-core as a workspace dependency')
  }
  if (!appAiVersion || appAiVersion !== corePeerVersion || appAiVersion !== coreDevVersion) {
    throw new Error(
      `AI SDK contract mismatch: app=${appAiVersion || 'missing'}, peer=${corePeerVersion || 'missing'}, dev=${coreDevVersion || 'missing'}`,
    )
  }

  const tsconfig = JSON.parse(readFileSync(`${root}/tsconfig.json`, 'utf8'))
  const paths = tsconfig.compilerOptions?.paths ?? {}
  if (paths.ai || paths['@ai-sdk/*']) {
    throw new Error('AI SDK must use standard Node resolution; remove ai/@ai-sdk path aliases')
  }
}

// Inspect every shipped entry and lazy chunk. Only builtins and declared
// external packages may remain after Vite bundles the workspace dependencies.
export function validateRuntimeBundle(root) {
  const entries = globSync('out/{main,preload}/**/*.{js,cjs,mjs}', { cwd: root })
  const external = runtime.runtimeRoots(root)
  const { metafile } = buildSync({
    absWorkingDir: root, entryPoints: entries, platform: 'node', format: 'esm', packages: 'external',
    bundle: true, outdir: 'out/check', write: false, metafile: true, logLevel: 'silent',
  })
  for (const [file, input] of Object.entries(metafile.inputs)) {
    for (const item of input.imports) {
      if (!item.external || isBuiltin(item.path) || ['electron', 'original-fs'].includes(item.path)) continue
      const name = item.path.split('/').slice(0, item.path.startsWith('@') ? 2 : 1).join('/')
      if (!external.has(name)) throw new Error(`Unexpected external dependency ${item.path} in ${file}`)
    }
    // createRequire().resolve calls are not imports in the esbuild metafile.
    if (/\brequire\w*(?:\.resolve)?\(\s*["']@janusx\/llm-core(?:\/[^"']*)?["']/.test(readFileSync(`${root}/${file}`, 'utf8'))) {
      throw new Error(`Bundled main process still resolves @janusx/llm-core at runtime: ${file}`)
    }
  }
}

export function checkPackageBoundary(root = process.cwd()) {
  const config = readFileSync(`${root}/electron-builder.yml`, 'utf8')
  validateFilePatterns(parseFilesList(config))

  const appPackage = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'))
  const entries = [appPackage.main, ...Object.values(appPackage.bin ?? {})]
  if (entries.some((path) => typeof path !== 'string' || !/^out\/main\/[\w./-]+\.js$/.test(path) || path.split('/').includes('..'))) {
    throw new Error('Package main and bin entries must name JavaScript outputs under out/main/')
  }
  const missingOutputs = [...new Set([...REQUIRED_OUTPUTS, ...entries])].filter((path) => !existsSync(`${root}/${path}`))
  if (missingOutputs.length) {
    throw new Error(`Run the production build first; missing package outputs: ${missingOutputs.join(', ')}`)
  }
  validateDependencyContract(root)
  validateRuntimeBundle(root)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    checkPackageBoundary()
    console.log('Package boundary verified: desktop output paths and dependency contract are valid.')
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
