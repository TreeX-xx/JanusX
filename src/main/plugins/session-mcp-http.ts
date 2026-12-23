// weave:blueprint-agi-interfaces weave:blueprint-scenarios
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { ZodTypeAny } from 'zod'

export type SessionTools = {
  name: string
  tools: { name: string; description: string; parameters: ZodTypeAny; readOnly: boolean }[]
  call(name: string, args: unknown, signal: AbortSignal, threadId?: string): Promise<{
    content: ({ type: string; text: string } | { type: 'image'; mimeType: string; data: string })[]
    isError?: boolean
  }>
}

// Bind each request to a live terminal. Never accept a caller-supplied workspace.
export async function serveSessionTools(request: IncomingMessage, response: ServerResponse, body: unknown, session: SessionTools) {
  const server = new Server({ name: session.name, version: '1.0.0' }, { capabilities: { tools: {} } })
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  const controller = new AbortController()
  response.once('close', () => { controller.abort(); void server.close().catch(() => {}) })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: session.tools.map(({ name, parameters, description, readOnly }) => ({
      // The SDK's zod/v3 and the host's zod entry expose the same runtime schema through different declaration paths.
      name, description, inputSchema: toJsonSchemaCompat(parameters as unknown as Parameters<typeof toJsonSchemaCompat>[0]),
      annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: false },
    })),
  }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
    return session.call(params.name, params.arguments ?? {}, AbortSignal.any([controller.signal, extra.signal]),
      typeof params._meta?.threadId === 'string' ? params._meta.threadId : undefined)
  })
  await server.connect(transport)
  await transport.handleRequest(request, response, body)
}
