// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import { createHash } from 'node:crypto'
import type { ConversationItem } from '../../shared/conversation-display'
import type { ConversationHistoryRequest, ConversationHistoryResult, ConversationHistoryItem } from '../../shared/conversation-history'
import { readProjectedJsonl } from '../runtime-telemetry/projected-jsonl'
import { kernelMessagesFromRecords } from '../sessions/transcript-kernel'

type VisibleMessage = Pick<ConversationItem, 'id' | 'turnId' | 'type' | 'text' | 'truncated'>

// ACP events carry no persisted step ID. Resolve a live bookmark only when its
// visible contents and surrounding conversation identify one canonical step.
function nativeIndex(items: ConversationHistoryItem[], visible: VisibleMessage[], id: string, turnId?: string): number {
  const persisted = items.findIndex(item => item.id === id && (!turnId || item.turnId === turnId))
  if (persisted >= 0) return persisted
  const messages = visible.filter(item => item.type === 'userMessage' || item.type === 'agentMessage')
  const pos = messages.findIndex(item => item.id === id && (!turnId || item.turnId === turnId))
  if (pos < 0) return -1
  const matches = (i: number, j: number) => items[i]?.type === messages[j]?.type &&
    (messages[j].truncated ? items[i].text.startsWith(messages[j].text) : items[i].text === messages[j].text)
  let candidates = items.flatMap((_, i) => matches(i, pos) ? [i] : [])
  for (let d = 1; candidates.length > 1 && (pos - d >= 0 || pos + d < messages.length); d++) {
    candidates = candidates.filter(i => (pos < d || matches(i - d, pos - d)) &&
      (pos + d >= messages.length || matches(i + d, pos + d)))
  }
  return candidates.length === 1 ? candidates[0] : -1
}

export async function readAgyHistory(path: string, request: ConversationHistoryRequest, visible: VisibleMessage[] = []): Promise<ConversationHistoryResult> {
  const rows = await readProjectedJsonl(path, row => row.type === 'USER_INPUT' || row.type === 'PLANNER_RESPONSE')
  if (rows.size && !rows.completeBytes) throw new Error('Antigravity transcript is unreadable')
  const items: ConversationHistoryItem[] = []
  let turnId = 'step:0'
  for (const row of rows.values) {
    if (!Number.isSafeInteger(row.step_index) || Number(row.step_index) < 0) continue
    const message = kernelMessagesFromRecords([row], 'agy')[0]
    if (!message) continue
    const id = 'step:' + row.step_index
    if (message.role === 'user') turnId = id
    const text = message.text
    items.push({ id, turnId, text, textLength: text.length, status: 'completed', receivedAt: message.timestamp ? Date.parse(message.timestamp) : undefined,
      type: message.role === 'user' ? 'userMessage' : 'agentMessage' })
  }
  if (request.type === 'text') {
    const item = items[nativeIndex(items, visible, request.itemId, request.turnId)]
    if (!item) throw new Error('Antigravity history item is unavailable')
    const version = createHash('sha256').update(item.text).digest('hex')
    if (request.version && request.version !== version) throw new Error('Antigravity history changed')
    const offset = request.offset
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > item.text.length) throw new Error('Invalid Antigravity text offset')
    const end = Math.min(item.text.length, offset + 16_000)
    return { type: 'text', threadId: request.threadId, itemId: request.itemId, text: item.text.slice(offset, end), offset, version, total: item.text.length,
      previousOffset: offset ? Math.max(0, offset - 16_000) : null, nextOffset: end < item.text.length ? end : null }
  }
  const anchor = request.beforeItemId ? nativeIndex(items, visible, request.beforeItemId) : -1
  const start = request.cursor ? items.findIndex(row => row.id === request.cursor) : Math.max(0, (anchor >= 0 ? anchor + 1 : items.length) - 30)
  if (start < 0) throw new Error('Antigravity history cursor expired')
  const page = items.slice(start, start + 30).map(item => ({ ...item, text: item.text.slice(0, 5000), truncated: item.textLength > 5000 }))
  return { type: 'page', threadId: request.threadId, items: page, olderCursor: start ? items[Math.max(0, start - 30)].id : null,
    newerCursor: items[start + 30]?.id ?? null, anchorId: items[anchor]?.id }
}
