import type { JanusChatMessage as Message, PersistedJanusConversation as Conversation } from '../../../../shared/ipc/janus-chat'
import { capabilityPromptParts } from '../../../../shared/conversation-capabilities'

// Message objects are immutable. Do not parse long reports on every keystroke
// or keep discarded transcripts alive for a second, persisted index.
const summaries = new WeakMap<Message, string>()
export function routingText(message: Message) {
  if (message.role === 'user') return capabilityPromptParts(message.content).text
  if (!message.id.startsWith('worker-report:')) return message.content
  const cached = summaries.get(message)
  if (cached) return cached
  const split = message.content.indexOf('\n\n')
  const header = split < 0 ? '' : message.content.slice(0, split)
  let value = message.content
  try {
    const doc = JSON.parse(split < 0 ? message.content : message.content.slice(split + 2))
    if (doc?.schema === 'janus-worker-report/1' && typeof doc.summary === 'string')
      value = header + '\n' + doc.summary
  } catch { /* Older reports are plain text. */ }
  value = value.slice(0, 360)
  summaries.set(message, value)
  return value
}

function latest(row: Conversation, matches: (m: Message) => boolean) {
  for (let i = row.messages.length - 1; i >= (row.topic?.fork?.start ?? 0); i--) {
    if (matches(row.messages[i])) return row.messages[i]
  }
}

const deliveries = new WeakMap<Conversation, Message | null>()
export function latestReport(row: Conversation) {
  const cached = deliveries.get(row)
  if (cached !== undefined) return cached ?? undefined
  const report = latest(row, m => m.role === 'assistant' && m.id.startsWith('worker-report:') &&
    !!m.workerReportId && m.workspaceId === row.topic?.workspaceId)
  deliveries.set(row, report ?? null)
  return report
}

export function eligibleTopic(row: Conversation) {
  const topic = row.topic
  return topic?.state === 'ready' && !topic.direct && !topic.inspect && !topic.waitFor && !topic.afterGroup &&
    !topic.resolvingWorkspace && !topic.diagnostic && !topic.inputs.some(i => i.state === 'paused' || i.state === 'failed')
}

export function hasSettledGroup(rows: Iterable<Conversation>, last?: Conversation) {
  const group = last?.topic?.fork?.id
  if (!group) return false
  let answered = 0
  for (const row of rows) {
    if (row.topic?.fork?.id !== group || !eligibleTopic(row) || row.topic.inputs.length) continue
    if (latestReport(row)) return true
    if (latest(row, m => m.role === 'assistant' && !!m.content.trim()) && ++answered >= 2) return true
  }
  return false
}

export function topicBrief(row: Conversation) {
  const report = latestReport(row)
  const lastUser = latest(row, m => m.role === 'user')
  const last = latest(row, () => true)
  const messages = [...new Set([lastUser, report, last])].filter((m): m is Message => !!m)
    .sort((a, b) => a.timestamp - b.timestamp)
    .map(m => ({ role: m.role, content: routingText(m).slice(0, 320) }))
  const label = row.topic?.inputs.length ? '[active] ' : report ? '[report] ' : '[recent] '
  return { id: row.id, title: label + row.title.slice(0, 120), messages }
}

// A worker finishing does not end the discussion. Keep the most recent
// parallel section intact and a small number of other delivered topics.
export function recentTopics(rows: Conversation[], last?: Conversation) {
  const group = last?.topic?.fork?.id
  const recent = new Set<Conversation>()
  const delivered: Conversation[] = []
  for (const row of rows) {
    if (!eligibleTopic(row) || row.topic?.inputs.length) continue
    if (group && row.topic?.fork?.id === group) recent.add(row)
    else if (latestReport(row)) delivered.push(row)
  }
  delivered.sort((a,b) => latestReport(b)!.timestamp - latestReport(a)!.timestamp)
  for (const row of delivered.slice(0, 3)) recent.add(row)
  return recent
}
