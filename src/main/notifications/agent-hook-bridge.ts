import { randomBytes } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AgentHookPayload } from './agent-hook-types'

const MAX_BODY_BYTES = 1024 * 1024

export interface AgentHookBridgeEnv {
  JANUSX_HOOK_PORT: string
  JANUSX_HOOK_TOKEN: string
  JANUSX_HOOK_DESIGN_TOKEN?: string
  JANUSX_DESIGN_CLIENT?: string
}

interface AgentHookBridgeOptions {
  onPayload: (payload: AgentHookPayload) => void
  openDesign?: (id: string, token: string, source: string | null) => Promise<boolean>
}

function readRequestBody(request: IncomingMessage, limit = MAX_BODY_BYTES): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0

    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('Hook payload is too large'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })

    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  response.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  })
  response.end(body)
}

function isHookPayload(value: unknown): value is AgentHookPayload {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return typeof record.source === 'string' && typeof record.event === 'string'
}

export class AgentHookBridge {
  private server: http.Server | null = null
  private port: number | null = null
  private readonly token = randomBytes(24).toString('hex')
  constructor(private readonly options: AgentHookBridgeOptions) {}

  async start(): Promise<void> {
    if (this.server && this.port !== null) return

    const server = http.createServer((request, response) => {
      void this.handleRequest(request, response)
    })

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        const address = server.address()
        if (!address || typeof address === 'string') {
          reject(new Error('Failed to bind hook bridge'))
          return
        }
        this.server = server
        this.port = address.port
        resolve()
      })
    })
  }

  async stop(): Promise<void> {
    const server = this.server
    if (!server) return

    this.server = null
    this.port = null

    await new Promise<void>((resolve) => {
      server.close(() => resolve())
    })
  }

  getEnv(): AgentHookBridgeEnv {
    if (this.port === null) {
      throw new Error('Hook bridge is not started')
    }

    return {
      JANUSX_HOOK_PORT: String(this.port),
      JANUSX_HOOK_TOKEN: this.token,
    }
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === 'POST' && request.url === '/api/design/open' && this.options.openDesign) {
      const id = request.headers['x-janusx-terminal']
      const auth = request.headers.authorization
      if (typeof id !== 'string' || !auth?.startsWith('Bearer ') || request.headers.origin) {
        sendJson(response, 403, { ok: false })
        return
      }
      try {
        const body = JSON.parse(await readRequestBody(request, 8192))
        if (!body || (body.source !== null && typeof body.source !== 'string')) throw new Error('Expected a design file path, local page address or null for the design home.')
        const accepted = await this.options.openDesign(id, auth.slice(7), body.source)
        sendJson(response, accepted ? 202 : 403, { ok: accepted })
      } catch {
        if (!response.headersSent) sendJson(response, 400, { ok: false, error: 'Choose a React, Vue or HTML file in this worktree, or a local project page address.' })
      }
      return
    }
    if (request.method !== 'POST' || request.url !== '/api/agent-hook') {
      sendJson(response, 404, { ok: false })
      return
    }

    if (request.headers.authorization !== `Bearer ${this.token}`) {
      sendJson(response, 401, { ok: false })
      return
    }

    try {
      const raw = await readRequestBody(request)
      const payload = JSON.parse(raw) as unknown
      if (!isHookPayload(payload)) {
        sendJson(response, 400, { ok: false })
        return
      }

      this.options.onPayload(payload)
      sendJson(response, 200, { ok: true })
    } catch {
      if (!response.headersSent) {
        sendJson(response, 400, { ok: false })
      }
    }
  }
}
