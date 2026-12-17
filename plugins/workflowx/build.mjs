// Note: .agents/notes/plugins/workflowx-plugin.md
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { build } from 'esbuild'

const root = dirname(fileURLToPath(import.meta.url))
const outdir = resolve(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist')
const lock = JSON.parse(await readFile(join(root, 'upstream/workflowx-release.json'), 'utf8'))
const archive = await readFile(join(root, 'upstream/workflowx-mcp.cjs.gz'))
if (!/^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/.test(lock.version) || !/^[a-f0-9]{40}$/.test(lock.revision)
  || createHash('sha256').update(archive).digest('hex') !== lock.sha256) throw new Error('WorkflowX release lock or archive digest is invalid')
await mkdir(outdir, { recursive: true })
await writeFile(join(outdir, 'workflowx-mcp.cjs'), gunzipSync(archive, { maxOutputLength: 8 * 1024 * 1024 }))
await build({ absWorkingDir: root, entryPoints: ['service.ts'], platform: 'node', format: 'cjs', target: 'node22', bundle: true, outfile: join(outdir, 'service.cjs') })
await build({ absWorkingDir: root, entryPoints: ['settings.tsx'], jsx: 'automatic', loader: { '.svg': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' }, minify: true, platform: 'browser', format: 'esm', target: 'chrome134', bundle: true, outfile: join(outdir, 'settings.js') })
await writeFile(join(outdir, 'settings.html'), await readFile(join(root, 'settings.html')))
