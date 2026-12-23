import { randomBytes } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import { designCommand, DesignCommandError, type DesignCommand } from '../design/commands'
import type { DesignPageService } from '../../shared/design/targets'
import type { DesignEntry } from '../../shared/ipc/design'
import type { SessionTools } from '../plugins/session-mcp-http'
import type { AgentHookPayload } from './agent-hook-types'

const MAX_BODY_BYTES = 1024 * 1024

export interface AgentHookBridgeEnv {
  JANUSX_HOOK_PORT: string
  JANUSX_HOOK_TOKEN: string
  JANUSX_HOOK_DESIGN_TOKEN?: string
  JANUSX_DESIGN_CLIENT?: string
}

// weave:plugins-design-design-preview
type DesignReply = boolean | DesignEntry | DesignEntry[] | DesignPageService[] | string[] | Record<string, unknown>

interface AgentHookBridgeOptions {
  onPayload: (payload: AgentHookPayload) => void
  onBlueprint?: (id: string, token: string) => SessionTools | undefined
  onRemote?: (id: string, token: string) => SessionTools | undefined
  onDesign?: (id: string, token: string, command: DesignCommand) => Promise<DesignReply>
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
    const endpoint = request.url?.match(/^\/api\/(blueprint|remote)\/([^/]+)$/)
    const lookup = endpoint?.[1] === 'remote' ? this.options.onRemote : this.options.onBlueprint
    if (endpoint && lookup) {
      if (request.method !== 'POST') { response.writeHead(405, { Allow: 'POST' }).end(); return }
      const auth = request.headers.authorization
      try {
        const session = auth?.startsWith('Bearer ') && request.headers.origin === undefined &&
          (endpoint[1] !== 'remote' || request.headers.host === '127.0.0.1:' + this.port)
          && lookup(decodeURIComponent(endpoint[2]), auth.slice(7))
        if (!session) return sendJson(response, 403, { ok: false })
        const body = JSON.parse(await readRequestBody(request, 80 * 1024))
        const { serveSessionTools } = await import('../plugins/session-mcp-http')
        await serveSessionTools(request, response, body, session)
      } catch {
        if (!response.headersSent) sendJson(response, 400, { ok: false })
      }
      return
    }
    const design = request.method === 'POST' && request.url?.match(/^\/api\/design\/([a-z]+)$/)
    if (design && designCommand.optionsMap.has(design[1]) && this.options.onDesign) {
      const id = request.headers['x-janusx-terminal']
      const auth = request.headers.authorization
      if (typeof id !== 'string' || !id || !auth?.startsWith('Bearer ') || request.headers.origin !== undefined) {
        sendJson(response, 403, { ok: false })
        return
      }
      try {
        const body = JSON.parse(await readRequestBody(request, 8192))
        if (!body || typeof body !== 'object' || Array.isArray(body) || 'action' in body) throw new Error('Invalid design request.')
        const command = designCommand.parse({ ...body, action: design[1] })
        const result = await this.options.onDesign(id, auth.slice(7), command)
        if (result === false) sendJson(response, 403, { ok: false })
        else if (result === true) sendJson(response, 202, { ok: true })
        else sendJson(response, 200, { ok: true, data: result })
      } catch (error) {
        // Only send known validation errors. Filesystem exceptions may include absolute paths.
        const reason = (error as NodeJS.ErrnoException)?.code === 'EEXIST' ? 'EEXIST' : error instanceof Error ? error.message : ''
        const message = error instanceof DesignCommandError ? reason
          : reason === 'EEXIST' ? 'Output exists. Choose a new name.'
          : reason === 'DESIGN_SOURCE_MISSING' ? 'Design file not found in this worktree.'
          : reason === 'DESIGN_LOCAL_URL' ? 'Use a localhost or 127.0.0.1 HTTP(S) page without credentials.'
          : 'Check the worktree, design target and command arguments.'
        if (!response.headersSent) sendJson(response, 400, { ok: false, error: message })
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
