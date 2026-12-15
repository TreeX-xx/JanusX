import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { endpoint, notionFetch } from './account'

type Tool = 'notion-search' | 'notion-fetch' | 'notion-create-pages'

export async function callNotion(token: string, signal: AbortSignal, name: Tool, args: Record<string, unknown>) {
  const client = new Client({ name: 'JanusX', version: '0.1.0' })
  const transport = new StreamableHTTPClientTransport(endpoint, {
    fetch: notionFetch(signal), requestInit: { headers: { authorization: 'Bearer ' + token } },
  })
  try {
    await client.connect(transport, { signal })
    const result = await client.callTool({ name, arguments: args }, undefined, { signal })
    if (result.isError) throw new Error('denied')
    if (result.structuredContent) return result.structuredContent
    if (!Array.isArray(result.content)) throw new Error('format')
    for (const block of result.content) {
      if (block.type !== 'text' || typeof block.text !== 'string') continue
      try { return JSON.parse(block.text) as unknown }
      catch { if (name === 'notion-fetch') return block.text }
    }
    throw new Error('format')
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      if (error.code === 401) throw new Error('reconnect')
      if (error.code === 429) throw new Error('rate-limit')
    }
    throw error
  } finally { await client.close().catch(() => {}) }
}
