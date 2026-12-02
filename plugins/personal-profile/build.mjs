import { writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = dirname(fileURLToPath(import.meta.url))
const out = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist')
const common = { absWorkingDir: root, bundle: true, mainFields: ['module', 'main'], tsconfig: resolve(root, '../../tsconfig.json') }
await build({ ...common, entryPoints: ['src/entry.ts'], platform: 'node', format: 'cjs', target: 'node22', outfile: resolve(out, 'service.cjs'),
  plugins: [{ name: 'profile-native-platform', setup(build) {
    build.onResolve({ filter: /^(?:\.\/platform|\.\.\/(?:config\/service|llm\/(?:LlmService|ai-runtime)))$/ }, args => args.resolveDir === resolve(root, '../../src/main/knowledge') ? { path: resolve(root, 'src/platform.ts') } : undefined)
  } }] })
await build({ ...common, entryPoints: { view: 'src/view.tsx' }, outdir: resolve(out, 'ui'), format: 'esm', platform: 'browser', target: 'chrome134',
  jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' }, alias: { '@/i18n/useI18n': resolve(root, 'src/i18n.ts') } })
for (const view of ['profile', 'memories', 'settings']) {
  await writeFile(resolve(out, 'ui', view + '.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Personal Profile</title><link rel="stylesheet" href="./view.css"></head><body data-view="${view}"><div id="root"></div><script type="module" src="./view.js"></script></body></html>`)
}
