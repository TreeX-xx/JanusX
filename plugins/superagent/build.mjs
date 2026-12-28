import { writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = dirname(fileURLToPath(import.meta.url))
const service = await build({
  absWorkingDir: root, entryPoints: ['src/entry.ts'], platform: 'node', format: 'cjs', target: 'node22',
  outfile: resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist/service.cjs'), bundle: true, metafile: true, mainFields: ['module', 'main'],
})

const ui = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist/ui')
const views = await build({ absWorkingDir: root, entryPoints: { view: 'src/view.ts', settings: 'src/settings-entry.tsx' }, outdir: ui, bundle: true, metafile: true,
  format: 'esm', platform: 'browser', target: 'chrome134', jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' }, mainFields: ['module', 'main'] })
const outside = path => isAbsolute(path) || path === '..' || path.startsWith('..' + sep)
for (const file of Object.keys({ ...service.metafile.inputs, ...views.metafile.inputs })) {
  const path = resolve(root, file)
  if (!outside(relative(resolve(root, '../../src'), path))) throw new Error('Private host import in SuperAgent: ' + file)
  if (process.env.JANUSX_SUPERAGENT_STANDALONE === '1' && outside(relative(root, path)))
    throw new Error('External build input in standalone SuperAgent: ' + file)
}
for (const view of ['settings', 'workers']) {
  const asset = view === 'settings' ? 'settings' : 'view'
  const content = view === 'settings' ? '<div id="root"></div>' : '<main></main><p role="status"></p>'
  await writeFile(resolve(ui, view + '.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SuperAgent</title><link rel="stylesheet" href="./${asset}.css"></head><body data-view="${view}">${content}<script type="module" src="./${asset}.js"></script></body></html>`)
}
