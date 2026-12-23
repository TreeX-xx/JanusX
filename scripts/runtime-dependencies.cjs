'use strict'

// The package manager owns placement. Never flatten or reinstall for packaging.
// weave:desktop-release-packaged-deps
const { existsSync, readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')

// Only these direct imports are inlined by electron.vite.config.ts. Another
// consumer of the same package must still keep its own runtime dependency.
const bundled = new Set(['@janusx/llm-core', '@janusx/plugin-sdk', '@janusx/note-tools', 'proxy-chain'])
const aiUi = new Set(['@ai-sdk/react', '@ai-sdk/solid', '@ai-sdk/svelte', '@ai-sdk/vue', 'react', 'sswr', 'svelte'])

function runtimeRoots(root) {
  const app = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  return new Set(Object.keys(app.dependencies).filter(name => !bundled.has(name)))
}

function runtimeDependencies(root) {
  const packages = new Set()
  const manifest = path => JSON.parse(readFileSync(join(root, path, 'package.json'), 'utf8'))

  function visit(path, ancestors) {
    const pkg = path ? manifest(path) : {}
    const names = path ? Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies }) : runtimeRoots(root)
    for (const name of names) {
      if (name === 'electron' || name === 'typescript') continue // Electron builtin and type-only peers
      if (pkg.name === 'ai' && aiUi.has(name)) continue // ai and ai-chat only use the core entry
      if (pkg.name === 'node-pty' && name === 'node-addon-api') continue // C++ headers
      // Search the installed parents from this package to the app root, including
      // scoped packages and nested copies of a different version.
      const parents = [path, ...ancestors]
      const index = parents.findIndex(parent => existsSync(join(root, parent, 'node_modules', name, 'package.json')))
      if (index < 0) {
        if (pkg.optionalDependencies?.[name] || pkg.peerDependenciesMeta?.[name]?.optional) continue
        throw new Error(`Missing runtime dependency ${name} from ${path || 'package.json'}`)
      }
      const child = (parents[index] ? parents[index] + '/' : '') + 'node_modules/' + name
      if (!packages.has(child)) {
        packages.add(child)
        visit(child, parents.slice(index))
      }
    }
  }
  visit('', [])
  if (!packages.size) throw new Error('Empty desktop runtime dependency tree')
  return packages
}

// Only include runtime roots. Descendants inherit their parent's glob, so
// explicitly prune unused nested siblings without moving the ones Node loads.
function runtimePatterns(root) {
  const packages = runtimeDependencies(root)
  const patterns = [], exclusions = []
  for (const path of packages) {
    if (!path.includes('/node_modules/')) patterns.push(path + '/**/*')
    const nested = path + '/node_modules'
    if (!existsSync(join(root, nested))) continue
    for (const entry of readdirSync(join(root, nested))) {
      if (entry.startsWith('.')) continue
      const dir = nested + '/' + entry
      const children = entry.startsWith('@') ? readdirSync(join(root, dir)).map(name => dir + '/' + name) : [dir]
      for (const child of children) if (!packages.has(child)) exclusions.push('!' + child + '{,/**/*}')
    }
  }
  return patterns.sort().concat(exclusions.sort())
}

function verifyRuntimePackages(entries, root) {
  const expected = runtimeDependencies(root)
  const missing = [...expected].filter(dir => !entries.has(dir + '/package.json'))
  if (missing.length) throw new Error('Missing packaged runtime dependencies: ' + missing.slice(0, 10).join(', '))
  for (const path of entries) {
    if (!path.startsWith('node_modules/')) continue
    const match = path.match(/^(.*node_modules\/(?:@[^/]+\/)?(?!@)[^/]+)\//)
    if (match && !expected.has(match[1])) throw new Error('Unexpected packaged dependency: ' + path)
  }
}

function verifyDesktopRuntime(entries, root, platform, arch) {
  verifyRuntimePackages(entries, root)
  for (const path of entries) {
    if (/^(?:packages|plugins|docs|\.officecli|\.npmrc)(?:\/|$)|^out\/(?!(?:preload|main|renderer)(?:\/|$))|^scripts\/(?!design-preview\.mjs$)/.test(path)) {
      throw new Error('Unexpected desktop content: ' + path)
    }
    const target = path.match(/^node_modules\/node-pty\/prebuilds\/([^/]+)/)
    if (target && target[1] !== `${platform}-${arch}`) throw new Error('Foreign node-pty prebuild: ' + path)
  }
  const pty = 'node_modules/node-pty/'
  const dir = platform === 'linux' ? 'build/Release' : `prebuilds/${platform}-${arch}`
  const native = ['pty.node']
  if (platform === 'darwin') native.push('spawn-helper')
  if (platform === 'win32') native.push('conpty.node', 'conpty_console_list.node', 'conpty/conpty.dll',
    'conpty/OpenConsole.exe', 'winpty-agent.exe', 'winpty.dll')
  for (const file of ['out/main/index.js', 'out/preload/index.cjs', 'out/renderer/index.html', 'scripts/design-preview.mjs',
    'out/main/THIRD_PARTY_NOTICES.txt', 'out/renderer/THIRD_PARTY_NOTICES.txt', ...native.map(name => pty + dir + '/' + name)]) {
    if (!entries.has(file)) throw new Error('Missing desktop runtime file: ' + file)
  }
}

module.exports = { runtimeRoots, runtimeDependencies, runtimePatterns, verifyRuntimePackages, verifyDesktopRuntime }
