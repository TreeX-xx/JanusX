import type { RoundtableFact, RoundtableState, RoundtableWorkspaceResource } from '../../../../shared/roundtable/events'

// Note: .agents/notes/workbench/ideas/roundtable-discussion-mode.md
export const meetingKey = 'janusx.roundtable.sessionId'
export const reminderKey = 'janusx.roundtable.waiting'
export const topicPrefix = 'janusx.roundtable.draft.topic'

export function saved(key: string, persistent = false): string | null {
  try { return (persistent ? localStorage : sessionStorage).getItem(key) } catch { return null }
}

export function save(key: string, value: string | null, persistent = false) {
  try {
    const storage = persistent ? localStorage : sessionStorage
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, value)
  } catch { /* Storage may be unavailable in a private window. */ }
}

export function savedObject<T>(key: string, persistent = false): T | null {
  try { return JSON.parse(saved(key, persistent) ?? 'null') as T | null } catch { return null }
}

export function openQuestions(state: RoundtableState) {
  return state.facts.filter(fact => fact.kind === 'question' && fact.status !== 'resolved' && fact.status !== 'rejected')
}

export function canAdopt(fact: RoundtableFact) {
  return (['decision', 'solution', 'action'].includes(fact.kind) || fact.kind === 'evidence' && fact.status === 'proposal')
    && ['proposal', 'pending-validation', 'confirmed'].includes(fact.status) && fact.sourceEventIds.length > 0
}

export interface RoundtableReminder { sessionId: string; questionId: string; text: string }
export function meetingReminder(state: RoundtableState | null): RoundtableReminder | null {
  const question = state?.phase === 'awaiting-user' && openQuestions(state)[0]
  return state?.sessionId && question ? { sessionId: state.sessionId, questionId: 'q-' + question.id, text: question.content } : null
}

export { meetingTopic } from '../../../../shared/roundtable/minutes'

export function workspaceDisplayName({ workspaceName, workspacePath, workspaceId }: RoundtableWorkspaceResource) {
  return workspaceName?.trim() || workspacePath?.split(/[\\/]/).filter(Boolean).pop() || workspaceId
}

export function roundOf(roundId: string) {
  return Number(/(?:^|-)round-(\d+)$/.exec(roundId)?.[1] ?? 1)
}

export const cardAnchor = (id: string) => 'roundtable-card-' + id
export const messageAnchor = (id: string) => 'roundtable-message-' + id
