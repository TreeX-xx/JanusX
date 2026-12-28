// weave:workbench-conversation-agent-monitor
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import type { ConversationItem, ConversationSnapshot } from '../../shared/conversation-display'
import type { ConversationSubagent, SubagentRequest, SubagentResult } from '../../shared/conversation-subagents'
import { readProjectedJsonl } from '../runtime-telemetry/projected-jsonl'
import { agyTranscript, isAgyId } from '../sessions/agy-sessions'
import { kernelMessagesFromRecords } from '../sessions/transcript-kernel'
import { AgyAcpError, object, objects, type AgyAcp, type AgyObject } from './agy-acp'
import { childHistory, childTitle, NativeSubagents, type NativeChild } from './native-subagents'

type Source = { tool: string; prompt: string }
type Info = { id: string; status: ConversationSubagent['status']; killed: boolean; workspaces: unknown }
type Child = NativeChild & { source: Source; active?: boolean; loaded?: AgyAcp; release?: () => void }
type Access = {
  root: string
  acp: AgyAcp
  launch: AgyObject
  available(id: string): boolean
  claim(id: string): void
  release(id: string): void
}

// ACP omits the child ID from invoke_subagent's completion. Read the specific
// length-delimited fields of Antigravity's initial Step protobuf. Never match
// a tool ID in a prompt, generic tool output, a filename or a nearby turn.
function bytes(buffer: Buffer, field: number): Buffer {
  let pos = 0, value: Buffer | undefined
  const uint = () => {
    let n = 0
    for (let shift = 0; shift < 35 && pos < buffer.length; shift += 7) {
      const b = buffer[pos++]
      n += (b & 127) * 2 ** shift
      if (!(b & 128)) return n
    }
    throw new Error('Invalid Antigravity step')
  }
  while (pos < buffer.length) {
    const key = uint(), wire = key % 8
    if (key < 8) throw new Error('Invalid Antigravity tag')
    if (wire === 2) {
      const length = uint()
      if (Math.floor(key / 8) === field) {
        if (value) throw new Error('Ambiguous Antigravity step')
        value = buffer.subarray(pos, pos + length)
      }
      pos += length
    } else if (wire === 0) uint()
    else if (wire === 1 || wire === 5) pos += wire === 1 ? 8 : 4
    else throw new Error('Unsupported Antigravity encoding')
  }
  if (!value || pos !== buffer.length) throw new Error('Incomplete Antigravity step')
  return value
}

function source(root: string, parent: string, id: string): Source | undefined {
  const db = new DatabaseSync(join(root, 'conversations', id + '.db'), { readOnly: true })
  try {
    const row = db.prepare('SELECT step_payload FROM steps WHERE idx=0 AND step_type=101 AND length(step_payload)<=2000000').get()
    if (!(row?.step_payload instanceof Uint8Array)) return
    // Step.system_message (114) -> kind (3), payload (4). The payload
    // names receiver (2), sender (3), text (4) and causal tool (12.1.3).
    const system = bytes(Buffer.from(row.step_payload), 114)
    if (bytes(system, 3).toString() !== 'agent_message') return
    const message = bytes(system, 4), origin = bytes(bytes(message, 12), 1), call = bytes(origin, 3)
    if (bytes(message, 2).toString() !== id || bytes(message, 3).toString() !== parent || bytes(origin, 1).toString() !== parent ||
        bytes(call, 2).toString() !== 'invoke_subagent') return
    return { tool: bytes(call, 1).toString(), prompt: bytes(message, 4).toString() }
  } finally { db.close() }
}

function list(root: string, parent: string): Info[] {
  const db = new DatabaseSync(join(root, 'conversation_summaries.db'), { readOnly: true })
  try {
    return db.prepare(`SELECT conversation_id, status, not_fully_idle, killed, workspace_uris FROM conversation_summaries
      WHERE parent_conversation_id=? AND nesting_depth>0`).all(parent).flatMap(row => {
      if (!isAgyId(row.conversation_id) || row.conversation_id === parent) return []
      const killed = row.killed === 1
      const status = killed ? 'interrupted' : row.status === 'CASCADE_RUN_STATUS_IDLE' && row.not_fully_idle === 0 ? 'completed' : 'running'
      return [{ id: row.conversation_id, killed, status, workspaces: row.workspace_uris }]
    })
  } finally { db.close() }
}

function sameWorkspace(info: Info, cwd: unknown): boolean {
  if (typeof cwd !== 'string' || typeof info.workspaces !== 'string') return false
  try {
    const uris: unknown = JSON.parse(info.workspaces)
    return Array.isArray(uris) && uris.includes(pathToFileURL(cwd).href)
  } catch { return false }
}

async function transcript(root: string, child: Child) {
  const path = agyTranscript(root, child.row.threadId)
  const rows = await readProjectedJsonl(path, r => r.type === 'USER_INPUT' || r.type === 'PLANNER_RESPONSE')
  if (rows.size && !rows.completeBytes) throw new Error('Antigravity child transcript unavailable')
  let turnId = 'step:0'
  const items: ConversationItem[] = [{ id: turnId, turnId, type: 'userMessage', text: child.source.prompt, status: 'completed' }]
  for (const row of rows.values) {
    if (!Number.isSafeInteger(row.step_index) || Number(row.step_index) <= 0) continue
    const id = 'step:' + row.step_index
    const message = kernelMessagesFromRecords([row], 'agy')[0]
    if (message) {
      if (message.role === 'user') turnId = id
      items.push({ id, turnId, type: message.role === 'user' ? 'userMessage' : 'agentMessage', text: message.text, status: 'completed' })
    }
    if (row.type !== 'PLANNER_RESPONSE') continue
    for (const [index, call] of objects(row.tool_calls).entries()) {
      if (typeof call.name !== 'string') continue
      items.push({ id: id + ':' + index, turnId, type: 'commandExecution', activity: call.name, status: row.status === 'DONE' ? 'completed' : 'inProgress',
        text: call.name + '\n' + JSON.stringify(call.args ?? {}) })
    }
  }
  // The summary DB can still report the previous step_count after a prompt.
  // Fence retries on the actual transcript boundary and its latest step.
  const step = Number(rows.values.at(-1)?.step_index ?? 0)
  return { items, step, token: step + ':' + rows.completeBytes }
}

export class AgySubagents extends NativeSubagents<Child> {
  private tools = new Map<string, { turn: string; title: string }>()
  private timer?: ReturnType<typeof setTimeout>
  private attempts = 0
  private approvals = new Map<string | number, Child>()
  constructor(state: ConversationSnapshot, changed: () => void, private access: () => Access | undefined) {
    super(state, changed, () => !!access())
  }

  override reset(): void {
    clearTimeout(this.timer)
    for (const child of this.children.values()) child.release?.()
    this.attempts = 0
    this.tools.clear()
    this.approvals.clear()
    super.reset()
  }

  observe(turn: string, update: AgyObject): void {
    if (update.name !== 'invoke_subagent' || update.status !== 'completed' || !isAgyId(update.toolCallId)) return
    this.tools.set(update.toolCallId, { turn, title: childTitle(object(update.rawInput ?? update.args).Role, '') })
    this.attempts = 6
    this.schedule(50)
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const access = this.access(), root = this.state.threadId
      if (access && root) {
        try {
          let changed = false
          for (const info of list(access.root, root)) {
            const child = this.children.get(info.id)
            if (child) {
              if (!child.active && !child.sending && child.row.status !== info.status) { child.row.status = info.status; changed = true }
              continue
            }
            if (this.attempts <= 0) continue
            const edge = this.edge(access.root, root, info.id)
            const tool = edge && this.tools.get(edge.tool)
            if (!edge || !tool) continue
            this.children.set(info.id, { source: edge, row: { threadId: info.id, parentTurnId: tool.turn,
              title: tool.title || info.id, status: info.status } })
            changed = true
          }
          if (changed) this.publish()
        } catch { /* A committing or unsupported native database cannot break the main chat. */ }
      }
      if (--this.attempts > 0 && this.children.size < this.tools.size ||
          access && [...this.children.values()].some(child => child.row.status === 'running')) this.schedule(1000)
    }, ms)
  }

  private edge(root: string, parent: string, id: string) {
    try { return source(root, parent, id) } catch { return undefined }
  }

  private inspect(child: Child, access: Access, root: string) {
    const id = child.row.threadId
    const info = list(access.root, root).find(row => row.id === id)
    if (!info || this.edge(access.root, root, id)?.tool !== child.source.tool) return
    const readOnly = info.killed || !sameWorkspace(info, access.launch.cwd)
    const writable = !readOnly && info.status === 'completed' && !child.active && !this.state.turnId && !this.state.submitting &&
      !this.state.approvals.length && !this.state.settingsUpdating && access.available(id)
    return { info, readOnly, writable }
  }

  get busy(): boolean { return [...this.children.values()].some(c => c.active || c.sending) }
  permission(id: string | number, threadId: string): string | undefined {
    const child = this.children.get(threadId)
    if (!child?.active) return
    this.approvals.set(id, child)
    child.row.status = 'waiting'
    this.publish()
    return child.row.title
  }
  pending(id: string | number): boolean { return this.approvals.has(id) }
  answered(id: string | number): boolean {
    const child = this.approvals.get(id)
    if (!child) return false
    this.approvals.delete(id)
    child.row.status = [...this.approvals.values()].includes(child) ? 'waiting' : 'running'
    this.publish()
    return true
  }

  protected async read(child: Child, request: Extract<SubagentRequest, { type: 'read' }>): Promise<SubagentResult> {
    const access = this.access()
    const live = access && this.inspect(child, access, request.rootThreadId)
    if (!access || !live) return { type: 'blocked' }
    const { items, token } = await transcript(access.root, child)
    const status = child.active ? child.row.status : live.info.status
    return { type: 'history', history: childHistory(items, request.history), status, readOnly: live.readOnly,
      target: live.writable ? { mode: 'start', turnId: token } : null }
  }

  protected async send(child: Child, request: Extract<SubagentRequest, { type: 'send' }>, current: () => boolean): Promise<SubagentResult> {
    const access = this.access()
    const { rootThreadId, threadId: id, text, target } = request
    if (!access || target.mode !== 'start') return { type: 'blocked' }
    const allowed = () => {
      const live = this.inspect(child, access, rootThreadId)
      return current() && this.access()?.acp === access.acp && live?.writable
    }
    if (!allowed() || (await transcript(access.root, child)).token !== target.turnId || !allowed()) return { type: 'blocked' }
    // Loading is a write-side action only. Keep the root ACP selection and the
    // child's original workspace, server set and native permission channel.
    if (child.loaded !== access.acp) {
      access.claim(id)
      child.release = () => access.release(id)
      const result = await access.acp.request('session/load', { ...access.launch, sessionId: id }).catch(() => null)
      if (result?.sessionId !== id || !current()) {
        if (this.children.get(id) === child) { child.release(); child.release = undefined }
        return { type: 'blocked' }
      }
      child.loaded = access.acp
    }
    const before = await transcript(access.root, child)
    if (before.token !== target.turnId || !allowed()) return { type: 'blocked' }
    child.active = true
    child.row.status = 'running'
    this.publish()
    let refused = false
    const finish = (status: ConversationSubagent['status']) => {
      child.active = false
      if (this.children.get(id) !== child) return
      this.state.approvals = this.state.approvals.filter(row => {
        if (this.approvals.get(row.id) !== child) return true
        this.approvals.delete(row.id)
        return false
      })
      child.row.status = status
      this.publish()
    }
    void access.acp.request('session/prompt', { sessionId: id, prompt: [{ type: 'text', text }] })
      .then(reply => finish(reply.stopReason === 'end_turn' ? 'completed' : reply.stopReason === 'cancelled' ? 'interrupted' : 'failed'),
        error => { refused = error instanceof AgyAcpError && error.code === -32602; finish('failed') })
    // ACP's RPC completes only at the end of the whole turn. Confirm a new,
    // matching native user row before clearing the draft, including on slow tools.
    for (let i = 0; i < 60 && current(); i++) {
      await delay(100)
      if (refused) return { type: 'blocked' }
      const { items } = await transcript(access.root, child)
      const accepted = items.find(item => item.type === 'userMessage' && Number(item.id.slice(5)) > before.step && item.text === text.trim())
      if (accepted) return { type: 'sent', turnId: accepted.turnId }
    }
    return { type: 'unknown' }
  }
}
