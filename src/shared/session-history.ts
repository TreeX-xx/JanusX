import { SESSION_PAGE_SIZE, type AgentSessionSummary, type SessionHistoryPage, type SessionHistoryRequest } from './ipc/session'
import { withinRuntimePath } from './runtime/path-identity'

// Note: .agents/notes/sessions/records/session-open-stall.md
export function selectSessionHistory<T extends AgentSessionSummary>(
  records: Iterable<T>, request: SessionHistoryRequest, revision: number, summarize: (record: T) => AgentSessionSummary,
): SessionHistoryPage {
  const { filter } = request
  const search = filter.search?.trim().toLowerCase()
  const counts = { all: 0, archived: 0 }
  const matches: T[] = []
  for (const record of records) {
    if (record.archived) counts.archived++
    else counts.all++
    if (filter.archivedOnly ? !record.archived : record.archived && !filter.includeArchived) continue
    if (filter.workspaceId && record.workspaceId !== filter.workspaceId) continue
    if (filter.cwd && !withinRuntimePath(record.cwd, filter.cwd)) continue
    if (filter.engine && record.engine !== filter.engine) continue
    if (search && ![record.title, record.firstPrompt, record.engine, record.cwd, record.branch]
      .some(field => field?.toLowerCase().includes(search))
      && !summarize(record).conversationPreview?.replace(/\s+/g, ' ').toLowerCase().includes(search)) continue
    matches.push(record)
  }
  matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const start = Math.max(0, Math.trunc(request.offset ?? 0))
  const end = start + Math.max(1, Math.trunc(request.limit) || SESSION_PAGE_SIZE)
  // An insert, removal or reorder invalidates the old offset. Replace the
  // entire visible prefix from this snapshot so pages never skip or repeat a row.
  const offset = revision === request.revision ? start : 0
  return { sessions: matches.slice(offset, end).map(summarize), total: matches.length, counts, offset, revision }
}
