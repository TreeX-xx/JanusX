// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import type { AgentEvent, StreamParser } from '../types'

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
export class AgyParser implements StreamParser {
  private sessionId?: string
  private text = ''
  private tools = new Set<string>()
  private closedTools = new Set<string>()
  result?: 'success' | 'failed' | 'cancelled'
  detail?: string
  reset(): void { this.sessionId = undefined; this.text = ''; this.tools.clear(); this.closedTools.clear(); this.result = undefined; this.detail = undefined }

  parseLine(frame: Record<string, unknown>): AgentEvent[] {
    if (this.result) return []
    if (frame.event === 'init') {
      if (typeof frame.conversation_id === 'string') this.sessionId = frame.conversation_id
      return [{ type: 'phase', phase: 'thinking' }]
    }
    const body = object(frame[String(frame.event)])
    if (this.sessionId && body.conversation_id && body.conversation_id !== this.sessionId) return []
    if (frame.event === 'result') {
      this.result = body.status === 'SUCCESS' ? 'success' : /cancel|interrupt/i.test(String(body.status)) ? 'cancelled' : 'failed'
      if (this.result !== 'success') {
        this.detail = String(object(body.error).message ?? body.error ?? body.status ?? 'Antigravity failed')
        return []
      }
      if (!this.text && typeof body.response === 'string') return [{ type: 'text-chunk', text: body.response }]
      return []
    }
    if (frame.event !== 'step_update') return []
    const events: AgentEvent[] = []
    if (typeof body.text_delta === 'string' && body.step_type === 'agent_response') {
      this.text += body.text_delta
      events.push({ type: 'text-delta', delta: body.text_delta, fullText: this.text })
    }
    const tool = object(body.tool_info)
    const id = String(body.step_index)
    if (typeof tool.name === 'string' && !this.closedTools.has(id)) {
      if (!this.tools.has(id)) {
        this.tools.add(id)
        events.push({ type: 'tool-start', id, name: tool.name, arg: JSON.stringify(tool.parameters ?? {}) })
      }
      if (tool.error) this.detail = String(object(tool.error).message ?? tool.error)
      if (['DONE', 'ERROR', 'FAILED', 'CANCELLED'].includes(String(body.state)) || tool.error) {
        this.closedTools.add(id)
        events.push({ type: 'tool-end', id })
      }
    }
    return events
  }
}
