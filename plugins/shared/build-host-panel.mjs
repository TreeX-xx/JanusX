import process from 'node:process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Signed packages declare a host-rendered panel. Other plugin hosts see its description.
const manifest = JSON.parse(await readFile('manifest.json', 'utf8'))
const out = join(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? process.cwd(), 'dist')
await mkdir(out, { recursive: true })
await writeFile(join(out, 'panel.html'), `<!doctype html><meta charset="utf-8"><title>${manifest.name}</title><p>${manifest.description}</p>\n`)
