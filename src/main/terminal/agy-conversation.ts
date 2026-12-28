// weave:terminal-cli-antigravity
import { createTwoFilesPatch } from 'diff'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { AGY_OAUTH_METHODS, type AgyAuthCommand, type AgyOAuthMethod, type AgyNativeUsage, type AgyModeCommand, type ConversationCommand, type ConversationSnapshot } from '../../shared/conversation-display'
import { questionAnswerValues, type ConversationQuestion } from '../../shared/conversation-questions'
import type { RuntimeTelemetrySnapshot } from '../../shared/ipc/system'
import { agyTranscript, isAgyId, agyIdleStatus } from '../sessions/agy-sessions'
import { resolveProviderPaths, providerPathContext } from '../external-cli/provider-paths'
import { environmentWithPath } from '../platform/environment'
import { localPlatform } from '../platform/local-platform'
import { selectNativeConversationImages } from '../lib/conversation-attachment'
import { NativeConversation, type NativeLaunch, type NativeCommand } from './native-conversation'
import type { NativeCatalogEntry } from './conversation-catalog'
import { AgyAcp, AgyAcpError, object, objects, type AgyObject } from './agy-acp'
import { AgyTerminalBridge } from './agy-terminal-bridge'
import { agyOffice } from './agy-office'
import { readAgyHistory } from './agy-history'
import { AgySubagents } from './agy-subagents'
import type { ConversationHistoryRequest } from '../../shared/conversation-history'

const owners = new Map<string, AgyConversation>()
type Activity = 'idle' | 'running' | 'approval' | 'input' | 'failed'
const str = (value: unknown): string => typeof value === 'string' ? value : ''
const number = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

export class AgyConversation extends NativeConversation {
  readonly subagents: AgySubagents
  onEvent?: (event: string, sessionId?: string, message?: string, prompt?: string) => void
  onTelemetry?: (value: RuntimeTelemetrySnapshot) => void
  private office?: Awaited<ReturnType<typeof agyOffice>>
  private options?: NativeLaunch
  private root = ''
  private owned?: string
  private acp?: AgyAcp
  private switching = false
  private activation = 0
  private nativeIdle = false
  private nativeActive = false
  private activity: Activity = 'idle'
  private nativeQuestion = false
  private lastQuestion = 0
  private lastNativeStart = 0
  private lastStatus = 0
  private lastSelection = 0
  private pendingQuestion?: { id: string; turnId: string; questions: ConversationQuestion[] }
  private stoppingTurn = false
  private lastStop = 0
  private backgroundCheck?: NodeJS.Timeout
  private disposal?: Promise<void>
  private nativeOutcome: 'completed' | 'interrupted' | 'failed' = 'completed'
  private intended?: string
  private replay?: { id: string; turn: string; sequence: number; role?: string }
  private sequence = 0
  private agentItem?: string
  private catalogEntries: NativeCatalogEntry[] = []
  private bridge = new AgyTerminalBridge(() => {
    const generation = ++this.activation
    void this.activate().catch(error => { if (generation === this.activation) this.connectionError(String(error)) })
  }, frame => this.nativeFrame(frame), error => { if (!this.disposed) this.connectionError(error) })

  constructor(id: string, publish: (snapshot: ConversationSnapshot) => void, bind?: (id: string, path?: string) => void) {
    super(id, 'agy', publish, bind)
    const key = (id: string) => this.root + '\0' + id
    this.subagents = new AgySubagents(this.state, () => this.changed(false), () => {
      if (!this.acp || !this.options || this.disposed || this.switching) return
      return { root: this.root, acp: this.acp, launch: { cwd: this.options.cwd, mcpServers: this.office ? [this.office.server] : [] },
        available: id => !owners.has(key(id)) || owners.get(key(id)) === this,
        claim: id => owners.set(key(id), this),
        release: id => { if (owners.get(key(id)) === this && this.owned !== key(id)) owners.delete(key(id)) } }
    })
    Object.assign(this.state.capabilities, { approvals: true, commands: true })
  }
  async start(options: NativeLaunch) {
    this.options = { ...options, env: options.pathDir ? environmentWithPath(options.env, localPlatform(), [options.pathDir]) : options.env }
    this.root = resolveProviderPaths('agy', providerPathContext({ ...(options.env.HOME || options.env.USERPROFILE ? { home: options.env.HOME || options.env.USERPROFILE } : {}), cwd: options.cwd })).store!
    this.session.configureImages(join(options.assetsDir, 'images'), options.cwd)
    const flag = options.args.findIndex(value => ['--conversation', '--resume', '-r'].includes(value))
    if (flag >= 0) {
      const id = options.args[flag + 1]
      if (!isAgyId(id)) throw new Error('Invalid Antigravity conversation identity')
      this.claim(id)
      this.intended = id
    }
    this.office = await agyOffice(this.options)
    return this.bridge.prepare(this.options, this.office?.directory)
  }
  private claim(id: string): void {
    const key = this.root + '\0' + id
    if (owners.has(key) && owners.get(key) !== this) throw new Error('This Antigravity conversation is already open in another JanusX terminal')
    if (this.owned && this.owned !== key) owners.delete(this.owned)
    this.owned = key; owners.set(key, this)
  }
  private bindId(id: string): void {
    if (!isAgyId(id)) throw new Error('Invalid Antigravity conversation identity')
    this.claim(id)
    if (this.state.threadId !== id) this.state.agyUsage = undefined
    this.receive({ type: 'session', sessionId: id, path: agyTranscript(this.root, id) })
    this.intended = id
  }
  private connectionError(message: string): void {
    if (this.disposed) return
    this.subagents.reset()
    this.state.connection = 'disconnected'; this.state.error = message
    this.state.agyAuth = undefined
    const login = /authenticat|sign in|log in/i.test(message)
    this.state.needsTerminal = login
    if (login) this.event('input', message)
    else if (this.state.turnId || this.activity !== 'failed') this.event('failed', message)
    this.state.approvals = []; this.session.questions.disconnected(message)
    this.changed(true)
  }
  private event(next: Activity, message?: string, prompt?: string): void {
    if (next === this.activity) return
    const previous = this.activity; this.activity = next
    const name = next === 'running' ? previous === 'approval' || previous === 'input' ? 'permission.replied' : 'UserPromptSubmit'
      : next === 'approval' ? 'PermissionRequest' : next === 'input' ? 'Notification' : next === 'failed' ? 'StopFailure' : 'Stop'
    this.onEvent?.(name, this.state.threadId ?? undefined, message, prompt)
  }
  private end(outcome: 'completed' | 'interrupted' | 'failed', detail?: string): void {
    if (!this.state.turnId) return
    if (outcome === 'interrupted') {
      this.onEvent?.('Interrupt', this.state.threadId ?? undefined)
      this.activity = 'idle'
    } else this.event(outcome === 'completed' ? 'idle' : 'failed', detail)
    this.state.approvals = this.state.approvals.filter(row => this.subagents.pending(row.id))
    this.pendingQuestion = undefined; this.session.questions.clear()
    this.stoppingTurn = false; this.state.agyStopping = false; this.agentItem = undefined
    this.receive({ type: 'end', outcome, error: detail })
  }
  private async activate(signIn?: AgyOAuthMethod): Promise<void> {
    if (this.disposed || !this.options) return
    this.subagents.reset()
    const generation = this.activation
    const previousAuth = this.state.agyAuth
    this.state.agyAuth = signIn && previousAuth ? { status: 'signing-in', methods: previousAuth.methods } : undefined
    this.state.error = undefined
    this.state.needsTerminal = Boolean(signIn)
    this.state.connection = signIn ? 'disconnected' : 'starting'
    this.changed(true)
    const previous = this.acp
    this.acp = undefined
    if (previous) await previous.close()
    if (this.disposed || generation !== this.activation) return
    if (this.state.mode === 'terminal') {
      this.nativeIdle = false; this.nativeActive = true; this.nativeQuestion = false; this.lastQuestion = 0; this.lastNativeStart = 0; this.lastStatus = 0; this.lastStop = 0
      await this.bridge.start(this.intended)
      return
    }
    const initialUpdates = new Map<string, AgyObject>()
    let connected = false
    const acp: AgyAcp = new AgyAcp(this.options, (method, params, id) => {
      if (this.acp !== acp || this.disposed) return
      const kind = str(object(params.update).sessionUpdate)
      if (!this.state.threadId && method === 'session/update' && ['config_option_update', 'available_commands_update', 'usage_update'].includes(kind)) {
        initialUpdates.set(kind, params)
      } else this.acpFrame(acp, method, params, id)
    }, message => {
      if (connected && this.acp === acp && !this.disposed) { this.end('failed', message); this.connectionError(message) }
    })
    this.acp = acp
    const valid = () => { if (this.disposed || this.acp !== acp) throw new Error('Antigravity session closed') }
    let methods = previousAuth?.methods ?? []
    let authenticating = Boolean(signIn)
    try {
      const init = await acp.request('initialize', { protocolVersion: 1, clientInfo: { name: 'JanusX', version: '1' }, clientCapabilities: {} })
      valid()
      if (init.protocolVersion !== 1) throw new Error('Unsupported Antigravity ACP version')
      const advertised = objects(init.authMethods)
      methods = AGY_OAUTH_METHODS.filter(method => advertised.some(option => option.id === method))
      if (signIn) {
        if (!methods.includes(signIn)) throw new Error('This version of Antigravity does not offer this sign-in method')
        await acp.request('authenticate', { methodId: signIn })
        valid()
        authenticating = false
      }
      const resume = this.intended
      if (resume) { this.state.items = []; this.replay = { id: resume, turn: 'history:0', sequence: 0 } }
      const response = await acp.request(resume ? 'session/load' : 'session/new', {
        cwd: this.options.cwd, mcpServers: this.office ? [this.office.server] : [], ...(resume ? { sessionId: resume } : {}),
      })
      valid()
      if (resume && response.sessionId && response.sessionId !== resume) throw new Error('Antigravity did not load the selected conversation')
      this.bindId(str(response.sessionId) || resume || '')
      this.settings(response.configOptions)
      for (const params of initialUpdates.values()) this.acpFrame(acp, 'session/update', params)
      initialUpdates.clear()
      connected = true
      this.state.agyAuth = undefined
      this.state.needsTerminal = false
      this.state.connection = 'ready'
      if (this.activity === 'input') this.event('idle')
      if (this.activity === 'failed') this.activity = 'idle'
      this.changed(true)
    } catch (error) {
      if (this.acp === acp) this.acp = undefined
      await acp.close()
      if (this.disposed || generation !== this.activation) return
      if (authenticating || error instanceof AgyAcpError && error.code === -32000) {
        this.state.agyAuth = { status: 'required', methods, failed: Boolean(signIn) }
        this.state.connection = 'disconnected'
        this.state.needsTerminal = true
        this.event('input', 'Antigravity sign-in required')
        this.changed(true)
        return
      }
      throw error
    } finally { if (generation === this.activation) this.replay = undefined }
  }

  manageAuth(command: AgyAuthCommand): ConversationSnapshot {
    const auth = this.state.agyAuth
    if (!auth || this.disposed || this.switching || this.state.mode !== 'conversation' || command.controlEpoch !== this.state.controlEpoch)
      throw new Error('Antigravity sign-in is unavailable for this session')
    const signingIn = auth.status === 'signing-in'
    if (command.action === 'signIn' ? signingIn || !auth.methods.includes(command.method)
      : command.action === 'cancel' ? !signingIn : command.action !== 'retry' || signingIn)
      throw new Error('Antigravity sign-in action is unavailable')
    const generation = ++this.activation
    void this.activate(command.action === 'signIn' ? command.method : undefined).catch(error => {
      if (generation === this.activation) this.connectionError(String(error))
    })
    return this.snapshot()
  }
  private finishBackground(): void {
    clearInterval(this.backgroundCheck); this.backgroundCheck = undefined
    this.nativeIdle = true; this.state.backgroundTasks = 0
    if (this.state.turnId) this.end(this.nativeOutcome)
    else if (this.nativeOutcome === 'interrupted') { this.onEvent?.('Interrupt', this.state.threadId ?? undefined); this.activity = 'idle' }
    else this.event(this.nativeOutcome === 'failed' ? 'failed' : 'idle')
    this.changed()
  }
  private nativeFrame(frame: AgyObject): void {
    if (!this.nativeActive || this.disposed) return
    if (frame.type === 'nativeExit') {
      this.nativeActive = false
      if (frame.code !== 0) this.connectionError('Antigravity exited (' + frame.code + ')')
      return
    }
    const data = object(frame.value), hook = frame.type === 'hook'
    const id = str(hook ? data.conversationId : data.conversation_id)
    if (id && !isAgyId(id)) return
    if (!hook && Number(frame.at) < Math.max(this.lastStatus, this.lastStop)) return
    if (!hook) this.lastStatus = Number(frame.at)
    if (id && this.state.threadId !== id) {
      if (this.state.turnId || Number(frame.at) < this.lastSelection || hook && frame.name !== 'SessionStart' && this.state.threadId) return
      this.lastSelection = Number(frame.at)
      try { this.bindId(id) } catch (error) {
        this.nativeActive = false
        void this.bridge.stop().catch(() => {}); this.connectionError(String(error)); return
      }
    }
    if (hook) {
      if (frame.name === 'SessionStart') { this.nativeIdle = !this.state.turnId && !this.state.backgroundTasks; return }
      if (frame.name === 'PreToolUse' || frame.name === 'PostToolUse') {
        if (!id || Number(frame.at) < Math.max(this.lastQuestion, this.lastStop)) return
        this.lastQuestion = Number(frame.at)
        this.nativeQuestion = frame.name === 'PreToolUse'
        this.nativeIdle = false; this.state.needsTerminal = this.nativeQuestion
        this.receive({ type: 'start' }); this.event(this.nativeQuestion ? 'input' : 'running')
        return
      }
      if (frame.name === 'PreInvocation') {
        if (Number(frame.at) < Math.max(this.lastStop, this.lastNativeStart)) return
        this.lastNativeStart = Number(frame.at)
        this.nativeIdle = false
        this.receive({ type: 'start' }); this.event('running', undefined, str(data.lastUserInput))
      } else if (frame.name === 'Stop') {
        if (!id || typeof data.fullyIdle !== 'boolean' || Number(frame.at) < Math.max(this.lastStop, this.lastNativeStart)) return
        this.lastStop = Number(frame.at); this.nativeQuestion = false
        const error = str(data.error), reason = str(data.terminationReason)
        this.nativeOutcome = error || /error|max_steps|fail/i.test(reason) ? 'failed' : /cancel|interrupt|user_stop/i.test(reason) ? 'interrupted' : 'completed'
        if (!data.fullyIdle) {
          this.nativeIdle = false; this.state.backgroundTasks = 1
          if (this.state.turnId) this.receive({ type: 'end', outcome: this.nativeOutcome, error: error || undefined })
          if (!this.backgroundCheck) this.backgroundCheck = setInterval(() => {
            if (this.state.threadId !== id || this.state.turnId) return
            try {
              const status = agyIdleStatus(this.root, id)
              if (status?.idle) { if (status.killed) this.nativeOutcome = 'interrupted'; this.finishBackground() }
            } catch { /* Retry after the native database releases its transaction. */ }
          }, 2000)
          this.changed(); return
        }
        if (this.backgroundCheck) this.finishBackground()
        else { this.nativeIdle = true; this.state.backgroundTasks = 0; this.end(this.nativeOutcome, error || undefined) }
      }
      return
    }
    const state = data.agent_state
    if (state === 'idle' && !this.state.turnId && !this.state.backgroundTasks) this.nativeIdle = true
    if (state === 'working' || state === 'tool_use' || data.tool_confirmation_pending === true) {
      this.nativeIdle = false; this.receive({ type: 'start' })
      this.event(this.nativeQuestion ? 'input' : data.tool_confirmation_pending === true ? 'approval' : 'running')
    } else if (state === 'error') { this.nativeIdle = false; this.event('failed', 'Antigravity reported an error') }
    else if (state === 'initializing' || state === 'authenticating' || state === 'reviewing') this.nativeIdle = false
    this.state.needsTerminal = this.nativeQuestion || data.tool_confirmation_pending === true || state === 'authenticating'
    const model = object(data.model)
    this.state.model = str(model.display_name) || str(model.id) || this.state.model
    const ctx = object(data.context_window)
    if (id) {
      const size = number(ctx.context_window_size), percent = number(ctx.used_percentage)
      this.onTelemetry?.({ sessionId: id, detectedModel: this.state.model ?? undefined, observedAt: Date.now(), source: 'provider-event', confidence: 'derived',
        contextTokens: ctx.current_usage && size && percent !== undefined ? Math.round(size * percent / 100) : undefined, contextWindowTokens: size || undefined })
      const buckets = objectsFromQuota(data.quota), cost = object(data.cost)
      const totalUsd = number(cost.total_usd), plan = str(data.plan_tier) || undefined
      this.state.agyUsage = buckets.length || totalUsd !== undefined || plan ? {
        observedAt: Number(frame.at), plan, buckets,
        cost: totalUsd === undefined ? undefined : { totalUsd, subagentUsd: number(cost.subagent_usd), estimated: cost.estimated !== false },
      } : undefined
    }
    this.changed()
  }
  private settings(options: unknown): void {
    const rows = objects(options), model = rows.find(row => row.category === 'model'), effort = rows.find(row => row.category === 'thought_level')
    const mode = rows.find(row => row.category === 'mode')
    if (mode) this.state.agyMode = { value: str(mode.currentValue), options: objects(mode.options).map(row => ({ id: str(row.value), name: str(row.name) })) }
    if (!model) return
    this.state.model = str(model.currentValue) || null; this.state.effort = str(effort?.currentValue) || null
    this.state.models = objects(model.options).filter(row => typeof row.value === 'string').map(row => ({
      model: String(row.value), displayName: str(row.name) || String(row.value), description: '', defaultEffort: null,
      efforts: row.value === this.state.model ? objects(effort?.options).map(e => ({ effort: str(e.value), description: str(e.name) })) : [],
    }))
    this.state.capabilities.settings = this.state.models.length > 0
  }
  private acpFrame(acp: AgyAcp, method: string, params: AgyObject, id?: string | number): void {
    const sessionId = str(params.sessionId)
    if (id !== undefined) {
      if (method !== 'session/request_permission') { acp.unsupported(id); return }
      const choices = objects(params.options).filter(choice => typeof choice.optionId === 'string').map(choice => ({ id: str(choice.optionId), label: str(choice.name) || str(choice.optionId) }))
      const child = sessionId !== this.state.threadId && choices.length ? this.subagents.permission(id, sessionId) : undefined
      if (!child && (!this.state.turnId || sessionId !== this.state.threadId || !choices.length || this.stoppingTurn)) {
        acp.reply(id, { outcome: { outcome: 'cancelled' } }); return
      }
      const tool = object(params.toolCall)
      this.state.approvals.push({ id, itemId: child ? 'child:' + sessionId + ':' + id : str(tool.toolCallId), kind: tool.kind === 'edit' ? 'file' : 'command',
        description: child ? child + ' · ' + str(tool.title) : str(tool.title), choices })
      if (!child) this.event('approval', str(tool.title))
      this.changed(true); return
    }
    if (method !== 'session/update' || sessionId !== (this.replay?.id ?? this.state.threadId)) return
    const update = object(params.update), kind = update.sessionUpdate
    if (kind === 'config_option_update') { this.settings(update.configOptions); this.changed(); return }
    if (kind === 'available_commands_update') {
      this.catalogEntries = objects(update.availableCommands).filter(row => /^[\w-]+$/.test(str(row.name))).map(row => ({
        id: 'agy:' + row.name, name: str(row.name), label: '/' + row.name, description: str(row.description),
        kind: 'command', source: 'Antigravity', execution: 'native',
        invoke: async args => this.prompt('/' + row.name + (args ? ' ' + args : ''), []),
      }))
      return
    }
    if (kind === 'usage_update') {
      if (this.replay) return
      this.onTelemetry?.({ sessionId, detectedModel: this.state.model ?? undefined, observedAt: Date.now(), source: 'provider-event', confidence: 'authoritative',
        contextTokens: number(update.used), contextWindowTokens: number(update.size) || undefined }); return
    }
    const replay = this.replay
    if (!replay && !this.state.turnId) return
    if (kind === 'user_message_chunk' && replay && replay.role !== 'user_message_chunk') replay.turn = 'history:' + ++replay.sequence
    const turnId = this.state.turnId ?? replay!.turn
    if (kind === 'user_message_chunk' || kind === 'agent_message_chunk' || kind === 'agent_thought_chunk') {
      if (kind === 'user_message_chunk' && !replay) return
      const content = object(update.content)
      if (content.type !== 'text' || typeof content.text !== 'string') return
      const type = kind === 'user_message_chunk' ? 'userMessage' : kind === 'agent_thought_chunk' ? 'reasoning' : 'agentMessage'
      if (replay && replay.role !== kind || !this.agentItem || !this.agentItem.startsWith(type + ':')) this.agentItem = type + ':' + ++this.sequence
      if (replay) replay.role = kind
      const prior = this.state.items.find(item => item.id === this.agentItem)
      this.receive({ type: 'item', item: { id: this.agentItem, type, turnId, text: (prior?.text ?? '') + content.text, status: replay ? 'completed' : 'inProgress' } })
    } else if (kind === 'tool_call' || kind === 'tool_call_update') {
      this.subagents.observe(turnId, update)
      this.agentItem = undefined
      if (replay) replay.role = 'tool'
      const id = str(update.toolCallId)
      if (!id) return
      if (update.name === 'ask_question' && !replay) {
        if (update.status === 'pending') {
          const questions = objects(object(update.rawInput ?? update.args).questions).flatMap((row, i) => {
            const text = str(row.question)
            if (!text || !Array.isArray(row.options)) return []
            return [{ id: String(i), text, options: row.options.filter((label): label is string => typeof label === 'string')
              .map((label, j) => ({ id: String(j), label })), multiple: row.is_multi_select === true, allowText: true }]
          })
          if (questions.length) this.pendingQuestion = { id, turnId, questions }
        } else if (update.status === 'completed' || update.status === 'failed') {
          if (this.pendingQuestion?.id === id) this.pendingQuestion = undefined
          this.session.questions.resolve(id)
        }
      }
      const existing = this.state.items.find(item => item.id === id)
      const content = objects(update.content)
      const files = content.filter(c => c.type === 'diff' && typeof c.path === 'string').map(c => ({ path: str(c.path), diff: createTwoFilesPatch(str(c.path), str(c.path), str(c.oldText), str(c.newText), '', '', { context: 3, timeout: 100 }) ?? '' }))
      const parts = content.map(c => str(object(c.content).text)).filter(Boolean)
      const status = update.status === 'failed' ? 'failed' : update.status === 'completed' || replay ? 'completed' : 'inProgress'
      this.receive({ type: 'item', item: { id, turnId, type: files.length ? 'fileChange' : existing?.type ?? 'commandExecution',
        activity: str(update.title) || existing?.activity, text: parts.join('\n') || existing?.text || str(update.title), status, files: files.length ? files : existing?.files } })
    } else if (kind === 'plan') {
      this.state.plans = [{ turnId, version: (this.state.plans?.at(-1)?.version ?? 0) + 1, explanation: '',
        steps: objects(update.entries).map(row => ({ step: str(row.content), status: row.status === 'completed' ? 'completed' : row.status === 'in_progress' ? 'inProgress' : 'pending' })), outcome: replay ? 'completed' : 'running' }]
      this.changed()
    }
  }
  private waitForAnswer(): void {
    const request = this.pendingQuestion!
    this.receive({ type: 'end', outcome: 'completed' })
    this.event('input', request.questions.map(q => q.text).join('\n'))
    if (request.questions.length === 1) {
      this.session.questions.ask({ ...request, itemId: request.id, blocking: true, cancelable: false }, async answer => {
        if (this.pendingQuestion !== request || this.state.turnId) throw new Error('Antigravity question expired')
        const text = questionAnswerValues(request.questions[0], answer.answers[0]).join(', ')
        await this.prompt(text, [])
      }, 'event')
    } else {
      // ACP 1.5.18 copies a single text response to every question in the tool.
      // Native interaction preserves independent answers to a multi-question form.
      this.state.needsTerminal = true
    }
    this.changed(true)
  }
  protected loadCommands(): Promise<NativeCatalogEntry[]> { return Promise.resolve(this.catalogEntries) }
  private async prompt(text: string, imagePaths: string[]): Promise<void> {
    const acp = this.acp, id = this.state.threadId
    if (!acp || !id || this.state.turnId || this.switching) throw new Error('Antigravity is busy')
    const prompt: AgyObject[] = [{ type: 'text', text }]
    for (const path of await selectNativeConversationImages(imagePaths)) {
      const extension = extname(path).slice(1).toLowerCase()
      prompt.push({ type: 'image', mimeType: 'image/' + (extension === 'jpg' ? 'jpeg' : extension), data: (await readFile(path)).toString('base64') })
    }
    if (this.acp !== acp || this.disposed || this.switching || this.state.turnId) throw new Error('Antigravity conversation changed')
    const turnId = randomUUID()
    this.receive({ type: 'start', turnId }); this.event('running', undefined, text)
    this.agentItem = undefined
    this.receive({ type: 'item', item: { id: 'user:' + turnId, turnId, type: 'userMessage', text, status: 'completed' } })
    void acp.request('session/prompt', { sessionId: id, prompt }).then(result => {
      if (this.acp !== acp || this.state.turnId !== turnId) return
      const reason = str(result.stopReason)
      if (reason === 'end_turn' && this.pendingQuestion?.turnId === turnId && !this.stoppingTurn) { this.waitForAnswer(); return }
      this.end(reason === 'cancelled' ? 'interrupted' : reason === 'end_turn' ? 'completed' : 'failed',
        ['end_turn', 'cancelled'].includes(reason) ? undefined : 'Antigravity stopped: ' + reason)
    }).catch(error => { if (this.acp === acp && this.state.turnId === turnId) this.end('failed', String(error)) })
  }
  protected async deliver(command: NativeCommand): Promise<void> {
    if (command.type === 'send') return this.prompt(command.text!, [])
    if (command.type === 'interrupt' && this.acp && this.state.turnId && !this.stoppingTurn) {
      this.stoppingTurn = true; this.state.agyStopping = true
      this.acp.notify('session/cancel', { sessionId: this.state.threadId })
      for (const approval of this.state.approvals) if (!this.subagents.pending(approval.id)) this.acp.reply(approval.id, { outcome: { outcome: 'cancelled' } })
      this.state.approvals = this.state.approvals.filter(row => this.subagents.pending(row.id)); this.changed(true)
    }
  }
  async setModeOption(command: AgyModeCommand): Promise<ConversationSnapshot> {
    this.session.guard({ type: 'models', controlEpoch: command.controlEpoch }, this.disposed)
    if (!this.acp || this.switching || this.state.turnId || this.state.submitting || this.state.settingsUpdating
      || !this.state.agyMode?.options.some(option => option.id === command.value)) throw new Error('Antigravity mode unavailable')
    this.state.settingsUpdating = true; this.changed()
    try {
      const reply = await this.acp.request('session/set_config_option', { sessionId: this.state.threadId, configId: 'mode', value: command.value })
      this.settings(reply.configOptions)
    } finally { this.state.settingsUpdating = false; this.changed(true) }
    return this.snapshot()
  }
  override async command(command: ConversationCommand): Promise<ConversationSnapshot> {
    if (this.switching || this.disposed) throw new Error('Antigravity control is changing')
    if (command.type === 'mode') {
      if (!this.options || command.mode === this.state.mode) return super.command(command)
      if (this.state.turnId || this.subagents.busy || this.state.submitting || this.state.settingsUpdating || this.state.approvals.length || this.state.backgroundTasks || this.nativeActive && !this.nativeIdle)
        throw new Error('Wait for Antigravity to become idle before switching views')
      this.switching = true; this.activation++
      try {
        if (this.nativeActive) { await this.bridge.stop(); this.nativeActive = false }
        if (this.acp) { const old = this.acp; this.acp = undefined; await old.close() }
        this.session.questions.clear(); this.pendingQuestion = undefined
        await super.command(command)
        await this.activate()
      } catch (error) { this.connectionError(String(error)); throw error }
      finally { this.switching = false }
      return this.snapshot()
    }
    this.session.guard(command, this.disposed)
    if (command.type === 'approve' && this.acp) {
      const index = this.state.approvals.findIndex(row => row.id === command.requestId)
      const approval = this.state.approvals[index]
      if (!approval?.choices?.some(choice => choice.id === command.decision)) throw new Error('Antigravity permission request expired')
      this.acp.reply(approval.id, { outcome: { outcome: 'selected', optionId: command.decision } })
      this.state.approvals.splice(index, 1)
      if (!this.subagents.answered(approval.id) && !this.state.approvals.some(row => !this.subagents.pending(row.id))) this.event('running')
      this.changed(true); return this.snapshot()
    }
    if (command.type === 'models') return this.snapshot()
    if (command.type === 'settings' && this.acp) {
      if (this.state.turnId || this.state.submitting || this.state.settingsUpdating || !this.state.models.some(row => row.model === command.model)) throw new Error('Antigravity model unavailable')
      this.state.settingsUpdating = true; this.changed()
      try {
        for (const [configId, value, current] of [['model', command.model, this.state.model], ['thought_level', command.effort, this.state.effort]]) {
          if (!value || value === current) continue
          const reply = await this.acp.request('session/set_config_option', { sessionId: this.state.threadId, configId, value })
          this.settings(reply.configOptions)
        }
      } finally { this.state.settingsUpdating = false; this.changed(true) }
      return this.snapshot()
    }
    if (command.type === 'send') {
      await this.session.submit(command, () => this.prompt(command.text, command.imagePaths ?? []))
      return this.snapshot()
    }
    return super.command(command)
  }
  transcriptPath(id: string): string { return agyTranscript(this.root, id) }
  readHistory(request: ConversationHistoryRequest) {
    if (!this.state.threadId || this.state.threadId !== request.threadId) throw new Error('Antigravity history identity changed')
    return readAgyHistory(agyTranscript(this.root, request.threadId), request, this.state.items)
  }
  override acceptsTerminalInput(data: string): boolean {
    const accepted = !this.switching && this.nativeActive && super.acceptsTerminalInput(data)
    // An Enter may reach the PTY before its next structured activity event.
    if (accepted && /[\r\n]/.test(data)) this.nativeIdle = false
    return accepted
  }
  dispose(): Promise<void> {
    if (!this.disposal) {
      this.subagents.reset()
      this.activation++; this.close(); clearInterval(this.backgroundCheck)
      const acp = this.acp; this.acp = undefined
      this.disposal = Promise.all([this.bridge.dispose(), acp?.close()]).then(() => {
        if (this.owned && owners.get(this.owned) === this) owners.delete(this.owned)
      })
    }
    return this.disposal
  }
}

function objectsFromQuota(value: unknown): AgyNativeUsage['buckets'] {
  return Object.entries(object(value)).flatMap(([id, raw]) => {
    const q = object(raw)
    const remaining = number(q.remaining_fraction), amount = number(q.remaining_amount)
    if (remaining === undefined && amount === undefined) return []
    return [{ id, fraction: remaining, amount, reset: Number.isFinite(Date.parse(str(q.reset_time))) ? str(q.reset_time) : undefined }]
  })
}
