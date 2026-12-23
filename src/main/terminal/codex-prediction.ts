// weave:workbench-conversation-native-chat
import type { ConversationSnapshot } from '../../shared/conversation-display'
import type { CodexPredictionRequest } from '../../shared/ipc/terminal'
import type { CodexRpc } from './codex-managed-transport'

const prompt = `Suggest the single most likely next message the user would type in this conversation.
Write in the user's language and voice. Return only one short plain-text line (at most 120 characters).
Do not answer, use tools, issue commands, grant permissions, or invent a new task.
If the next message is unclear or the work is complete, return NONE.`

function preview(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || text.length > 160 || /^NONE[.!。]?$/i.test(text) || /^[/@$#`]/.test(text) ||
      /[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]|\[\[/.test(text)) return null
  return text
}

interface Sample {
  owner: CodexPredictionRequest
  cancelled: boolean
  requestId?: string
}

/** One sample at a time on this desktop connection. Never use turn/start as a fallback. */
export class CodexPredictions {
  private active?: Sample
  private attempted?: string
  private unsupported = false

  constructor(private readonly state: ConversationSnapshot, private readonly call: (method: string, params: CodexRpc) => Promise<CodexRpc>) {}

  reset(): void {
    this.state.codexPredictionTurnId = undefined
    if (this.active) this.cancel(this.active)
  }

  observe({ method, params }: CodexRpc): void {
    if (method === 'thread/sample/textDelta') {
      // The native bridge owns RPC IDs. Only its JanusX sample can be cancelled, never a TUI request.
      const sample = this.active
      if (sample && !sample.requestId && typeof params?.requestId === 'string' && params.requestId.startsWith('janusx:')) {
        sample.requestId = params.requestId
        if (sample.cancelled) this.stop(params.requestId)
      }
      return
    }
    if (!this.state.threadId || params?.threadId !== this.state.threadId) return
    if (method === 'turn/started') this.reset()
    if (method === 'turn/completed' && this.state.turnId && params.turn?.id === this.state.turnId) {
      this.state.codexPredictionTurnId = params.turn.status === 'completed' && !params.turn.error && this.state.mode === 'conversation'
        ? this.state.turnId : undefined
    }
  }

  private stop(requestId: string): void {
    void this.call('thread/sample/cancel', { requestId }).catch(() => {})
  }

  private cancel(sample: Sample): void {
    if (sample.cancelled) return
    sample.cancelled = true
    if (sample.requestId) this.stop(sample.requestId)
  }

  private current(owner: CodexPredictionRequest): boolean {
    const s = this.state
    return s.mode === 'conversation' && s.connection === 'ready' && !!s.threadId && s.threadId === owner.threadId &&
      !!owner.turnId && owner.turnId === s.codexPredictionTurnId && owner.controlEpoch === s.controlEpoch &&
      !s.turnId && !s.submitting && !s.settingsUpdating && !s.needsTerminal && !s.approvals.length && !s.questions?.length && !s.error
  }

  async request(owner: CodexPredictionRequest): Promise<string | null> {
    if (owner?.action === 'cancel') {
      const active = this.active
      if (active && active.owner.threadId === owner.threadId && active.owner.turnId === owner.turnId &&
          active.owner.controlEpoch === owner.controlEpoch) this.cancel(active)
      return null
    }
    if (owner?.action !== 'predict' || this.unsupported || this.active || !this.current(owner) || this.attempted === owner.turnId) return null
    const sample: Sample = { owner, cancelled: false }
    this.active = sample
    this.attempted = owner.turnId
    try {
      const result = await this.call('thread/sample', {
        threadId: owner.threadId, expectedTurnId: owner.turnId, prompt, disableMcp: true, stream: true, interruptOnCancel: true,
      })
      return !sample.cancelled && this.current(owner) && result.sourceTurnId === owner.turnId ? preview(result.text) : null
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === -32601) this.unsupported = true
      return null
    } finally {
      this.active = undefined
    }
  }
}
