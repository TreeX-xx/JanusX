// weave:workbench-conversation-agent-monitor
import type { ConversationSnapshot } from '../../shared/conversation-display'
import type { ConversationSubagent, SubagentRequest, SubagentResult } from '../../shared/conversation-subagents'
export { childHistory } from './subagent-history.js'

export interface NativeChild {
  row: ConversationSubagent
  sending?: boolean
}

export const nativeId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id)

export function childTitle(name: unknown, fallback: string): string {
  return typeof name === 'string' && name.trim() ? name.trim().replace(/\s+/g, ' ').slice(0, 160) : fallback
}

type Read = Extract<SubagentRequest, { type: 'read' }>
type Send = Extract<SubagentRequest, { type: 'send' }>

function validHistory({ threadId, history }: Read): boolean {
  if (history?.threadId !== threadId) return false
  const item = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 512
  if (history.type === 'page') return (history.cursor === undefined ||
    typeof history.cursor === 'string' && /^[<>].{1,512}$/.test(history.cursor)) &&
    (history.beforeItemId === undefined || item(history.beforeItemId) && !history.cursor)
  return history.type === 'text' && item(history.turnId) && item(history.itemId) &&
    Number.isSafeInteger(history.offset) && history.offset >= 0 &&
    (history.version === undefined || typeof history.version === 'string' && /^[a-f0-9]{64}$/.test(history.version))
}

/** Only adapters can register children. The IPC caller never supplies a path, URL or native command. */
export abstract class NativeSubagents<T extends NativeChild> {
  protected readonly children = new Map<string, T>()
  constructor(protected readonly state: ConversationSnapshot, private changed: () => void, private available: () => boolean) {}

  reset(): void {
    this.children.clear()
    delete this.state.subagents
  }

  protected publish(): void {
    const rows = Array.from(this.children.values(), child => ({ ...child.row }))
    if (!rows.length && !this.state.subagents) return
    this.state.subagents = rows
    this.changed()
  }

  protected abstract read(child: T, request: Read, current: () => boolean): Promise<SubagentResult>
  protected abstract send(child: T, request: Send, current: () => boolean): Promise<SubagentResult>

  async request(request: SubagentRequest, bound: () => boolean): Promise<SubagentResult> {
    const child = this.children.get(request?.threadId)
    if (!child) return { type: 'blocked' }
    const { threadId, parentTurnId, rootThreadId, controlEpoch } = request
    const current = () => bound() && this.available() && this.state.mode === 'conversation' && this.state.connection === 'ready' &&
      this.state.threadId === rootThreadId && this.state.controlEpoch === controlEpoch && this.children.get(threadId) === child &&
      child.row.parentTurnId === parentTurnId && rootThreadId !== threadId
    if (!current()) return { type: 'blocked' }
    if (request.type === 'read') {
      if (!validHistory(request)) return { type: 'blocked' }
      const result = await this.read(child, request, current)
      if (!current()) return { type: 'blocked' }
      if (result.type === 'history' && (!this.state.capabilities.submit || this.state.needsTerminal)) result.target = null
      return result
    }
    const writable = () => current() && this.state.capabilities.submit && !this.state.needsTerminal
    if (request.type !== 'send' || !writable() || child.sending || typeof request.text !== 'string' ||
      !request.text.trim() || request.text.length > 32_000 || !['start', 'steer'].includes(request.target?.mode) ||
      typeof request.target.turnId !== 'string' || !request.target.turnId || request.target.turnId.length > 256) return { type: 'blocked' }
    child.sending = true
    try {
      const result = await this.send(child, request, writable)
      return result.type === 'sent' && !current() ? { type: 'unknown' } : result
    } catch {
      return { type: 'unknown' }
    } finally {
      child.sending = false
    }
  }
}
