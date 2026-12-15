import type { ConversationItem, ConversationSnapshot } from '../../shared/conversation-display'
import { isFinalAnswer, isProgressMessage } from '../../shared/conversation-output'

// The native adapter evicts from the head at 500 items or 1M characters.
// Leave space for the next native item (32K text + 32K file receipts).
// See .agents/notes/workbench/long-session-performance.md
const MAX_ITEMS = 500
const MAX_CHARS = 1_000_000
const RECENT_ITEMS = 12
const TOOL_PREVIEW = 512
const tools = new Set(['commandExecution', 'reasoning', 'mcpToolCall', 'dynamicToolCall', 'functionCallOutput'])

/** Adapters without native tool paging cannot promise a full-text expansion.
 * At their existing limit, evict an old successful log before a reading anchor. */
export function trimConversationWindow(state: ConversationSnapshot) {
  const { items } = state
  if (items.length <= MAX_ITEMS) return
  const log = items.findIndex(completedLog)
  items.splice(log >= 0 && log < items.length - RECENT_ITEMS ? log : 0, 1)
  state.truncated = true
}

function size(item: ConversationItem) {
  return item.text.length + (item.files ?? []).reduce((n, file) => n + file.path.length + file.diff.length, 0)
}

function preview(text: string, limit: number) {
  const end = /[\uD800-\uDBFF]/.test(text[limit - 1]) ? limit - 1 : limit
  // A V8 substring can keep the entire native output alive.
  return Buffer.from(text.slice(0, end)).toString()
}

/** Reduce only the desktop projection. Native originals remain addressable by turn and item ID. */
export function compactCodexWindow(items: ConversationItem[]) {
  const older = items.length - RECENT_ITEMS
  if (older <= 0) return
  let chars = 0
  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    if (index < older && completedLog(item) && item.text.length > TOOL_PREVIEW) {
      item.text = preview(item.text, TOOL_PREVIEW)
      item.deferred = true
    }
    chars += size(item)
  }

  // Preserve file paths and the recent tail. Defer older large patches
  // before shortening completed replies. Never shorten prompts or live output here.
  const budget = MAX_CHARS - 64_000
  for (let i = 0; i < older && chars > budget; i++) {
    const item = items[i]
    if (item.type !== 'fileChange' || item.status !== 'completed' || !item.files) continue
    for (const file of item.files) {
      if (file.diff.length <= TOOL_PREVIEW) continue
      chars -= file.diff.length
      file.diff = preview(file.diff, TOOL_PREVIEW)
      chars += file.diff.length
      item.truncated = true
    }
  }
  for (let i = 0; i < older && chars > budget; i++) {
    const item = items[i]
    if (item.type !== 'agentMessage' || item.status !== 'completed' || item.images?.length || item.text.length <= 4000) continue
    chars -= item.text.length
    item.text = preview(item.text, 4000)
    chars += item.text.length
    item.truncated = true
    item.deferred = true
  }

  if (items.length < MAX_ITEMS) return
  // Only compact progress messages when an actual final answer is present.
  const answered = new Set(items.filter(isFinalAnswer).map(item => item.turnId))
  const canFold = (item: ConversationItem) => item.archivedCount || completedLog(item) ||
    (answered.has(item.turnId) && isProgressMessage(item))
  let write = 0
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const previous = items[write - 1]
    if (i < older && previous?.turnId === item.turnId && canFold(previous) && canFold(item)) {
      items[write - 1] = {
        id: previous.id, turnId: item.turnId, type: 'archivedWork', text: '', status: 'completed',
        activity: item.activity || previous.activity,
        archivedCount: (previous.archivedCount ?? 1) + (item.archivedCount ?? 1),
      }
    } else items[write++] = item
  }
  items.length = write
}

function completedLog(item: ConversationItem) {
  return item.status === 'completed' && !item.images?.length && !item.files?.length && tools.has(item.type)
}

/** Resumed pages bypass the native append path. Stop before losing the start of a turn when possible. */
export function prependCodexHistory(items: ConversationItem[], page: ConversationItem[]) {
  const seen = new Set(items.map(item => item.id))
  items.unshift(...page.filter(item => !seen.has(item.id) && !!seen.add(item.id)))
  compactCodexWindow(items)
  let chars = items.reduce((sum, item) => sum + size(item), 0)
  let start = 0
  while (items.length - start > MAX_ITEMS || chars > MAX_CHARS) chars -= size(items[start++])
  if (start === 0) return true
  const partial = items[start - 1].turnId
  const next = items.findIndex((item, i) => i >= start && item.turnId !== partial)
  items.splice(0, next < 0 ? start : next)
  return false
}
