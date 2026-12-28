import { createHash } from 'node:crypto'

const pageSize = 60
const textChunk = 16_000

/** Bookmarks use item identities so a new arrival cannot shift an older page. */
export function childHistory(items, request) {
  const { threadId } = request
  if (request.type === 'text') {
    const item = items.find(item => item.id === request.itemId && item.turnId === request.turnId)
    const { offset } = request
    if (!item || !Number.isSafeInteger(offset) || offset < 0 || offset > item.text.length) throw new Error('Invalid subagent text offset')
    const version = createHash('sha256').update(item.text).digest('hex')
    if (request.version && request.version !== version) throw new Error('Subagent history changed')
    const end = Math.min(item.text.length, offset + textChunk)
    return { type: 'text', threadId, itemId: item.id, text: item.text.slice(offset, end), offset, version, total: item.text.length,
      previousOffset: offset ? Math.max(0, offset - textChunk) : null, nextOffset: end < item.text.length ? end : null }
  }
  const cursor = request.cursor
  if (cursor && (typeof cursor !== 'string' || !/^[<>].+/.test(cursor))) throw new Error('Invalid subagent history cursor')
  const anchor = cursor?.slice(1) ?? request.beforeItemId
  const index = anchor ? items.findIndex(item => item.id === anchor) : items.length
  if (index < 0) throw new Error('Subagent history position changed')
  let end = cursor ? index : Math.min(items.length, index + 1)
  let start = Math.max(0, end - pageSize)
  if (cursor?.startsWith('>')) { start = index + 1; end = Math.min(items.length, start + pageSize) }
  const page = items.slice(start, end).map(item => ({
    ...item, text: item.text.slice(0, 4000), textLength: item.text.length, truncated: item.text.length > 4000 || item.truncated,
  }))
  return { type: 'page', threadId, items: page, anchorId: !cursor ? request.beforeItemId : undefined,
    olderCursor: page.length && start > 0 ? '<' + page[0].id : null,
    newerCursor: page.length && end < items.length ? '>' + page.at(-1).id : null }
}
