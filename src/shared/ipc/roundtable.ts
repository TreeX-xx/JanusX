import type { RoundtableEventEnvelope, RoundtableState, RoundtableWorkspaceResource } from '../roundtable/events'
export interface RoundtableStartInput { prompt: string; workspaceResources?: RoundtableWorkspaceResource[]; toolTimeoutMs?: number; returnOnStart?: boolean }

export const ROUNDTABLE_CHANNELS = {
  start: 'roundtable:start', advance: 'roundtable:advance', end: 'roundtable:end', state: 'roundtable:state', restore: 'roundtable:restore', export: 'roundtable:export', event: 'roundtable:event',
  bundleBuild: 'roundtable:bundle-build', bundleApply: 'roundtable:bundle-apply',
} as const

export interface RoundtableAPI {
  start(input: RoundtableStartInput): Promise<RoundtableState>
  advance(sessionId: string, input?: string, requestId?: string): Promise<RoundtableState>
  end(sessionId: string): Promise<RoundtableState>
  getState(sessionId: string): Promise<RoundtableState | null>
  restore(sessionId: string): Promise<RoundtableState | null>
  export(sessionId: string): Promise<string>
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
