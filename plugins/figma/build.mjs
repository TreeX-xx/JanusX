import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const out = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist')
const shared = { absWorkingDir: root, bundle: true, minify: true }
await build({ ...shared, platform: 'node', target: 'node22', format: 'cjs', entryPoints: ['src/entry.ts'], outfile: resolve(out, 'service.cjs') })
await build({ ...shared, platform: 'browser', target: 'chrome134', format: 'esm', jsx: 'automatic',
  entryPoints: ['src/view.tsx'], outfile: resolve(out, 'view.js'), define: { 'process.env.NODE_ENV': '"production"' } })
for (const view of ['design', 'settings']) {
  await writeFile(resolve(out, view + '.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Figma</title><link rel="stylesheet" href="./view.css"></head><body data-view="${view}"><div id="root"></div><script type="module" src="./view.js"></script></body></html>`)
}
