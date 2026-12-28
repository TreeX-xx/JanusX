// Engine-owned implementation. See weave:agent-superagent-recovery
import { CodexFigmaConnection } from './codex-figma'
import { CodexSubagents } from './codex-subagents'
import { OutputSpeed } from './output-speed'
import { CodexPredictions } from './codex-prediction'
import { codexLive } from '../computer/codex-preview'
import { randomUUID } from 'node:crypto'
import { CodexConversation as NativeCodexConversation } from '@janus-agent/janus-agent/superagent/native/codex-conversation'
import { recordUnsuccessfulTurn, type CodexUpdatePrompt, type CodexUpdateCommand, type ConversationCommand, type ConversationPlan, type ConversationSnapshot } from '../../shared/conversation-display'
import type { ConversationHistoryRequest, ConversationHistoryResult } from '../../shared/conversation-history'
import { readCodexTurnPlans } from './codex-turn-plans'
import { codexAsyncReplies } from './codex-questions'
import { codexCommandChoices, codexToolApproval } from './codex-approvals'
import { compactCodexWindow, prependCodexHistory } from './conversation-display-window'
import { CodexQuotaSession, quotaLaunchRoute } from './codex-quota'
import { readReportedQuota } from './codex-reported-quota'
import type { CodexRpc } from './codex-managed-transport'
import type { CodexQuotaEvent, QuotaReadReason } from '../../shared/codex-quota'

export * from '@janus-agent/janus-agent/superagent/native/codex-conversation'

// Consume steers between model requests so an interrupted stream cannot discard
// the call whose result Codex submits next. See weave:workbench-conversation-native-chat.
export const CODEX_INPUT_CONFIG = 'features.instant_interrupt=false'

const RESUME_INPUTS = 32
const RESUME_PAGES = 16

/** Give the native adapter's live projection and its paged history the same final plans. */
export class DesktopCodexConversation extends NativeCodexConversation {
  readonly subagents = new CodexSubagents(this.state, (method, params) => this.call(method, params), () => {
    this.state.revision++
    this.publishSnapshot(this.snapshot())
  })

  // Observe native history before the generic reader flattens collaboration items.
  protected override async call(method: string, params: CodexRpc): Promise<CodexRpc> {
    const epoch = this.state.controlEpoch
    const result = await super.call(method, params)
    if (method === 'thread/items/list' && params.threadId === this.state.threadId &&
        epoch === this.state.controlEpoch && Array.isArray(result.data)) {
      for (const row of result.data) this.subagents.record(row.turnId, row.item, true)
    }
    return result
  }
  protected override readonly desktopToolApproval = codexToolApproval
  protected override readonly desktopCommandChoices = codexCommandChoices
  readonly outputSpeed = new OutputSpeed()
  readonly predictions = new CodexPredictions(this.state, (method, params) => this.call(method, params))
  readonly figma = new CodexFigmaConnection((method, params) => this.call(method, params), async url => {
    const { shell } = await import('electron')
    await shell.openExternal(url)
  })
  onQuota?: (event: CodexQuotaEvent) => void
  private quotaCwd?: string
  private quotaThread?: string
  private quotaProvider?: string
  private quotaLaunch: ReturnType<typeof quotaLaunchRoute> = 'official'
  private transcriptPath?: string
  private reportSince = 0
  private reportTimer?: ReturnType<typeof setTimeout>
  private settingsProvider?: string
  private resumeSessionId?: string
  private readonly allowance = new CodexQuotaSession(this.id, (method, params) => this.call(method, params),
    (quota, recheck) => this.onQuota?.({ id: this.id, quota, recheck }))

  override async start(options: Parameters<NativeCodexConversation['start']>[0] & { resumeSessionId?: string }) {
    this.quotaLaunch = quotaLaunchRoute(options.env)
    this.quotaCwd = this.quotaLaunch === 'unsupported' ? undefined : options.cwd
    this.resumeSessionId = options.resumeSessionId
    const client = await super.start({ ...options, args: [...options.args, '-c', CODEX_INPUT_CONFIG] })
    if (options.resumeSessionId) client.args.push('resume', options.resumeSessionId)
    return client
  }

  /** The TUI can exclude turns on resume. Show the first page promptly, then
   * backfill a bounded set of prompts even when a single turn spans many pages. */
  private async loadResumedHistory(threadId: string): Promise<void> {
    const state = this.state
    if (state.threadId !== threadId || state.connection !== 'ready' || (state.items.length && !state.truncated)) return
    const enoughInputs = () => state.items.filter(item => item.type === 'userMessage').length >= RESUME_INPUTS
    if (enoughInputs()) return
    const epoch = state.controlEpoch
    const current = () => state.threadId === threadId && state.connection === 'ready' && state.controlEpoch === epoch
    const publish = () => {
      state.revision++
      this.publishSnapshot(this.snapshot())
    }
    let cursor: string | undefined
    let boundary = state.items.find(item => item.type !== 'error' && item.type !== 'turnError')?.id
    try {
      for (let index = 0; index < RESUME_PAGES; index++) {
        const page = await super.readHistory({ type: 'page', threadId, ...(cursor ? { cursor } : { beforeItemId: boundary }) })
        if (page.type !== 'page' || !current()) return
        const end = boundary && !cursor ? page.items.findIndex(item => item.id === boundary) : page.items.length
        if (end < 0 || (boundary && !state.items.some(item => item.id === boundary))) return
        const fits = prependCodexHistory(state.items, page.items.slice(0, end))
        state.truncated = !fits || !!page.olderCursor
        if (!fits || !page.olderCursor || enoughInputs()) break
        cursor = page.olderCursor
        boundary = state.items[0]?.id
        if (index === 0) publish()
      }
    } catch {
      if (state.threadId !== threadId || state.connection !== 'ready') return
      // Preserve any pages already shown and keep the explicit reader available.
      state.truncated = true
    }
    publish()
  }

  syncQuotaThread(): void {
    const provider = this.settingsProvider ?? this.modelProvider
    const thread = this.state.connection === 'ready' && provider && this.quotaCwd
      ? this.state.threadId ?? undefined : undefined
    if (thread !== this.quotaThread || provider !== this.quotaProvider) {
      this.reportSince = thread && thread === this.quotaThread ? Date.now() : 0
      this.quotaThread = thread
      this.quotaProvider = provider
      this.allowance.invalidate(!!thread)
    }
  }

  async readQuota(reason: QuotaReadReason): Promise<void> {
    const thread = this.quotaThread
    if (thread && this.quotaCwd && this.quotaProvider) await this.allowance.read(this.quotaCwd, reason, this.quotaProvider, this.quotaLaunch, async current => {
      // Codex can rotate the rollout without reattaching the thread. Ask for
      // metadata only on local report reads, never for an account quota.
      const result = await this.call('thread/read', { threadId: thread, includeTurns: false }).catch(() => null)
      if (!current() || thread !== this.quotaThread) return null
      if (result) {
        if (result.thread?.id !== thread || typeof result.thread.path !== 'string') return null
        this.transcriptPath = result.thread.path
      }
      if (!this.transcriptPath) return null
      const report = await readReportedQuota(this.transcriptPath, thread, this.reportSince)
      return !result && report ? { ...report, unavailable: true } : report
    })
    else this.onQuota?.({ id: this.id, quota: null })
  }

  protected override receive(message: CodexRpc, requestThreadId?: string): void {
    this.subagents.observe(message)
    this.predictions.observe(message)
    this.figma.receive(message)
    // The proxy has already forwarded these account callbacks to the TUI. Tracking their
    // IDs as human requests would also block the TUI's reply. See weave:workbench-conversation-native-chat.
    if (message.id !== undefined &&
        (message.method === 'attestation/generate' || message.method === 'account/chatgptAuthTokens/refresh')) return
    if (message.method === 'thread/settings/updated' && message.params?.threadId === this.state.threadId &&
        typeof message.params?.threadSettings?.modelProvider === 'string') {
      this.settingsProvider = message.params.threadSettings.modelProvider
      this.syncQuotaThread()
    } else if (message.method === 'account/updated' || message.method === 'account/gatewayOAuth/changed') {
      this.reportSince = Date.now()
      this.allowance.invalidate(!!this.quotaThread)
    } else if (message.method === 'account/rateLimits/updated' && this.quotaThread) {
      void this.allowance.push(message.params?.rateLimits, this.quotaCwd, this.quotaProvider, this.quotaLaunch)
    } else if (this.allowance.usesReportedQuota && this.quotaThread && message.params?.threadId === this.quotaThread &&
        (message.method === 'thread/tokenUsage/updated' || message.method === 'turn/completed')) {
      // Give the native writer time to flush. Only a visible footer acts on the hint.
      this.reportTimer ??= setTimeout(() => {
        this.reportTimer = undefined
        this.allowance.recheckReport()
      }, 500)
    }
    const turn = message.params?.turn
    const params = message.params
    if (codexLive && this.state.threadId && params?.threadId === this.state.threadId) {
      if (message.method === 'item/completed' && this.state.turnId && params.turnId === this.state.turnId) {
        codexLive.observe(this.id, this.state.turnId, params.item)
      } else if (message.method === 'turn/completed' && turn?.id === this.state.turnId) {
        codexLive.end(this.id, turn.status === 'completed')
      } else if (message.method === 'turn/started' && turn?.id !== this.state.turnId) {
        codexLive.end(this.id)
      }
    }
    if (message.method === 'turn/completed' && message.params?.threadId === this.state.threadId && (turn?.status === 'interrupted' || turn?.status === 'failed')) {
      recordUnsuccessfulTurn(this.state, turn.id)
    }
    // Make room before the engine's FIFO trim. Repeated deltas into the same
    // item already have a reserved text allowance.
    if (message.params?.threadId === this.state.threadId && (
      message.method === 'item/started' || message.method === 'item/completed' ||
      message.method === 'turn/completed' || message.method === 'error' ||
      (message.method === 'item/agentMessage/delta' && this.state.items.at(-1)?.id !== `${message.params.turnId}:${message.params.itemId}`)
    )) compactCodexWindow(this.state.items)
    // A steer can be echoed in a later turn. Keep the original question IDs
    // on the native row so identical answers never consume each other's preview.
    if (params?.threadId === this.state.threadId && params?.item?.type === 'userMessage' &&
        (message.method === 'item/started' || message.method === 'item/completed') && Array.isArray(params.item.content)) {
      const text = params.item.content.filter((part: CodexRpc) => part.type === 'text').map((part: CodexRpc) => part.text).join('\n')
      const id = `${params.turnId}:${params.item.id}`
      const replies = text.length <= 32000 && codexAsyncReplies(text)
      if (replies) {
        this.liveReplies.set(id, replies)
        const visible = new Set(this.state.items.map(item => item.id))
        for (const key of this.liveReplies.keys()) if (key !== id && !visible.has(key)) this.liveReplies.delete(key)
      } else this.liveReplies.delete(id)
    }
    const active = this.state.threadId && params?.threadId === this.state.threadId && this.state.turnId
    if (active && message.method === 'turn/completed' && turn?.id === active) {
      this.outputSpeed.finish(turn.status === 'completed')
    }
    super.receive(message, requestThreadId)
    this.outputSpeed.sync(this.state)
    if (active && params.turnId === active && this.state.turnId === active) {
      if (message.method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
        this.outputSpeed.text(params.delta)
      } else if ((message.method === 'item/started' && !['agentMessage', 'userMessage'].includes(params.item?.type)) ||
        message.method === 'error' || message.method === 'item/tool/requestUserInput') {
        this.outputSpeed.pause()
      }
    }
  }

  override dispose(): Promise<void> {
    this.outputSpeed.watch()
    this.subagents.dispose()
    this.predictions.reset()
    codexLive?.end(this.id)
    this.figma.dispose()
    clearTimeout(this.reportTimer)
    this.quotaCwd = this.quotaThread = undefined
    this.allowance.invalidate()
    this.onQuota = undefined
    return super.dispose()
  }

  private readonly liveReplies = new Map<string, NonNullable<ReturnType<typeof codexAsyncReplies>>>()
  private readonly projectPlans: (snapshot: ConversationSnapshot) => ConversationSnapshot
  private readonly plansFor: (threadId: string, turnIds: Iterable<string>) => ConversationPlan[]
  private restoring: Promise<void> = Promise.resolve()

  private startupOutput = ''
  private updateMenu?: CodexUpdatePrompt

  constructor(id: string, private readonly publishSnapshot: (snapshot: ConversationSnapshot) => void, bind?: (threadId: string, transcriptPath?: string) => void) {
    let scope: string | undefined, source: string | undefined
    let restored = new Map<string, ConversationPlan>(), observedRevision = -1
    const observed = new Map<string, ConversationPlan>()
    const plansFor = (threadId: string, turnIds: Iterable<string>) => scope === threadId
      ? [...new Set(turnIds)].flatMap(turnId => {
        const plan = observed.get(turnId) ?? restored.get(turnId)
        return plan ? [plan] : []
      }) : []
    const project = (snapshot: ConversationSnapshot): ConversationSnapshot => {
      if (snapshot.connection !== 'starting' || snapshot.threadId || snapshot.startup) this.updateMenu = undefined
      if (this.updateMenu) return { ...snapshot, codexUpdatePrompt: { ...this.updateMenu } }
      if (!snapshot.threadId || scope !== snapshot.threadId) return snapshot
      const visible = new Set<string>()
      for (const item of snapshot.items) {
        visible.add(item.turnId)
        if (item.type !== 'userMessage') continue
        const replies = this.liveReplies.get(item.id)
        if (replies) item.questionReplies = replies
      }
      if (snapshot.turnId) visible.add(snapshot.turnId)
      if (snapshot.revision >= observedRevision) {
        observedRevision = snapshot.revision
        for (const plan of snapshot.plans ?? []) {
          if (visible.has(plan.turnId) && (plan.turnId === snapshot.turnId || plan.outcome !== 'running')) observed.set(plan.turnId, plan)
        }
        while (observed.size > 500) {
          const first = observed.keys().next()
          if (!first.done) observed.delete(first.value)
        }
      }
      return { ...snapshot, plans: plansFor(snapshot.threadId, visible), subagents: this.subagents.rows(visible) }
    }
    super(id, snapshot => {
      this.outputSpeed.sync(snapshot)
      publishSnapshot(project(snapshot))
    }, (threadId, transcriptPath) => {
      if (this.resumeSessionId && this.resumeSessionId !== threadId) throw new Error('Codex did not open the selected thread')
      this.settingsProvider = undefined
      this.transcriptPath = transcriptPath ?? (threadId === scope ? this.transcriptPath : undefined)
      bind?.(threadId, transcriptPath)
      const resume = threadId === this.resumeSessionId
      if (resume || scope !== threadId) {
        this.resumeSessionId = undefined
        // An in-TUI resume may include turns already clipped by the native adapter.
        queueMicrotask(() => {
          if (resume || this.state.truncated) void this.loadResumedHistory(threadId)
        })
      }
      if (scope !== threadId) {
        this.subagents.reset()
        this.predictions.reset()
        codexLive?.end(id)
        this.liveReplies.clear()
        scope = threadId; source = undefined; restored.clear(); observed.clear(); observedRevision = -1
        this.restoring = Promise.resolve()
      }
      if (!transcriptPath || source === transcriptPath) return
      source = transcriptPath
      this.restoring = readCodexTurnPlans(transcriptPath, threadId).then(plans => {
        if (scope !== threadId || source !== transcriptPath || this.state.threadId !== threadId || this.state.connection !== 'ready') return
        restored = plans
        if (plans.size) publishSnapshot(this.snapshot())
      }).catch(() => {})
    })
    this.projectPlans = project
    this.plansFor = plansFor
  }

  observeStartupOutput(data: string): void {
    if (this.state.connection !== 'starting' || this.state.threadId || this.state.startup || this.updateMenu) return
    // Codex draws this menu before connecting its native client to app-server.
    // Keep raw chunks together because escape sequences and labels can be split across writes.
    this.startupOutput = (this.startupOutput + data).slice(-32768)
    const plain = this.startupOutput.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    const labels = plain.replace(/\s/g, '').toLowerCase()
    if (!labels.includes('updatenow') || !labels.includes('skipuntilnextversion')) return
    this.startupOutput = ''
    const versions = plain.match(/(\d+\.\d+\.\d+(?:-[\w.-]+)?)\s*→\s*(\d+\.\d+\.\d+(?:-[\w.-]+)?)/)
    this.updateMenu = { id: randomUUID(), ...(versions && { versions: { current: versions[1], latest: versions[2] } }) }
    this.state.revision++
    this.publishSnapshot(this.snapshot())
  }

  chooseUpdate(command: CodexUpdateCommand, write: (key: string) => void): ConversationSnapshot {
    const menu = this.updateMenu
    if (!menu || menu.id !== command.promptId || menu.choice || this.state.connection !== 'starting' ||
      this.state.threadId || this.state.startup || this.state.mode !== 'conversation' || this.state.controlEpoch !== command.controlEpoch) {
      throw new Error('This Codex update prompt is no longer active.')
    }
    const keys = new Map([['update', '1'], ['skip', '2'], ['dismiss', '3']])
    const key = keys.get(command.choice)
    if (!key) throw new Error('Unknown Codex update choice.')
    // Each numeric shortcut confirms its choice immediately. A trailing Enter
    // could confirm a subsequent workspace trust or hooks prompt.
    write(key)
    this.updateMenu = { ...menu, choice: command.choice }
    this.state.revision++
    const snapshot = this.snapshot()
    this.publishSnapshot(snapshot)
    return snapshot
  }

  override snapshot(): ConversationSnapshot {
    return this.projectPlans(super.snapshot())
  }

  override async command(command: ConversationCommand): Promise<ConversationSnapshot> {
    return this.projectPlans(await super.command(command))
  }

  override async readHistory(request: ConversationHistoryRequest): Promise<ConversationHistoryResult> {
    const epoch = this.state.controlEpoch
    const result = await super.readHistory(request)
    if (result.type !== 'page') return result
    await this.restoring
    if (this.state.threadId !== request.threadId || this.state.controlEpoch !== epoch) throw new Error('Native history session changed')
    const turns = new Set(result.items.map(item => item.turnId))
    return { ...result, plans: this.plansFor(result.threadId, turns), subagents: this.subagents.rows(turns) }
  }
}
