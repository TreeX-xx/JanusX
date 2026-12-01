import type { RoundtableEvent, RoundtableEventEnvelope, RoundtableSeatOutcome, RoundtableState, RoundtableUserMessage } from './events'

/** Checkpoint schema version. Bump when the persisted shape changes. */
export const ROUNDTABLE_CHECKPOINT_VERSION = 2

export function normalizeRoundtableText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

export const EMPTY_ROUNDTABLE_STATE: RoundtableState = {
  phase: 'idle', roundNumber: 0, participants: [], cards: [], errors: [], facts: [], eventIds: [], version: 0, workspaceResources: [], workspaceContextFiles: [], workspaceEvidenceRefs: [], hostDrafts: [], userMessages: [],
}

/**
 * Migrate an unknown persisted snapshot to the current schema. Old journal
 * lines predate newer fields; fill defaults instead of failing the restore.
 */
export function migrateRoundtableState(raw: unknown): RoundtableState {
  const value = (raw ?? {}) as Partial<RoundtableState>
  return {
    phase: value.phase ?? 'idle',
    sessionId: value.sessionId,
    workflowId: value.workflowId, workflowVersion: value.workflowVersion, toolTimeoutMs: value.toolTimeoutMs,
    startFingerprint: value.startFingerprint, directedReplies: value.directedReplies, resultFormat: value.resultFormat, model: value.model,
    advanceOptions: value.advanceOptions && { ...value.advanceOptions }, adoptions: value.adoptions?.slice(),
    pendingSeats: value.pendingSeats?.slice(), passes: value.passes?.slice(), seatFailures: value.seatFailures?.slice(), stage: value.stage,
    roundNumber: value.roundNumber ?? 0,
    userInput: value.userInput,
    participants: [...(value.participants ?? [])],
    cards: [...(value.cards ?? [])],
    errors: [...(value.errors ?? [])],
    facts: [...(value.facts ?? [])],
    eventIds: [...(value.eventIds ?? [])],
    version: value.version ?? 0,
    workspaceResources: [...(value.workspaceResources ?? [])],
    workspaceContext: value.workspaceContext ?? '',
    workspaceContextFiles: [...(value.workspaceContextFiles ?? [])],
    workspaceEvidenceRefs: [...(value.workspaceEvidenceRefs ?? [])],
    hostDrafts: [...(value.hostDrafts ?? []).map((draft) => ({ ...draft, questions: [...(draft.questions ?? [])] }))],
    userMessages: [...(value.userMessages ?? [])],
    advanceKeys: value.advanceKeys ? { ...value.advanceKeys } : undefined,
  }
}

/**
 * Demote a snapshot that was persisted mid-round (crash/restart) back to a
 * resumable state. The interruption itself is recorded in errors; no history
 * is fabricated. Pure function so service.restore stays testable.
 */
export function markInterrupted(state: RoundtableState): RoundtableState {
  if (state.phase !== 'running') return state
  return {
    ...state,
    phase: 'interrupted',
    errors: [...state.errors, 'Roundtable was interrupted while running; review the last round before advancing.'],
  }
}

export function reduceRoundtableEvent(state: RoundtableState, event: RoundtableEventEnvelope | RoundtableEvent): RoundtableState {
  const eventId = 'eventId' in event ? event.eventId : undefined
  if (eventId && state.eventIds.includes(eventId)) return state
  const next = { ...state, cards: [...state.cards], errors: [...state.errors], facts: [...state.facts], eventIds: [...state.eventIds], version: state.version + 1 }
  if (eventId) next.eventIds.push(eventId)
  if (next.pendingSeats?.length && (event.type === 'agent:result' || event.type === 'agent:error' || event.type === 'agent:passed')) {
    const agentId = (outcome: RoundtableSeatOutcome) => outcome.type === 'agent:result' ? outcome.card.agentId : outcome.agentId
    const pending = next.pendingSeats.filter(({ outcome }) => outcome.roundId !== event.roundId || agentId(outcome) !== agentId(event))
    next.pendingSeats = pending.length ? pending : undefined
  }
  switch (event.type) {
    case 'session:created': return { ...next, phase: 'running', sessionId: event.sessionId, roundNumber: event.initialMessage?.roundNumber ?? 0,
      startFingerprint: event.startFingerprint, directedReplies: event.directedReplies, resultFormat: event.resultFormat,
      userInput: event.initialMessage?.text ?? next.userInput, userMessages: event.initialMessage ? [{ ...event.initialMessage, sourceEventId: eventId }] : next.userMessages,
      workflowId: event.workflowId, workflowVersion: event.workflowVersion, toolTimeoutMs: event.toolTimeoutMs, participants: event.participants ?? [],
      workspaceResources: event.workspaceResources ?? [], workspaceContext: event.workspaceContext ?? '', workspaceContextFiles: event.workspaceContextFiles ?? [] }
    case 'workspace:evidence-captured': {
      const facts = event.refs.map(ref => {
        const name = next.workspaceResources.find(resource => resource.workspaceId === ref.workspaceId)?.workspaceName ?? ref.workspaceId
        const path = name + '/' + ref.relativePath
        return { id: 'workspace-' + event.sessionId + '-' + path, kind: 'evidence' as const, status: 'confirmed' as const, title: 'Workspace file',
          content: path, sourceEventIds: eventId ? [eventId] : [], updatedAt: ref.capturedAt ?? ('occurredAt' in event ? event.occurredAt : '') }
      })
      return { ...next, facts: [...next.facts, ...facts], workspaceEvidenceRefs: [...(next.workspaceEvidenceRefs ?? []), ...event.refs] }
    }
    case 'model:selected': return { ...next, model: event.model }
    case 'workspace:tool-completed': return event.evidenceRef
      ? { ...next, workspaceEvidenceRefs: [...(next.workspaceEvidenceRefs ?? []).filter((ref) => !(ref.workspaceId === event.evidenceRef!.workspaceId && ref.relativePath === event.evidenceRef!.relativePath && ref.sha256 === event.evidenceRef!.sha256 && ref.origin === event.evidenceRef!.origin && ref.lineStart === event.evidenceRef!.lineStart && ref.lineEnd === event.evidenceRef!.lineEnd)), event.evidenceRef] }
      : next
    case 'round:started': {
      const { message } = event
      if (message?.questionId) next.facts = next.facts.map(fact => fact.kind === 'question' && 'q-' + fact.id === message.questionId
        ? { ...fact, status: 'resolved', updatedAt: message.createdAt, sourceEventIds: [...fact.sourceEventIds, ...(eventId ? [eventId] : [])] } : fact)
      return { ...next, phase: 'running', stage: undefined, sessionId: event.sessionId, roundNumber: event.roundNumber,
        advanceOptions: event.requestId && event.options ? { ...next.advanceOptions, [event.requestId]: event.options } : next.advanceOptions,
        userInput: event.userInput, errors: [], advanceKeys: event.requestId ? { ...next.advanceKeys, [event.requestId]: event.roundNumber } : next.advanceKeys,
        userMessages: message ? [...next.userMessages, { ...message, sourceEventId: eventId }] : next.userMessages }
    }
    case 'user:adopted': {
      if (next.adoptions?.some(item => item.factId === event.adoption.factId)) return next
      return { ...next, adoptions: [...(next.adoptions ?? []), { ...event.adoption,
        sourceEventIds: [...event.adoption.sourceEventIds, ...(eventId ? [eventId] : [])] }] }
    }
    case 'user:message': {
      const stamped: RoundtableUserMessage = event.message.sourceEventId
        ? event.message
        : { ...event.message, sourceEventId: 'eventId' in event ? event.eventId : undefined }
      const seen = new Set(next.userMessages.map((item) => item.id))
      if (seen.has(stamped.id)) return next
      return { ...next, userMessages: [...next.userMessages, stamped] }
    }
    case 'agent:prepared': return { ...next, pendingSeats: [...(next.pendingSeats ?? []), { slot: event.slot, outcome: event.outcome }] }
    case 'stage:started':
    case 'stage:completed': return { ...next, stage: { id: event.stageId, roundId: event.roundId, seatIds: event.seatIds,
      status: event.type === 'stage:started' ? 'running' : 'completed' } }
    case 'agent:passed': return { ...next, passes: [...(next.passes ?? []), { type: event.type, sessionId: event.sessionId, roundId: event.roundId,
      stageId: event.stageId, agentId: event.agentId, role: event.role, reason: event.reason, repliesTo: event.repliesTo, sourceEventId: eventId }] }
    case 'agent:result': {
      const index = next.cards.findIndex((card) => card.id === event.card.id)
      if (index >= 0) next.cards[index] = event.card
      else next.cards.push(event.card)
      const card = event.card
      const host = card.role === 'host'
      const challenger = card.role === 'challenger'
      const factId = 'fact-' + card.id
      next.facts = [...next.facts.filter(fact => fact.id !== factId), {
        id: factId, kind: host ? 'decision' : challenger ? 'risk' : 'evidence',
        status: host ? 'pending-validation' : challenger ? 'concern' : 'proposal',
        title: card.title, content: card.summary, sourceEventIds: eventId ? [eventId] : [], updatedAt: card.updatedAt,
      }]
      for (const [index, proposal] of (card.proposals ?? []).entries()) {
        const id = 'item-' + card.id + '-' + index
        if (!next.facts.some(fact => fact.id === id)) next.facts.push({
          id, kind: proposal.kind, status: 'proposal', title: proposal.kind === 'action' ? '建议行动' : '建议决定',
          content: proposal.text, fromAgentId: card.agentId, roundNumber: next.roundNumber,
          sourceEventIds: eventId ? [eventId] : [], updatedAt: card.updatedAt,
        })
      }
      for (const [index, text] of (card.questions ?? []).entries()) {
        const normalized = normalizeRoundtableText(text)
        if (!normalized || next.facts.some(fact => fact.kind === 'question' && normalizeRoundtableText(fact.content) === normalized)) continue
        next.facts.push({ id: 'question-' + card.id + '-' + index, kind: 'question', status: 'pending-validation', title: '待用户回答',
          content: text, fromAgentId: card.agentId, roundNumber: next.roundNumber, explicitQuestion: true,
          sourceEventIds: eventId ? [eventId] : [], updatedAt: card.updatedAt })
      }
      return next
    }
    case 'agent:error': return { ...next, errors: [...next.errors, `${event.agentId}: ${event.error}`],
      seatFailures: [...(next.seatFailures ?? []), { type: event.type, sessionId: event.sessionId, roundId: event.roundId,
        stageId: event.stageId, agentId: event.agentId, role: event.role, error: event.error, code: event.code, repliesTo: event.repliesTo, sourceEventId: eventId }] }
    case 'round:failed': return { ...next, phase: 'failed', stage: next.stage && { ...next.stage, status: 'failed' } }
    case 'round:interrupted': return { ...(event.cause === 'restart' ? markInterrupted(next) : next), phase: 'interrupted',
      stage: next.stage?.status === 'running' ? { ...next.stage, status: 'interrupted' } : next.stage }
    case 'round:awaiting-user': return { ...next, phase: 'awaiting-user', roundNumber: event.roundNumber, sessionId: event.sessionId }
    case 'host:synthesis': {
      const drafts = [...(next.hostDrafts ?? [])]
      const index = drafts.findIndex((draft) => draft.roundNumber === event.synthesis.roundNumber && draft.final === event.synthesis.final)
      if (index >= 0) drafts[index] = event.synthesis
      else drafts.push(event.synthesis)
      return { ...next, hostDrafts: drafts }
    }
    case 'host:pool-update': {
      // Host-only pool write (§37.3). Envelope eventId dedup above already
      // makes exact retries a no-op; ops with unknown ids (except add) are
      // ignored rather than fabricated.
      const facts = [...next.facts]
      for (const op of event.ops) {
        const index = facts.findIndex((fact) => fact.id === op.fact.id)
        if (op.action === 'add') {
          if (index < 0) facts.push(op.fact)
        } else if (index >= 0) {
          facts[index] = op.action === 'set-status'
            ? { ...facts[index], status: op.fact.status, updatedAt: op.fact.updatedAt, sourceEventIds: [...new Set([...facts[index].sourceEventIds, ...op.fact.sourceEventIds])] }
            : { ...op.fact }
        }
      }
      return { ...next, facts }
    }
    case 'session:ended': return { ...next, phase: 'ended', sessionId: event.sessionId }
    default: return next
  }
}

export function replayRoundtableEvents(events: RoundtableEventEnvelope[]): RoundtableState {
  return events.reduce(reduceRoundtableEvent, EMPTY_ROUNDTABLE_STATE)
}
