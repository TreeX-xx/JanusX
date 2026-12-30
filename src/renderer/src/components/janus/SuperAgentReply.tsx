import { useId, type ReactNode } from 'react'
import { useHistoryDisclosure } from '../chat/VirtualHistory'
import { ChevronRight } from 'lucide-react'
import { JanusIcon } from '../ui/JanusIcon'
import { useTranslation } from 'react-i18next'
import type { JanusChatMessage, PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'
import type { WorkflowView } from './useSuperAgentWorkFeed'

/** Let the available composer width determine where the preview wraps. */
export function replyPreview(text: string) {
  const preview = text.trimStart().slice(0, 1200).split(/\r?\n/)
    .map(line => line.trim().replace(/^#+\s+|\*\*/g, '').replace(/^```.*$/, '').trim())
    .filter(Boolean).join(' ')
  return preview.length > 480 ? preview.slice(0, 479) + '…' : preview
}

/** Topic creation order is independent of reply order. Reports have their own cards. */
export function latestSuperAgentReply(conversations: { messages: JanusChatMessage[] }[]) {
  let latest: JanusChatMessage | undefined
  for (const { messages } of conversations) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]
      if (message.role !== 'assistant' || message.workerReportId || message.id.startsWith('worker-report:') ||
        (!message.content.trim() && !message.timeline?.weaveReceipt)) continue
      if (!latest || message.timestamp >= latest.timestamp) latest = message
      break
    }
  }
  return latest
}

/** Consecutive inputs (including steering) share the reply that follows them. */
export function messageRounds(messages: JanusChatMessage[]) {
  const rounds = new Map<string, { id: string; inputIds: string[] }>()
  let round: { id: string; inputIds: string[] } | undefined, answered = false
  for (const message of messages) {
    if (message.workerReportId || message.id.startsWith('worker-report:')) continue
    if (message.role === 'user') {
      if (!round || answered) round = { id: message.id, inputIds: [] }
      round.inputIds.push(message.id); answered = false
    } else answered = true
    if (round) rounds.set(message.id, round)
  }
  return rounds
}

/** Resolve against full conversations before paging, joining inspections or
 * splitting forks. The rendered slices retain the original message objects. */
export function placeWorkflowPlans(flows: WorkflowView[], root: { conversationId: string; messages: JanusChatMessage[] },
  topics: PersistedJanusConversation[]) {
  const byMessage = new Map<JanusChatMessage, WorkflowView[]>()
  const history: WorkflowView[] = [], pending: WorkflowView[] = []
  const conversations = new Map(topics.map(topic => [topic.id, topic.messages]))
  conversations.set(root.conversationId, root.messages)
  const anchors = new Map<string, Map<string, { input: JanusChatMessage; reply?: JanusChatMessage }>>()
  for (const flow of flows) {
    const messages = conversations.get(flow.conversationId)
    if (!messages) continue
    let index = anchors.get(flow.conversationId)
    if (!index) {
      index = new Map()
      anchors.set(flow.conversationId, index)
      const rounds = messageRounds(messages)
      for (const message of messages) {
        if (message.role === 'user') index.set(message.id, { input: message })
        else for (const id of rounds.get(message.id)?.inputIds ?? []) {
          const entry = index.get(id)
          if (entry) entry.reply = message
        }
      }
    }
    const entry = flow.sourceEventId && index.get(flow.sourceEventId)
    if (!entry || (entry.input.workspaceId && entry.input.workspaceId !== flow.workspaceId)) {
      if (flow.state === 'completed' || flow.state === 'stopped') history.push(flow)
      else pending.push(flow)
      continue
    }
    const anchor = entry.reply ?? entry.input
    const plans = byMessage.get(anchor) ?? []
    plans.push(flow)
    byMessage.set(anchor, plans)
  }
  return { byMessage, history, pending }
}

export function SuperAgentAuthor() {
  return <strong className="superagent-reply-author"><JanusIcon />SuperAgent</strong>
}

export function SuperAgentReply({ enabled, latest, summary, children }: { enabled: boolean; latest: boolean; summary: string; children: ReactNode }) {
  const [open, setExpanded] = useHistoryDisclosure('reply', latest), { t } = useTranslation('janus')
  const bodyId = useId()
  if (!enabled) return children
  return <details className="superagent-reply" open={open}>
    <summary aria-expanded={open} aria-controls={bodyId} onClick={event => { event.preventDefault(); setExpanded(!open) }}>
      <SuperAgentAuthor />
      <span className="superagent-reply-label">{t(latest ? 'superagent.latestReply' : 'superagent.historyReply')}</span>
      <ChevronRight className="superagent-reply-chevron" size={13} aria-hidden="true" />
      <span className="superagent-reply-preview" aria-hidden="true">{summary.replace(/\s+/g, ' ').slice(0, 120)}</span>
      <span className="superagent-reply-action">{t(open ? 'superagent.collapseReply' : 'superagent.expandReply')}</span>
    </summary><div id={bodyId} aria-hidden={!open} {...(!open ? { inert: '' } : {})}>{children}</div>
  </details>
}
