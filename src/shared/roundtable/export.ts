import type { RoundtableState } from './events'
import { minutesForDelivery, minutesMarkdown } from './minutes'

export type RoundtableExportFormat = 'minutes' | 'record'

/**
 * The original API defaults to the traceable meeting record. The minutes format
 * serializes the same standalone document the reader can copy from the panel.
 */
export function exportRoundtableMarkdown(state: RoundtableState, format: RoundtableExportFormat = 'record', language = 'zh-CN'): string {
  if (format === 'minutes') {
    const document = minutesForDelivery(state, language)
    if (!document) throw new Error('The meeting has no minutes document yet')
    return minutesMarkdown(document)
  }
  const drafts = state.hostDrafts ?? []
  const synthesis = drafts.length ? drafts[drafts.length - 1] : undefined
  const conclusion = synthesis?.conclusion
    ?? state.facts.find((fact) => fact.kind === 'decision' && fact.status === 'confirmed')?.content
    ?? 'No confirmed conclusion.'
  const conflicts = synthesis?.conflicts ?? []
  const lines = [
    `# ${state.userInput ?? 'Roundtable session'}`, '',
    `Status: ${state.phase}`, `Round: ${state.roundNumber}`, '',
    '## Conclusion', conclusion, '',
    '## Decisions', ...state.facts.filter((fact) => fact.kind === 'decision').map((fact) => `- [${fact.status}] ${fact.content}`), '',
    '## Evidence', ...state.facts.filter((fact) => fact.kind === 'evidence').map((fact) => `- ${fact.content}`), '',
    '## Risks and Open Questions', ...state.facts.filter((fact) => fact.kind === 'risk' || fact.kind === 'question').map((fact) => `- [${fact.status}] ${fact.content}`), '',
    ...(conflicts.length ? ['## Conflicts', ...conflicts.map((item) => `- [${item.status}] ${item.topic}`), ''] : []),
    '## Actions', ...state.facts.filter((fact) => fact.kind === 'action').map((fact) => `- ${fact.content}`), '',
    ...(state.adoptions?.length ? ['## User adoptions', ...state.adoptions.map(item =>
      `- ${item.content} [${item.sourceEventIds.join(', ')}]`), ''] : []),
    ...((state.userMessages ?? []).some(message => message.questionId) ? ['## User answers', ...state.userMessages.filter(message => message.questionId)
      .map(message => `- [${message.questionId}] ${message.text} [${message.sourceEventId}]`), ''] : []),
    '## Source Index', ...state.eventIds.map((id) => `- ${id}`),
  ]
  return `${lines.join('\n')}\n`
}
