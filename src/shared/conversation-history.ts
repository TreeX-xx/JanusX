import type { ConversationHistoryPage as NativePage, ConversationHistoryText } from '@janus-agent/janus-agent/superagent/contracts/conversation-history'
import type { ConversationPlan } from './conversation-display'
import type { ConversationSubagent } from './conversation-subagents'

export * from '@janus-agent/janus-agent/superagent/contracts/conversation-history'

export type ConversationHistoryPage = NativePage & { plans?: ConversationPlan[]; subagents?: ConversationSubagent[] }
export type ConversationHistoryResult = ConversationHistoryPage | ConversationHistoryText
