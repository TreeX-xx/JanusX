// weave:agent-superagent-independence
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dependencyDifferences, publicArchives } from './public-archives.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = join(root, 'plugins/superagent')
const read = async path => JSON.parse(await readFile(path, 'utf8'))
const put = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n')
const files = ['package.json', 'tsconfig.json', 'build.mjs', 'src', 'test', 'manifest.json', 'README.md']
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

function npm(args, cwd) {
  const cli = process.env.npm_execpath ?? (process.platform === 'win32' ? join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js') : undefined)
  const env = { ...process.env, JANUSX_SUPERAGENT_STANDALONE: '1' }
  for (const key of ['JANUSX_PLUGIN_SIGNING_KEY', 'JANUSX_PLUGIN_KEY_ID', 'JANUSX_PLUGIN_BUILD_ROOT', 'NODE_PATH', 'NODE_OPTIONS']) delete env[key]
  return execFileSync(cli ? process.execPath : 'npm', cli ? [cli, ...args] : args, {
    cwd, env, windowsHide: true, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
}

async function install(project, update) {
  const vendor = join(project, 'vendor')
  await mkdir(vendor)
  const sources = ['plugin-sdk', 'ui'].map(name => join(root, 'packages', name))
  const dependencies = await publicArchives({ sources, vendor, cache: join(root, '.cache/plugin-archives'), npm: args => npm(args, root) })
  const pkg = await read(join(project, 'package.json'))
  for (const dep of dependencies) if (pkg.dependencies[dep.name] !== 'file:vendor/' + dep.file)
    throw new Error('SuperAgent public archive changed: ' + dep.name)
  const pins = { schemaVersion: 1, dependencies }
  const lockFile = join(project, 'package-lock.json')
  if (update) {
    const lock = await read(join(source, 'package-lock.json')).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (lock) {
      for (const dep of dependencies) {
        const key = 'node_modules/' + dep.name
        if (lock.packages[key]?.integrity !== dep.integrity) delete lock.packages[key]
      }
      await put(lockFile, lock)
    }
    await put(join(project, 'build-dependencies.lock.json'), pins)
    npm(['install', '--package-lock-only', '--ignore-scripts', '--prefer-offline', '--no-fund', '--no-audit'], project)
  } else {
    const differences = dependencyDifferences(await read(join(source, 'build-dependencies.lock.json')), pins)
    if (differences.length) throw new Error('Review the changed SDK/UI and run npm run plugins:superagent:verify -- --update-lock\n' + differences.join('\n'))
    for (const name of ['package-lock.json', 'build-dependencies.lock.json']) await cp(join(source, name), join(project, name))
  }
  const lock = await read(lockFile)
  if (lock.version !== pkg.version || lock.packages[''].version !== pkg.version) throw new Error('SuperAgent lock version mismatch')
  for (const row of Object.values(lock.packages)) {
    if (row.link || row.resolved && !row.resolved.startsWith('https://') && !row.resolved.startsWith('file:vendor/'))
      throw new Error('Nonportable SuperAgent dependency')
  }
  npm(['ci', '--ignore-scripts', '--prefer-offline', '--no-fund', '--no-audit'], project)
}

// The regular verifier, the signed test carrier and the release packager all
// consume the same isolated build. The optional fixture never edits the source tree.
export async function buildStandaloneSuperAgent(output, { prepare, update = false, exportTo } = {}) {
  const project = await mkdtemp(join(await realpath(tmpdir()), 'superagent-standalone-'))
  try {
    const path = relative(root, project)
    if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) throw new Error('Build outside the JanusX checkout')
    for (const item of files) await cp(join(source, item), join(project, item), { recursive: true })
    await install(project, update)
    if (prepare) await prepare(project)
    const meta = await read(join(project, 'package.json'))
    const manifest = await read(join(project, 'manifest.json'))
    if (meta.version !== manifest.version) throw new Error('Standalone SuperAgent version mismatch')
    console.log(npm(['run', 'check'], project).trim())
    for (const file of ['settings.html', 'settings.js', 'settings.css', 'workers.html', 'view.js', 'view.css'])
      await readFile(join(project, 'dist/ui', file))
    const service = await readFile(join(project, manifest.native.entry))
    for (const item of ['dist', 'manifest.json']) await cp(join(project, item), join(output, item), { recursive: true })
    if (update) for (const name of ['package-lock.json', 'build-dependencies.lock.json']) await cp(join(project, name), join(source, name))
    if (exportTo) {
      await mkdir(exportTo)
      for (const name of [...files, 'vendor', 'package-lock.json', 'build-dependencies.lock.json'])
        await cp(join(project, name), join(exportTo, name), { recursive: true })
    }
    return { version: manifest.version, service: sha256(service) }
  } finally { await rm(project, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = await mkdtemp(join(tmpdir(), 'superagent-artifacts-'))
  try {
    const exportTo = process.argv.find(arg => arg.startsWith('--export-to='))?.slice('--export-to='.length)
    const { version, service } = await buildStandaloneSuperAgent(output, { update: process.argv.includes('--update-lock'), exportTo })
    console.log('Verified standalone SuperAgent ' + version + ' with service SHA-256 ' + service)
  } finally { await rm(output, { recursive: true, force: true }) }
}
