import type { RoundtableMinutesDocument, RoundtableState, RoundtableWorkspaceResource } from './events'

export const NO_CONCLUSION = '主持人尚未形成最终结论。'

export function workspaceDisplayName({ workspaceName, workspacePath, workspaceId }: RoundtableWorkspaceResource) {
  return workspaceName?.trim() || workspacePath?.split(/[\\/]/).filter(Boolean).pop() || workspaceId
}

export function meetingTopic(state: RoundtableState): string {
  return state.userMessages?.find(message => message.roundNumber === 1)?.text
    ?? state.facts.find(fact => fact.kind === 'requirement')?.content ?? state.userInput ?? ''
}

export function splitMinutes(markdown: string, fallbackTitle: string): RoundtableMinutesDocument {
  const text = markdown.trim()
  const heading = /^#[ \t]+([^\r\n]+)\r?\n+([\s\S]+)$/.exec(text)
  return heading ? { title: heading[1].trim(), body: heading[2].trim() } : { title: fallbackTitle, body: text }
}

function authoredEdition(state: RoundtableState) {
  const final = state.hostDrafts?.filter(draft => draft.final && draft.document).at(-1)
  const card = state.cards.filter(item => item.role === 'host' && item.minutes).at(-1)
  if (final?.document && (!card?.minutes || final.roundNumber >= card.minutes.roundNumber)) {
    return { ...final.document, roundNumber: final.roundNumber, adopted: final.adoptions?.map(item => item.factId) ?? [] }
  }
  return card?.minutes && { title: card.title, body: card.summary, roundNumber: card.minutes.roundNumber, adopted: card.minutes.adoptedFactIds }
}

/** Ending an unchanged meeting can seal its existing edition without calling the model. */
export function minutesNeedRevision(state: RoundtableState): boolean {
  const edition = authoredEdition(state)
  if (!edition) {
    const sealed = state.hostDrafts?.filter(draft => draft.final).at(-1)
    if (state.phase === 'ended' && sealed) return !!state.adoptions?.some(item => !sealed.adoptions?.some(known => known.factId === item.factId))
    return !!(state.cards.length || state.adoptions?.length)
  }
  return edition.roundNumber < state.roundNumber || !!state.adoptions?.some(item => !edition.adopted.includes(item.factId))
}

function legacyEdition(state: RoundtableState) {
  const host = state.cards.filter(card => card.role === 'host' && card.stageId === 'host-synthesis').at(-1)
  const draft = state.hostDrafts?.filter(item => !item.final).at(-1) ?? state.hostDrafts?.at(-1)
  if (!host && !draft && state.phase === 'running') return null
  const conclusion = host?.summary || (draft?.conclusion !== NO_CONCLUSION ? draft?.conclusion : '')
  const accepted = [...(state.adoptions ?? []).map(item => item.content),
    ...state.facts.filter(fact => fact.kind === 'decision' && fact.status === 'confirmed').map(fact => fact.content)]
  const document = splitMinutes(conclusion ?? '', meetingTopic(state))
  const additions = [...new Set(accepted)].filter(text => text && !document.body.includes(text)).slice(0, 3)
  const body = [document.body, ...additions].filter(Boolean).join('\n\n')
  const roundNumber = Number(/-round-(\d+)$/.exec(host?.roundId ?? '')?.[1]) || draft?.roundNumber || state.roundNumber
  return body ? { title: document.title, body, roundNumber } : null
}

/** Only an authored edition or an existing conclusion is publishable. Source records stay in the journal.
 * Note: .agents/notes/agent/roundtable/ideas/roundtable-discussion-mode.md */
export function projectRoundtableMinutes(state: RoundtableState): (RoundtableMinutesDocument & { roundNumber: number }) | null {
  const edition = authoredEdition(state) ?? legacyEdition(state)
  if (!edition) return null
  const { title, body, roundNumber } = edition
  if (!title.includes('[') && !body.includes('[')) return { title, body, roundNumber }

  // Remove known journal citations, preserving ordinary Markdown links and reference definitions.
  const ids = new Set([...state.eventIds, ...state.cards.map(card => card.id), ...state.facts.map(fact => fact.id)])
  const clean = (text: string) => text.replace(/[ \t]*\[([^\]\n]+)\](?!\(|:|\[)/g, (match, id: string) => ids.has(id) ? '' : match).trim()
  const cleaned = clean(body)
  return cleaned ? { title: clean(title), body: cleaned, roundNumber } : null
}

export function minutesMarkdown(document: RoundtableMinutesDocument): string {
  return (document.title ? '# ' + document.title + '\n\n' : '') + document.body + '\n'
}

/** Display, clipboard and Markdown share this edition. The host revises its original prose. */
export function minutesForDelivery(state: RoundtableState, language: string) {
  const document = projectRoundtableMinutes(state)
  if (!document || !state.workspaceResources.length) return document
  const chinese = language.toLowerCase().startsWith('zh')
  const names = state.workspaceResources.map(resource => workspaceDisplayName(resource)
    .replace(/[\r\n\t]+/g, ' ').replace(/[\\`*_[\]<>~|&]/g, '\\$&'))
  const label = chinese ? '工作区' : names.length === 1 ? 'Workspace' : 'Workspaces'
  const line = label + ' · ' + names.join(chinese ? '、' : ', ')
  if (document.body.split(/\r?\n/, 1)[0] === line) return document
  return { ...document, body: line + '\n\n' + document.body }
}
