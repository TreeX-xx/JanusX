// Native text deltas only, independent of the usage ledger. See weave:terminal-usage-footer.
import type { OutputSpeedReading } from '../../shared/ipc/terminal'
import type { ConversationSnapshot } from '../../shared/conversation-display'

const WINDOW_MS = 3000
const IDLE_MS = 2000
const HOLD_MS = 3000
const UPDATE_MS = 500
const MIN_SAMPLE_MS = 250
const MAX_PREFIX = 4096

// Load once on the first turn. The local o200k vocabulary is a proxy for
// providers with private tokenizers, so both adapters label rates as estimates.
let encoding: typeof import('gpt-tokenizer') | undefined
let loading: Promise<void> | undefined
export function prepareOutputCounter() {
  return loading ??= import('gpt-tokenizer').then(module => {
    module.setMergeCacheSize(0)
    encoding = module
  }).catch(() => { /* An unavailable estimate must never interrupt a reply. */ })
}

type Sample = { at: number; count: number }
type Identity = Pick<ConversationSnapshot, 'threadId' | 'model' | 'turnId' | 'connection' | 'approvals'>

function rate(tokens: number, ms: number) {
  return ms >= MIN_SAMPLE_MS && tokens > 0 ? tokens * 1000 / ms : undefined
}

/** One per native controller. Background turns accumulate without a timer or IPC. */
export class OutputSpeed {
  private thread?: string | null
  private model?: string | null
  private turn?: string | null
  private counter?: ReturnType<typeof import('gpt-tokenizer').createIncrementalCounter>
  private chars = 0
  private samples: Sample[] = []
  private tokens = 0
  private elapsed = 0
  private previous?: number
  private holdUntil = 0
  private listener?: (speed: OutputSpeedReading) => void
  private updateTimer?: ReturnType<typeof setTimeout>
  private expiryTimer?: ReturnType<typeof setTimeout>
  private published = -Infinity

  watch(listener?: (speed: OutputSpeedReading) => void) {
    this.listener = listener
    this.publish()
  }

  sync({ threadId, model, turnId, connection, approvals }: Identity) {
    if (connection === 'closed' || connection === 'disconnected') turnId = null
    if (approvals.length) this.pause()
    const changed = this.thread !== threadId || this.model !== model
    if (!changed && this.turn === turnId) return
    if (changed) this.previous = undefined
    this.thread = threadId
    this.model = model
    this.turn = turnId
    this.clearTurn()
    if (turnId) void prepareOutputCounter()
    this.publish()
  }

  text(delta: string) {
    if (!this.turn || !delta) return
    const at = performance.now()
    const last = this.samples.at(-1)
    // A transcript replay or a single huge buffered payload has no usable timing.
    if (delta.length > MAX_PREFIX) { this.pause(); return }
    if (last && at - last.at >= IDLE_MS) this.endSegment()
    // The first delivery can race the lazy vocabulary import.
    if (!encoding) {
      this.samples = [{ at, count: 0 }]
      return
    }
    // Limit the prefix retained for merges across split words, including long code blocks.
    if (this.chars + delta.length > MAX_PREFIX) this.resetCounter()
    let added: number
    try {
      const counter = this.counter ??= encoding.createIncrementalCounter({ disallowedSpecial: new Set() })
      const before = counter.count()
      added = counter.append(delta) - before
    } catch {
      this.pause()
      return
    }
    this.chars += delta.length
    const prior = this.samples.at(-1)
    const sample = { at, count: prior ? prior.count + added : 0 }
    // The first delivery establishes a baseline. Coalesce very fast bursts.
    if (this.samples.length > 1 && at - this.samples[this.samples.length - 2].at < 100) {
      this.samples.pop()
    }
    this.samples.push(sample)
    if (!prior) return
    this.tokens += added
    this.elapsed += at - prior.at
    while (this.samples.length > 2 && this.samples[1].at <= at - WINDOW_MS) this.samples.shift()
    if (!this.listener || this.updateTimer) return
    const remaining = this.published + UPDATE_MS - at
    if (remaining <= 0) this.publish()
    else this.updateTimer = setTimeout(() => this.publish(), Math.ceil(remaining))
  }

  pause() {
    if (!this.samples.length && !this.counter) return
    this.endSegment()
    this.publish()
  }

  finish(completed: boolean) {
    if (!this.turn) return
    const last = this.samples.at(-1)
    const now = performance.now()
    if (completed) this.previous = rate(this.tokens, this.elapsed)
    this.turn = null
    this.clearTurn()
    if (completed && this.previous && last && now - last.at < IDLE_MS) this.holdUntil = now + HOLD_MS
    this.publish()
  }

  private resetCounter() {
    this.counter = undefined
    this.chars = 0
  }

  private endSegment() {
    this.samples = []
    this.resetCounter()
  }

  private clearTurn() {
    this.endSegment()
    this.tokens = this.elapsed = this.holdUntil = 0
  }

  private publish() {
    clearTimeout(this.updateTimer)
    clearTimeout(this.expiryTimer)
    this.updateTimer = this.expiryTimer = undefined
    if (!this.listener) return
    const now = performance.now()
    this.published = now
    const first = this.samples[0]
    const last = this.samples.at(-1)
    const reading: OutputSpeedReading = { previous: this.previous, current: rate(this.tokens, this.elapsed) }
    if (last && last.at + IDLE_MS > now) {
      reading.live = rate(last.count - first.count, last.at - first.at)
      this.expiryTimer = setTimeout(() => this.publish(), Math.ceil(last.at + IDLE_MS - now))
    } else if (this.holdUntil > now) {
      reading.recent = true
      this.expiryTimer = setTimeout(() => this.publish(), Math.ceil(this.holdUntil - now))
    } else this.endSegment()
    this.listener(reading)
  }
}
