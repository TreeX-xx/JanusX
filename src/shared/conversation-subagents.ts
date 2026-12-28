import type { ConversationHistoryRequest, ConversationHistoryResult } from './conversation-history'

/** The parent turn remains stable when a child receives additional turns. */
export interface ConversationSubagent {
  threadId: string
  parentTurnId: string
  title: string
  status: 'pending' | 'running' | 'waiting' | 'completed' | 'failed' | 'interrupted' | 'closed' | 'unknown'
}

export interface SubagentOwner {
  rootThreadId: string
  controlEpoch: number
  parentTurnId: string
  threadId: string
}

export interface SubagentTarget {
  mode: 'start' | 'steer'
  turnId: string
}

export type SubagentRequest = SubagentOwner & (
  | { type: 'read'; history: ConversationHistoryRequest }
  | { type: 'send'; target: SubagentTarget; text: string }
)

export type SubagentResult =
  | { type: 'history'; history: ConversationHistoryResult; target: SubagentTarget | null; status: ConversationSubagent['status']; readOnly?: boolean }
  | { type: 'sent'; turnId: string }
  | { type: 'blocked' | 'unknown' }
