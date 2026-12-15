import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = resolve(root, 'apps/android-lab/app/build/generated/terminalAssets/terminal')
await mkdir(output, { recursive: true })
// minSdk 26 can run a WebView predating optional chaining/nullish coalescing.
// This is an offline browser-only bundle; xterm's globalThis refers to window.
await build({ entryPoints: [resolve(root, 'apps/android-lab/terminal/terminal.ts')], outfile: resolve(output, 'terminal.js'), bundle: true, format: 'iife', target: 'chrome58', define: { globalThis: 'window' } })
await build({
  entryPoints: [resolve(root, 'apps/android-lab/terminal/workbench-entry.tsx')], outfile: resolve(output, 'workbench.js'),
  bundle: true, format: 'iife', target: 'chrome58', jsx: 'automatic', minify: true,
  define: { globalThis: 'window', 'process.env.NODE_ENV': '"production"' },
})
for (const name of ['index.html', 'workbench.html', 'workbench.css', 'boot.js', 'terminal.css', 'favicon.svg']) {
  await copyFile(resolve(root, 'apps/android-lab/terminal', name), resolve(output, name))
}
for (const [source, name] of [['superagent-wordmark.svg', 'wordmark.svg'], ['wordmarks/janusx-accent.svg', 'wordmark-accent.svg'], ['icons/claude.svg', 'claude.svg']]) {
  await copyFile(resolve(root, 'src/renderer/src/assets', source), resolve(output, name))
}
await copyFile(resolve(root, 'node_modules/@xterm/xterm/css/xterm.css'), resolve(output, 'xterm.css'))
await copyFile(resolve(root, 'node_modules/@xterm/xterm/LICENSE'), resolve(output, 'xterm-LICENSE.txt'))
