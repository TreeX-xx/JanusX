// weave:agent-superagent-long-context
import { estimateContextTokens } from '@janus-agent/chat-core'
import type { TopicRouteRequest } from '../../../shared/conversation-topics'

// Classification runs before the managed session. Bound the entire auxiliary
// input, including framing, rather than multiplying a per-message limit by the
// number of branches. Never abbreviate the current request or drop a target.
const routingBudget = 8192
export function routingPrompt(system: string, input: unknown): string | undefined {
  const prompt = JSON.stringify(input)
  if (prompt.length > routingBudget * 4) return
  return estimateContextTokens(JSON.stringify([system, prompt])) <= routingBudget ? prompt : undefined
}

function excerpt(text: string, size: number) {
  if (text.length <= size) return text
  const head = Math.floor(size / 3)
  const tail = text.length - (size - head)
  return (
    text.slice(0, head).replace(/[\uD800-\uDBFF]$/, '') + '\n…\n' + text.slice(tail).replace(/^[\uDC00-\uDFFF]/, '')
  )
}

export function topicRoutingPrompt(system: string, request: TopicRouteRequest) {
  if (!routingPrompt(system, { text: request.text })) return
  for (const [count, size] of [
    [6, 2400],
    [6, 900],
    [4, 420],
    [2, 256],
    [2, 100],
  ]) {
    const recent = (rows: NonNullable<TopicRouteRequest['context']>) =>
      rows.slice(-count).map((row) => ({
        role: row.role,
        content: excerpt(String(row.content), size),
      }))
    const prompt = routingPrompt(system, {
      text: request.text,
      context: request.context && recent(request.context),
      candidates: request.candidates.map((c) => ({
        id: c.id,
        title: c.title.slice(0, 160),
        messages: recent(c.messages),
      })),
    })
    if (prompt) return prompt
  }
}
