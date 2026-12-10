import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const pkg = process.cwd()
const repo = resolve(pkg, '../..')
const dist = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? pkg, 'dist')
const manifest = JSON.parse(await readFile(resolve(pkg, 'manifest.json'), 'utf8'))
const automation = manifest.id === 'official.automations'
const resources = {}
for (const locale of ['zh-CN', 'en']) {
  const read = async ns => JSON.parse(await readFile(resolve(repo, 'src/renderer/src/i18n/locales', locale, ns + '.json'), 'utf8'))
  const common = await read('common')
  const keys = automation ? ['automations', 'select', 'action', 'dialog'] : ['repository', 'hosted', 'select', 'action']
  const { superagent, identity } = await read('janus')
  resources[locale] = { common: Object.fromEntries(keys.filter(key => common[key] !== undefined).map(key => [key, common[key]])),
    janus: { superagent, identity } }
}
await mkdir(dist, { recursive: true })
await build({ absWorkingDir: pkg, entryPoints: ['src/view.tsx'], outfile: resolve(dist, 'panel.js'), bundle: true,
  format: 'esm', platform: 'browser', target: 'chrome134', jsx: 'automatic', minify: true,
  tsconfig: resolve(repo, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"', __PANEL_LOCALES__: JSON.stringify(resources) },
  alias: { '@/i18n/useI18n': resolve(repo, 'plugins/shared/workbench-panel/i18n.ts'),
    '@': resolve(repo, 'src/renderer/src') } })
await copyFile(resolve(pkg, 'icon.png'), resolve(dist, 'icon.png'))
await writeFile(resolve(dist, 'panel.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + manifest.name + '</title><link rel="stylesheet" href="./panel.css"></head><body><div id="root"></div><script type="module" src="./panel.js"></script></body></html>')
