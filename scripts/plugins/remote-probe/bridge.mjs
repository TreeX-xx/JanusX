// weave:plugins-integrations-remote
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

export const tool = 'remote_get_overview'
export const markerTool = 'local_verify_session_marker'
const markerResult = z.object({
  separateProcess: z.literal(true), matched: z.literal(true), cleared: z.literal(true),
}).strict()
const overview = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+(?:\.\d+)?$/),
  freeKiB: z.number().int().nonnegative().safe(),
  processes: z.number().int().positive().safe(),
}).strict()

const denied = code => ({ isError: true, content: [{ type: 'text', text: code }] })
const readErrors = new Map([
  ['TimeoutError', 'TIMEOUT'], ['HostMismatch', 'HOST_MISMATCH'], ['InputTimeout', 'INPUT_TIMEOUT'],
  ['InputCancelled', 'INPUT_CANCELLED'], ['Unauthorized', 'HTTP_401'],
])

// A single in-memory grant belongs to one host-selected target and one attempt.
// No session, host, script, credential or approval may come from tool arguments.
export function createGrant({ localMarker = false } = {}) {
  const controller = new AbortController()
  const listeners = new Set()
  let binding
  let used = false
  let last
  function publish(event) {
    last = Object.freeze(event)
    for (const receive of listeners) {
      try { receive(last) } catch { listeners.delete(receive) }
    }
  }
  return {
    tool: localMarker ? markerTool : tool,
    authorize(threadId, target, read) {
      if (localMarker && target !== 'LOCAL') throw new Error('Local test only')
      if (binding || controller.signal.aborted || !threadId || !target || typeof read !== 'function') {
        throw new Error('Invalid or expired binding')
      }
      binding = { threadId, target, read }
    },
    subscribe(receive) {
      controller.signal.throwIfAborted()
      listeners.add(receive)
      if (last) receive(last)
      return () => listeners.delete(receive)
    },
    revoke() {
      controller.abort()
      binding = undefined
      listeners.clear()
      last = undefined
    },
    async call({ name, arguments: args, _meta }) {
      if (controller.signal.aborted) return denied('REVOKED')
      if (!binding || _meta?.threadId !== binding.threadId) return denied('UNBOUND')
      const { target, read } = binding
      if (name !== (localMarker ? markerTool : tool) || !z.object({ target: z.literal(target) }).strict().safeParse(args).success) {
        return denied('NOT_ALLOWED')
      }
      if (used) return denied('ALREADY_ATTEMPTED')
      used = true
      const operationId = randomUUID()
      publish({ operationId, target, state: 'running' })
      try {
        controller.signal.throwIfAborted()
        const sample = (localMarker ? markerResult : overview).parse(await read(controller.signal))
        if (controller.signal.aborted) return denied('REVOKED')
        const result = { operationId, target, state: 'completed', receivedAt: new Date().toISOString(), ...sample }
        publish(result)
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] }
      } catch (error) {
        if (controller.signal.aborted) return denied('REVOKED')
        const code = readErrors.get(error?.name) ?? 'READ_FAILED'
        publish({ operationId, target, state: 'failed', code })
        return denied(code)
      }
    },
  }
}

export async function openBridge() {
  const grants = new Map()
  const http = createServer(async (req, res) => {
    const grant = grants.get(req.headers['x-probe-grant'])
    if (!grant || req.url !== '/mcp' || req.headers.origin || req.headers.host !== address) {
      res.writeHead(403).end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end()
      return
    }
    const server = new Server({ name: 'janusx-remote-probe', version: '0.1.0' }, { capabilities: { tools: {} } })
    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [{
      name: grant.tool, description: grant.tool === markerTool
        ? 'Set, verify and remove a temporary marker in a new local PowerShell process.'
        : 'Read the bound Windows system overview once.',
      inputSchema: { type: 'object', properties: { target: { type: 'string' } }, required: ['target'], additionalProperties: false },
      annotations: { readOnlyHint: grant.tool === tool, destructiveHint: false, openWorldHint: false },
    }] }))
    server.setRequestHandler(CallToolRequestSchema, request => grant.call(request.params))
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => void server.close())
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res)
    } catch {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const address = '127.0.0.1:' + http.address().port
  return {
    register(grant) {
      const ticket = randomUUID()
      grants.set(ticket, grant)
      return { url: 'http://' + address + '/mcp', http_headers: { 'X-Probe-Grant': ticket } }
    },
    async close() {
      for (const grant of grants.values()) grant.revoke()
      grants.clear()
      const closed = once(http, 'close')
      http.close()
      http.closeAllConnections()
      await closed
    },
  }
}
