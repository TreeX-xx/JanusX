import { CODEX_HISTORY_PREVIEW, CodexHistoryReader } from '@janus-agent/janus-agent/superagent/native/codex-history'
import type { ConversationSnapshot } from '../../shared/conversation-display'
import type { ConversationHistoryItem } from '../../shared/conversation-history'
import type { ConversationSubagent, SubagentRequest, SubagentResult, SubagentTarget } from '../../shared/conversation-subagents'
import type { CodexRpc } from './codex-managed-transport'

type Call = (method: string, params: CodexRpc) => Promise<CodexRpc>
type Status = ConversationSubagent['status']
interface Child {
  row: ConversationSubagent
  reader?: CodexHistoryReader
  sending?: boolean
  partial?: Map<string, ConversationHistoryItem>
  turnId?: string
  version: number
}

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256
}

function nativeStatus(value: string): Status {
  switch (value) {
    case 'pendingInit': return 'pending'
    case 'running': case 'inProgress': return 'running'
    case 'completed': return 'completed'
    case 'interrupted': return 'interrupted'
    case 'errored': case 'failed': return 'failed'
    case 'shutdown': case 'notFound': return 'closed'
    default: return 'unknown'
  }
}

function title(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 240).replace(/\s+/g, ' ') : ''
}

// The native page may lag the stream. Keep only bounded public output for
// unfinished items. Never copy reasoning deltas or raw native event payloads.
function stream(child: Child, method: string, p: CodexRpc) {
  if (!p.turnId || p.turnId !== child.turnId) return
  const itemId = p.item?.id ?? p.itemId
  if (!id(itemId)) return
  if (method === 'item/completed') { child.partial?.delete(itemId); return }
  if (method === 'item/started' && (p.item?.type === 'agentMessage' || p.item?.type === 'commandExecution')) {
    const { type, phase } = p.item
    const text = type === 'commandExecution' ? String(p.item.command ?? '') + '\n' : String(p.item.text ?? '')
    child.partial ??= new Map()
    child.partial.set(itemId, {
      id: p.turnId + ':' + itemId, turnId: p.turnId, type, text: text.slice(0, CODEX_HISTORY_PREVIEW),
      textLength: text.length, status: 'inProgress', editable: false,
      ...(phase === 'commentary' || phase === 'final_answer' ? { phase } : {}),
    })
    if (child.partial.size > 8) child.partial.delete(child.partial.keys().next().value!)
  }
  const row = child.partial?.get(itemId)
  if (!row || typeof p.delta !== 'string' || method !== (row.type === 'agentMessage' ? 'item/agentMessage/delta' : 'item/commandExecution/outputDelta')) return
  row.text += p.delta.slice(0, CODEX_HISTORY_PREVIEW - row.text.length)
  row.textLength += p.delta.length
}

// weave:workbench-conversation-agent-monitor
// Only the bound parent can introduce a child. A renderer-supplied ID, a fork,
// a shared directory and a wait for someone else's agent are not evidence.
export class CodexSubagents {
  private readonly children = new Map<string, Child>()
  private readonly restoring = new Set<string>()
  private checks = 0
  private disposed = false

  constructor(private readonly state: ConversationSnapshot, private readonly call: Call, private readonly publish: () => void) {}

  reset() { this.children.clear(); this.restoring.clear() }
  dispose() { this.disposed = true; this.reset() }

  rows(turns: Set<string>) {
    const rows: ConversationSubagent[] = []
    for (const { row } of this.children.values()) {
      if (turns.has(row.parentTurnId)) rows.push({ ...row })
    }
    return rows.length ? rows : undefined
  }

  private status(child: Child, status: Status, turnId = child.turnId) {
    if (child.row.status === status && child.turnId === turnId) return
    if (turnId !== child.turnId || (status !== 'running' && status !== 'waiting')) child.partial = undefined
    child.row.status = status
    child.turnId = turnId
    child.version++
    this.publish()
  }

  private restore() {
    // A long resume can introduce hundreds of old threads in one page batch.
    while (this.checks < 3 && this.restoring.size) {
      const next = this.restoring.values().next().value!
      this.restoring.delete(next)
      this.checks++
      void this.inspect(next, this.state.controlEpoch).catch(() => {}).finally(() => { this.checks--; this.restore() })
    }
  }

  record(turn: string, item: CodexRpc, historical = false) {
    const root = this.state.threadId
    if (!root || !id(turn) || this.disposed) return
    const spawn = item?.type === 'collabAgentToolCall' && item.senderThreadId === root
    const lifecycle = item?.type === 'subAgentActivity'
    if (!spawn && !lifecycle) return
    const targets = lifecycle ? [item.agentThreadId] : item.receiverThreadIds
    if (!Array.isArray(targets)) return
    for (const threadId of targets) {
      if (!id(threadId) || threadId === root) continue
      const current = this.children.get(threadId)
      const status = lifecycle ? nativeStatus(item.kind === 'started' ? 'running' : item.kind)
        : nativeStatus(item.agentsStates?.[threadId]?.status)
      if (current) {
        if (!historical && status !== 'unknown' && item.tool !== 'spawnAgent' && item.kind !== 'started') {
          this.status(current, status)
        }
        if (item.tool === 'spawnAgent' && title(item.prompt)) current.row.title = title(item.prompt)
        continue
      }
      if (lifecycle ? item.kind !== 'started' : item.tool !== 'spawnAgent' || item.status === 'failed') continue
      const row: ConversationSubagent = {
        threadId, parentTurnId: turn, title: title(item.prompt) || title(item.agentPath) || threadId.slice(-8),
        status: historical ? 'unknown' : status,
      }
      this.children.set(threadId, { row, version: 0 })
      if (this.children.size > 500) this.children.delete(this.children.keys().next().value!)
      if (historical) { this.restoring.add(threadId); this.restore() }
    }
  }

  observe({ method, params: p, result }: CodexRpc) {
    const root = this.state.threadId
    if (!root || this.disposed) return
    if (!method && result?.thread?.id === root && Array.isArray(result.thread.turns)) {
      const before = this.children.size
      for (const turn of result.thread.turns) {
        if (Array.isArray(turn?.items)) for (const item of turn.items) this.record(turn.id, item, true)
      }
      if (before !== this.children.size) this.publish()
    }
    if (p?.threadId === root && (method === 'item/started' || method === 'item/completed')) {
      this.record(p.turnId, p.item)
      return
    }
    const child = this.children.get(p?.threadId)
    if (!child) return
    if (method?.startsWith('item/')) stream(child, method, p)
    if (method === 'turn/started' && id(p.turn?.id)) this.status(child, 'running', p.turn.id)
    if (method === 'turn/completed' && id(p.turn?.id) && (!child.turnId || child.turnId === p.turn.id)) {
      this.status(child, nativeStatus(p.turn.status), p.turn.id)
    }
    if (method === 'thread/status/changed' && p.status?.type === 'active') {
      this.status(child, p.status.activeFlags?.length ? 'waiting' : 'running')
    }
    if (method === 'thread/closed' || method === 'thread/archived') this.status(child, 'closed')
  }

  /** Check ancestry afresh before reading or writing. Never resume a dormant thread just to inspect it. */
  private async inspect(threadId: string, epoch: number): Promise<SubagentTarget | null> {
    const child = this.children.get(threadId)
    if (!child) throw new Error('Unknown child thread')
    const root = this.state.threadId, version = child.version
    const check = () => {
      if (this.disposed || this.children.get(threadId) !== child || this.state.threadId !== root ||
          this.state.controlEpoch !== epoch || this.state.connection !== 'ready') throw new Error('Child session changed')
    }
    const { thread } = await this.call('thread/read', { threadId, includeTurns: false })
    check()
    const spawn = thread?.source?.subAgent?.thread_spawn
    const parent = thread?.parentThreadId ?? spawn?.parent_thread_id
    if (!root || thread?.id !== threadId || parent !== root || (spawn && spawn.parent_thread_id !== root)) {
      throw new Error('Invalid child ancestry')
    }
    const turns = await this.call('thread/turns/list', { threadId, sortDirection: 'desc', limit: 1, itemsView: 'notLoaded' })
    check()
    const latest = turns.data?.[0]
    if (!id(latest?.id) || version !== child.version || child.row.status === 'closed') return null
    const active = thread.status?.type === 'active'
    const waiting = active && !!thread.status.activeFlags?.length
    const status = nativeStatus(latest.status)
    this.status(child, waiting ? 'waiting' : status === 'running' && !active ? 'unknown' : status, latest.id)
    if (waiting || !this.state.capabilities.submit || this.state.needsTerminal) return null
    if (active && status === 'running') return { mode: 'steer', turnId: latest.id }
    if (thread.status?.type === 'idle' && ['completed', 'failed', 'interrupted'].includes(status)) {
      return { mode: 'start', turnId: latest.id }
    }
    return null
  }

  async request(request: SubagentRequest, bound: () => boolean): Promise<SubagentResult> {
    const { threadId, parentTurnId, rootThreadId, controlEpoch } = request
    const child = this.children.get(threadId)
    const current = () => bound() && !this.disposed && child && this.children.get(threadId) === child &&
      child.row.parentTurnId === parentTurnId && this.state.threadId === rootThreadId &&
      this.state.mode === 'conversation' && this.state.connection === 'ready' && this.state.controlEpoch === controlEpoch
    if (!child || !current()) return { type: 'blocked' }
    if (request.type === 'read') {
      if (request.history?.threadId !== threadId) return { type: 'blocked' }
      const target = await this.inspect(threadId, controlEpoch)
      if (!current()) return { type: 'blocked' }
      const version = child.version
      child.reader ??= new CodexHistoryReader(() => ({
        state: { ...this.state, threadId, turnId: child.row.status === 'running' || child.row.status === 'waiting' ? child.turnId ?? null : null },
        disposed: this.disposed || this.children.get(threadId) !== child,
      }), async (method, params) => {
        const page = await this.call(method, params)
        // The public reasoning summary is the only reasoning projection used by this view.
        for (const entry of page.data ?? []) {
          if (entry.item?.type === 'reasoning') entry.item = { ...entry.item, content: [] }
        }
        return page
      })
      const history = await child.reader.read(request.history)
      if (!current()) return { type: 'blocked' }
      if (history.type === 'page' && request.history.type === 'page') {
        history.items = history.items.filter(item => item.type !== 'reasoning' || !!item.text)
        if (!request.history.cursor && !request.history.beforeItemId) {
          // Codex can return a backwards cursor pointing to the newest item
          // itself. The unanchored descending request is already at the tail.
          history.newerCursor = null
          for (const partial of child.partial?.values() ?? []) {
            const item = history.items.find(row => row.id === partial.id)
            if (!item) history.items.push({ ...partial })
            else if (item.status === 'inProgress' && item.textLength < partial.textLength) Object.assign(item, partial)
          }
        }
      }
      return { type: 'history', history, target: child.version === version ? target : null, status: child.row.status }
    }
    if (request.type !== 'send' || child.sending || typeof request.text !== 'string' || !request.text.trim() ||
        request.text.length > 32000 || !id(request.target?.turnId)) return { type: 'blocked' }
    child.sending = true
    try {
      const target = await this.inspect(threadId, controlEpoch).catch(() => null)
      if (!current() || !target || request.target.mode !== target.mode || request.target.turnId !== target.turnId) return { type: 'blocked' }
      const input = [{ type: 'text', text: request.text, text_elements: [] }]
      const steer = target.mode === 'steer'
      const result = steer
        ? await this.call('turn/steer', { threadId, expectedTurnId: target.turnId, input })
        : await this.call('turn/start', { threadId, input })
      const accepted = steer ? result.turnId : result.turn?.id
      if (!current() || !id(accepted) || (steer && accepted !== target.turnId)) return { type: 'unknown' }
      return { type: 'sent', turnId: accepted }
    } catch (error) {
      // A native rejection is definite. A timeout or a broken transport might have delivered the message.
      return { type: error instanceof Error && 'code' in error && 'method' in error ? 'blocked' : 'unknown' }
    } finally {
      child.sending = false
    }
  }
}
