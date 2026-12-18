// Use the exact MCP release shipped by the plugin, even before a plugin build.
import { createHash } from 'node:crypto'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

export async function readWeaveIndex(root = process.cwd()) {
  root = resolve(root)
  await access(join(root, '.weave/module.md'))
  const upstream = new URL('../plugins/workflowx/upstream/', import.meta.url)
  const lock = JSON.parse(await readFile(new URL('workflowx-release.json', upstream), 'utf8'))
  const archive = await readFile(new URL('workflowx-mcp.cjs.gz', upstream))
  if (createHash('sha256').update(archive).digest('hex') !== lock.sha256) throw Error('Weave release digest mismatch')
  const folder = await mkdtemp(join(tmpdir(), 'janusx-weave-check-'))
  const client = new Client({ name: 'janusx-blueprint', version: '1' })
  try {
    const entry = join(folder, 'weave-mcp.cjs')
    await writeFile(entry, gunzipSync(archive, { maxOutputLength: 8 * 1024 * 1024 }))
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], cwd: root,
      env: { WORKFLOWX_WORKSPACE_ROOT: root, WORKFLOWX_NOTE_ACCESS: 'read-only', WEAVE_BLUEPRINT: '1' } }))
    const server = client.getServerVersion()
    if (server?.name !== 'workflowx' || server.version !== lock.version) throw Error('Weave server identity or version mismatch')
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
