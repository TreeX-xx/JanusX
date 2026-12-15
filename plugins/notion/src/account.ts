// .agents/notes/plugins/integrations/module.md
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { writeFileAtomic, type NativePeer } from '@janusx/plugin-sdk/native'

const origin = 'https://mcp.notion.com'
export const endpoint = new URL('/mcp', origin)
export function notionFetch(signal: AbortSignal) {
  return async (url: string | URL, init?: RequestInit) => {
    const target = new URL(url)
    if (target.origin !== origin || target.username || target.password) throw new Error('invalid-endpoint')
    return fetch(target, { ...init, redirect: 'error', signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal })
  }
}

type Grant = {
  redirect: string
  client?: OAuthClientInformationMixed
  tokens?: OAuthTokens
  expires?: number
}
type Login = { owner: string; cancel: () => void; provider: OAuthClientProvider; code?: string; failed?: boolean }

// Calls are serialized by the service so a rotating refresh token is used only once.
export class Account {
  private grant?: Grant
  private login?: Login
  private readonly file: string
  private session = randomUUID()

  constructor(directory: string, private host: NativePeer) {
    this.file = join(directory, 'notion.enc')
  }

  async load(signal: AbortSignal) {
    if (this.grant) return
    try {
      const value = await readFile(this.file, 'utf8')
      const plain = await this.host.call('desktop.decrypt', { value }, signal)
      if (typeof plain !== 'string') throw new Error()
      this.grant = JSON.parse(plain)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('storage')
    }
  }

  private async save(grant: Grant) {
    const encrypted = await this.host.call('desktop.encrypt', { text: JSON.stringify(grant) }).catch(() => { throw new Error('storage') })
    if (typeof encrypted !== 'string' || !encrypted) throw new Error('storage')
    await writeFileAtomic(this.file, encrypted)
    this.grant = grant
  }

  private provider(grant: Grant, redirect?: (url: URL) => Promise<void>): OAuthClientProvider {
    const state = randomBytes(32).toString('hex')
    let verifier = ''
    return {
      redirectUrl: grant.redirect, state: () => state,
      clientMetadata: { client_name: 'JanusX', redirect_uris: [grant.redirect], response_types: ['code'],
        grant_types: ['authorization_code', 'refresh_token'], token_endpoint_auth_method: 'none', scope: 'default' },
      clientInformation: () => grant.client,
      saveClientInformation: async client => { grant.client = client; await this.save(grant) },
      tokens: () => grant.tokens,
      saveTokens: async tokens => {
        const expires = tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined
        await this.save({ ...grant, tokens, expires })
      },
      invalidateCredentials: async scope => {
        if (scope === 'tokens' || scope === 'all' || scope === 'client') {
          this.session = randomUUID()
          delete grant.tokens
          if (scope !== 'tokens') delete grant.client
          await this.save(grant)
          throw new Error('reconnect')
        }
      },
      redirectToAuthorization: async url => {
        if (!redirect || url.origin !== origin || url.pathname !== '/authorize' || url.username || url.password) throw new Error('reconnect')
        await redirect(url)
      },
      saveCodeVerifier: code => { verifier = code },
      codeVerifier: () => verifier,
    }
  }

  async connect(owner: string, signal: AbortSignal) {
    if (this.login || this.grant?.tokens) return
    try { await this.host.call('desktop.encryption', {}, signal) } catch { throw new Error('storage') }
    const server = createServer({ maxHeaderSize: 8192, requestTimeout: 10_000 })
    const stop = () => { server.close(); server.closeAllConnections() }
    try {
      const port = this.grant?.client ? Number(new URL(this.grant.redirect).port) : 0
      server.listen(port, '127.0.0.1')
      await once(server, 'listening', { signal })
      signal.throwIfAborted()
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error()
      const redirect = 'http://127.0.0.1:' + address.port + '/callback'
      const provider = this.provider({ ...this.grant, redirect }, async url => {
        if (this.login?.owner !== owner) throw new Error('reconnect')
        await this.host.call('desktop.external', { url: url.href }, signal)
      })
      const state = await provider.state!()
      const timeout = setTimeout(() => { login.failed = true; stop() }, 180_000)
      const login: Login = { owner, provider, cancel() { clearTimeout(timeout); stop() } }
      this.login = login
      server.on('request', (req, res) => {
        if (!req.url?.startsWith('/callback?')) { res.writeHead(400).end(); return }
        const url = new URL(req.url, redirect)
        if (req.method !== 'GET' || req.headers.host !== new URL(redirect).host || url.origin + url.pathname !== redirect
          || url.searchParams.get('state') !== state || login.code || login.failed) {
          res.writeHead(400).end()
          return
        }
        const issuer = url.searchParams.get('iss')
        const code = url.searchParams.get('code')
        if (!code || url.searchParams.has('error') || (issuer && issuer !== origin)) login.failed = true
        else login.code = code
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
        res.end('请返回 JanusX 查看连接状态。 Return to JanusX to check the connection.')
        server.close()
      })
      await auth(provider, { serverUrl: endpoint, scope: 'default', fetchFn: notionFetch(signal) })
    } catch (error) {
      this.cancel(owner)
      stop()
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new Error('storage')
      throw error
    }
  }

  async status(owner: string, signal: AbortSignal) {
    const login = this.login
    if (login && login.owner === owner && (login.failed || login.code)) {
      this.cancel(owner)
      if (login.failed || !login.code) throw new Error('reconnect')
      await auth(login.provider, { serverUrl: endpoint, authorizationCode: login.code, fetchFn: notionFetch(signal) })
      this.session = randomUUID()
    }
    return { connected: Boolean(this.grant?.tokens), pending: Boolean(this.login), session: this.session }
  }

  async token(session: unknown, signal: AbortSignal) {
    if (!this.grant?.tokens || session !== this.session) throw new Error('reconnect')
    if (this.grant.expires && this.grant.expires <= Date.now() + 60_000) {
      await auth(this.provider(this.grant), { serverUrl: endpoint, fetchFn: notionFetch(signal) })
    }
    return this.grant.tokens.access_token
  }

  cancel(owner?: string) {
    if (!this.login || (owner && this.login.owner !== owner)) return
    this.login.cancel()
    this.login = undefined
  }

  async disconnect() {
    this.cancel()
    this.grant = undefined
    this.session = randomUUID()
    await rm(this.file, { force: true })
  }
}
