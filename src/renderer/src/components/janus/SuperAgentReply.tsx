import { useId, type ReactNode } from 'react'
import { useHistoryDisclosure } from '../chat/VirtualHistory'
import { ChevronRight } from 'lucide-react'
import { JanusIcon } from '../ui/JanusIcon'
import { useTranslation } from 'react-i18next'
import type { JanusChatMessage } from '../../../../shared/ipc/janus-chat'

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
      if (message.role !== 'assistant' || message.workerReportId || message.id.startsWith('worker-report:') || !message.content.trim()) continue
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
    if (message.id.startsWith('worker-report:')) continue
    if (message.role === 'user') {
      if (!round || answered) round = { id: message.id, inputIds: [] }
      round.inputIds.push(message.id); answered = false
    } else answered = true
    if (round) rounds.set(message.id, round)
  }
  return rounds
}

export function SuperAgentReply({ enabled, latest, summary, children }: { enabled: boolean; latest: boolean; summary: string; children: ReactNode }) {
  const [open, setExpanded] = useHistoryDisclosure('reply', latest), { t } = useTranslation('janus')
  const bodyId = useId()
  if (!enabled) return children
  return <details className="superagent-reply" open={open}>
    <summary aria-expanded={open} aria-controls={bodyId} onClick={event => { event.preventDefault(); setExpanded(!open) }}>
      <span className="superagent-reply-author"><JanusIcon size={15} />SuperAgent</span>
      <span className="superagent-reply-label">{t(latest ? 'superagent.latestReply' : 'superagent.historyReply')}</span>
      <ChevronRight className="superagent-reply-chevron" size={13} aria-hidden="true" />
      <span className="superagent-reply-preview" aria-hidden="true">{summary.replace(/\s+/g, ' ').slice(0, 120)}</span>
      <span className="superagent-reply-action">{t(open ? 'superagent.collapseReply' : 'superagent.expandReply')}</span>
    </summary><div id={bodyId} aria-hidden={!open} {...(!open ? { inert: '' } : {})}>{children}</div>
  </details>
}
