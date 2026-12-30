import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { Plugin } from 'vite'

// Both window compositors expose the same Node-API entry to the main process.
export function workbenchGlass(root: string): Plugin {
  return {
    name: 'workbench-glass',
    buildStart() {
      if (process.platform !== 'win32' && process.platform !== 'darwin') return
      const temp = realpathSync.native(tmpdir())
      const directory = mkdtempSync(join(temp, 'janusx-glass-'))
      try {
        let output = join(directory, 'workbench-glass.node')
        if (process.platform === 'win32') {
          for (const name of ['binding.gyp', 'sidebar.cpp']) {
            const source = join(root, 'src/main/windows/win32-glass', name)
            this.addWatchFile(source)
            copyFileSync(source, join(directory, name))
          }
          const gyp = createRequire(join(root, 'package.json')).resolve('node-gyp/bin/node-gyp.js')
          // Each build is isolated, so MSBuild does not need its incremental file tracker.
          execFileSync(process.execPath, [gyp, 'configure', 'build', '--loglevel=warn'], {
            cwd: directory, env: { ...process.env, TrackFileAccess: 'false' }, windowsHide: true, stdio: 'inherit',
          })
          output = join(directory, 'build/Release/workbench_glass.node')
        } else {
          const nodeRoot = process.env.npm_config_nodedir || resolve(dirname(realpathSync(process.execPath)), '..')
          const buildAddon = (file: string, framework: string, destination: string) => {
            const source = join(root, 'src/main', file)
            this.addWatchFile(source)
            execFileSync('xcrun', ['clang', '-bundle', '-fobjc-arc', '-fvisibility=hidden', '-undefined', 'dynamic_lookup',
              '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=15.0', '-framework', 'Foundation', '-framework', framework,
              '-I', join(nodeRoot, 'include/node'), source, '-o', destination])
          }
          buildAddon('windows/macos-workbench-glass.m', 'AppKit', output)
          const notifications = join(directory, 'macos-notifications.node')
          buildAddon('notifications/macos-notifications.m', 'UserNotifications', notifications)
          this.emitFile({ type: 'asset', fileName: 'macos-notifications.node', source: readFileSync(notifications) })
        }
        this.emitFile({ type: 'asset', fileName: 'workbench-glass.node', source: readFileSync(output) })
      } finally {
        if (dirname(directory) === temp) rmSync(directory, { recursive: true, force: true, maxRetries: 3 })
      }
    },
  }
}
