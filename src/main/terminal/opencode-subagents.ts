// weave:workbench-conversation-agent-monitor
import { toolActivity } from '../../shared/work-output'
import type { ConversationItem, ConversationSnapshot } from '../../shared/conversation-display'
import type { ConversationSubagent, SubagentRequest, SubagentResult, SubagentTarget } from '../../shared/conversation-subagents'
import { childHistory, childTitle, NativeSubagents, nativeId, type NativeChild } from './native-subagents'

type Json = Record<string, any> // OpenCode v2's private local server.
type Api = (path: string, body?: unknown) => Promise<Json>
type Source = { message: string; tool: string; turn: string; title: string; project: string }
type Child = NativeChild & { source: Source; pending?: string; checked: number; continuation?: string }
type Status = ConversationSubagent['status']

const path = (id: string) => '/api/session/' + encodeURIComponent(id)

function spawn(part: Json): string | undefined {
  const { state } = part
  // A continuation is not a new child, even if its original spawn scrolled out.
  if (part.type !== 'tool' || !['subagent', 'task'].includes(part.name) || state?.status !== 'completed' ||
      state.input?.sessionID || state.input?.task_id) return
  const id = state.metadata?.sessionID ?? state.metadata?.sessionId
  if (nativeId(id)) return id
}

function status(info: Json): Status {
  if (info.time?.archived) return 'closed'
  if (info.time?.busy && !(info.time.idle >= info.time.busy)) return 'running'
  if (info.outcome === 'succeeded') return 'completed'
  if (info.outcome === 'failed' || info.outcome === 'interrupted') return info.outcome
  return info.time?.idle ? 'unknown' : 'pending'
}

export function openCodeAssistantItem(msg: Json, part: Json, index: number, turnId: string): ConversationItem {
  const tool = part.type === 'tool', state = part.state ?? {}
  const output = tool ? (state.content ?? []).filter((c: Json) => c.type === 'text').map((c: Json) => c.text).join('\n') : ''
  const text = tool ? `${part.name}\n${JSON.stringify(state.input ?? {})}\n${output || state.error?.message || ''}` : part.text ?? ''
  return { id: `${msg.id}:${index}`, turnId, type: tool ? 'commandExecution' : part.type === 'reasoning' ? 'reasoning' : 'agentMessage', text,
    activity: tool ? toolActivity(part.name, state.input ?? {}) : undefined,
    status: tool ? state.status === 'completed' ? 'completed' : state.status === 'error' ? 'failed' : 'inProgress' :
      msg.error ? 'failed' : msg.time.completed ? 'completed' : 'inProgress', receivedAt: msg.time.created }
}

function project(messages: Json[]): ConversationItem[] {
  let turn = ''
  const items: ConversationItem[] = []
  for (const msg of messages) {
    const receivedAt = msg.time?.created
    if (msg.type === 'user') {
      turn = msg.id
      items.push({ id: turn, turnId: turn, type: 'userMessage', text: msg.text ?? '', status: 'completed', receivedAt })
    } else if (msg.type === 'assistant') {
      for (const [index, part] of (msg.content ?? []).entries()) {
        if (part?.type === 'tool' || part?.type === 'text') items.push(openCodeAssistantItem(msg, part, index, turn))
      }
    } else if (msg.type === 'idle' && msg.error?.message) {
      items.push({ id: msg.id, turnId: turn, type: 'error', text: msg.error.message, status: 'failed', receivedAt })
    }
  }
  return items
}

export class OpenCodeSubagents extends NativeSubagents<Child> {
  private refreshing = new Set<string>()
  private retryAt = new Map<string, number>()
  private generation = 0
  constructor(state: ConversationSnapshot, changed: () => void, available: () => boolean, private api: Api) {
    super(state, changed, available)
  }

  override reset(): void {
    super.reset()
    this.generation++
    this.refreshing = new Set()
    this.retryAt.clear()
  }

  // Never change the TUI's selection. Verify native ancestry separately from
  // the tool record, and keep optional child reads off the root's polling path.
  observe(root: Json, messages: Json[]): void {
    if (!root || root.id !== this.state.threadId || !root.projectID || !messages.length) return
    const sources = new Map<string, Source>(), continuations = new Map<string, string>()
    let turn = ''
    for (const msg of messages) {
      if (msg.type === 'user') turn = nativeId(msg.id) ? msg.id : ''
      if (!turn || msg.type !== 'assistant' || !nativeId(msg.id) || !Array.isArray(msg.content)) continue
      for (const part of msg.content) {
        if (!part || !nativeId(part.id)) continue
        const continued = part.state?.input?.sessionID ?? part.state?.input?.task_id
        if (part.type === 'tool' && ['subagent', 'task'].includes(part.name) && part.state?.status === 'completed' && nativeId(continued)) {
          continuations.set(continued, part.id)
        }
        const id = spawn(part)
        if (!id || id === root.id || sources.has(id)) continue
        sources.set(id, { message: msg.id, tool: part.id, turn, title: childTitle(part.state.input?.description, ''), project: root.projectID })
      }
    }
    const now = Date.now()
    for (const id of this.retryAt.keys()) if (!sources.has(id)) this.retryAt.delete(id)
    // A later instruction wakes the existing row. Its parent turn never moves.
    for (const [id] of continuations) {
      const child = this.children.get(id)
      if (child && !sources.has(id)) sources.set(id, child.source)
    }
    for (const [id, source] of sources) {
      if (this.refreshing.size >= 4) break
      const child = this.children.get(id), continuation = continuations.get(id)
      const resumed = !!continuation && continuation !== child?.continuation
      if (child && (child.source.message !== source.message || child.sending || !resumed && (now - child.checked < 1500 ||
          !['pending', 'running', 'waiting', 'unknown'].includes(child.row.status)))) continue
      if (this.refreshing.has(id) || (this.retryAt.get(id) ?? 0) > now) continue
      const generation = this.generation, refreshing = this.refreshing
      refreshing.add(id)
      this.retryAt.set(id, now + 5000)
      void this.info(id, source, root.id).then(async info => {
        let next = info && status(info)
        if (next === 'running' && (await this.waiting(id))) next = 'waiting'
        if (generation !== this.generation || this.state.threadId !== root.id || this.children.get(id) !== child) return
        if (!info || !next) {
          if (this.children.delete(id)) this.publish()
          return
        }
        this.retryAt.delete(id)
        if (child) {
          if (child.sending || child.checked > now) return
          child.checked = now
          child.continuation = continuation
          this.update(child, next)
        } else {
          this.children.set(id, { row: { threadId: id, parentTurnId: source.turn, title: source.title || childTitle(info.title, id), status: next },
            source, checked: now, continuation })
          this.publish()
        }
      }).catch(() => { /* A child failure must not disconnect the owning terminal. */ }).finally(() => refreshing.delete(id))
    }
  }

  private async info(id: string, source: Source, root: string): Promise<Json | undefined> {
    const info = (await this.api(path(id))).data
    return info?.id === id && info.parentID === root && info.projectID === source.project && !info.fork ? info : undefined
  }

  private update(child: Child, next: Status): void {
    if (child.row.status === next || this.children.get(child.row.threadId) !== child) return
    child.row.status = next
    this.publish()
  }

  private async waiting(id: string): Promise<boolean | undefined> {
    const [permissions, forms] = await Promise.all(['permission', 'form'].map(name =>
      this.api(path(id) + '/' + name).catch(() => null)))
    if (Array.isArray(permissions?.data) && Array.isArray(forms?.data)) return !!(permissions.data.length || forms.data.length)
  }

  private async inspect(child: Child, root: string) {
    const id = child.row.threadId, base = path(id)
    const info = await this.info(id, child.source, root)
    if (!info) return
    const [page, waiting] = await Promise.all([this.api(base + '/message?limit=100&order=desc'), this.waiting(id)])
    if (!Array.isArray(page.data)) return
    let latest = page.data.find((m: Json) => m.type === 'user')
    // A single long tool run can push its user message off the newest page.
    if (!latest && page.cursor?.next) {
      const users = await this.api(base + '/message?limit=1&order=desc&type=user').catch(() => null)
      if (users?.data?.[0]?.type === 'user') latest = users.data[0]
    }
    if (child.pending && (latest?.id === child.pending || page.data.some((m: Json) => m.id === child.pending))) child.pending = undefined
    const next = waiting ? 'waiting' : child.pending ? 'running' : status(info)
    const idle = page.data[0]?.type === 'idle'
    let target: SubagentTarget | null = null
    if (waiting === false && !child.pending && nativeId(latest?.id)) {
      if (next === 'running' && !idle) target = { mode: 'steer', turnId: latest.id }
      if (idle && ['completed', 'failed', 'interrupted'].includes(next)) target = { mode: 'start', turnId: latest.id }
    }
    child.checked = Date.now()
    this.update(child, next)
    return { page, target, status: next }
  }

  protected async read(child: Child, request: Extract<SubagentRequest, {type: 'read'}>, current: () => boolean): Promise<SubagentResult> {
    const result = await this.inspect(child, request.rootThreadId)
    if (!result || !current()) return { type: 'blocked' }
    const { history, threadId } = request
    const anchor = history.type === 'text' ? history.itemId : history.cursor?.slice(1) ?? history.beforeItemId
    let page = result.page
    const batches: ConversationItem[][] = []
    const seen = new Set<string>()
    // Stop after finding the preceding user for all visible items. The server's
    // opaque cursors are never provided by the renderer or exposed to it.
    let remaining = anchor ? undefined : 61
    pages: for (;;) {
      const batch = project([...page.data].reverse())
      batches.push(batch)
      for (let i = batch.length - 1; i >= 0; i--) {
        const item = batch[i]
        if (remaining === undefined) {
          if (item.id === anchor) remaining = history.type === 'text' ? 0 : 61
        } else remaining--
        if (remaining !== undefined && remaining <= 0 && item.type === 'userMessage') break pages
      }
      const cursor = page.cursor?.next
      if (typeof cursor !== 'string' || !page.data.length || seen.has(cursor)) break
      seen.add(cursor)
      if (!current()) return { type: 'blocked' }
      page = await this.api(path(threadId) + '/message?limit=100&cursor=' + encodeURIComponent(cursor))
    }
    const items = batches.reverse().flat()
    let turn = ''
    for (const item of items) {
      if (item.type === 'userMessage') turn = item.id
      if (!item.turnId) item.turnId = turn || item.id
    }
    return { type: 'history', history: childHistory(items, history), target: result.target, status: result.status, readOnly: result.status === 'closed' }
  }

  protected async send(child: Child, request: Extract<SubagentRequest, {type: 'send'}>, current: () => boolean): Promise<SubagentResult> {
    const { rootThreadId, threadId, text, target } = request
    const { source } = child
    const [record, live] = await Promise.all([
      this.api(path(rootThreadId) + '/message/' + encodeURIComponent(source.message)).catch(() => null),
      this.inspect(child, rootThreadId).catch(() => null),
    ])
    if (!current() || record?.data?.id !== source.message || !record.data.content?.some((part: Json) => part.id === source.tool && spawn(part) === threadId) ||
        live?.target?.turnId !== target.turnId || live.target.mode !== target.mode) return { type: 'blocked' }
    const { data } = await this.api(path(threadId) + '/prompt', { text, ...(target.mode === 'steer' ? { delivery: 'steer' } : {}) })
    if (data?.type !== 'user' || data.sessionID !== threadId || !nativeId(data.id) || data.payload?.text !== text) return { type: 'unknown' }
    child.pending = data.id
    child.checked = Date.now()
    this.update(child, 'running')
    return { type: 'sent', turnId: data.id }
  }
}
