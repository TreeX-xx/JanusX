/** Native session usage, normalized to exclusive fresh input/cache/output counts. */
export type UsageEngine = 'claude' | 'codex' | 'opencode' | 'janus' | 'pi' | 'dsh' | 'agy'
export interface UsageTokens {
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  /** Verified one-hour portion of total writes; the rest used the five-minute rate. */
  cacheWrite1hTokens?: number
  totalTokens: number
}
export interface UsageEvent extends UsageTokens {
  id: string
  at?: number
  model?: string
  /** Earlier Claude blocks with identical input/cache counts, for repairing old bookings. */
  partialOutputs?: Array<{ at: number; outputTokens: number }>
}
export interface UsageRequest extends UsageTokens { model: string }
/** Missing request details invalidate the sample containing this emission. */
export interface PricingEvidence { at: number; request?: UsageRequest }
export interface UsageObservation {
  engine: UsageEngine
  namespace: string
  sessionId: string
  collectedAt: number
  mode: 'events' | 'cumulative'
  events?: UsageEvent[]
  counters?: UsageTokens
  model?: string
  sourceIdentity?: string
  sourceSize?: number
  sourceHash?: string
  sourcePrefixHash?: string
  modelChangedAt?: number
  pricingEvidence?: PricingEvidence[]
  /** A source failure is visible but never advances accounting state. */
  issue?: string
}
export interface UsageRecord extends UsageTokens {
  id: string
  /** Native event identity for precise metadata enrichment on future replays. */
  eventId?: string
  engine: UsageEngine
  sessionId: string
  at: number
  intervalStart?: number
  timeBasis: 'event' | 'sample'
  model?: string
  /** Reconciled subdivisions of this booking, used only for pricing. */
  pricingRequests?: UsageRequest[]
}
export interface UsageSessionStatus {
  engine: UsageEngine
  sessionId: string
  coverageStart: number
  updatedAt: number
  issue?: string
}
export interface UsageLedgerQuery {
  start: number
  end: number
  engine?: UsageEngine
  groupBy?: 'local-day'
  offset?: number
  limit?: number
  throughId?: number
}
export interface UsageLedgerPage {
  dailyTotals?: Array<{ at: number; totalTokens: number }>
  records: UsageRecord[]
  sessions: UsageSessionStatus[]
  nextOffset?: number
  throughId?: number
  error?: string
  warning?: string
  coverageStart?: number
  hasIssues?: boolean
}
export interface UsageSourceCheckpoint {
  mode?: 'events' | 'cumulative'
  sourceIdentity?: string
  sourceSize?: number
  sourceHash?: string
  updatedAt: number
  model?: string
}
