import type { ConversationEngine, ConversationItem } from '../../../shared/conversation-display'
import { conversationOutputGroups, isFinalAnswer } from '../../../shared/conversation-output'
import { conversationFileChanges } from '../../../shared/conversation-file-changes'

export interface ConversationTurn {
  key: string
  items: ConversationItem[]
  active: boolean
  planDocument?: ConversationItem
  groups: ReturnType<typeof conversationOutputGroups>
  changes: ReturnType<typeof conversationFileChanges> extends Map<string, infer T> ? T | undefined : never
}

// IPC clones row objects. Compare values once at the boundary, then retain historical
// turn projections; streaming must not repeatedly tokenize every historical patch.
function equalValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && equalValue(left[key], right[key]))
}
export function createConversationTurns(engine?: ConversationEngine) {
  let previous = new Map<string, ConversationTurn>()
  return (items: ConversationItem[], activeTurn: string | null, planOnlyTurn?: string): ConversationTurn[] => {
    const grouped = new Map<string, ConversationItem[]>()
    for (const item of items) {
      const rows = grouped.get(item.turnId)
      if (rows) rows.push(item)
      else grouped.set(item.turnId, [item])
    }
    if (planOnlyTurn && !grouped.has(planOnlyTurn)) grouped.set(planOnlyTurn, [])
    const next = new Map<string, ConversationTurn>()
    for (const [key, rows] of grouped) {
      const old = previous.get(key), active = key === activeTurn
      if (old && old.active === active && equalValue(old.items, rows)) next.set(key, old)
      else {
        let planDocument: ConversationItem | undefined
        const output = rows.filter(item => {
          if (item.type !== 'plan') return true
          if (item.text) planDocument = item
          return false
        })
        const foldProgress = engine === 'codex' && !active && output.some(isFinalAnswer)
        next.set(key, { key, items: rows, active, planDocument, groups: conversationOutputGroups(output, activeTurn, foldProgress), changes: conversationFileChanges(rows).get(key) })
      }
    }
    previous = next
    return [...next.values()]
  }
}
