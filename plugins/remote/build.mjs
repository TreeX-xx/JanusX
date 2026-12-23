import { build } from 'esbuild'
import { copyFile, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const dist = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist')
const json = async name => JSON.parse(await readFile(resolve(root, name), 'utf8'))
if ((await json('manifest.json')).version !== (await json('package.json')).version) throw Error('Plugin version mismatch')
const shared = { absWorkingDir: root, bundle: true, logLevel: 'info', legalComments: 'inline' }
await build({
  ...shared, entryPoints: ['src/main/entry.ts'], outfile: resolve(dist, 'service.cjs'),
  platform: 'node', target: 'node22', format: 'cjs', mainFields: ['module', 'main'],
  // Use ssh2's portable Node implementation. Never load optional native addons from the desktop.
  plugins: [{ name: 'portable-ssh', setup(builder) {
    builder.onResolve({ filter: /^(cpu-features|.*sshcrypto\.node)$/ }, args => ({ path: args.path, namespace: 'optional' }))
    builder.onLoad({ filter: /.*/, namespace: 'optional' }, () => ({ contents: "throw Error('Optional native addon unavailable')" }))
  } }],
})
await build({
  ...shared, entryPoints: ['src/ui/main.tsx'], outdir: resolve(dist, 'ui'), platform: 'browser',
  alias: { react: dirname(require.resolve('react')), 'react-dom': dirname(require.resolve('react-dom')) },
  target: 'chrome134', format: 'esm', jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' },
})
await copyFile(resolve(root, 'src/ui/index.html'), resolve(dist, 'ui/index.html'))
