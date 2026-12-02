import type { ChatToolTraceEntry } from '../../../../shared/ipc/llm'
import type { KnowledgeRecallTrace } from '../../../../shared/knowledge'
import type { ProductFileEntry } from '../../../../shared/product'
import type { ChatModelOption, JanusResourceController, Message, UseJanusChatReturn } from './useJanusChat'

// Temporary product scope: retain other view implementations without exposing them.
export const ISLAND_CHAT_ONLY = true

export type JanusIslandStage = 'collapsed' | 'peek' | 'expanded'
export type JanusExpandedView = 'monitor' | 'chat' | 'roundtable' | `extension:${string}/${string}`

export interface JanusIslandProps {
  /** Stationary titlebar slot outside the animated chat cluster. */
  dockHost?: HTMLElement | null
  stage?: JanusIslandStage
  onSingleActivate: () => void
  onDoubleActivate: () => void
  onDismiss: (reason?: 'outside') => void
  messages: Message[]
  pendingContent: string
  isStreaming: boolean
  error: string | null
  modelOptions: ChatModelOption[]
  activeModel: ChatModelOption | null
  modelNotice: string | null
  onChatSelectModel: (providerId: string, modelId: string) => void
  onChatSend: (text: string) => void
  onChatRewrite: (messageId: string, text: string) => void
  onChatStop: () => void
  onChatRetry: () => void
  onChatClear: () => void
  conversationController?: UseJanusChatReturn | null
  resourceController: JanusResourceController
  toolTraces?: ChatToolTraceEntry[]
  knowledgeTrace?: KnowledgeRecallTrace | null
  knowledgePeekActive?: boolean
  knowledgePeekEmpty?: boolean
  productNotice?: (ProductFileEntry & { noticeKind?: 'added' | 'modified' }) | null
  productFiles?: ProductFileEntry[]
  onOpenProductFile?: (relPath: string) => void
}

export type JanusParticle = { id: number; left: number; size: number; duration: number }
