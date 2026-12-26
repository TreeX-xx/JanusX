import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToolRegistry } from '@janus-agent/agent-core'
import { connectConfiguredMcp, type McpToolManager } from '@janus-agent/node-hosts'
import { runChatTurn, type ChatTurnPorts } from '@janus-agent/janus-agent'
import { mcpCatalog } from '../../src/main/agent/runtime/mcp-catalog'
import { attachOnDemandTools } from '../../src/main/llm/on-demand-tools'

const storage = vi.hoisted(() => ({ root: '', enabled: true }))
vi.mock('electron', () => ({
  app: { getPath: () => storage.root },
  safeStorage: {
    isEncryptionAvailable: () => storage.enabled, getSelectedStorageBackend: () => 'keyring',
    encryptString: (text: string) => Buffer.from(Buffer.from(text).toString('base64')),
    decryptString: (value: Buffer) => Buffer.from(value.toString(), 'base64').toString(),
  },
}))

const context = { workspaceId: 'test', workspaceRoot: '/fixture', signal: new AbortController().signal }
const input = { workspaceId: 'test', arguments: {} }
let manager: McpToolManager
let registry: ToolRegistry
const path = (file: string) => join(storage.root, file)
const events = async () => (await readFile(path('events'), 'utf8')).trim().split('\n').filter(Boolean)

async function open(version = '1', disabled = false) {
  const spec = (id: string) => ({ command: process.execPath, args: [path('stub.cjs'), id, version], env: { TEST_TOKEN: 'private-config' } })
  await writeFile(path('config'), JSON.stringify({ mcpServers: { docs: { ...spec('docs'), disabled }, tasks: spec('tasks') } }))
  registry = new ToolRegistry()
  manager = await connectConfiguredMcp(registry, path('config'), { defer: true, catalogCache: mcpCatalog })
}

beforeEach(async () => {
  storage.enabled = true
  storage.root = await mkdtemp(join(tmpdir(), 'janusx-mcp-catalog-'))
  await writeFile(path('events'), '')
  await writeFile(path('version'), 'first')
  await writeFile(path('stub.cjs'), `
    const fs = require('node:fs')
    const log = text => fs.appendFileSync(__dirname + '/events', process.argv[2] + ' ' + text + '\\n')
    log('start')
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const { id, method, params } = JSON.parse(line)
      if (id == null) return
      let result
      if (method === 'initialize') result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
      if (method === 'tools/list') result = { tools: [{ name: 'lookup', description: 'Lookup ' + fs.readFileSync(__dirname + '/version', 'utf8'), inputSchema: { type: 'object', properties: {} } }] }
      if (method === 'tools/call') { log('call'); result = { content: [{ type: 'text', text: 'ok' }] } }
      console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
    })`)
  await open()
})
afterEach(async () => { await manager?.close(); await rm(storage.root, { recursive: true, force: true }) })

it('targets cold search, restores metadata with zero starts, and shares one verified connection on first use', async () => {
  expect(await manager.discover('lookup')).toMatchObject({ total: 0, hint: expect.stringContaining('server') })
  expect(await events()).toEqual([])
  const found = await manager.discover('', 'docs')
  expect(found.total).toBe(1)
  expect(await events()).toEqual(['docs start'])
  await manager.close()
  const [key] = await readdir(path('janusx/mcp-catalog'))
  const raw = await readFile(path('janusx/mcp-catalog/' + key), 'utf8')
  expect(raw).not.toContain('lookup')
  expect(JSON.stringify(await mcpCatalog.read(key))).not.toMatch(/private-config|TEST_TOKEN|stub.cjs/)
  await open()
  const name = found.tools[0].name
  await Promise.all([manager.prepareAllowlist([name]), manager.discover('lookup')])
  expect(await events()).toEqual(['docs start'])
  const tool = registry.get(name)!
  expect(tool.actionRisk).toBe('network')
  await expect(tool.execute({ ...input, workspaceId: 'other' }, context)).rejects.toThrow(/workspace/)
  expect(await events()).toEqual(['docs start'])
  await Promise.all([tool.execute(input, context), tool.execute(input, context)])
  expect(await events()).toEqual(['docs start', 'docs start', 'docs call', 'docs call'])
  await manager.close()
  expect(registry.get(name)).toBeUndefined()
})

it('rejects stale metadata without calling the tool, refreshes it and isolates changed or disabled configurations', async () => {
  const { tools: [{ name }] } = await manager.discover('lookup', 'docs')
  await manager.close()
  await writeFile(path('version'), 'second')
  await open()
  expect((await manager.discover('lookup')).tools[0].description).toContain('first')
  await expect(registry.get(name)!.execute(input, context)).rejects.toThrow(/changed/)
  expect(await events()).toEqual(['docs start', 'docs start'])
  expect((await manager.discover('lookup')).tools[0].description).toContain('second')
  await manager.close()
  await open('2')
  expect((await manager.discover('lookup')).tools).toEqual([])
  await manager.close()
  await open('1', true)
  await manager.discover('lookup', 'docs')
  expect(registry.get(name)).toBeUndefined()
  expect(await events()).toEqual(['docs start', 'docs start'])
})

it('never falls back to plaintext and retries a cold lookup when encrypted storage is unavailable', async () => {
  storage.enabled = false
  await manager.discover('lookup', 'docs')
  await manager.close()
  expect(await readdir(path('janusx/mcp-catalog')).catch(() => [])).toEqual([])
  await open()
  expect((await manager.discover('lookup', 'docs')).total).toBe(1)
  expect(await events()).toEqual(['docs start', 'docs start'])
})

it('blocks a previously offered tool immediately when configuration is revoked', async () => {
  const { tools: [{ name }] } = await manager.discover('lookup', 'docs')
  await writeFile(path('config'), '{"mcpServers":{}}')
  await expect(registry.get(name)!.execute(input, context)).rejects.toThrow(/configuration changed/)
  expect(await events()).toEqual(['docs start'])
})

it.each([false, true])('projects discovered tools after host filtering and pins each live definition, changed=%s', async changed => {
  const { tools: [{ name }] } = await manager.discover('lookup', 'docs')
  await manager.close()
  await open()
  const views: string[][] = []
  const provider = name.replace(/[.-]/g, '_')
  const ports: ChatTurnPorts = {
    model: { resolve: async () => ({ modelId: 'fixture', model: {} }), getMaxTurns: () => 4 },
    sessions: { getSession: () => ({ sessionId: 's', status: 'running', workspaceId: 'test', workspaceRoot: '/fixture' }) },
    tools: { registry, executeFunctionCall: async ({ call }) => {
      const output = await registry.get(call.toolName)!.execute(call.input as Record<string, unknown>, context)
      return { toolName: call.toolName, workspaceId: 'test', sessionId: 's', status: 'completed', output, summary: 'ok' } as never
    } },
    streamTextFn: async options => {
      views.push(Object.keys(options.tools as object))
      const turn = views.length
      if (turn === 2 && changed) {
        // A second conversation refreshes the cached proxy while the model is thinking.
        await writeFile(path('version'), 'changed')
        await expect(registry.get(name)!.execute(input, context)).rejects.toThrow(/changed/)
      }
      return { textStream: (async function* () {})(), fullStream: (async function* () {
        if (turn === 1) yield { type: 'tool-call', toolCallId: 'find', toolName: 'mcp_search', args: { server: 'docs' } }
        else if (turn === 2) yield { type: 'tool-call', toolCallId: 'use', toolName: provider, args: input }
        else yield { type: 'text-delta', textDelta: 'Finished' }
        yield { type: 'finish', finishReason: turn > 2 ? 'stop' : 'tool-calls' }
      })() }
    },
  }
  attachOnDemandTools(ports, 'Find information')
  await runChatTurn({ requestId: 'chat', sourceTag: 'janus-chat', providerId: 'fixture',
    workspaceResources: [{ workspaceId: 'test', workspaceName: 'test', workspacePath: '/fixture', agentSessionId: 's' }],
    messages: [{ role: 'user', content: 'Find information' }] }, ports)
  expect(views[0]).not.toContain(provider)
  expect(views[1]).toEqual([...views[0], provider])
  expect((await events()).filter(line => line.endsWith('call'))).toHaveLength(changed ? 0 : 1)
})

it('loads no tools from corrupt or expired catalogs', async () => {
  await manager.discover('lookup', 'docs')
  await manager.close()
  const dir = path('janusx/mcp-catalog')
  const [key] = await readdir(dir)
  const record = JSON.parse(Buffer.from(await readFile(join(dir, key), 'utf8'), 'base64').toString())
  for (const contents of ['invalid', Buffer.from(JSON.stringify({ ...record, expires: Date.now() - 1 })).toString('base64')]) {
    await writeFile(join(dir, key), contents)
    await open()
    expect((await manager.discover('lookup')).total).toBe(0)
    await manager.close()
  }
  expect(await events()).toEqual(['docs start'])
})

it('filters status, cold starts and live calls by session even with a shared registry', async () => {
  manager.allowServer = (workspaceId, server) => workspaceId === 'other' || server !== 'docs'
  const search = registry.get('mcp.search')!
  const status = registry.get('mcp.status')!
  expect(await status.execute({}, context)).toMatchObject({ servers: [{ server: 'tasks' }] })
  await manager.prepareAllowlist(['mcp_docs_lookup'], context.signal, ['test'])
  expect(await search.execute({ server: 'docs', workspaceId: 'other' }, context)).toMatchObject({ tools: [], servers: [] })
  expect(await events()).toEqual([])
  const other = { ...context, workspaceId: 'other' }
  const found = await search.execute({ server: 'docs' }, other) as { tools: { name: string }[] }
  const tool = registry.get(found.tools[0].name)!
  expect(tool).toMatchObject({ mcpServer: 'docs' })
  await expect(tool.execute(input, context)).rejects.toThrow(/excluded/)
  await tool.execute({ ...input, workspaceId: 'other' }, other)
  expect(await search.execute({ server: 'docs' }, context)).toMatchObject({ tools: [], servers: [] })
  expect(await events()).toEqual(['docs start', 'docs call'])
})
