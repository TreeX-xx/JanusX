import type { RoundtableExportFormat } from '../roundtable/export'
import type { RoundtableAdvanceOptions, RoundtableEventEnvelope, RoundtableState, RoundtableWorkspaceResource } from '../roundtable/events'
export interface RoundtableStartInput { prompt: string; workspaceResources?: RoundtableWorkspaceResource[]; toolTimeoutMs?: number; returnOnStart?: boolean; requestId?: string }
export interface RoundtableMeetingEntry { sessionId: string; topic: string; updatedAt: number }

export const ROUNDTABLE_CHANNELS = {
  start: 'roundtable:start', advance: 'roundtable:advance', end: 'roundtable:end', state: 'roundtable:state', restore: 'roundtable:restore', export: 'roundtable:export', event: 'roundtable:event',
  bundleBuild: 'roundtable:bundle-build', bundleApply: 'roundtable:bundle-apply',
  adopt: 'roundtable:adopt', eventsSince: 'roundtable:events-since',
  listMeetings: 'roundtable:list-meetings',
} as const

export interface RoundtableAPI {
  listMeetings(): Promise<RoundtableMeetingEntry[]>
  start(input: RoundtableStartInput): Promise<RoundtableState>
  advance(sessionId: string, input?: string, requestId?: string, options?: RoundtableAdvanceOptions): Promise<RoundtableState>
  /** Available on desktop bridges with journal replay and user decisions. */
  adopt?(sessionId: string, factId: string): Promise<RoundtableState>
  eventsSince?(sessionId: string, after: number): Promise<RoundtableEventEnvelope[]>
  end(sessionId: string): Promise<RoundtableState>
  getState(sessionId: string): Promise<RoundtableState | null>
  restore(sessionId: string): Promise<RoundtableState | null>
  export(sessionId: string, format?: RoundtableExportFormat): Promise<string>
  /** Native artifact proposal (S5); diagnostic-laden results must not be applied. */
  buildBundle(
    sessionId: string,
    input: {
      factIds?: string[]
      repoId: string
      root?: string
      bundleId?: string
      revision?: number
      parentUri?: string
      excluded?: Array<{ factId: string; reason: string }>
    },
  ): Promise<{ bundle: unknown; diagnostics: Array<{ code: string; message: string; path?: string }>; snapshotHash: string }>
  applyBundle(root: string, bundle: unknown, reason: string): Promise<{ txId: string; applied: Array<{ operationId: string; relPath?: string }> }>
  onEvent(callback: (event: RoundtableEventEnvelope) => void): () => void
}
