// weave:desktop-release-packaged-deps
// Keep the installed runtime paths reviewable in electron-builder.yml.
// npm run exclusions:sync writes the block. exclusions:check only compares it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import runtime from './runtime-dependencies.cjs'

const root = process.cwd()
const configPath = join(root, 'electron-builder.yml')
const config = readFileSync(configPath, 'utf8')
const eol = config.includes('\r\n') ? '\r\n' : '\n'
const rows = config.split(/\r?\n/)
const begin = rows.indexOf('  # --- BEGIN runtime node_modules (generated: npm run exclusions:sync) ---')
const end = rows.indexOf('  # --- END runtime node_modules ---')
if (begin < 0 || end <= begin) throw new Error('Missing runtime block markers in electron-builder.yml')
const patterns = runtime.runtimePatterns(root).map(pattern => '  - ' + JSON.stringify(pattern))
const updated = [...rows.slice(0, begin + 1), ...patterns, ...rows.slice(end)].join(eol)
if (process.argv.includes('--print')) {
  console.log(patterns.join(eol))
} else if (process.argv.includes('--check')) {
  if (config !== updated) throw new Error('Runtime paths are stale. Run npm run exclusions:sync.')
  console.log(`Packaging verified: ${patterns.length} runtime patterns match the installed tree.`)
} else if (config !== updated) {
  writeFileSync(configPath, updated)
  console.log(`Updated ${patterns.length} runtime patterns in electron-builder.yml.`)
}
