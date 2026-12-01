import type { ConversationEngine } from '../../../shared/conversation-display'
import type { ConversationHistoryItem } from '../../../shared/conversation-history'
import { groupWorkOutput } from '../../../shared/work-output'
import { codexBrowserCompletion } from '../components/chat/ConversationBrowserCompletion'

export interface HistoryRow {
  key: string
  items: ConversationHistoryItem[]
  process: boolean
  endsTurn: boolean
  planDocument?: ConversationHistoryItem
}

function isProcess(item: ConversationHistoryItem, engine: ConversationEngine) {
  if (item.type === 'agentMessage') return item.phase === 'commentary' && !codexBrowserCompletion(item, engine)
  return !['userMessage', 'plan', 'error', 'turnError'].includes(item.type)
}

/** A native item remains a valid reading anchor even when its whole activity group is folded. */
export function conversationHistoryRows(items: ConversationHistoryItem[], engine: ConversationEngine, retainedRows: ReadonlyMap<string, unknown>) {
  const footers = new Map<string, ConversationHistoryItem>()
  const documents = new Map<string, ConversationHistoryItem>()
  for (const item of items) {
    if (item.type !== 'plan') footers.set(item.turnId, item)
    else {
      if (item.text || item.truncated) documents.set(item.turnId, item)
      // Keep a place for the attachment even in a page containing only this turn's plan.
      if (!footers.has(item.turnId)) footers.set(item.turnId, item)
    }
  }

  const rowForItem = new Map<string, string>()
  const output = items.filter(item => item.type !== 'plan' || footers.get(item.turnId) === item)
  const groups = groupWorkOutput(output, item => isProcess(item, engine), item => item.turnId)
  const rows: HistoryRow[] = groups.map(group => {
    // Extending a partial group at either page edge preserves its disclosure and virtual row.
    const key = group.items.find(item => retainedRows.has(item.id))?.id ?? group.items[0].id
    const turnId = group.items[0].turnId
    const endsTurn = group.items.at(-1) === footers.get(turnId)
    for (const item of group.items) rowForItem.set(item.id, key)
    return { ...group, key, endsTurn, planDocument: endsTurn ? documents.get(turnId) : undefined }
  })
  for (const item of items) {
    if (item.type === 'plan') rowForItem.set(item.id, rowForItem.get(footers.get(item.turnId)!.id)!)
  }
  return { rows, rowForItem }
}
