// weave:agent-superagent-long-context
import { ManagedChatSession as EngineSession, contextTokenBudget, estimateContextTokens, remainingContextTokens, type ChatContextCheckpoint } from '@janus-agent/chat-core'
export type { NoteEvidence } from '@janus-agent/chat-core'

// A model switch discards native state. A bounded, text-only host handoff may
// survive exactly one epoch change. beginTurn still verifies the prefix hash.
export function checkpointForModelChange(
  previous: ChatContextCheckpoint | undefined,
  epoch: number,
  scopeAt: (epoch: number) => string,
  model: Parameters<typeof contextTokenBudget>[0],
): ChatContextCheckpoint | undefined {
  if (!previous || !Number.isSafeInteger(epoch) || epoch <= 0 || previous.scopeKey !== scopeAt(epoch - 1) || typeof previous.summary !== 'string') return
  const limit = Math.min(4096, Math.floor(contextTokenBudget(model) * 0.2))
  if (estimateContextTokens(JSON.stringify(previous.summary)) > limit) return
  return { ...previous, scopeKey: scopeAt(epoch) }
}

/** Measure the final view, including injected evidence. Leave framing space for the call and reply. */
export class ManagedChatSession extends EngineSession {
  remaining = 0
  toolRoom = 0
  private inputBudget = 0
  private reserveToolPages = false
  private requested = false
  private compacted = false

  startRecall(enabled = true) {
    this.reserveToolPages = enabled
    this.requested = this.compacted = false
    this.remaining = this.toolRoom = this.inputBudget = 0
  }

  nativeCompacted() {
    this.compacted = true
    this.requested = false
  }

  requestCompaction() {
    if (this.compacted || this.requested) return 'already handled'
    if (!this.inputBudget || this.remaining > this.inputBudget * 0.4) return 'sufficient space'
    this.requested = true
    return 'queued for the next model step'
  }

  override async maybeCompact(...[messages, options, summarize, signal]: Parameters<EngineSession['maybeCompact']>) {
    const requested = this.requested
    this.requested = false
    const settings = { ...options, reserveToolPages: this.reserveToolPages }
    const changed = await super.maybeCompact(
      messages,
      requested && !options.force ? { ...settings, force: true, keepRecentUnits: 2 } : settings,
      summarize,
      signal,
    )
    if (changed || requested) this.compacted = true
    return changed
  }

  override buildContext(...[messages, options = {}]: Parameters<EngineSession['buildContext']>) {
    const settings = { ...options, reserveToolPages: this.reserveToolPages }
    const view = super.buildContext(messages, settings)
    this.inputBudget = contextTokenBudget(options.model, options.toolTokens)
    this.remaining = remainingContextTokens(options.model ?? {}, view, options.toolTokens)
    // Avoid spending a small window's whole remainder on one generic result.
    this.toolRoom = Math.max(0, this.remaining - 256)
    if (this.reserveToolPages) this.toolRoom = Math.min(this.toolRoom, Math.floor(this.inputBudget * 0.2))
    options.onRemainingBudget?.(this.toolRoom)
    return view
  }
}
