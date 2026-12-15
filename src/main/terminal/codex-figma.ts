// .agents/notes/plugins/integrations/service-integrations.md
import { setTimeout as delay } from 'node:timers/promises'
import type { CodexFigmaAction, CodexFigmaStatus } from '../../shared/codex-figma'
import type { CodexRpc } from './codex-managed-transport'

const endpoint = 'https://mcp.figma.com/mcp'
const usesFigmaEndpoint = (url?: string) => url === endpoint || url === endpoint + '/'
type Call = (method: string, params: CodexRpc) => Promise<CodexRpc>
interface Target { name: string; status: CodexFigmaStatus; version?: string; environmentId?: string }

export class CodexFigmaConnection {
  private login?: { finish: (message?: CodexRpc) => void }
  private connecting?: { threadId: string; result: Promise<CodexFigmaStatus> }

  constructor(private call: Call, private openBrowser: (url: string) => Promise<void>) {}

  private async server(threadId: string, name: string): Promise<CodexRpc | undefined> {
    let cursor: string | null = null
    do {
      const page = await this.call('mcpServerStatus/list', { threadId, serverName: name, detail: 'toolsAndAuthOnly', cursor })
      const found = page.data.find((server: CodexRpc) => server.name === name)
      if (found) return found
      cursor = page.nextCursor
    } while (cursor)
  }

  private async inspect(threadId: string, cwd: string): Promise<Target> {
    const config = await this.call('config/read', { cwd, includeLayers: true })
    const servers: Record<string, { url?: string; enabled?: boolean }> = config.config.mcp_servers ?? {}
    const official = Object.keys(servers).filter(key => usesFigmaEndpoint(servers[key]?.url))
    const name = official.find(key => servers[key].enabled !== false) ?? official[0] ?? 'figma'
    const entry = servers[name]
    const server = await this.server(threadId, name)
    const tools = Object.keys(server?.tools ?? {})
    const target = { name, environmentId: server?.environmentId ?? undefined }
    if (entry?.enabled !== false && tools.some(key => key === 'get_design_context' || key === 'get_figma_data') &&
        (!server?.runtimeStatus || server.runtimeStatus === 'connected')) return { ...target, status: 'ready' }

    // Codex's app-backed plugin publishes Figma tools through codex_apps.
    const apps = await this.server(threadId, 'codex_apps')
    if ((!apps?.runtimeStatus || apps.runtimeStatus === 'connected') &&
        Object.keys(apps?.tools ?? {}).some(key => /(?:^|__)figma_+(?:get_design_context|use_figma)$/.test(key))) {
      return { ...target, status: 'ready' }
    }
    if (entry?.enabled === false || (entry && !usesFigmaEndpoint(entry.url)) ||
        (server?.httpOrigin && server.httpOrigin !== 'https://mcp.figma.com')) return { ...target, status: 'conflict' }
    if (!entry && !server) {
      const user = config.layers?.find((layer: CodexRpc) => layer.name.type === 'user' && !layer.name.profile)
      return { ...target, status: 'missing', version: user?.version }
    }
    if ((usesFigmaEndpoint(entry?.url) || server?.httpOrigin === 'https://mcp.figma.com') &&
        (server?.runtimeStatus === 'authenticationRequired' || server?.authStatus === 'notLoggedIn')) {
      return { ...target, status: 'login' }
    }
    return { ...target, status: 'unavailable' }
  }

  async run(action: CodexFigmaAction, threadId: string, cwd: string, current: () => boolean): Promise<CodexFigmaStatus> {
    if (action !== 'connect') {
      const target = await this.inspect(threadId, cwd)
      if (action === 'retry' && target.status === 'unavailable' && current()) {
        await this.call('config/mcpServer/reload', {})
        return (await this.inspect(threadId, cwd)).status
      }
      return target.status
    }
    if (this.connecting) return this.connecting.threadId === threadId ? this.connecting.result : 'unavailable'
    const result = this.connect(threadId, cwd, current)
    this.connecting = { threadId, result }
    try { return await result } finally { this.connecting = undefined }
  }

  private async connect(threadId: string, cwd: string, current: () => boolean): Promise<CodexFigmaStatus> {
    let target = await this.inspect(threadId, cwd)
    if (!current()) return 'unavailable'
    if (target.status === 'missing') {
      if (!target.version) return 'unavailable'
      const write = await this.call('config/value/write', {
        keyPath: 'mcp_servers.figma', value: { url: endpoint }, mergeStrategy: 'replace', expectedVersion: target.version,
      })
      if (!current() || write.status !== 'ok') return 'unavailable'
      await this.call('config/mcpServer/reload', {})
      target = await this.inspect(threadId, cwd)
    }
    if (!current()) return 'unavailable'
    if (target.status !== 'login') return target.status
    if (!await this.authorize(threadId, target, current) || !current()) return 'unavailable'
    await this.call('config/mcpServer/reload', {})
    for (let attempt = 0; attempt < 5 && current(); attempt++) {
      if ((await this.inspect(threadId, cwd)).status === 'ready') return 'ready'
      await delay(300)
    }
    return 'unavailable'
  }

  private async authorize(threadId: string, target: Target, current: () => boolean): Promise<boolean> {
    let finish!: (message?: CodexRpc) => void
    const done = new Promise<CodexRpc | undefined>(resolve => { finish = resolve })
    let loginId: string | undefined
    let started = false
    const early: CodexRpc[] = []
    this.login = { finish: message => {
      if (!message) { finish(); return }
      if (message.name !== target.name || (message.threadId && message.threadId !== threadId)) return
      if (!started) { early.push(message); return }
      if (!loginId || !message.loginId || loginId === message.loginId) finish(message)
    } }
    const timeout = setTimeout(finish, 125_000)
    try {
      const login = await this.call('mcpServer/oauth/login', {
        threadId, name: target.name, environmentId: target.environmentId, timeoutSecs: 120,
      })
      if (!current()) return false
      started = true
      loginId = login.loginId
      for (const message of early) this.login.finish(message)
      const url = new URL(login.authorizationUrl)
      if (!['https://www.figma.com', 'https://figma.com', 'https://mcp.figma.com'].includes(url.origin) || url.username || url.password) return false
      await this.openBrowser(url.href)
      const result = await done
      return result?.success === true
    } finally {
      clearTimeout(timeout)
      this.login = undefined
    }
  }

  receive(message: CodexRpc) {
    if (message.method === 'mcpServer/oauthLogin/completed') this.login?.finish(message.params)
  }

  dispose() { this.login?.finish() }
}
