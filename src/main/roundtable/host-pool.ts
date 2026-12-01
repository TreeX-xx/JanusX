import { normalizeRoundtableText } from '../../shared/roundtable/state'
import type { AgentResultCard, RoundtablePoolUpdateOp, RoundtableState } from '../../shared/roundtable/events'
import { harvestAnsweredTexts, harvestQuestionTexts } from '../../shared/roundtable/host-synthesis'
import type { WorkflowStage } from '../../shared/roundtable/workflow-template'

/** Intake records a requirement before the model runs. Merge and synthesis also support older prose-only seats. */
export function hostPoolUpdates(
  state: RoundtableState, roundId: string, hostMode: NonNullable<WorkflowStage['hostMode']>, cards: AgentResultCard[],
): RoundtablePoolUpdateOp[][] {
  const now = new Date().toISOString()
  const message = state.userMessages.find(item => item.roundNumber === state.roundNumber)
  if (hostMode === 'intake') {
    if (!state.userInput || message?.questionId) return []
    return [[{ opId: 'intake-' + roundId, action: 'add', fact: {
      id: 'pool-req-' + roundId, kind: 'requirement', status: 'proposal', title: '用户需求', content: state.userInput,
      sourceEventIds: message?.sourceEventId ? [message.sourceEventId] : [], updatedAt: now,
    } }]]
  }
  const questions = state.facts.filter(fact => fact.kind === 'question')
  const known = new Set(questions.map(fact => normalizeRoundtableText(fact.content)))
  const open = new Map(questions.filter(fact => !fact.explicitQuestion && fact.status !== 'resolved' && fact.status !== 'rejected')
    .map(fact => [normalizeRoundtableText(fact.content), fact]))
  const added: RoundtablePoolUpdateOp[] = []
  const resolved: RoundtablePoolUpdateOp[] = []
  const memberRole = hostMode === 'merge' ? 'refiner' : 'challenger'
  for (const card of cards) {
    if (card.role === memberRole && card.questions === undefined) {
      for (const text of harvestQuestionTexts([card])) {
        const key = normalizeRoundtableText(text)
        if (known.has(key) || added.length >= 10) continue
        known.add(key)
        const suffix = `${roundId}-${hostMode}-${added.length}`
        added.push({ opId: 'harvest-' + suffix, action: 'add', fact: {
          id: 'pool-q-' + suffix, kind: 'question', status: 'pending-validation', title: '成员提问', content: text,
          fromAgentId: card.agentId, roundNumber: state.roundNumber, sourceEventIds: card.sourceEventIds, updatedAt: now,
        } })
      }
    }
    if (card.role === 'host' && message && !message.questionId) {
      for (const text of harvestAnsweredTexts([card])) {
        const key = normalizeRoundtableText(text)
        const fact = open.get(key)
        if (!fact) continue
        open.delete(key)
        const sources = [...fact.sourceEventIds, ...card.sourceEventIds]
        if (message.sourceEventId) sources.push(message.sourceEventId)
        resolved.push({ opId: `resolve-${roundId}-${hostMode}-${resolved.length}`, action: 'set-status',
          fact: { ...fact, status: 'resolved', updatedAt: now, sourceEventIds: sources } })
      }
    }
  }
  return [added, resolved].filter(ops => ops.length)
}
