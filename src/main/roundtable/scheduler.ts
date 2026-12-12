// Note: .agents/notes/agent/roundtable/roundtable-plugin.md
import type { AgentResultCard, RoundtableDirectedChallenge, RoundtableSeatOutcome } from '../../shared/roundtable/events'
import type { DirectedReplyPolicy, ParticipantInstance } from '../../shared/roundtable/workflow-template'

export interface SeatTurn {
  participant: ParticipantInstance
  challenges?: RoundtableDirectedChallenge[]
}

/** Collect requests by the author of the cited proposal. Seat order also decides the budget cutoff. */
export function directedTurns(policy: DirectedReplyPolicy, seats: ParticipantInstance[], cards: AgentResultCard[]): SeatTurn[] {
  const proposals = new Map(cards.filter(card => card.stageId === policy.targetStage).map(card => [card.id, card.agentId]))
  const byAuthor = new Map<string, RoundtableDirectedChallenge[]>()
  for (const card of cards) {
    const request = card.replyRequest
    const author = request && proposals.get(request.targetCardId)
    if (card.stageId !== policy.afterStage || !request || !author) continue
    const challenges = byAuthor.get(author) ?? []
    challenges.push({ ...request, challengeCardId: card.id })
    byAuthor.set(author, challenges)
  }
  return seats.filter(seat => byAuthor.has(seat.id)).slice(0, policy.maxSeats)
    .map(participant => ({ participant, challenges: byAuthor.get(participant.id) }))
}

/** A later seat can finish first. Journal its outcome while the earlier position remains open. */
export async function dispatchSeats(
  turns: SeatTurn[], signal: AbortSignal,
  execute: (turn: SeatTurn) => Promise<RoundtableSeatOutcome | undefined>,
  prepare: (outcome: RoundtableSeatOutcome, slot: number) => void,
  publish: (outcome: RoundtableSeatOutcome) => void,
): Promise<void> {
  let next = 0
  let publication = 0
  const settled = new Map<number, RoundtableSeatOutcome | undefined>()
  async function worker() {
    while (!signal.aborted && next < turns.length) {
      const slot = next++
      const outcome = await execute(turns[slot])
      settled.set(slot, outcome)
      if (outcome && slot > publication) prepare(outcome, slot)
      while (settled.has(publication)) {
        const ready = settled.get(publication)
        settled.delete(publication++)
        if (ready) publish(ready)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, turns.length) }, worker))
}
