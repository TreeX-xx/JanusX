import { createServer, type Server } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { NativeCatalogEntry } from './conversation-catalog'
import { NativeConversation, type NativeEvent, type NativeLaunch, type NativeCommand } from './native-conversation'
import type { ConversationCommand, ConversationSnapshot } from '../../shared/conversation-display'
import bridgeSource from './native-bridge.js?raw'
import piSource from './pi-extension.js?raw'
import imageSource from './conversation-images.js?raw'
import dshSource from './dsh-extension.js?raw'
import dshSubagentsSource from './dsh-subagent-host.js?raw'
import subagentHistorySource from './subagent-history.js?raw'
import { DshSubagents } from './dsh-subagents'
import questionSource from './native-questions.js?raw'
import { pathToFileURL } from 'node:url'
import { NativeSideTurnError, sideChatPolicy, type NativeSideSession } from './native-side-chat'
import { runSideChatProcess } from './side-chat-process'
import { environmentWithPath } from '../platform/environment'
import { localPlatform } from '../platform/local-platform'
import { cliPackageFile, requiredCliPackageFile } from '../external-cli/package-location'

type DshSideUpdate = { sideId: string; requestId: string; text: string; status: 'streaming' | 'done' | 'failed' | 'stopped'; error?: string }

class ExtensionConversation extends NativeConversation {
  readonly subagents?: DshSubagents
  private server?: Server
  private directory?: string
  private token = randomBytes(32).toString('hex')
  private seq = 0
  private instanceId?: string
  private retiredInstances = new Set<string>()
  private heartbeat?: ReturnType<typeof setInterval>
  private lastSeen = Date.now()
  private startup?: Promise<{ command: string; args: string[] }>
  private stopping?: Promise<void>
  private launchOptions?: NativeLaunch
  private sideListeners = new Map<string, (event: DshSideUpdate) => void>()
  private pending = new Map<string, { command: unknown; resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>()
  constructor(id: string, engine: 'pi' | 'dsh', publish: (value: ConversationSnapshot) => void, bind?: (id: string, path?: string) => void) {
    super(id, engine, publish, bind)
    this.state.capabilities.commands = true
    this.state.capabilities.questions = true
    if (engine === 'dsh') this.subagents = new DshSubagents(this.state, () => this.changed(false), () => !this.disposed, cmd => this.request(cmd))
  }
  start(options: NativeLaunch & { resumeSessionId?: string }): Promise<{ command: string; args: string[] }> {
    if (this.startup || this.disposed) throw new Error('Native session already started')
    this.launchOptions = options
    this.startup = this.launch(options)
    return this.startup
  }
  private async launch(options: NativeLaunch & { resumeSessionId?: string }): Promise<{ command: string; args: string[] }> {
    this.session.configureImages(join(options.assetsDir, 'images'), options.cwd)
    // CLI versions are not launch gates; the live extension handshake owns readiness.
    // weave:workbench-conversation-native-chat — CLI version policy.
    const dsh = this.state.engine === 'dsh'
    const dshLlm = dsh ? requiredCliPackageFile(cliPackageFile(options.command, '@deepseek-ai/dsh', 'package.json'), '@deepseek-ai/dsh-llm', 'lib/index.js') : undefined
    if (this.disposed) throw new Error('Native launch cancelled')
    if (dsh) {
      const profile = options.args[options.args.indexOf('--profile') + 1]
      if (profile !== 'dsh-tui') throw new Error('DSH dual mode requires the dsh-tui profile')
    }
    await mkdir(options.assetsDir, { recursive: true })
    this.directory = await mkdtemp(join(options.assetsDir, `${this.state.engine}-`))
    this.server = createServer(async (request, response) => {
      const reply = (status: number, value: unknown) => { if (!response.writableEnded) response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value)) }
      const token = request.headers['x-janusx-token']
      if (request.method !== 'POST' || request.url !== '/exchange' || request.headers.origin || typeof token !== 'string' || Buffer.byteLength(token) !== this.token.length || !timingSafeEqual(Buffer.from(token), Buffer.from(this.token))) { reply(403, {}); return }
      try {
        let raw = ''
        for await (const bytes of request) { raw += bytes; if (raw.length > 3_000_000) { reply(413, {}); request.destroy(); return } }
        const body = JSON.parse(raw)
        if (this.disposed) { reply(410, {}); return }
        if (this.state.connection === 'disconnected') { reply(409, {}); return }
        if (typeof body.instanceId !== 'string' || !body.instanceId) throw new Error('Invalid native extension identity')
        if (this.retiredInstances.has(body.instanceId)) { reply(410, {}); return }
        if (this.instanceId && this.instanceId !== body.instanceId) {
          if (this.state.mode !== 'terminal' || !body.events?.some((entry: any) => entry.seq === 1 && entry.event?.type === 'session')) throw new Error('Native extension reloaded outside terminal control')
          this.seq = 0
          this.subagents?.reset()
          this.retiredInstances.add(this.instanceId)
          for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('Native session reloaded; command will not be replayed')) }
          this.pending.clear()
        }
        this.instanceId = body.instanceId
        if (typeof body.sessionId !== 'string' || !body.sessionId || body.overflow) throw new Error('Native session changed or bridge overflowed')
        if (!this.state.threadId && options.resumeSessionId && body.sessionId !== options.resumeSessionId) throw new Error('Pi did not resume the selected session')
        if (this.state.threadId && this.state.threadId !== body.sessionId && (this.state.mode !== 'terminal' ||
          !body.events?.some((entry: any) => entry.seq > this.seq && entry.event?.type === 'session' && entry.event.sessionId === body.sessionId))) throw new Error('Unconfirmed native session change')
        this.lastSeen = Date.now()
        for (const entry of body.events ?? []) {
          if (entry.seq <= this.seq) continue
          if (entry.seq !== this.seq + 1) throw new Error('Native event sequence gap')
          if (entry.event?.type === 'side-update' && dsh) this.sideListeners.get(entry.event.sideId)?.(entry.event as DshSideUpdate)
          else if (entry.event?.type === 'child') this.subagents?.observe(entry.event)
          else {
            if (entry.event?.type === 'session' && entry.event.sessionId !== this.state.threadId) this.subagents?.reset()
            this.receive(entry.event as NativeEvent)
          }
          this.seq = entry.seq
        }
        if (this.snapshot().connection === 'disconnected') { reply(409, {}); return }
        for (const ack of body.acks ?? []) {
          const pending = this.pending.get(ack.id)
          if (pending) { clearTimeout(pending.timer); this.pending.delete(ack.id); if (ack.ok) pending.resolve(ack.result); else pending.reject(new Error(String(ack.error))) }
        }
        reply(200, { seq: this.seq, mode: this.state.mode, acks: (body.acks ?? []).map((a: { id: string }) => a.id), commands: [...this.pending.values()].map(p => p.command) })
      } catch (error) { this.fail(String(error)); reply(409, {}) }
    })
    this.server.requestTimeout = 5000
    await new Promise<void>((resolve, reject) => { this.server!.once('error', reject); this.server!.listen(0, '127.0.0.1', resolve) })
    this.server.on('error', error => this.fail(error.message))
    const address = this.server.address()
    if (!address || typeof address === 'string') throw new Error('Native bridge unavailable')
    await writeFile(join(this.directory, 'connection.mjs'), `export const endpoint=${JSON.stringify(`http://127.0.0.1:${address.port}`)};export const token=${JSON.stringify(this.token)};export const resumeSessionId=${JSON.stringify(options.resumeSessionId ?? null)};`, { mode: 0o600 })
    await writeFile(join(this.directory, 'native-bridge.mjs'), bridgeSource)
    await writeFile(join(this.directory, 'native-questions.mjs'), questionSource)
    await writeFile(join(this.directory, 'conversation-images.mjs'), imageSource)
    const extension = join(this.directory, 'extension.mjs')
    if (dsh) {
      await writeFile(join(this.directory, 'dsh-subagents.mjs'), dshSubagentsSource)
      await writeFile(join(this.directory, 'subagent-history.mjs'), subagentHistorySource)
    }
    await writeFile(extension, dsh ? dshSource
      .replace('__DSH_LLM_URL__', pathToFileURL(dshLlm!).href)
      .replace('__DSH_COMMANDS_URL__', pathToFileURL(cliPackageFile(options.command, '@deepseek-harness-tui/dsh-tui', 'lib/types/commands.js')).href)
      : piSource.replace('__PI_SESSION_URL__', pathToFileURL(cliPackageFile(options.command, '@earendil-works/pi-coding-agent', 'dist/index.js')).href)
        .replace('__PI_COMMANDS_URL__', pathToFileURL(cliPackageFile(options.command, '@earendil-works/pi-coding-agent', 'dist/core/slash-commands.js')).href))
    if (this.disposed) throw new Error('Native launch cancelled')
    this.lastSeen = Date.now()
    this.heartbeat = setInterval(() => { if (Date.now() - this.lastSeen > (this.state.connection === 'starting' ? 60000 : 6000)) this.fail('Native bridge unavailable. Use the terminal; commands will not be resent.') }, 1000)
    if (dsh) {
      const patch = join(this.directory, 'bridge.patch.json')
      await writeFile(patch, JSON.stringify([{ insert: [{ id: 'janusx-conversation', name: pathToFileURL(extension).href }] }]))
      return { command: options.command, args: ['--patch', patch, ...options.args] }
    }
    return { command: options.command, args: [...options.args, '--extension', extension] }
  }
  protected override async loadCommands(): Promise<NativeCatalogEntry[]> {
    const rows = await this.request({ id: randomUUID(), type: 'catalog', sessionId: this.state.threadId })
    if (!Array.isArray(rows)) throw new Error('Invalid native command catalog')
    return rows.filter(row => row && typeof row.name === 'string' && ['skill', 'prompt', 'extension', 'builtin'].includes(row.source)).slice(0, 1000).map(row => ({
      id: JSON.stringify([row.source, row.name]), name: row.name, label: row.name,
      description: String(row.description ?? '').slice(0, 2000), kind: row.source === 'skill' ? 'skill' : row.source === 'prompt' ? 'prompt' : 'command',
      source: String(row.sourceInfo?.scope ?? row.source), execution: row.source === 'builtin' || this.state.engine === 'dsh' ? 'terminal' : 'native',
      invoke: async (args: string) => { await this.request({ id: randomUUID(), type: 'invoke', name: row.name, source: row.source, arguments: args, sessionId: this.state.threadId }) },
    }))
  }
  private request(command: { id: string; [key: string]: unknown }): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(command.id)
        if (command.type === 'child-read' || command.type === 'child-send') { reject(new Error('DSH subagent timed out')); return }
        // A read-only catalog can fail independently of the live session.
        if (command.type === 'catalog' || String(command.type).startsWith('side-')) {
          reject(new Error(command.type === 'catalog' ? 'Native command catalog timed out. Retry loading the commands.' : 'Native side session did not respond.'))
          return
        }
        this.fail('Native delivery is unknown. Check the terminal before sending again.'); reject(new Error('Native delivery unknown'))
      }, 10000)
      this.pending.set(command.id, { command, resolve, reject, timer })
    })
  }
  async openSideChat(threadId: string, signal: AbortSignal): Promise<NativeSideSession> {
    const options = this.launchOptions
    if (!options || this.state.threadId !== threadId) throw new Error('Native parent session changed.')
    if (this.state.engine === 'dsh') return this.openDshSideChat(threadId, signal)
    const directory = await mkdtemp(join(options.assetsDir, 'pi-side-'))
    const dispose = () => rm(directory, { recursive: true, force: true })
    let fork: { path: string; provider?: string; model?: string; thinking?: string }
    try {
      fork = await this.request({ id: randomUUID(), type: 'side-fork', sessionId: threadId, directory }) as typeof fork
      if (typeof fork.path !== 'string' || dirname(resolve(fork.path)) !== resolve(directory))
        throw new Error('Pi did not return an owned side session path.')
      signal.throwIfAborted()
    } catch (error) { await dispose(); throw error }
    const path = fork.path
    const env = options.pathDir ? environmentWithPath(options.env, localPlatform(), [options.pathDir]) : options.env
    let first = true
    return {
      dispose,
      async ask(text, publish, turnSignal) {
        let answer = ''
        let complete = false
        await runSideChatProcess(options.command, ['--mode', 'json', '--print', '--session', path, '--no-tools',
          '--no-extensions', '--no-skills', '--no-prompt-templates',
          ...(fork.provider && fork.model ? ['--provider', fork.provider, '--model', fork.model] : []),
          ...(fork.thinking ? ['--thinking', fork.thinking] : [])], options.cwd, env, turnSignal, frame => {
          const event = frame.assistantMessageEvent
          if (frame.type === 'message_update' && event?.type === 'text_delta' && typeof event.delta === 'string') {
            answer = (answer + event.delta).slice(0, 64_000)
            publish(answer)
          }
          if (frame.type === 'message_end' && frame.message?.role === 'assistant' && frame.message.stopReason === 'error')
            throw new Error(frame.message.errorMessage ?? 'Pi side question failed.')
          if (frame.type === 'agent_end') complete = true
        }, first ? sideChatPolicy + '\n\n' + text : text)
        if (!turnSignal.aborted && !complete) throw new Error('Pi did not complete the side question.')
        if (complete) first = false
        return answer
      },
    }
  }

  private async openDshSideChat(threadId: string, signal: AbortSignal): Promise<NativeSideSession> {
    const sideId = 'session-' + randomUUID()
    const request = (type: string, values: Record<string, unknown> = {}) =>
      this.request({ id: randomUUID(), type, sessionId: threadId, sideId, ...values })
    const dispose = async () => {
      this.sideListeners.delete(sideId)
      if (!this.disposed && this.state.threadId === threadId) await request('side-dispose')
    }
    try {
      const confirmed = await request('side-fork', { policy: sideChatPolicy })
      if (confirmed !== sideId) throw new Error('DSH did not confirm a separate side session.')
      signal.throwIfAborted()
    } catch (error) { await dispose().catch(() => {}); throw error }
    return {
      dispose,
      ask: async (text, publish, turnSignal) => {
        turnSignal.throwIfAborted()
        const requestId = randomUUID()
        let finish!: (answer: string) => void
        let fail!: (error: Error) => void
        const result = new Promise<string>((resolve, reject) => { finish = resolve; fail = reject })
        void result.catch(() => {})
        this.sideListeners.set(sideId, event => {
          if (event.requestId !== requestId || typeof event.text !== 'string') return
          if (event.status === 'streaming') publish(event.text)
          else if (event.status === 'done' || event.status === 'stopped') finish(event.text.trimEnd())
          else if (event.status === 'failed') fail(new NativeSideTurnError(event.error ?? 'DSH side question failed.'))
        })
        const timer = setTimeout(() => fail(new Error('DSH side question timed out.')), 10 * 60_000)
        let stopTimer: ReturnType<typeof setTimeout> | undefined
        let stopping: Promise<unknown> | undefined
        const stop = () => {
          if (stopping) return
          stopTimer = setTimeout(() => fail(new Error('DSH did not confirm the side turn stopped.')), 10_000)
          stopping = request('side-stop', { requestId })
          void stopping.catch(fail)
        }
        try {
          await request('side-ask', { requestId, text })
          turnSignal.addEventListener('abort', stop, { once: true })
          if (turnSignal.aborted) stop()
          const answer = await result
          await stopping
          return answer
        } finally {
          clearTimeout(timer)
          clearTimeout(stopTimer)
          this.sideListeners.delete(sideId)
          turnSignal.removeEventListener('abort', stop)
        }
      },
    }
  }

  protected async deliver(command: NativeCommand): Promise<void> {
    await this.request(command)
  }
  override async command(command: ConversationCommand): Promise<ConversationSnapshot> {
    const result = await super.command(command)
    if (this.server && command.type === 'mode' && this.state.connection === 'ready') {
      await this.request({ id: randomUUID(), type: 'display-mode', mode: command.mode, sessionId: this.state.threadId })
      return this.snapshot()
    }
    return result
  }
  dispose(): Promise<void> {
    if (this.stopping) return this.stopping
    this.subagents?.reset()
    this.close()
    this.stopping = (async () => {
      await this.startup?.catch(() => {})
      if (this.heartbeat) clearInterval(this.heartbeat)
      for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('Session closed')) }
      this.pending.clear(); this.server?.closeAllConnections(); this.server?.close()
      if (this.directory) await rm(this.directory, { recursive: true, force: true })
    })()
    return this.stopping
  }
}

export class PiConversation extends ExtensionConversation {
  constructor(id: string, publish: (value: ConversationSnapshot) => void, bind?: (id: string, path?: string) => void) { super(id, 'pi', publish, bind) }
}
export class DshConversation extends ExtensionConversation {
  constructor(id: string, publish: (value: ConversationSnapshot) => void, bind?: (id: string, path?: string) => void) { super(id, 'dsh', publish, bind) }
}
