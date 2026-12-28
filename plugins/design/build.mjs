import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compilePreviewStyles } from './runtime/preview-styles.mjs'

const directory = dirname(fileURLToPath(import.meta.url))
const root = resolve(directory, '../..')
const out = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? directory, 'dist')
const runtime = join(out, 'runtime')
const project = createRequire(join(root, 'package.json'))
await mkdir(runtime, { recursive: true })
await writeFile(join(runtime,'studio.json'),JSON.stringify(await readFile(join(directory,'template','studio.txt'),'utf8')))
for (const file of ['web-page.css','alpine.png','lake.webp']) {
  await copyFile(join(directory,'template',file),join(runtime,file))
}
const locales = {}
for (const language of ['en', 'zh-CN']) {
  locales[language] = JSON.parse(await readFile(join(root, 'src/renderer/src/i18n/locales', language, 'common.json'), 'utf8')).design
}
const options = { absWorkingDir: directory, bundle: true, minify: true }
await build({ ...options, entryPoints: ['src/service.ts'], outfile: join(out, 'service.cjs'), platform: 'node', format: 'cjs', target: 'node22' })
await build({ ...options, entryPoints: ['src/panel.tsx'], outfile: join(out, 'panel.js'), platform: 'browser', format: 'esm', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', __DESIGN_MESSAGES__: JSON.stringify(locales) } })
await copyFile(join(directory, 'src/panel.html'), join(out, 'panel.html'))
for (const file of ['runner.mjs', 'agent.mjs', 'inspector.mjs', 'preview-styles.mjs']) await copyFile(join(directory, 'runtime', file), join(runtime, file))
const styles = await compilePreviewStyles(root)
if (styles) await writeFile(join(runtime, 'preview-styles.json'), JSON.stringify(styles))
// One split build gives all of the preview entry points the same React instance.
const modules = { react: 'react', dom: 'react-dom', client: 'react-dom/client', jsx: 'react/jsx-runtime' }
await build({ ...options, entryPoints: Object.fromEntries(Object.keys(modules).map(key => [key, 'design-entry:' + key])),
  splitting: true, format: 'esm', platform: 'browser', outdir: runtime, define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'preview-react', setup(builder) {
    builder.onResolve({ filter: /^design-entry:/ }, args => ({ path: args.path.slice(13), namespace: 'preview' }))
    builder.onLoad({ filter: /.*/, namespace: 'preview' }, args => {
      const pkg = modules[args.path], names = Object.keys(project(pkg)).filter(name => !name.startsWith('_') && name !== 'default')
      return { resolveDir: root, contents: 'import api from ' + JSON.stringify(pkg) + ';export default api;export const {' + names.join(',') + '}=api' }
    })
  } }] })
