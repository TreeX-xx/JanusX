import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { Plugin } from 'vite'

// Node-API keeps the AppKit bridge independent of the host Electron ABI.
export function macosWorkbenchGlass(root: string): Plugin {
  return {
    name: 'macos-workbench-glass',
    buildStart() {
      if (process.platform !== 'darwin') return
      const source = join(root, 'src/main/windows/macos-workbench-glass.m')
      this.addWatchFile(source)
      const directory = mkdtempSync(join(tmpdir(), 'janusx-glass-'))
      const output = join(directory, 'workbench-glass.node')
      const nodeRoot = process.env.npm_config_nodedir || resolve(dirname(realpathSync(process.execPath)), '..')
      try {
        execFileSync('xcrun', ['clang', '-bundle', '-fobjc-arc', '-fvisibility=hidden', '-undefined', 'dynamic_lookup',
          '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=15.0', '-framework', 'AppKit',
          '-I', join(nodeRoot, 'include/node'), source, '-o', output])
        this.emitFile({ type: 'asset', fileName: 'workbench-glass.node', source: readFileSync(output) })
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
  }
}
