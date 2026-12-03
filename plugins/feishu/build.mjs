import { build } from 'esbuild'
import { copyFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const dist = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist')
const shared = { absWorkingDir: root, bundle: true, minify: true, metafile: true }
const backend = await build({ ...shared, platform: 'node', target: 'node22', format: 'cjs', mainFields: ['module', 'main'],
  entryPoints: ['src/entry.ts'], outfile: resolve(dist, 'service.cjs') })
const view = await build({ ...shared, platform: 'browser', target: 'chrome134', format: 'esm', jsx: 'automatic',
  entryPoints: ['src/settings.tsx'], outfile: resolve(dist, 'settings.js'), define: { 'process.env.NODE_ENV': '"production"' } })
for (const build of [backend, view]) {
  if (Object.keys(build.metafile.inputs).some(path => path.startsWith('../../src/'))) throw new Error('Plugin imports private host code')
}
await copyFile(resolve(root, 'src/settings.html'), resolve(dist, 'settings.html'))
