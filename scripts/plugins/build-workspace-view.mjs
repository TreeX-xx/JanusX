import { build } from 'esbuild'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'))
const dist = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? '.', 'dist')
const shared = { bundle: true, minify: true }
if (manifest.native) await build({ ...shared, entryPoints: ['src/entry.ts'], platform: 'node', target: 'node22', format: 'cjs', outfile: resolve(dist, 'service.cjs') })
else await rm(resolve(dist, 'chunks'), { recursive: true, force: true })
await build({ ...shared, entryPoints: ['src/view.tsx'], platform: 'browser', target: 'chrome134', format: 'esm', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, outdir: dist, splitting: !manifest.native, chunkNames: 'chunks/[name]-[hash]' })
const notices = {
  'official.mermaid': ['mermaid/LICENSE', 'mermaid/THIRD_PARTY_NOTICES'],
  'official.notion': ['@modelcontextprotocol/sdk/LICENSE'],
}[manifest.id]
if (notices) {
  const licenses = await Promise.all(notices.map(async name => [name, await readFile(new URL('../../node_modules/' + name, import.meta.url), 'utf8')]))
  await writeFile(resolve(dist, 'licenses.json'), JSON.stringify(Object.fromEntries(licenses), null, 2))
}
for (const view of manifest.contributes.views) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${view.title}</title><link rel="stylesheet" href="./view.css"></head><body data-view="${view.id}"><div id="root"></div><script type="module" src="./view.js"></script></body></html>`
  await writeFile(resolve(dist, basename(view.entry)), html)
}
