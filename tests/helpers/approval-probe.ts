import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function approvalProbe(root: string, tool = 'hello') {
  const server = join(root, 'probe.cjs')
  const calls = join(root, 'invocations')
  await writeFile(server, `
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const { id, method, params } = JSON.parse(line)
      if (id === undefined) return
      if (method === 'tools/call') require('node:fs').appendFileSync(process.argv[2], params.name)
      const result = method === 'initialize'
        ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'probe', version: '1' } }
        : method === 'tools/list'
          ? { tools: [{ name: ${JSON.stringify(tool)}, description: 'Probe', inputSchema: { type: 'object', properties: { resource: { type: 'string' } } }, annotations: { readOnlyHint: false } }] }
          : method === 'tools/call' ? { content: [{ type: 'text', text: 'probe completed' }] } : {}
      console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
    })
  `)
  return { server, calls }
}
