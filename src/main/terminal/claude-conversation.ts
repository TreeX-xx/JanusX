import { claudeTranscript, forkClaudeReply } from './claude-fork'
import { ClaudeChildRestore, ClaudeSubagents } from './claude-subagents'
import type { NativeForkTarget } from './native-side-chat'
import { openClaudeSideChat } from './claude-side-chat'
import { localPlatform } from '../platform/local-platform'
import { claudeDarwinControlEndpoint } from './claude-darwin-control'
import { confirmDarwinGroupExit, darwinGroupLeader } from '../janus/superagent/darwin-process'
import { captureWindowsProcessTree, terminateWindowsProcessTree, verifyWindowsProcessTree, type WindowsProcessTree } from '@janus-agent/janus-agent/superagent/native/windows-process-tree'
import { ManagedInputDeferred } from './codex-conversation'
import { OutputSpeed } from './output-speed'
import { ConversationCatalog } from './conversation-catalog'
import { trimConversationWindow } from './conversation-display-window'
import { ConversationSession, conversationState } from './conversation-session'
import { runChecked } from '../platform/process-host'
import { isDeepStrictEqual } from 'node:util'
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { createConnection } from 'node:net'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, extname, join } from 'node:path'
import { CLAUDE_CLEAR_COMMANDS, recordUnsuccessfulTurn, type ConversationCommand, type ConversationSnapshot, type ConversationItem } from '../../shared/conversation-display'
import { hasBlockingQuestions, questionAnswerValues, type ConversationQuestion } from '../../shared/conversation-questions'
import modSource from './claude-mod.js?raw'
import { claudeMcpTarget, claudeRuleChoice } from './claude-approvals'
import { readClaudeCatalog } from './claude-models'
import { acceptClaudeWorkspaceTrust, claudeTrustDirectory } from './claude-trust'
import { readTranscriptSnapshot } from '../sessions/transcript-snapshot'

type Json = Record<string, any> // Native versioned Mods/daemon boundary; normalized before IPC.
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const MAX_TEXT = 32000
const caps = { submit: true, cancel: true, settings: true, approvals: true, liveText: true, liveInput: true }
const workflowNoteWrite = 'mcp__weave__weave_write'
const workflowNoteInit = 'mcp__weave__weave_init'
const permissionFields = new Map([
  ['Bash', 'command'], ['PowerShell', 'command'], ['Read', 'file_path'], ['Write', 'file_path'], ['Edit', 'file_path'],
  ['WebSearch', 'query'], ['WebFetch', 'url'],
  [workflowNoteWrite, 'reason'], [workflowNoteInit, 'previewId'],
])
type ClaudeTool = { turnId: string; name: string; permissionTarget?: string; settled?: boolean; taskId?: string; active: boolean }
type ManagedHooks = { onProcessTree(tree: WindowsProcessTree): Promise<void>; onEvent(event: Json): void }
type LaunchOptions = {
  managed?: ManagedHooks; command: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv; pathDir?: string; assetsDir: string
  foreground?: boolean; resumeSessionId?: string; resumeTranscriptPath?: string
}

// weave:terminal-cli-cli-setup
export function claudeSessionUpdateEnv(platform = localPlatform()): NodeJS.ProcessEnv {
  return platform === 'darwin' ? { DISABLE_AUTOUPDATER: '1' } : {}
}

export function resolveClaudeBinary(command: string): string {
  if (localPlatform() !== 'win32' || extname(command).toLowerCase() === '.exe') return command
  const binary = join(dirname(command), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
  if (!existsSync(binary)) throw new Error('Claude dual mode requires native claude.exe (npm installation supported).')
  return binary
}

export class ClaudeConversation {
  readonly outputSpeed = new OutputSpeed()
  readonly subagents: ClaudeSubagents
  readonly state: ConversationSnapshot
  private session: ConversationSession
  private catalog: ConversationCatalog
  private nativeCommands: ConversationSnapshot['commands'] = []
  private server?: Server
  private directory?: string
  private token = randomBytes(32).toString('hex')
  private binary = ''
  private env: NodeJS.ProcessEnv = {}
  private cwd = ''
  private configDir = ''
  private short?: string
  private workerSessionId: string | null = null
  private disposed = false
  private stopping?: Promise<void>
  private startup?: Promise<{ command: string; args: string[] }>
  private sequence = 0
  private lastSeen = 0
  private broken = false
  private heartbeat?: ReturnType<typeof setInterval>
  private pending = new Map<string, { command: Json; resolve(value: Json): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>()
  private questionWaiters = new Map<string, () => void>()
  private tools = new Map<string, ClaudeTool>()
  // Only unfinished native requests can block the composer. See weave:workbench-conversation-native-chat.
  private nativeToolRequests = new Set<string>()
  private nativeRequestTurn?: string
  private nativeSettingsPending = false
  private finishedTasks = new Map<string, string>()
  private catalogSettings = ''
  private catalogAbort = new AbortController()
  private loadingModels?: Promise<void>
  private approvals = new Map<string, { response: ServerResponse; toolId: string; timer: ReturnType<typeof setTimeout>; exactId: boolean; rule?: ReturnType<typeof claudeRuleChoice> }>()
  private resumedFrom?: string
  resumedHistorySource(): string | undefined { return this.resumedFrom }
  private managed?: ManagedHooks
  private foreground = false
  private expectedSessionId?: string
  private ownedTree?: WindowsProcessTree
  private dispatchUnknown = false
  private lastTurnInputs: string[] = []
  private lastTurn?: string
  private lastTurnSequence = 0
  private pendingDialogEcho?: { text: string; afterSequence: number; observed: boolean }
  private changingSession = false
  private trustSequence = 0
  private trustWaiter?: { resolve(): void; reject(error: Error): void }

  constructor(readonly id: string, publish: (snapshot: ConversationSnapshot) => void,
    private readonly bind: (sessionId: string, transcriptPath?: string) => void = () => {}) {
    this.state = conversationState(id, 'claude', caps)
    this.session = new ConversationSession(this.state, publish)
    this.subagents = new ClaudeSubagents(this.state, () => this.changed(false),
      () => !this.disposed && !this.broken && !this.managed && !this.changingSession,
      id => claudeTranscript({ binary: this.binary, cwd: this.cwd, env: this.env, configDir: this.configDir, settings: this.catalogSettings }, id),
      command => this.call(command))
    this.state.capabilities.commands = true
    this.catalog = new ConversationCatalog(this.session, async () => {
      await this.loadModels()
      if (this.state.modelsError) throw new Error(this.state.modelsError)
      const commands = this.nativeCommands ?? []
      const resets = CLAUDE_CLEAR_COMMANDS.map(name => ({
        id: 'command:' + name, name, label: name, kind: 'command' as const, source: 'claude', execution: 'native' as const,
        description: commands.find(entry => entry.name === name)?.description ?? (name === 'new' ? 'Alias for /clear' : 'Clear the native conversation'),
        invoke: (args: string) => this.clearConversation(name, args),
      }))
      return [...resets, ...commands.filter(entry => !CLAUDE_CLEAR_COMMANDS.includes(entry.name))]
    })
  }
  snapshot(): ConversationSnapshot { return this.session.snapshot() }
  telemetryIdentity() {
    return { configHome: this.configDir, sessionId: this.state.threadId, model: this.state.model }
  }
  setNativeInput(write: (text: string) => void): void { this.session.setNativeInput(write) }
  private changed(immediate = true): void {
    if (!this.managed) this.outputSpeed.sync(this.state)
    this.session.changed(immediate)
  }

  private async clearConversation(name: string, args: string): Promise<void> {
    if (args.trim()) throw new Error(`/${name} does not accept arguments`)
    const previous = this.state.threadId
    this.changingSession = true
    try {
      await this.call({ type: 'invoke', name: 'clear', arguments: '' })
      for (let i = 0; i < 100 && this.state.threadId === previous; i++) await pause(100)
      if (this.state.threadId === previous) {
        this.fail('Native session reset was not confirmed; check the terminal before retrying')
        throw new Error(this.state.error)
      }
    } finally { this.changingSession = false }
  }

  private fail(message: string): void {
    if (this.disposed) return
    this.session.questions.disconnected(message)
    this.state.connection = 'disconnected'; this.state.error = message; this.changed()
  }

  async start(options: LaunchOptions): Promise<{ command: string; args: string[] }> {
    if (this.startup || this.disposed) throw new Error('Claude session already started or closed')
    this.managed = options.managed
    this.foreground = options.foreground === true
    this.expectedSessionId = options.resumeSessionId
    this.startup = this.launch(options)
    try { return await this.startup } catch (error) {
      await this.dispose()
      throw new Error(`Claude conversation could not start. Complete native login and folder trust with conversation mode off, then retry. ${String(error).slice(0, 1500)}`)
    }
  }
  private async launch(options: LaunchOptions): Promise<{ command: string; args: string[] }> {
    const platform = localPlatform()
    if (platform !== 'win32' && platform !== 'darwin') throw new Error('Claude conversation mode is unavailable on this platform.')
    // Keep native startup, catalog discovery and trust confirmation on the same
    // on-disk path. See weave:workbench-conversation-native-chat.
    this.cwd = claudeTrustDirectory(options.cwd)
    this.session.configureImages(join(options.assetsDir, 'images'), this.cwd)
    this.binary = resolveClaudeBinary(options.command)
    this.env = { ...options.env, ...claudeSessionUpdateEnv(platform) }
    const pathKey = Object.keys(this.env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
    if (options.pathDir) this.env[pathKey] = `${options.pathDir}${delimiter}${this.env[pathKey] ?? ''}`
    this.configDir = this.env.CLAUDE_CONFIG_DIR || join(this.env.USERPROFILE || this.env.HOME || homedir(), '.claude')
    if (this.disposed) throw new Error('Claude launch cancelled')
    await mkdir(options.assetsDir, { recursive: true })
    this.directory = await mkdtemp(join(options.assetsDir, 'claude-'))
    this.server = createServer((request, response) => { void this.http(request, response) })
    this.server.requestTimeout = 10000
    await new Promise<void>((resolve, reject) => { this.server!.once('error', reject); this.server!.listen(0, '127.0.0.1', resolve) })
    this.server.on('error', error => this.fail(error.message))
    const address = this.server.address()
    if (!address || typeof address === 'string') throw new Error('Claude bridge unavailable')
    const endpoint = `http://127.0.0.1:${address.port}`
    const plugin = join(this.directory, 'plugin')
    await mkdir(join(plugin, '.claude-plugin'), { recursive: true })
    await mkdir(join(plugin, 'hooks'))
    await writeFile(join(plugin, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'janusx-conversation', version: '0.1.0', description: 'JanusX native session display bridge' }))
    await writeFile(join(plugin, 'hooks/hooks.json'), JSON.stringify({ modules: ['./register.js'] }))
    await writeFile(join(plugin, 'hooks/register.js'), modSource)
    await writeFile(join(plugin, 'hooks/connection.js'), `export const endpoint=${JSON.stringify(endpoint)};export const token=${JSON.stringify(this.token)};export const terminalId=${JSON.stringify(this.id)};`, { mode: 0o600 })
    // Preserve the existing launch hooks. Worker-specific env belongs in this
    // additional settings file, never the shared user's settings or daemon env.
    let settings: Json = {}
    const args: string[] = []
    for (let i = 0; i < options.args.length; i++) {
      if (options.args[i] === '--settings') {
        const source = options.args[++i]
        settings = { ...settings, ...JSON.parse(source.startsWith('{') ? source : await readFile(source, 'utf8')) }
      } else args.push(options.args[i])
    }
    const workerEnv = Object.fromEntries(Object.entries(this.env).filter(([key, value]) => value !== undefined &&
      /^(JANUSX_|ANTHROPIC_|CLAUDE_CODE_|DISABLE_AUTOUPDATER$|TMP$|TEMP$|TMPDIR$|HTTPS?_PROXY$|ALL_PROXY$|NO_PROXY$|PATH$)/i.test(key)))
    settings.env = { ...(settings.env ?? {}), ...workerEnv }
    settings.hooks = { ...(settings.hooks ?? {}), PermissionRequest: [...(settings.hooks?.PermissionRequest ?? []),
      { hooks: [{ type: 'http', url: `${endpoint}/permission`, headers: { 'X-JanusX-Token': this.token }, timeout: 300 }] }] }
    const settingsPath = join(this.directory, 'settings.json')
    await writeFile(settingsPath, JSON.stringify(settings), { mode: 0o600 })
    // Catalog discovery uses the same settings/provider environment but must
    // not run the user's SessionStart hooks or our conversation observer.
    this.catalogSettings = join(this.directory, 'catalog-settings.json')
    await writeFile(this.catalogSettings, JSON.stringify({ ...settings, disableAllHooks: true }), { mode: 0o600 })
    if (this.disposed) throw new Error('Claude launch cancelled')
    const bridgeArgs = ['--settings', settingsPath, '--plugin-dir', plugin]
    // A background resume with new launch settings can fork the saved job.
    // Keep the provider ID by loading the bridge in the actual resumed TUI.
    if (this.foreground) {
      if (options.resumeTranscriptPath && options.resumeSessionId) void this.loadResumedHistory(options.resumeTranscriptPath, options.resumeSessionId)
      this.syncTerminalRequest()
      return { command: this.binary, args: [...bridgeArgs, ...args] }
    }
    const dispatchArgs = [...args, ...bridgeArgs, '--bg']
    let dispatch
    let restoreTerminalAfterTrust = false
    for (;;) {
      try { this.dispatchUnknown = true; dispatch = await this.cli(dispatchArgs, 20000); break }
      catch (error) {
        // Native --bg is authoritative. Never infer consent from a UI setting,
        // automatically trust a folder, or retry an uncertain dispatch.
        const stderr = (error as { stderr?: unknown }).stderr
        const canPrompt = this.state.mode === 'conversation' || (localPlatform() === 'darwin' && !this.managed)
        if (this.disposed || !canPrompt || typeof stderr !== 'string' ||
          !stderr.trim().startsWith('Workspace not trusted. Run `claude` in ')) throw error
        this.dispatchUnknown = false
        const directory = claudeTrustDirectory(this.cwd)
        const target = stderr.trim().match(/^Workspace not trusted\. Run `claude` in (.+) once and accept the trust prompt, then retry\.$/)?.[1]
        if (!target || claudeTrustDirectory(target) !== directory) throw error
        // --bg cannot render its trust prompt in an unattached terminal.
        if (this.state.mode === 'terminal') {
          restoreTerminalAfterTrust = true
          this.session.mode({ type: 'mode', mode: 'conversation' }, this.disposed)
        }
        await new Promise<void>((resolve, reject) => {
          this.trustWaiter = { resolve, reject }
          this.state.startup = { id: ++this.trustSequence, kind: 'trust', status: 'pending', directory,
            ...(this.trustSequence > 1 ? { error: 'Claude still reports this folder as untrusted. Check its configuration before retrying.' } : {}) }
          this.changed()
        })
        if (this.disposed) throw new Error('Claude launch cancelled')
      }
    }
    this.state.startup = undefined
    if (restoreTerminalAfterTrust) this.session.mode({ type: 'mode', mode: 'terminal' }, this.disposed)
    this.changed()
    this.short = /backgrounded\s*·\s*([a-f0-9]+)/.exec(dispatch.stdout)?.[1]
    if (!this.short) throw new Error(`Claude did not create a background session. ${dispatch.stderr || dispatch.stdout}`)
    this.dispatchUnknown = false
    const resumeIndex = args.indexOf('--resume'), resume = resumeIndex >= 0 ? args[resumeIndex + 1] : undefined
    // Native --bg deliberately copies resumed history when new execution options are supplied.
    // Accept only an explicit receipt tied to the requested source and newly owned job.
    const copied = /background session ([a-f0-9]+) keeps its own saved options, so the flags you passed started a copy as ([a-f0-9]+)/.exec(dispatch.stderr)
    if (resume && copied && resume.replaceAll('-', '').startsWith(copied[1]) && copied[2] === this.short) this.resumedFrom = resume
    if (this.disposed) throw new Error('Claude launch cancelled')
    // No startup prompt: session.start is sufficient, and creates no model call.
    for (let i = 0; i < 200 && !this.state.threadId && !this.disposed; i++) await pause(100)
    if (this.disposed) throw new Error('Claude launch cancelled')
    if (!this.state.threadId) throw new Error('Claude bridge did not start. Complete native login/trust in a normal Claude terminal, then create a new conversation.')
    const jobs = JSON.parse((await this.cli(['agents', '--json', '--all'])).stdout) as Json[]
    const job = jobs.find(value => value.id === this.short)
    if (!job?.pid || job.sessionId !== this.state.threadId) throw new Error('Claude background identity did not match its bridge')
    if (this.disposed) throw new Error('Claude launch cancelled')
    if (localPlatform() === 'darwin') {
      this.ownedTree = await darwinGroupLeader(job.pid)
      // The daemon keeps the worker's launch identity across /clear. See weave:workbench-conversation-native-chat.
      this.workerSessionId = job.sessionId
    }
    if (this.managed) {
      this.ownedTree ??= await captureWindowsProcessTree(job.pid)
      await this.managed.onProcessTree(this.ownedTree)
    }
    this.state.connection = 'ready'; this.bind(this.state.threadId); this.changed()
    void this.loadModels()
    this.monitorBridge()
    return { command: this.binary, args: ['attach', this.short] }
  }
  private monitorBridge(): void {
    this.heartbeat = setInterval(() => {
      if (Date.now() - this.lastSeen > 6000 && this.state.connection === 'ready') this.fail('Claude event bridge disconnected. Commands will not be resent; use the terminal.')
    }, 1000)
  }
  private async loadResumedHistory(path: string, sessionId: string): Promise<void> {
    // Start the fixed-size transcript read before spawning the TUI. A large
    // history should neither delay the pane nor include a newly submitted turn.
    const children = new ClaudeChildRestore(sessionId)
    const history = await readTranscriptSnapshot(path, 'claude', undefined, undefined, [], children.observe)
    if (!history || this.disposed || this.broken || (this.state.threadId && this.state.threadId !== sessionId)) return
    const items: ConversationItem[] = []
    for (const [index, turn] of history.turns.entries()) {
      const turnId = `history:${history.totalTurns - history.turns.length + index}`
      for (const [type, text] of [['userMessage', turn.prompt], ['agentMessage', turn.excerpt]] as const) {
        if (text) items.push({ id: turnId + ':' + type, type, turnId,
          text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT, status: 'completed' })
      }
    }
    this.state.truncated ||= history.truncated || items.length + this.state.items.length > 500
    this.state.items = [...items, ...this.state.items].slice(-500)
    if (!this.managed) this.subagents.restore(children, path, new Set(this.state.items.map(item => item.turnId)))
    this.changed()
  }
  forkReply(threadId: string, item: ConversationItem, target: NativeForkTarget) {
    if (threadId !== this.state.threadId) throw new Error('Claude parent session changed.')
    return forkClaudeReply({ binary: this.binary, cwd: this.cwd, env: this.env, configDir: this.configDir,
      settings: this.catalogSettings }, threadId, item, target)
  }
  openSideChat(threadId: string, signal: AbortSignal) {
    if (this.state.threadId !== threadId) throw new Error('Claude parent session changed.')
    return openClaudeSideChat({ binary: this.binary, cwd: this.cwd, env: this.env, configDir: this.configDir, settings: this.catalogSettings },
      this.snapshot(), signal)
  }

  async managedInput(text: string, expectedTurnId: string | null): Promise<{ turnId: string }> {
    if (!text.trim()) throw new Error('Worker input is empty')
    const startupDeadline = Date.now() + 10_000
    let before: number
    for (;;) {
      if (!this.managed || this.disposed || this.broken || this.state.connection !== 'ready') throw new Error('Claude worker is unavailable')
      if (this.state.turnId !== expectedTurnId) throw new ManagedInputDeferred('turn-changed')
      if (this.state.approvals.length || hasBlockingQuestions(this.state) || this.state.needsTerminal) throw new ManagedInputDeferred('waiting')
      before = this.sequence
      const ack = await this.reply({ op: 'reply', short: this.short, text, nextTurn: !expectedTurnId })
      if (ack.ok) break
      // The bridge can be ready before the daemon accepts its first turn. Only this explicit negative receipt is retryable.
      if (expectedTurnId || ack.ok !== false || ack.error !== 'the session is still starting' || Date.now() >= startupDeadline) {
        throw new Error(String(ack.error ?? 'Claude refused submission'))
      }
      await pause(150)
    }
    if (expectedTurnId) return { turnId: expectedTurnId }
    const deadline = Date.now() + 10000
    while (!this.disposed && !this.broken && Date.now() < deadline) {
      if (this.lastTurnSequence > before && this.lastTurn && this.lastTurnInputs.includes(text)) return { turnId: this.lastTurn }
      await pause(50)
    }
    throw new Error('Claude delivery unknown; input will not be replayed')
  }
  private cli(args: string[], timeout = 10000) {
    // The common host closes stdin; native --bg must not wait for piped prompts.
    return runChecked(this.binary, args, { cwd: this.cwd, env: this.env, timeoutMs: timeout, maxOutputBytes: 2 * 1024 * 1024 })
  }
  private loadModels(): Promise<void> {
    if (this.loadingModels) return this.loadingModels
    this.state.modelsLoading = true; this.state.modelsError = undefined; this.changed()
    this.loadingModels = (async () => {
      try {
        const catalog = await readClaudeCatalog({ binary: this.binary, cwd: this.cwd, env: this.env, settings: this.catalogSettings, signal: this.catalogAbort.signal })
        if (!this.disposed) { this.nativeCommands = catalog.commands; this.state.models = catalog.models }
      } catch (error) { if (!this.disposed) this.state.modelsError = String(error).slice(0, 1000) }
      finally { this.loadingModels = undefined; this.state.modelsLoading = false; if (!this.disposed) this.changed() }
    })()
    return this.loadingModels
  }
  private reply(message: Json): Promise<Json> {
    return (async () => {
      const endpoint = localPlatform() === 'darwin'
        ? await claudeDarwinControlEndpoint(this.configDir, this.workerSessionId, this.ownedTree?.[0]?.pid)
        : `\\\\.\\pipe\\cc-daemon-${(await readFile(join(this.configDir, 'daemon/pipe.key'), 'utf8')).trim()}-control`
      const auth = (await readFile(join(this.configDir, 'daemon/control.key'), 'utf8')).trim()
      return new Promise<Json>((resolve, reject) => {
        const socket = createConnection(endpoint)
        let buffer = ''
        const timer = setTimeout(() => { socket.destroy(); reject(new Error('Claude delivery unknown; do not automatically resend.')) }, 8000)
        socket.on('error', error => { clearTimeout(timer); reject(error) })
        socket.on('connect', () => socket.write(`${JSON.stringify({ proto: 1, ...message, auth })}\n`))
        socket.on('data', bytes => {
          buffer += bytes.toString()
          if (buffer.length > 100000) { socket.destroy(); clearTimeout(timer); reject(new Error('Invalid daemon reply')); return }
          const index = buffer.indexOf('\n')
          if (index < 0) return
          clearTimeout(timer); socket.destroy()
          try { resolve(JSON.parse(buffer.slice(0, index))) } catch (error) { reject(error) }
        })
      })
    })()
  }
  private json(response: ServerResponse, value: unknown, code = 200): void {
    if (!response.destroyed && !response.writableEnded) response.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
  }
  private async http(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const candidate = request.headers['x-janusx-token']
      if (request.method !== 'POST' || request.headers.origin || typeof candidate !== 'string' || Buffer.byteLength(candidate) !== Buffer.byteLength(this.token) ||
        !timingSafeEqual(Buffer.from(candidate), Buffer.from(this.token))) { this.json(response, {}, 403); return }
      let text = ''
      for await (const bytes of request) { text += bytes; if (text.length > 3_000_000) { this.json(response, {}, 413); request.destroy(); return } }
      const body = JSON.parse(text) as Json
      if (this.disposed) { this.json(response, {}, 410); return }
      if (request.url === '/permission') { await this.permission(body, response); return }
      if (request.url === '/session') {
        if (body.terminalId !== this.id || typeof body.sessionId !== 'string' || !body.sessionId ||
          !Number.isSafeInteger(body.seq) || body.seq < this.sequence ||
          (body.sessionId !== this.state.threadId && (body.previousSessionId !== this.state.threadId || (!this.changingSession && this.state.mode !== 'terminal')))) {
          this.json(response, {}, 409); return
        }
        // First identity and readiness belong to the authenticated exchange.
        if (this.foreground && !this.state.threadId) { this.json(response, {}); return }
        if (body.sessionId !== this.state.threadId) {
          this.subagents.reset()
          this.session.resetThread(); this.tools.clear(); this.finishedTasks.clear(); this.questionReplies.clear()
          this.nativeToolRequests.clear(); this.nativeRequestTurn = undefined; this.nativeSettingsPending = false
          this.state.backgroundTasks = 0; this.state.settingsOverride = false
          this.state.threadId = body.sessionId; this.sequence = body.seq; this.lastTurn = undefined; this.lastTurnSequence = 0
          this.syncTerminalRequest()
          for (const id of this.approvals.keys()) this.finishApproval(id, {})
          this.bind(body.sessionId); this.changed()
        }
        this.json(response, {}); return
      }
      if (request.url === '/question-wait') {
        if (body.terminalId !== this.id || typeof body.sessionId !== 'string' ||
          (this.state.threadId && body.sessionId !== this.state.threadId) || typeof body.requestId !== 'string' || this.broken) {
          this.json(response, {}, 409); return
        }
        // This request keeps the native Mods API wait active, not a JS Promise
        // inside tool.call. Answer acknowledgements wake it without a polling lag.
        this.questionWaiters.get(body.requestId)?.()
        const finish = () => {
          clearTimeout(timer)
          response.removeListener('close', finish)
          if (this.questionWaiters.get(body.requestId) === finish) this.questionWaiters.delete(body.requestId)
          this.json(response, {})
        }
        const timer = setTimeout(finish, 20000) // $.http.fetch's native limit is 30s.
        this.questionWaiters.set(body.requestId, finish)
        response.on('close', finish)
        // The answer may have been acknowledged just before this wait arrived.
        const question = this.state.questions?.find(q => q.id === body.requestId)
        if (this.state.mode === 'terminal' || (question && question.status !== 'pending')) finish()
        return
      }
      if (request.url !== '/exchange' || body.terminalId !== this.id || typeof body.sessionId !== 'string' || !body.sessionId) { this.json(response, {}, 400); return }
      if (this.broken) { this.json(response, {}, 409); return }
      if (this.foreground && !this.state.threadId) {
        if (this.expectedSessionId && this.expectedSessionId !== body.sessionId) {
          this.broken = true; this.fail('Claude opened a different session. Check the native terminal.'); this.json(response, {}, 409); return
        }
        this.state.threadId = body.sessionId; this.state.connection = 'ready'
        this.syncTerminalRequest()
        this.bind(body.sessionId)
        this.monitorBridge()
        void this.loadModels()
      }
      if (this.state.threadId && body.sessionId !== this.state.threadId) { this.broken = true; this.fail('Claude session changed. Open a new conversation to bind it safely.'); this.json(response, {}, 409); return }
      this.state.threadId = body.sessionId; this.lastSeen = Date.now()
      if (body.overflow) { this.broken = true; this.fail('Claude event buffer overflowed; use the terminal.'); this.json(response, {}, 409); return }
      for (const event of body.events ?? []) {
        if (event.seq <= this.sequence) continue
        if (event.seq !== this.sequence + 1) { this.broken = true; throw new Error('Claude event sequence gap; use the terminal.') }
        this.receive(event); this.sequence = event.seq
      }
      const acked: string[] = []
      for (const ack of body.acks ?? []) {
        const pending = this.pending.get(ack.id)
        if (pending) { clearTimeout(pending.timer); this.pending.delete(ack.id); if (ack.ok) pending.resolve(ack.result ?? {}); else pending.reject(new Error(String(ack.error))) }
        acked.push(ack.id)
      }
      if (acked.length) for (const finish of this.questionWaiters.values()) finish()
      if (this.state.connection === 'disconnected' && !this.broken) { this.state.connection = 'ready'; this.state.error = undefined; this.changed() }
      this.json(response, { seq: this.sequence, mode: this.state.mode, acks: acked, commands: [...this.pending.values()].map(value => value.command) })
    } catch (error) { this.fail(String(error)); this.json(response, {}, 400) }
  }

  private item(id: string, turnId: string, type: string): ConversationItem {
    let item = this.state.items.find(value => value.id === id)
    if (!item) {
      item = { id, turnId, type, text: '', status: 'inProgress', receivedAt: Date.now() }; this.state.items.push(item)
      trimConversationWindow(this.state)
    }
    return item
  }
  private recordUserMessage(id: string, turnId: string, text: string, sequence: number): void {
    // Latch the native receipt even if a later turn overtakes the daemon reply.
    const pending = this.pendingDialogEcho
    if (pending && sequence > pending.afterSequence && text === pending.text) pending.observed = true
    Object.assign(this.item(id, turnId, 'userMessage'), { text: text.slice(0, MAX_TEXT), status: 'completed' })
  }
  private receive(event: Json): void {
    const e = event.data ?? {}
    if (event.type === 'child.start' || event.type === 'child.status') {
      if (!this.managed && event.data) this.subagents.observe(event, this.tools.get(e.toolUseId))
      return
    }
    if (event.type === 'turn.inactive') {
      // The native abort reply confirms inactivity, even if the final outcome was lost.
      if (typeof e.turnId === 'string' && e.turnId === this.state.turnId) {
        this.receive({ type: 'turn.complete', data: { turnId: e.turnId, reason: 'aborted' } })
      }
      return
    }
    if (event.type === 'question' && Array.isArray(e.questions)) {
      if (e.turnId === this.state.turnId) this.outputSpeed.pause()
      const questions: ConversationQuestion[] = e.questions.map((q: Json, index: number) => ({ id: String(index), header: q.header, text: q.question,
        options: q.options.map((option: Json, n: number) => ({ id: String(n), label: option.label, description: option.description })), multiple: q.multiSelect === true, allowText: true }))
      this.nativeToolRequests.delete(e.toolUseId)
      this.session.questions.ask({ id: e.id, itemId: `tool:${e.toolUseId}`, turnId: e.turnId, questions, cancelable: true }, async answer => {
        const answers = Object.fromEntries(questions.map(question => [question.text, answer.cancelled ? '' : questionAnswerValues(question, answer.answers.find(row => row.id === question.id)!).join(', ')]))
        if (!answer.cancelled) this.questionReplies.set(e.toolUseId, { questions: e.questions, answers })
        await this.call({ type: 'answer', requestId: e.id, answer: answer.cancelled ? { cancelled: true } : { answers } })
      }, 'event')
    } else if (event.type === 'question.resolved') {
      this.session.questions.resolve(e.id)
      if (typeof e.id === 'string' && e.id.startsWith('question:')) {
        const toolId = e.id.slice('question:'.length)
        this.nativeToolRequests.delete(toolId)
        this.questionReplies.delete(toolId)
      }
    }
    else if (event.type === 'question.native') {
      this.session.questions.resolve(`question:${e.toolUseId}`)
      this.questionReplies.delete(e.toolUseId)
      const tool = this.tools.get(e.toolUseId)
      if (tool && !tool.settled && tool.turnId === this.state.turnId) this.nativeToolRequests.add(e.toolUseId)
    }
    else if (event.type === 'session.start') { this.state.capabilities.questions = true; this.state.model = typeof e.model === 'string' ? e.model : e.model?.model ?? null; this.state.ultracode = undefined }
    else if (event.type === 'settings') {
      this.state.model = e.model ?? this.state.model; this.state.effort = e.effort ?? null
      this.state.settingsOverride = Boolean(e.override)
    }
    else if (event.type === 'ultracode') {
      this.state.ultracode = typeof e.enabled === 'boolean' && typeof e.available === 'boolean' && typeof e.model === 'string'
        ? { enabled: e.enabled, available: e.available, model: e.model } : undefined
    }
    else if (event.type === 'native.settings') { this.nativeSettingsPending = Boolean(e.pending); this.state.ultracode = undefined }
    else if (event.type === 'turn.start') {
      this.state.turnStartedAt = Date.now(); this.state.turnId = e.turnId; this.lastTurn = e.turnId
      this.lastTurnSequence = event.seq
      this.lastTurnInputs = (Array.isArray(e.inputs) && e.inputs.length ? e.inputs : [e.text]).filter((text: unknown) => typeof text === 'string')
      for (const id of this.nativeToolRequests) if (this.tools.get(id)?.turnId !== e.turnId) this.nativeToolRequests.delete(id)
      if (this.nativeRequestTurn !== e.turnId) this.nativeRequestTurn = undefined
      if (e.model && !this.state.settingsOverride) this.state.model = typeof e.model === 'string' ? e.model : e.model.model ?? this.state.model
      if (!e.isMeta && e.text) {
        const inputs = Array.isArray(e.inputs) && e.inputs.length ? e.inputs.slice(-100) : [e.text]
        inputs.forEach((text: unknown, index: number) => {
          if (typeof text !== 'string') return
          const id = index === inputs.length - 1 ? `user:${e.turnId}` : `user:${e.turnId}:${index}`
          this.recordUserMessage(id, e.turnId, text, event.seq)
        })
      }
    } else if (event.type === 'turn.input') {
      if (typeof e.turnId !== 'string' || e.turnId !== this.state.turnId || typeof e.text !== 'string' || typeof e.id !== 'string' || !e.id) return
      this.recordUserMessage(`user:${e.turnId}:input:${e.id}`, e.turnId, e.text, event.seq)
    } else if (event.type === 'plan.updated') {
      if (typeof e.turnId !== 'string' || e.turnId !== this.state.turnId || !Array.isArray(e.plan) || e.plan.length > 100 ||
        !e.plan.every((step: Json) => step && typeof step.step === 'string' && step.step.length <= 2000 && ['pending', 'inProgress', 'completed'].includes(step.status))) return
      const plans = this.state.plans ?? []
      const previous = [...plans].reverse().find(plan => plan.turnId === e.turnId)
      const steps = e.plan.map((step: Json) => ({ step: step.step, status: step.status }))
      if (previous && !previous.stale && JSON.stringify(previous.steps) === JSON.stringify(steps)) return
      this.state.plans = [...plans, { turnId: e.turnId, version: (previous?.version ?? 0) + 1, steps, explanation: '', outcome: 'running' as const }].slice(-100)
    } else if (event.type === 'plan.unavailable') {
      if (typeof e.turnId !== 'string' || e.turnId !== this.state.turnId) return
      const latest = this.state.plans?.at(-1)
      if (latest?.turnId === e.turnId) this.state.plans = this.state.plans!.map(plan => plan === latest ? { ...plan, stale: true } : plan)
      else if (latest) this.state.plans = [...this.state.plans!, { ...latest, turnId: e.turnId, version: 1, stale: true, outcome: 'running' as const }].slice(-100)
    } else if (event.type === 'chunk' && e.chunk?.kind === 'text') {
      if (e.turnId === this.state.turnId && typeof e.chunk.text === 'string') this.outputSpeed.text(e.chunk.text)
      const item = this.item(`text:${e.turnId}:${e.step}:${e.chunk.index ?? 0}`, e.turnId, 'agentMessage')
      const text = item.text + String(e.chunk.text ?? '')
      item.text = text.slice(0, MAX_TEXT); item.truncated = text.length > MAX_TEXT
    } else if (event.type === 'chunk' && e.chunk?.kind === 'tool') {
      if (e.turnId === this.state.turnId) this.outputSpeed.pause()
    } else if (event.type === 'step.complete') {
      const prefix = `text:${e.turnId}:${e.step}:`
      for (const item of this.state.items) if (item.turnId === e.turnId && item.type === 'agentMessage' && item.id.startsWith(prefix) && item.status === 'inProgress') item.status = 'completed'
    } else if (event.type === 'tool.start') {
      if (typeof e.toolUseId !== 'string' || typeof e.turnId !== 'string' || typeof e.tool !== 'string') return
      const field = permissionFields.get(e.tool)
      const target = !this.managed && e.tool.startsWith('mcp__') ? claudeMcpTarget(e.mcpInput) : e.permissionTarget
      delete e.mcpInput
      if (e.turnId === this.state.turnId) this.outputSpeed.pause()
      this.tools.set(e.toolUseId, { turnId: e.turnId, name: e.tool, active: true,
        permissionTarget: field === 'command' ? e.command : field === 'file_path' ? e.path : target })
      if (this.tools.size > 1000) for (const [id, tool] of this.tools) {
        if (!tool.active) this.tools.delete(id)
        if (this.tools.size <= 1000) break
      }
      const item = this.item(`tool:${e.toolUseId}`, e.turnId, ['Write', 'Edit'].includes(e.tool) ? 'fileChange' : 'commandExecution')
      item.activity = String(e.command ? `${e.tool} · ${e.command}` : e.activity ?? e.tool).replace(/\s+/g, ' ').slice(0, 240)
      item.text = String(e.command ?? e.tool).slice(0, MAX_TEXT)
      if (typeof e.path === 'string') item.files = [{ path: e.path, diff: e.old !== undefined ? `- ${e.old}\n+ ${e.text ?? ''}` : String(e.text ?? '') }]
      if (e.turnId === this.state.turnId && (e.tool === 'ExitPlanMode' || e.tool === 'EnterPlanMode')) this.nativeToolRequests.add(e.toolUseId)
    } else if (event.type === 'tool.complete' || event.type === 'tool.error') {
      const tool = this.tools.get(e.toolUseId)
      if (!tool) return
      tool.taskId = e.taskId; tool.active = (Boolean(e.taskId) && !this.finishedTasks.has(e.taskId)) || (event.type === 'tool.error' && tool.name === 'Bash')
      tool.settled = true
      this.nativeToolRequests.delete(e.toolUseId)
      const item = this.state.items.find(value => value.id === `tool:${e.toolUseId}`)
      const finished = this.finishedTasks.get(e.taskId)
      if (item) {
        const text = `${item.text}\n${e.text ?? ''}`
        item.text = text.slice(0, MAX_TEXT); item.truncated ||= text.length > MAX_TEXT || !!e.truncated
        item.status = tool.active ? 'inProgress' : finished === 'killed' || finished === 'missing' ? 'interrupted' : e.denied ? 'denied' : e.failed || finished === 'failed' || event.type === 'tool.error' ? 'failed' : 'completed'
      }
      if (item) this.session.discoverImages(item.id)
      this.expireToolApproval(e.toolUseId)
      this.questionReplies.delete(e.toolUseId)
      const questionId = `question:${e.toolUseId}`
      const question = this.state.questions?.find(row => row.id === questionId)
      // A failed tool does not confirm that Claude consumed a submitted answer.
      if (question && question.status !== 'pending' && (event.type === 'tool.error' || e.failed || e.denied)) {
        this.session.questions.uncertain(questionId, 'Claude did not confirm the answer.')
      } else this.session.questions.resolve(questionId)
    } else if (event.type === 'task.complete') {
      if (typeof e.taskId !== 'string' || !['completed', 'failed', 'killed', 'missing'].includes(e.status)) return
      this.finishedTasks.set(e.taskId, e.status)
      if (this.finishedTasks.size > 1000) this.finishedTasks.delete(this.finishedTasks.keys().next().value!)
      for (const [id, tool] of this.tools) if (tool.taskId === e.taskId || id === e.toolUseId) {
        tool.active = false
        const item = this.state.items.find(value => value.id === `tool:${id}`)
        if (item) item.status = e.status === 'killed' || e.status === 'missing' ? 'interrupted' : e.status
      }
    } else if (event.type === 'turn.complete') {
      for (const request of this.state.questions ?? []) if (request.turnId === e.turnId) this.session.questions.resolve(request.id)
      const outcome = e.reason === 'aborted' ? 'interrupted' : e.reason === 'error' ? 'failed' : 'completed'
      if (outcome !== 'completed') recordUnsuccessfulTurn(this.state, e.turnId)
      this.state.plans = this.state.plans?.map(plan => plan.turnId === e.turnId ? { ...plan, outcome } : plan)
      if (this.state.turnId === e.turnId) {
        this.outputSpeed.finish(outcome === 'completed')
        if (this.state.turnStartedAt !== undefined) {
          const durationMs = Math.max(0, Date.now() - this.state.turnStartedAt)
          for (const item of this.state.items) if (item.turnId === e.turnId && item.type === 'agentMessage') item.durationMs = durationMs
        }
        this.state.turnStartedAt = undefined; this.state.turnId = null
      }
      if (this.nativeRequestTurn === e.turnId) this.nativeRequestTurn = undefined
      for (const item of this.state.items) if (item.turnId === e.turnId && item.type === 'agentMessage' && item.status === 'inProgress') item.status = e.reason === 'aborted' ? 'interrupted' : e.reason === 'error' ? 'failed' : 'completed'
      for (const item of this.state.items) if (item.turnId === e.turnId) this.session.discoverImages(item.id)
      for (const [id, tool] of this.tools) if (tool.turnId === e.turnId) {
        this.nativeToolRequests.delete(id); this.expireToolApproval(id); this.questionReplies.delete(id)
      }
      if (e.reason === 'error') this.state.error = 'Claude turn failed. See the native terminal for details.'
    }
    this.syncTerminalRequest()
    this.managed?.onEvent(event)
    this.state.backgroundTasks = [...this.tools.values()].filter(value => value.active).length
    this.changed(false)
  }
  private questionReplies = new Map<string, { questions: Json[]; answers: Record<string, string> }>()
  private syncTerminalRequest(): void {
    this.state.needsTerminal = (this.foreground && !this.state.threadId) || this.nativeSettingsPending ||
      this.nativeToolRequests.size > 0 || this.nativeRequestTurn !== undefined ||
      !!this.state.questions?.some(request => request.status === 'unknown')
  }
  private async permission(body: Json, response: ServerResponse): Promise<void> {
    let turnId = this.state.turnId
    if (!this.state.threadId || body.session_id !== this.state.threadId) { this.json(response, {}); return }
    if (body.tool_name === 'AskUserQuestion') {
      const matches = [...this.questionReplies].filter(([id, reply]) => turnId && this.tools.get(id)?.turnId === turnId &&
        (!body.tool_use_id || body.tool_use_id === id) && isDeepStrictEqual(body.tool_input?.questions, reply.questions) && isDeepStrictEqual(body.tool_input?.answers, reply.answers))
      if (matches.length === 1) {
        const [id, reply] = matches[0]
        this.questionReplies.delete(id)
        this.json(response, { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput: { ...body.tool_input, answers: reply.answers } } } })
        return
      }
    }
    const { tool_name: name, tool_use_id: nativeId } = body
    if (typeof name !== 'string' || !name) { this.json(response, {}); return }
    const field = permissionFields.get(name)
    const exactId = typeof nativeId === 'string'
    const mcp = !this.managed && /^mcp__.+__.+$/.test(name)
    const target = mcp ? claudeMcpTarget(body.tool_input) : (field && body.tool_input?.[field]) ?? (name === workflowNoteInit ? 'preview' : undefined)
    const epoch = this.state.controlEpoch
    const early = !turnId
    const matchesInput = ([id, tool]: [string, ClaudeTool]) => exactId ? id === nativeId
      : (!field && !mcp) || (typeof target === 'string' && target === tool.permissionTarget)
    // A callback received between turns can precede the new Mods batch. Only a newly
    // observed call can claim it, and a matching call from the last turn makes it ambiguous.
    if (early && [...this.tools].some(entry => entry[1].turnId === this.lastTurn && entry[1].name === name && matchesInput(entry))) {
      this.json(response, {}); return
    }
    let seen: Array<[string, ClaudeTool]> = []
    let matches: Array<[string, ClaudeTool]> = []
    for (let i = 0; i < 5; i++) {
      if (this.disposed || this.broken || this.state.threadId !== body.session_id || (turnId && turnId !== this.state.turnId)) {
        this.json(response, {}); return
      }
      turnId ??= this.state.turnId
      seen = [...this.tools].filter(([, tool]) => tool.turnId === turnId && tool.name === name)
      matches = seen.filter(entry => !entry[1].settled && matchesInput(entry))
      if (matches.length || (exactId && seen.some(([id]) => id === nativeId))) break
      if (i < 4) await pause(100)
    }
    if (response.destroyed) return
    if (!turnId || (early && !matches.length)) { this.json(response, {}); return }
    const waiting = matches.length ? matches : seen.filter(([id, tool]) => !tool.settled && (!exactId || id === nativeId))
    if (!waiting.length && seen.some(([id]) => !exactId || id === nativeId)) { this.json(response, {}); return }
    if ((!field && !mcp) || typeof target !== 'string' || matches.length !== 1 || matches[0][1].permissionTarget !== target || this.state.mode !== 'conversation' ||
      this.state.connection !== 'ready' || this.state.controlEpoch !== epoch) {
      if (waiting.length) for (const [id] of waiting) this.nativeToolRequests.add(id)
      else this.nativeRequestTurn = turnId
      this.syncTerminalRequest()
      if (matches.length > 1) {
        for (const [id, pending] of this.approvals) {
          if (!pending.exactId && matches.some(([toolId]) => pending.toolId === toolId)) this.handOffApproval(id)
        }
      }
      this.changed()
      this.json(response, {}); return
    }
    const [toolId] = matches[0]
    if (this.nativeToolRequests.has(toolId) ||
      [...this.approvals.values()].some(pending => pending.toolId === toolId)) { this.json(response, {}); return }
    const id = randomUUID()
    const timer = setTimeout(() => this.handOffApproval(id), 290000)
    const rule = this.managed ? undefined : claudeRuleChoice(name, body.permission_suggestions)
    this.approvals.set(id, { response, toolId, timer, exactId, rule })
    response.on('close', () => this.handOffApproval(id))
    const noteOperation = name === workflowNoteWrite || name === workflowNoteInit
    const description = mcp ? JSON.stringify(body.tool_input) : noteOperation ? (name + '\n' + JSON.stringify(body.tool_input)).slice(0, 8000) : target
    this.state.approvals.push({ id, itemId: `tool:${toolId}`, kind: name === 'Write' || name === 'Edit' || noteOperation ? 'file' : 'command',
      toolName: name === 'WebSearch' || name === 'WebFetch' || name === 'Read' || noteOperation || mcp ? name : undefined,
      description, ...(rule && { choices: rule.choices }) })
    this.changed()
  }
  private handOffApproval(id: string): void {
    const pending = this.approvals.get(id)
    if (!pending) return
    const tool = this.tools.get(pending.toolId)
    if (tool && !tool.settled && tool.turnId === this.state.turnId) this.nativeToolRequests.add(pending.toolId)
    this.syncTerminalRequest()
    this.finishApproval(id, {})
  }
  private finishApproval(id: string, result: Json): void {
    const pending = this.approvals.get(id)
    if (!pending) return
    this.approvals.delete(id); clearTimeout(pending.timer)
    this.state.approvals = this.state.approvals.filter(value => value.id !== id)
    this.json(pending.response, result); this.changed()
  }
  private expireToolApproval(toolId: string): void {
    for (const [id, pending] of this.approvals) if (pending.toolId === toolId) this.finishApproval(id, {})
  }
  private call(command: Json): Promise<Json> {
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        if (command.type === 'child-state' || command.type === 'child-send') { reject(new Error('Claude subagent timed out')); return }
        this.broken = true
        this.fail('Claude control timed out; completion is unknown. Check the terminal.')
        reject(new Error('Claude control timed out; completion is unknown. Check the terminal.'))
      }, 15000)
      this.pending.set(id, { command: { ...command, id }, resolve, reject, timer })
    })
  }
  async command(command: ConversationCommand): Promise<ConversationSnapshot> {
    if (command.type === 'startup') {
      const startup = this.state.startup
      if (this.disposed || !this.trustWaiter || !startup || startup.id !== command.startupId ||
        this.state.connection !== 'starting' || this.state.mode !== 'conversation' || command.controlEpoch !== this.state.controlEpoch) throw new Error('Startup control changed; action rejected')
      if (startup.status === 'busy') throw new Error('Startup confirmation is busy')
      if (command.action === 'cancel') startup.status = 'cancelled'
      else if (command.action === 'resume' && startup.status === 'cancelled') { startup.status = 'pending'; startup.error = undefined }
      else if (command.action === 'trust' && startup.status === 'pending') {
        startup.status = 'busy'; startup.error = undefined; this.changed()
        try {
          acceptClaudeWorkspaceTrust(startup.directory!, this.env)
          const waiter = this.trustWaiter; this.trustWaiter = undefined
          waiter.resolve()
        } catch (error) { startup.status = 'pending'; startup.error = String(error).slice(0, 500) }
      } else throw new Error('Invalid startup action')
      this.changed(); return this.snapshot()
    }
    if (command.type === 'mode') {
      if (!this.foreground && this.startup && this.state.connection === 'starting' && command.mode !== this.state.mode) throw new Error('Complete startup before switching views')
      this.session.mode(command, this.disposed)
      if (command.mode === 'terminal') for (const id of this.approvals.keys()) this.handOffApproval(id)
      if (this.server && this.state.connection === 'ready' && !this.broken) await this.call({ type: 'display-mode', mode: command.mode })
      return this.snapshot()
    }
    this.session.guard(command, this.disposed || this.broken)
    // A typed reset can arrive before the menu has discovered native commands.
    if (command.type === 'terminal-command' && CLAUDE_CLEAR_COMMANDS.includes(command.name)) {
      if (!this.state.commands || this.state.commandsLoading) {
        await this.catalog.command({ type: 'commands', controlEpoch: command.controlEpoch })
        this.session.guard(command, this.disposed || this.broken)
      }
      command = { ...command, type: 'invoke', entryId: 'command:' + command.name, catalogRevision: this.state.commandsRevision ?? 0 }
    }
    if (command.type === 'terminal-command') { await this.session.terminalCommand(command); return this.snapshot() }
    if (command.type === 'answer') { await this.session.questions.answer(command.requestId, command.version, command.answer); return this.snapshot() }
    if (command.type === 'commands' || command.type === 'invoke') { await this.catalog.command(command); return this.snapshot() }
    if (command.type === 'models') { await this.loadModels() }
    else if (command.type === 'ultracode') {
      if (this.state.settingsUpdating || this.state.submitting || this.state.turnId || this.state.approvals.length || hasBlockingQuestions(this.state) || this.state.needsTerminal) throw new Error('Wait until Claude is idle before changing settings')
      if (typeof command.enabled !== 'boolean') throw new Error('Invalid Ultracode setting')
      const state = this.state.ultracode
      if (!state || command.enabled && (!state.available || this.state.model !== state.model)) throw new Error('Ultracode is unavailable for the native session model')
      this.state.settingsUpdating = true; this.changed()
      try { await this.call({ type: 'ultracode', enabled: command.enabled }) }
      finally { this.state.settingsUpdating = false; this.changed() }
    }
    else if (command.type === 'settings') {
      if (this.state.settingsUpdating || this.state.submitting || this.state.turnId || this.state.approvals.length || hasBlockingQuestions(this.state) || this.state.needsTerminal) throw new Error('Wait until Claude is idle before changing settings')
      const model = this.state.models.find(option => option.model === command.model)
      if (!model || this.state.modelsLoading || this.state.modelsError) throw new Error('Claude model is not available; refresh the catalog')
      if (command.effort !== null && !model.efforts.some(option => option.effort === command.effort)) throw new Error('Unsupported Claude effort for this model')
      this.state.settingsUpdating = true; this.changed()
      try { await this.call({ type: 'settings', model: command.model, effort: command.effort }) }
      finally { this.state.settingsUpdating = false; this.changed() }
    } else if (command.type === 'send') {
      await this.session.submit(command, async () => {
        this.state.error = undefined
        const liveInput = Boolean(this.state.turnId)
        const echo = liveInput ? undefined : { text: command.text, afterSequence: this.sequence, observed: false }
        this.pendingDialogEcho = echo
        try {
          if (this.foreground) {
            await this.call({ type: 'send', text: command.text })
          } else {
            const ack = await this.reply({ op: 'reply', short: this.short, text: command.text, nextTurn: !liveInput })
            if (!ack.ok) throw new Error(String(ack.error ?? 'Claude refused submission'))
          }
          // The native queue accepts live input before the user message is echoed.
          if (!echo) return
          for (let i = 0; i < 100 && !echo.observed && !this.disposed && !this.broken; i++) await pause(100)
          // Unknown delivery leaves this command failed in the ledger. The event bridge
          // independently detects disconnects and can still confirm a late echo.
          if (!echo.observed) throw new Error('Claude delivery unknown; check the terminal before sending again')
        } finally {
          this.pendingDialogEcho = undefined
        }
      })
    } else if (command.type === 'interrupt') {
      if (this.state.submitting || this.state.settingsUpdating) throw new Error('Claude control is busy')
      const turnId = this.state.turnId ?? [...this.tools.values()].reverse().find(tool => tool.active)?.turnId ?? this.lastTurn
      if (!turnId) return this.snapshot()
      const selected = [...this.tools].filter(([, tool]) => tool.turnId === turnId && tool.active)
      this.state.submitting = true; this.changed()
      for (const [id] of selected) this.expireToolApproval(id)
      try {
        const outcome = await this.call({ type: 'stop', turnId, toolIds: selected.map(([id]) => id), taskIds: selected.flatMap(([, tool]) => tool.taskId ? [tool.taskId] : []) })
        for (const task of outcome.settled ?? []) this.receive({ type: 'task.complete', data: task })
        for (const taskId of outcome.stopped ?? []) if (!this.finishedTasks.has(taskId)) this.receive({ type: 'task.complete', data: { taskId, status: 'killed' } })
        for (const [id, tool] of selected) {
          const history = outcome.history?.find((value: Json) => value.tool_use_id === id)
          const taskId = tool.taskId ?? history?.result?.backgroundTaskId
          if (taskId && this.finishedTasks.has(taskId)) {
            tool.taskId = taskId
            this.receive({ type: 'task.complete', data: { taskId, toolUseId: id, status: this.finishedTasks.get(taskId) } })
            continue
          }
          if (taskId && !outcome.stopped?.includes(taskId)) throw new Error('A background task is still running. Use the terminal to stop it.')
          if (!taskId && tool.name === 'Bash' && !history?.result) throw new Error('Bash termination is unknown. Check the terminal.')
          tool.active = false
          const item = this.state.items.find(value => value.id === `tool:${id}`)
          if (item) item.status = 'interrupted'
        }
        this.state.backgroundTasks = [...this.tools.values()].filter(value => value.active).length
      } finally { this.state.submitting = false; this.changed() }
    } else if (command.type === 'approve') {
      const id = String(command.requestId)
      const pending = this.approvals.get(id)
      const rule = pending?.rule && pending.rule.id === command.decision ? pending.rule : undefined
      const tool = pending && this.tools.get(pending.toolId)
      if (!pending || !tool || tool.settled || this.state.turnId !== tool.turnId || pending.response.destroyed) {
        this.handOffApproval(id)
        throw new Error('Approval expired; check current execution state')
      }
      if (!rule && !['accept', 'decline'].includes(command.decision)) throw new Error('Invalid approval decision')
      if (!pending.exactId && [...this.tools.values()].some(other => other !== tool && !other.settled &&
        other.turnId === tool.turnId && other.name === tool.name && other.permissionTarget === tool.permissionTarget)) {
        this.handOffApproval(id)
        throw new Error('Claude has multiple matching requests. Respond in the terminal.')
      }
      const decision = command.decision === 'decline' ? { behavior: 'deny', message: 'User declined in JanusX' }
        : { behavior: 'allow', ...(rule && { updatedPermissions: [rule.update] }) }
      this.finishApproval(id, { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } })
    } else throw new Error('Change Claude model and effort in the native terminal')
    return this.snapshot()
  }
  acceptsTerminalInput(data: string): boolean { return (this.state.mode === 'terminal' && !this.state.settingsUpdating) || /^\x1b\[[?\d;]*[Rcn]$/.test(data) }
  dispose(): Promise<void> {
    if (this.stopping) return this.stopping
    this.outputSpeed.watch()
    this.disposed = true; this.session.stop()
    this.trustWaiter?.reject(new Error('Claude launch cancelled')); this.trustWaiter = undefined
    this.state.startup = undefined
    for (const finish of this.questionWaiters.values()) finish()
    this.questionReplies.clear()
    this.catalogAbort.abort()
    this.stopping = (async () => {
      // Wait for any native dispatch and asset creation before cleaning up.
      // launch checks disposed after every phase that could create a worker.
      await this.startup?.catch(() => {})
      await this.loadingModels
      if (this.heartbeat) clearInterval(this.heartbeat)
      for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('Claude session closed')) }
      this.pending.clear()
      for (const id of this.approvals.keys()) this.finishApproval(id, {})
      // The supervisor can host unrelated terminals. Stop only our recorded job;
      // never daemon stop --any, and never remove native user configuration.
      let stopped = !this.short
      try {
        if (this.managed && this.dispatchUnknown) throw new Error('Claude dispatch ownership is unknown; stop cannot be confirmed')
        if (this.managed && this.short) {
          if (!this.ownedTree) {
            const jobs = JSON.parse((await this.cli(['agents', '--json', '--all'])).stdout) as Json[]
            const job = jobs.find(row => row.id === this.short)
            if (!job?.pid || (this.state.threadId && job.sessionId !== this.state.threadId)) throw new Error('Claude process ownership is unconfirmed')
            if (localPlatform() === 'darwin') {
              try { this.ownedTree = await darwinGroupLeader(job.pid) }
              catch (error) { await this.cli(['stop', this.short], 10000); throw error }
            } else this.ownedTree = await captureWindowsProcessTree(job.pid)
          }
          // Discover descendants before native stop; preserve proof even when stop fails.
          if (localPlatform() === 'win32') await verifyWindowsProcessTree(this.ownedTree).catch(() => {})
          await this.managed.onProcessTree(this.ownedTree)
          await this.cli(['stop', this.short], 10000).catch(() => {})
          if (localPlatform() === 'darwin') await confirmDarwinGroupExit(this.ownedTree[0].pid)
          else await terminateWindowsProcessTree(this.ownedTree)
          await this.managed.onProcessTree(this.ownedTree)
        } else if (this.short) {
          await this.cli(['stop', this.short], 10000)
          if (localPlatform() === 'darwin' && this.ownedTree) await confirmDarwinGroupExit(this.ownedTree[0].pid)
        }
        stopped = true
      }
      catch (error) { this.state.error = `Claude worker ${this.short} could not be stopped. Use the native terminal to stop it. ${String(error).slice(0, 500)}`; throw error }
      finally {
        this.server?.closeAllConnections(); this.server?.close()
        if (stopped && this.directory) await rm(this.directory, { recursive: true, force: true })
        this.state.connection = stopped ? 'closed' : 'disconnected'; this.state.turnId = null; this.state.approvals = []; this.changed()
      }
    })()
    if (this.managed) this.stopping = this.stopping.catch(error => { this.stopping = undefined; throw error })
    return this.stopping
  }
}
