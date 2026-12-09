import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { z } from 'zod'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import type { McpLaunch } from './session-mcp'

/** Bind a single chat turn to one version of the signed rule server. */
export async function openWorkflowChat(launch: McpLaunch, signal: AbortSignal) {
  signal.throwIfAborted()
  const client = new Client({ name: 'janusx-project-chat', version: '1' })
  const transport = new StdioClientTransport({ ...launch, env: { ...getDefaultEnvironment(), ...launch.env }, stderr: 'pipe' })
  let diagnostic = ''
  transport.stderr?.on('data', chunk => { diagnostic = (diagnostic + String(chunk)).slice(0, 1000) })
  const abort = () => { void client.close().catch(() => {}) }
  const close = async () => { signal.removeEventListener('abort', abort); await client.close() }
  signal.addEventListener('abort', abort, { once: true })
  try {
    await client.connect(transport, { signal, timeout: 10_000 })
    const { tools } = await client.listTools({}, { signal, timeout: 10_000 })
    const reader = tools.find(tool => tool.name === 'workflowx_read')
    const instructions = client.getInstructions()
    if (!reader || !instructions) throw new Error('WorkflowX is missing its rule reader or session instructions')
    const parameters = z.object({ resource: z.string().min(1).max(512).optional() }).strict()
    const tool: NonNullable<ChatTurnPorts['localTools']>[number] = {
      name: reader.name, description: reader.description ?? 'Read a WorkflowX rule', parameters, executionMode: 'parallel',
      async execute(call, callSignal) {
        const response = await client.callTool({ name: reader.name, arguments: parameters.parse(call.arguments) }, undefined,
          { signal: AbortSignal.any([signal, callSignal]), timeout: 10_000 })
        return { content: Array.isArray(response.content) ? response.content.filter(row => row.type === 'text').map(row => row.text).join('\n\n') : '', isError: response.isError === true }
      },
    }
    return { instructions, tool, close }
  } catch (error) {
    await close()
    signal.throwIfAborted()
    throw new Error('WorkflowX connection failed. ' + (diagnostic.trim() || String(error)), { cause: error })
  }
}
