// Engine-owned implementation. See weave:agent-superagent-recovery
export * from '@janus-agent/janus-agent/superagent/contracts/conversation-display'
import { supportsConversation as engineSupportsConversation } from '@janus-agent/janus-agent/superagent/contracts/conversation-display'
import { runtimeCapability } from './runtime/capabilities'
import type { ConversationSubagent } from './conversation-subagents'
import type { ConversationSnapshot as EngineSnapshot, ConversationItem as EngineItem, ConversationCommand, ConversationEngine } from '@janus-agent/janus-agent/superagent/contracts/conversation-display'

export type ConversationItem = EngineItem & {
  /** Structured live Codex replies, before the native adapter flattens them for history. */
  questionReplies?: Array<{ questionItemId: string; question: string; answer: string }>
  /** Earlier bodies are available through the native text reader. */
  deferred?: boolean
  /** A run of successful activities, anchored at its first native item. */
  archivedCount?: number
}

export const CLAUDE_CLEAR_COMMANDS: readonly string[] = ['clear', 'new']

export type CodexUpdateChoice = 'update' | 'skip' | 'dismiss'
export interface CodexUpdatePrompt {
  id: string
  versions?: { current: string; latest: string }
  choice?: CodexUpdateChoice
}
export type CodexUpdateCommand = { type: 'codexUpdate'; promptId: string; choice: CodexUpdateChoice; controlEpoch: number }
export type AgyModeCommand = { type: 'agyMode'; value: string; controlEpoch: number }
export const AGY_OAUTH_METHODS = ['oauth-personal', 'oauth-business'] as const
export type AgyOAuthMethod = typeof AGY_OAUTH_METHODS[number]
export type AgyAuthCommand = { type: 'agyAuth'; controlEpoch: number } & (
  { action: 'signIn'; method: AgyOAuthMethod } | { action: 'retry' | 'cancel' }
)
export interface AgyAuthState {
  status: 'required' | 'signing-in'
  methods: AgyOAuthMethod[]
  failed?: boolean
}
export type DesktopConversationCommand = ConversationCommand | CodexUpdateCommand | AgyModeCommand | AgyAuthCommand
export interface AgyNativeUsage {
  observedAt: number
  plan?: string
  buckets: Array<{ id: string; fraction?: number; amount?: number; reset?: string }>
  cost?: { totalUsd: number; subagentUsd?: number; estimated: boolean }
}
export type ConversationSnapshot = Omit<EngineSnapshot, 'approvals' | 'items'> & {
  subagents?: ConversationSubagent[]
  items: ConversationItem[]
  approvals: Array<EngineSnapshot['approvals'][number] & { toolName?: string }>
  /** Recent native failures and stops survive coalesced snapshots and pane remounts. */
  unsuccessfulTurns?: { threadId: string; ids: string[] }
  /** Live completed Codex turn only. A preview never becomes part of the snapshot. */
  codexPredictionTurnId?: string
  codexUpdatePrompt?: CodexUpdatePrompt
  agyMode?: { value: string; options: Array<{ id: string; name: string }> }
  agyAuth?: AgyAuthState
  agyStopping?: boolean
  agyUsage?: AgyNativeUsage
}

export function recordUnsuccessfulTurn(state: ConversationSnapshot, turnId: string | null | undefined): void {
  if (!state.threadId || typeof turnId !== 'string' || !turnId) return
  const ids = state.unsuccessfulTurns?.threadId === state.threadId ? state.unsuccessfulTurns.ids : []
  if (!ids.includes(turnId)) state.unsuccessfulTurns = { threadId: state.threadId, ids: [...ids, turnId].slice(-500) }
}

/** Desktop adapters have narrower platform support than the engine contracts. */
export function supportsConversation(engine: string, platform?: string): engine is ConversationEngine {
  if (platform === undefined) return engineSupportsConversation(engine)
  return runtimeCapability('conversation', engine, { kind: 'local', platform: platform === 'win32' || platform === 'darwin' || platform === 'linux' ? platform : null }).status === 'available'
}
