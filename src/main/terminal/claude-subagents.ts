// weave:workbench-conversation-agent-monitor
import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { ConversationItem, ConversationSnapshot } from '../../shared/conversation-display'
import type { ConversationSubagent, SubagentRequest, SubagentResult, SubagentTarget } from '../../shared/conversation-subagents'
import { parseJsonLine } from '../sessions/transcript-kernel'
import { readTranscriptLines } from '../sessions/transcript-snapshot'
import { childHistory, childTitle, NativeSubagents, nativeId, type NativeChild } from './native-subagents'

type Json = Record<string, any> // Claude's native event and transcript boundary.
type Child = NativeChild & { historyPath?: string; livePath?: string; target?: SubagentTarget | null }
const statuses = new Set(['pending', 'running', 'waiting', 'completed', 'failed', 'interrupted', 'closed', 'unknown'])

/** During resume, pair an actual Agent call with its native result in the same
 * transcript pass that assigns history:N turn indices. Never parse output text. */
export class ClaudeChildRestore {
  private tools = new Map<string, { turn: number; title: string }>()
  readonly rows = new Map<string, ConversationSubagent>()
  constructor(private root: string) {}

  observe = (row: Json, turn: number) => {
    if (row.sessionId !== this.root || row.isSidechain || row.agentId || !Array.isArray(row.message?.content)) return
    // toolUseResult belongs to the row, not to any particular block.
    if (row.type === 'user' && (!row.toolUseResult?.agentId ||
        row.message.content.filter((part: Json) => part?.type === 'tool_result').length !== 1)) return
    for (const part of row.message.content) {
      if (!part) continue
      if (row.type === 'assistant' && part.type === 'tool_use' && ['Agent', 'Task'].includes(part.name) &&
        nativeId(part.id) && !part.input?.resume && !part.input?.fork) {
        this.tools.set(part.id, { turn, title: childTitle(part.input?.description, '') })
      }
      const result = row.toolUseResult, id = result?.agentId, source = this.tools.get(part.tool_use_id)
      if (row.type !== 'user' || part.type !== 'tool_result' || part.is_error || !source || !nativeId(id) || id === this.root ||
          !['async_launched', 'completed'].includes(result.status) || this.rows.has(id)) continue
      this.tools.delete(part.tool_use_id)
      this.rows.set(id, { threadId: id, parentTurnId: 'history:' + source.turn, title: source.title || id,
        status: result.status === 'completed' ? 'completed' : 'unknown' })
    }
  }
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text).join('\n')
}

// Only the provider's public rows are projected. Skip model request blobs,
// internal reminders, thinking blocks and tool-specific permission data.
async function transcript(rootFile: string, root: string, id: string) {
  if (!nativeId(root) || !nativeId(id) || basename(rootFile) !== root + '.jsonl') throw new Error('Invalid Claude binding')
  const base = await realpath(dirname(rootFile))
  const file = join(base, root, 'subagents', 'agent-' + id + '.jsonl')
  const info = await lstat(file)
  if (!info.isFile() || await realpath(file) !== file) throw new Error('Invalid Claude child transcript')
  const items: ConversationItem[] = []
  const calls = new Map<string, ConversationItem>()
  let turn = '', completed = false
  const { dropped } = await readTranscriptLines(file, 0, info.size, line => {
    const row: Json | null = parseJsonLine(line.toString('utf8'))
    if (!row || row.type !== 'user' && row.type !== 'assistant' && row.type !== 'attachment') return
    if (row.agentId !== id || row.sessionId !== root || row.isSidechain !== true) throw new Error('Wrong Claude child transcript')
    if (!nativeId(row.uuid) || row.isCompactSummary) return
    const receivedAt = Date.parse(row.timestamp) || undefined
    const content = row.message?.content
    let prompt = ''
    if (row.type === 'attachment') {
      const data = row.attachment
      if (data?.type === 'queued_command' && data.origin?.kind === 'coordinator' && typeof data.prompt === 'string') prompt = data.prompt
    } else if (row.type === 'user') {
      if (!row.isMeta) prompt = textOf(content)
      else if (row.origin?.kind === 'coordinator') {
        prompt = textOf(content).replace(/^The coordinator sent a message while you were working:\n([\s\S]*)\n\nAddress this before completing your current task\.$/, '$1')
      }
    }
    if (prompt) {
      turn = row.uuid
      completed = false
      items.push({ id: turn, turnId: turn, type: 'userMessage', text: prompt, status: 'completed', receivedAt })
    }
    if (!turn || row.isMeta || row.type === 'attachment') return
    if (row.type === 'assistant') {
      const text = textOf(content)
      completed = row.message?.stop_reason === 'end_turn'
      if (text) items.push({ id: row.uuid, turnId: turn, type: row.isApiErrorMessage ? 'error' : 'agentMessage', text,
        status: row.isApiErrorMessage ? 'failed' : 'completed', receivedAt })
    }
    if (!Array.isArray(content)) return
    for (const part of content) {
      if (!part) continue
      if (row.type === 'assistant' && part.type === 'tool_use' && nativeId(part.id) && typeof part.name === 'string') {
        const input = part.input ?? {}, edit = ['Edit', 'Write'].includes(part.name)
        const detail = [input.command, input.file_path, input.pattern, input.description, input.subject].find(x => typeof x === 'string' && x.trim())
        const item: ConversationItem = { id: 'tool:' + part.id, turnId: turn, type: edit ? 'fileChange' : 'commandExecution',
          activity: childTitle([part.name, detail].filter(Boolean).join(' · '), part.name),
          text: typeof input.command === 'string' ? input.command : part.name, status: 'inProgress', receivedAt }
        if (edit && typeof input.file_path === 'string') item.files = [{ path: input.file_path, diff: (part.name === 'Edit'
          ? `- ${input.old_string ?? ''}\n+ ${input.new_string ?? ''}` : String(input.content ?? '')).slice(0, 32_000) }]
        calls.set(part.id, item)
        items.push(item)
      } else if (row.type === 'user' && part.type === 'tool_result') {
        const item = calls.get(part.tool_use_id)
        if (!item) continue
        item.status = part.is_error ? 'failed' : 'completed'
        if (!['AskUserQuestion', 'Agent', 'Task'].includes(item.text)) item.text += '\n' + textOf(part.content)
        calls.delete(part.tool_use_id)
      }
    }
  })
  if (dropped && !items.length) throw new Error('Unreadable Claude child transcript')
  return { items, completed }
}

export class ClaudeSubagents extends NativeSubagents<Child> {
  constructor(state: ConversationSnapshot, changed: () => void, available: () => boolean,
    private rootFile: (root: string) => Promise<string>, private call: (command: Json) => Promise<Json>) {
    super(state, changed, available)
  }

  restore(history: ClaudeChildRestore, path: string, turns: Set<string>): void {
    for (const [id, row] of history.rows) {
      if (!turns.has(row.parentTurnId) || this.children.has(id)) continue
      this.children.set(id, { row, historyPath: path })
    }
    if (this.children.size) this.publish()
  }

  observe(event: Json, tool?: { name: string; turnId: string }): void {
    const { agentId, turnId, description, status } = event.data
    if (!nativeId(agentId) || agentId === this.state.threadId) return
    const child = this.children.get(agentId)
    if (event.type === 'child.start' && !child && tool && ['Agent', 'Task'].includes(tool.name) && turnId && tool.turnId === turnId) {
      this.children.set(agentId, { row: { threadId: agentId, parentTurnId: turnId, title: childTitle(description, agentId), status: 'pending' } })
    } else if (event.type === 'child.status' && child && !child.historyPath && statuses.has(status)) {
      child.row.status = status
      child.target = null
    } else return
    this.publish()
  }

  protected async read(child: Child, request: Extract<SubagentRequest, { type: 'read' }>, current: () => boolean): Promise<SubagentResult> {
    const { rootThreadId: root, threadId: agentId } = request
    const [live, history] = await Promise.all([
      child.historyPath ? { readOnly: true } as Json : this.call({ type: 'child-state', sessionId: root, agentId }),
      (async () => {
        const path = child.historyPath ?? child.livePath ?? await this.rootFile(root)
        const result = await transcript(path, root, agentId)
        if (!child.historyPath) child.livePath = path
        return result
      })().catch(error => {
        if (error.code === 'ENOENT' && ['pending', 'running'].includes(child.row.status)) return { items: [] as ConversationItem[], completed: false }
        throw error
      }),
    ])
    if (!current() || live.blocked) return { type: 'blocked' }
    child.target = live.readOnly ? null : live.target
    const status = statuses.has(live.status) ? live.status : history.completed ? 'completed' : child.row.status
    const last = history.items.at(-1)
    if (last && status === 'running' && typeof live.partial === 'string' && live.partial &&
        !(last.type === 'agentMessage' && last.text === live.partial)) {
      history.items.push({ id: 'live:' + last.turnId, turnId: last.turnId, type: 'agentMessage', text: live.partial, status: 'inProgress' })
    }
    if (status !== child.row.status) { child.row.status = status; this.publish() }
    return { type: 'history', history: childHistory(history.items, request.history), target: child.target ?? null, status, readOnly: !!live.readOnly }
  }

  protected async send(child: Child, request: Extract<SubagentRequest, { type: 'send' }>, current: () => boolean): Promise<SubagentResult> {
    const { target, rootThreadId, threadId, text } = request
    if (!current() || child.historyPath || !child.target || target.turnId !== child.target.turnId || target.mode !== child.target.mode) return { type: 'blocked' }
    const result = await this.call({ type: 'child-send', sessionId: rootThreadId, agentId: threadId, target, text })
    child.target = null
    if (result.delivered === true) return { type: 'sent', turnId: target.turnId }
    return { type: result.blocked ? 'blocked' : 'unknown' }
  }
}
