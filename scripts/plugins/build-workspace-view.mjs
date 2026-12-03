import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'))
const dist = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? '.', 'dist')
const shared = { bundle: true, minify: true }
await build({ ...shared, entryPoints: ['src/entry.ts'], platform: 'node', target: 'node22', format: 'cjs', outfile: resolve(dist, 'service.cjs') })
await build({ ...shared, entryPoints: ['src/view.tsx'], platform: 'browser', target: 'chrome134', format: 'esm', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, outfile: resolve(dist, 'view.js') })
for (const view of manifest.contributes.views) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${view.title}</title><link rel="stylesheet" href="./view.css"></head><body data-view="${view.id}"><div id="root"></div><script type="module" src="./view.js"></script></body></html>`
  await writeFile(resolve(dist, basename(view.entry)), html)
}
