// Use the exact MCP release shipped by the plugin, even before a plugin build.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

export async function readWeaveIndex(root = process.cwd()) {
  root = resolve(root)
  await access(join(root, '.weave/module.md'))
  const upstream = new URL('../plugins/weave/upstream/', import.meta.url)
  const lock = JSON.parse(await readFile(new URL('weave-release.json', upstream), 'utf8'))
  const archive = await readFile(new URL('weave-mcp.cjs.gz', upstream))
  if (createHash('sha256').update(archive).digest('hex') !== lock.sha256) throw Error('Weave release digest mismatch')
  const folder = await mkdtemp(join(tmpdir(), 'janusx-weave-check-'))
  const client = new Client({ name: 'janusx-blueprint', version: '1' })
  try {
    const entry = join(folder, 'weave-mcp.cjs')
    await writeFile(entry, gunzipSync(archive, { maxOutputLength: 8 * 1024 * 1024 }))
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], cwd: root,
      env: { WEAVE_WORKSPACE_ROOT: root, WEAVE_NOTE_ACCESS: 'read-only', WEAVE_BLUEPRINT: '1' } }))
    const server = client.getServerVersion()
    if (server?.name !== 'weave' || server.version !== lock.version) throw Error('Weave server identity or version mismatch')
    const response = await client.readResource({ uri: 'weave://blueprint/index' })
    const index = JSON.parse(response.contents[0].text)
    if (index.schema !== 'weave/blueprint/1' || !index.topics.some(t => t.role === 'module' && t.path === '.weave/module.md')) {
      throw Error('Missing Weave project module or incompatible index')
    }
    if (index.issues.length) throw Error(index.issues.map(issue => JSON.stringify(issue)).join('\n'))
    return index
  } finally {
    try { await client.close() } finally { await rm(folder, { recursive: true, force: true, maxRetries: 3 }) }
  }
}

export function checkTopicReferences(topics, root = process.cwd()) {
  const ids = new Set(topics.map(topic => topic.id))
  const result = spawnSync('git', ['grep', '--untracked', '-nI', '-E', 'weave:[a-z]', '--',
    'src', 'tests', 'scripts', 'apps', 'plugins', 'packages', 'resources', 'docs', '.github', '*.config.ts', 'electron-builder.yml'],
    { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
  if (result.error) throw result.error
  if (result.status !== 0 && result.status !== 1) throw Error(result.stderr)
  const missing = []
  let count = 0
  for (const line of result.stdout.split('\n')) {
    for (const [, id] of line.matchAll(/\bweave:([a-z][a-z0-9-]*)/g)) {
      if (!ids.has(id)) missing.push(line)
      count++
    }
  }
  if (missing.length) throw Error('Unknown Weave topic references:\n' + missing.join('\n'))
  return count
}

export async function checkWeave() {
  const { topics, assets } = await readWeaveIndex()
  const inputs = new Set(topics.flatMap(topic => [topic, ...topic.checks].flatMap(item => item.inputs ?? [])))
  for (const path of inputs) await access(path)
  const references = checkTopicReferences(topics)
  console.log('Weave verified: %d topics, %d modules, %d requirements, %d assets, %d inputs, %d references, 0 issues.',
    topics.length, topics.filter(t => t.role === 'module').length, topics.filter(t => t.role === 'requirement').length, assets.length, inputs.size, references)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await checkWeave()
}
