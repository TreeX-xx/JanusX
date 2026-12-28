// weave:workbench-conversation-agent-monitor
import { randomUUID } from 'node:crypto'
import type { ConversationSnapshot } from '../../shared/conversation-display'
import type { ConversationSubagent, SubagentRequest, SubagentResult } from '../../shared/conversation-subagents'
import { childTitle, NativeSubagents, nativeId, type NativeChild } from './native-subagents'

type Event = ConversationSubagent & { sessionId: string; mode: 'continuable' | 'one-shot' }
type Child = NativeChild & Pick<Event, 'mode'>

export class DshSubagents extends NativeSubagents<Child> {
  constructor(state: ConversationSnapshot, changed: () => void, available: () => boolean,
    private call: (command: { id: string; [key: string]: unknown }) => Promise<unknown>) {
    super(state, changed, available)
  }

  observe(event: Event): void {
    const { sessionId, threadId, parentTurnId, status, mode } = event
    if (this.state.threadId !== sessionId || threadId === sessionId || !nativeId(threadId) || !parentTurnId ||
        !['continuable', 'one-shot'].includes(mode) || !['pending', 'waiting', 'running', 'failed', 'interrupted', 'completed'].includes(status)) return
    const child = this.children.get(threadId)
    if (child) {
      if (child.mode !== mode || child.row.parentTurnId !== parentTurnId || child.row.status === status) return
      child.row.status = status
    } else {
      if (this.state.turnId !== parentTurnId) return
      this.children.set(threadId, { row: { threadId, parentTurnId, title: childTitle(event.title, threadId), status }, mode })
    }
    this.publish()
  }

  protected async read(child: Child, request: Extract<SubagentRequest, { type: 'read' }>): Promise<SubagentResult> {
    const { threadId, parentTurnId, rootThreadId, history } = request
    const result = await this.call({ id: randomUUID(), type: 'child-read', sessionId: rootThreadId, threadId, parentTurnId, history }) as SubagentResult
    if (result?.type !== 'history' || result.history?.threadId !== threadId || result.history.type !== history.type) return { type: 'blocked' }
    if (child.mode !== 'continuable') { result.target = null; result.readOnly = true }
    return result
  }

  protected async send(child: Child, request: Extract<SubagentRequest, { type: 'send' }>): Promise<SubagentResult> {
    if (child.mode !== 'continuable' || child.row.status === 'waiting') return { type: 'blocked' }
    const { threadId, parentTurnId, rootThreadId, target, text } = request
    const result = await this.call({ id: randomUUID(), type: 'child-send', sessionId: rootThreadId, threadId, parentTurnId, target, text }) as SubagentResult
    if (result?.type === 'sent' && nativeId(result.turnId)) return result
    return { type: result?.type === 'blocked' ? 'blocked' : 'unknown' }
  }
}
