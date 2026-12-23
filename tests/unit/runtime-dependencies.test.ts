import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FileMatcher } from 'app-builder-lib/out/fileMatcher.js'
import runtime from '../../scripts/runtime-dependencies.cjs'
import hooks from '../../scripts/electron-before-pack.cjs'
import { parseFilesList } from '../../scripts/check-package-boundary.mjs'

describe('packaged dependency paths', () => {
  it('keeps hoisted, scoped and nested versions, fails on missing required dependencies and rejects leaks', () => {
    const root = mkdtempSync(join(tmpdir(), 'janusx-runtime-'))
    function pkg(path: string, manifest: object) {
      mkdirSync(join(root, path), { recursive: true })
      writeFileSync(join(root, path, 'package.json'), JSON.stringify(manifest))
    }
    try {
      pkg('', { dependencies: { ai: '*', '@scope/parent': '*', shared: '*' } })
      pkg('node_modules/ai', { name: 'ai', dependencies: { '@ai-sdk/vue': '*', shared: '*' } })
      pkg('node_modules/shared', { name: 'shared' })
      pkg('node_modules/@scope/parent', { dependencies: { child: '*' }, optionalDependencies: { absent: '*' } })
      pkg('node_modules/@scope/parent/node_modules/child', { peerDependencies: { shared: '*', peer: '*' } })
      pkg('node_modules/@scope/parent/node_modules/shared', { name: 'shared' })
      pkg('node_modules/@scope/parent/node_modules/unused', {})
      expect(() => runtime.runtimeDependencies(root)).toThrow(/Missing runtime dependency peer/)
      pkg('node_modules/peer', { dependencies: { ai: '*' } })
      const paths = runtime.runtimeDependencies(root)
      expect(paths).toEqual(new Set(['node_modules/ai', 'node_modules/shared', 'node_modules/peer',
        'node_modules/@scope/parent', 'node_modules/@scope/parent/node_modules/shared', 'node_modules/@scope/parent/node_modules/child']))
      expect(runtime.runtimePatterns(root)).toContain('!node_modules/@scope/parent/node_modules/unused{,/**/*}')
      const entries = new Set([...paths].map(path => path + '/package.json'))
      runtime.verifyRuntimePackages(entries, root)
      const extra = 'node_modules/@scope/parent/node_modules/unused/index.js'
      expect(() => runtime.verifyRuntimePackages(new Set([...entries, extra]), root)).toThrow(/Unexpected packaged dependency/)
      entries.delete('node_modules/@scope/parent/node_modules/shared/package.json')
      expect(() => runtime.verifyRuntimePackages(entries, root)).toThrow(/parent\/node_modules\/shared/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('retains runtime and dynamic imports while omitting renderer, workspace, installer and test copies', () => {
    const paths = runtime.runtimeDependencies(process.cwd())
    for (const dependency of ['ai', 'ai-chat', '@ai-sdk/ui-utils', 'ai-chat/node_modules/@ai-sdk/ui-utils',
      'execa', 'chrome-devtools-mcp', 'mdast-util-from-markdown', 'node-pty', 'electron-updater']) {
      expect(paths).toContain('node_modules/' + dependency)
    }
    for (const dependency of ['electron', '@electron-internal/extract-zip', '@electron/get', 'typescript',
      'ai-chat/node_modules/@ai-sdk/react', '@ai-sdk/vue', 'svelte', 'react', '@xterm/xterm', 'pdfjs-dist',
      '@janusx/llm-core', 'selfsigned', 'vitest', 'proxy-agent']) {
      expect(paths).not.toContain('node_modules/' + dependency)
    }
  })
})

describe('electron-builder native module filter', () => {
  const patterns = parseFilesList(readFileSync('electron-builder.yml', 'utf8'))
  function filter(platform: string, arch: string) {
    const base = resolve('node_modules')
    const matcher = new FileMatcher(base, base, (value: string) => value, hooks.moduleFilter(patterns, platform, arch, false))
    const include = matcher.createFilter()
    return (path: string) => include(join(base, path), { isDirectory: () => false })
  }
  it.each(['arm64', 'x64'])('ships only the matching prebuilt terminal for %s', arch => {
    const mac = filter('darwin', arch)
    const win = filter('win32', arch)
    const other = arch === 'x64' ? 'arm64' : 'x64'
    for (const file of ['pty.node', 'spawn-helper']) {
      expect(mac(`node-pty/prebuilds/darwin-${arch}/${file}`)).toBe(true)
      expect(mac(`node-pty/prebuilds/darwin-${other}/${file}`)).toBe(false)
      expect(win(`node-pty/prebuilds/darwin-${arch}/${file}`)).toBe(false)
    }
    for (const file of ['conpty.node', 'conpty/conpty.dll', 'conpty/OpenConsole.exe', 'winpty.dll', 'winpty-agent.exe']) {
      expect(win(`node-pty/prebuilds/win32-${arch}/${file}`)).toBe(true)
      expect(win(`node-pty/prebuilds/win32-${other}/${file}`)).toBe(false)
      expect(mac(`node-pty/prebuilds/win32-${arch}/${file}`)).toBe(false)
    }
    for (const include of [mac, win]) {
      expect(include('node-pty/lib/index.js')).toBe(true)
      expect(include('node-pty/lib/unixTerminal.test.js')).toBe(false)
      expect(include('node-pty/third_party/conpty/v/win10-x64/OpenConsole.exe')).toBe(false)
      expect(include('ai-chat/node_modules/@ai-sdk/react/dist/index.js')).toBe(false)
      expect(include('ai-chat/node_modules/@ai-sdk/ui-utils/dist/index.js')).toBe(true)
      expect(include('vitest/dist/index.js')).toBe(false)
    }
  })
  it('keeps the locally built Linux addon', () => {
    const include = filter('linux', 'x64')
    expect(include('node-pty/build/Release/pty.node')).toBe(true)
    expect(include('node-pty/prebuilds/win32-x64/pty.node')).toBe(false)
  })
})

it('validates required helpers against the packaged target and rejects foreign binaries and scratch files', () => {
  const root = process.cwd()
  const entries = new Set([...runtime.runtimeDependencies(root)].map(path => path + '/package.json'))
  for (const file of ['out/main/index.js', 'out/preload/index.cjs', 'out/renderer/index.html', 'scripts/design-preview.mjs',
    'out/main/THIRD_PARTY_NOTICES.txt', 'out/renderer/THIRD_PARTY_NOTICES.txt',
    'node_modules/node-pty/prebuilds/darwin-arm64/pty.node']) entries.add(file)
  const verify = (extra: string[] = []) => runtime.verifyDesktopRuntime(new Set([...entries, ...extra]), root, 'darwin', 'arm64')
  expect(() => verify()).toThrow(/spawn-helper/)
  entries.add('node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper')
  expect(() => verify()).not.toThrow()
  expect(() => verify(['node_modules/node-pty/prebuilds/win32-x64/conpty.node'])).toThrow(/Foreign/)
  for (const file of ['out/preview/example.png', 'scripts/showcase/main.js', '.officecli/config.json', 'packages/llm-core/src/index.ts']) {
    expect(() => verify([file])).toThrow(/Unexpected desktop content/)
  }
})
