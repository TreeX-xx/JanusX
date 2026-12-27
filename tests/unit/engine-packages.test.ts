import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join, dirname, resolve, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { runJanusAgentLoop, toolResultToModelValue, type ToolResult } from '@janus-agent/agent-core'
import { WEAVE_READ_TOOLS, WEAVE_WRITE_TOOLS } from '@janus-agent/node-hosts'
import { verifyEnginePackages } from '../../scripts/verify-engine-packages.mjs'

it('ships the shared Weave tools without stale WorkflowX entry points or its parser dependency', async () => {
  const installed = (name: string) => readFile(join('node_modules/@janus-agent', name, 'package.json'), 'utf8').then(JSON.parse)
  const [agent, hosts] = await Promise.all([installed('janus-agent'), installed('node-hosts')])
  expect(Object.keys(agent.exports)).not.toContain('./workflowx')
  expect(agent.typesVersions['*']).not.toHaveProperty('workflowx')
  expect(hosts.dependencies).not.toHaveProperty('smol-toml')
  expect(WEAVE_READ_TOOLS).toEqual(['weave_read', 'weave_list', 'weave_get', 'weave_context'])
  expect(WEAVE_WRITE_TOOLS).toEqual(['weave_init', 'weave_write'])
})

it('rejects modified artifacts and installed bytes while requiring no sibling source checkout', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janus-engine-test-'))
  const hash = (text: string) => createHash('sha256').update(text).digest('hex')
  try {
    const vendor = join(root, 'vendor/janus-agent'), installed = join(root, 'node_modules/@janus-agent/test')
    await mkdir(vendor, { recursive: true }); await mkdir(installed, { recursive: true })
    await writeFile(join(vendor, 'test.tgz'), 'archive')
    await writeFile(join(installed, 'index.js'), 'export const value=1')
    await writeFile(join(vendor, 'manifest.json'), JSON.stringify({ schema: 1, build: 'fixture', packages: [{
      name: '@janus-agent/test', archive: 'test.tgz', sha256: hash('archive'), files: { 'index.js': hash('export const value=1') },
    }] }))
    const dependencies = { '@janus-agent/test': 'file:vendor/janus-agent/test.tgz' }
    expect(verifyEnginePackages(root, dependencies)).toEqual([])
    await writeFile(join(installed, 'index.js'), 'changed')
    expect(() => verifyEnginePackages(root, dependencies)).toThrow('Installed engine differs')
    await writeFile(join(vendor, 'test.tgz'), 'changed')
    expect(() => verifyEnginePackages(root, dependencies, false)).toThrow('artifact hash mismatch')
  } finally {
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith('janus-engine-test-')) throw new Error('Unsafe fixture cleanup')
    await rm(root, { recursive: true, force: true })
  }
})

it('loads ordered tool execution and bounded external results from the pinned desktop engine', async () => {
  let state = 'old'
  const calls = ['change', 'inspect'].map((name, index) => ({ id: String(index), name, arguments: {} }))
  const history = await runJanusAgentLoop([{ role: 'user', content: 'change and inspect' }], {
    maxTurns: 1,
    tools: [
      { name: 'change', executionMode: 'sequential', execute: async () => { state = 'new'; return { content: 'changed' } } },
      { name: 'inspect', executionMode: 'parallel', execute: async () => ({ content: state }) },
    ],
    stream: async () => ({ message: { role: 'assistant', content: '', toolCalls: calls }, toolCalls: calls }),
  })
  expect(history.filter(message => message.role === 'tool').map(message => [message.toolCallId, message.content]))
    .toEqual([['0', 'changed'], ['1', 'new']])
  const output = { content: [{ type: 'text', text: 'x'.repeat(65536) }] }
  const projected = toolResultToModelValue({ toolName: 'mcp.demo.lookup', status: 'completed', output } as ToolResult)
  expect(typeof projected).toBe('string')
  expect(Buffer.byteLength(String(projected))).toBeLessThanOrEqual(50 * 1024)
  expect(projected).toContain('Output truncated')
  expect(output.content[0].text).toHaveLength(65536)
})
