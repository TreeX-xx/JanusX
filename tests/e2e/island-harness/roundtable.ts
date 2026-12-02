import { synthesizeHostDraft } from '../../../src/shared/roundtable/host-synthesis'
import { minutesNeedRevision } from '../../../src/shared/roundtable/minutes'
import { exportRoundtableMarkdown } from '../../../src/shared/roundtable/export'
import { meetingTopic } from '../../../src/shared/roundtable/minutes'
import i18n from '../../../src/renderer/src/i18n'
import type { RoundtableAPI } from '../../../src/shared/ipc/roundtable'
import type { AgentResultCard, RoundtableEvent, RoundtableEventEnvelope, RoundtableState } from '../../../src/shared/roundtable/events'
import { EMPTY_ROUNDTABLE_STATE, reduceRoundtableEvent } from '../../../src/shared/roundtable/state'

export function installRoundtableFixture() {
  const listeners = new Set<(event: RoundtableEventEnvelope) => void>()
  const saved = sessionStorage.getItem('fixture.roundtable')
  let state: RoundtableState = saved ? JSON.parse(saved) : EMPTY_ROUNDTABLE_STATE
  let sessionId = state.sessionId ?? 'fixture-meeting'
  const now = () => new Date().toISOString()
  const roundId = () => sessionId + '-round-' + state.roundNumber
  let release = () => {}
  const control = {
    starts: [] as string[], advances: [] as string[], restores: 0, historyReads: 0, adoptions: 0, ends: 0,
    failStartReceipt: false, failAdvance: false, holdAdvance: false, dropNext: false,
    release: () => release(),
    settle(documentBody?: string) {
      const prefix = roundId() + '/'
      const statement = (key: string, role: string, summary: string, extra: Partial<AgentResultCard> = {}) => {
        const card: AgentResultCard = { id: prefix + key, sessionId, roundId: roundId(), agentId: role, stageId: key, role, title: role,
          status: 'completed', summary, createdAt: now(), updatedAt: now(), sourceEventIds: ['event-' + (state.version + 1)], ...extra }
        emit({ type: 'agent:result', sessionId, roundId: roundId(), card })
      }
      if (state.roundNumber === 1) {
        statement('earlier', 'refiner', 'Keep a separate cache.')
        statement('proposal', 'refiner', 'Load the plugin when the meeting opens.', { proposals: [{ kind: 'action', text: 'Measure time to the first statement.' }],
          evidenceRefs: [{ kind: 'workspace-file', workspaceId: 'workspace-1', relativePath: 'agenda.md', lineStart: 12 }] })
        statement('challenge', 'challenger', 'How long is the first open?', { questions: ['Include time to first output?', 'Measure cold starts too?'],
          replyRequest: { targetCardId: prefix + 'proposal', question: 'How long is the first open?' },
          evidenceRefs: [{ kind: 'agent-card', cardId: prefix + 'earlier' }] })
        statement('reply', 'refiner', 'Time the first response separately.', { repliesTo: [{ targetCardId: prefix + 'proposal', challengeCardId: prefix + 'challenge', question: 'How long is the first open?' }] })
        statement('independent', 'challenger', 'Independent observation.')
      } else statement('next', 'refiner', 'The next round records your input.')
      statement('host-synthesis', 'host', documentBody ?? (state.roundNumber === 1
        ? 'Load the plugin when the meeting opens. Measure the wait before deciding whether to preload it.'
        : 'Load the plugin when the meeting opens. Measure cold starts separately and include time to the first statement.'), {
        title: 'Plugin loading plan', minutes: { roundNumber: state.roundNumber, adoptedFactIds: (state.adoptions ?? []).map(item => item.factId) },
      })
      emit({ type: 'round:awaiting-user', sessionId, roundId: roundId(), roundNumber: state.roundNumber })
    },
    current: () => state,
  }
  function emit(event: RoundtableEvent) {
    const envelope = { ...event, seq: state.version + 1, occurredAt: now(), eventId: 'event-' + (state.version + 1) }
    state = reduceRoundtableEvent(state, envelope)
    sessionStorage.setItem('fixture.roundtable', JSON.stringify(state))
    sessionStorage.setItem('fixture.archive.' + sessionId, JSON.stringify({ updatedAt: Date.now(), state }))
    if (control.dropNext) { control.dropNext = false; return }
    listeners.forEach(listener => listener(envelope))
  }
  const api: RoundtableAPI = {
    onEvent(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    async listMeetings() {
      control.historyReads++
      return Object.keys(sessionStorage).filter(key => key.startsWith('fixture.archive.')).map(key => {
        const record = JSON.parse(sessionStorage.getItem(key)!)
        return { sessionId: record.state.sessionId, topic: meetingTopic(record.state), updatedAt: record.updatedAt }
      }).sort((a, b) => b.updatedAt - a.updatedAt)
    },
    async restore(id) {
      control.restores++
      if (id !== state.sessionId) {
        const file = sessionStorage.getItem('fixture.archive.' + id)
        if (!file) return null
        state = JSON.parse(file).state
        sessionId = id
      }
      return state
    },
    async getState() { return state },
    async start(input) {
      control.starts.push(input.requestId!)
      sessionId = 'fixture-' + input.requestId
      if (state.sessionId !== sessionId) {
        state = EMPTY_ROUNDTABLE_STATE
        emit({ type: 'session:created', sessionId, workflowId: 'fixture', workflowVersion: '1', initialMessage: { id: 'user-topic', text: input.prompt, roundNumber: 1, createdAt: now() },
          workspaceResources: input.workspaceResources, participants: ['host', 'refiner', 'challenger'].map(role => ({ id: role, role, capabilities: [] })) })
        emit({ type: 'round:started', sessionId, roundId: roundId(), roundNumber: 1, trigger: 'initial-input', userInput: input.prompt })
        emit({ type: 'stage:started', sessionId, roundId: roundId(), stageId: 'propose', seatIds: ['refiner'] })
      }
      if (control.failStartReceipt) { control.failStartReceipt = false; throw new Error('Receipt interrupted') }
      return state
    },
    async advance(id, text, key, options) {
      control.advances.push(key!)
      if (control.failAdvance) { control.failAdvance = false; throw new Error('Disconnected before advance') }
      if (!state.advanceKeys?.[key!]) {
        if (id !== state.sessionId || options?.expectedRound !== state.roundNumber) throw new Error('Stale round')
        const next = state.roundNumber + 1
        emit({ type: 'round:started', sessionId, roundNumber: next, roundId: sessionId + '-round-' + next, trigger: 'user-advance', userInput: text,
          requestId: key, options, message: text ? { id: 'user-' + next, text, questionId: options?.questionId, roundNumber: next, createdAt: now() } : undefined })
      }
      const receipt = state
      if (control.holdAdvance) await new Promise<void>(resolve => { release = resolve })
      return receipt
    },
    async adopt(_id, factId) {
      control.adoptions++
      const fact = state.facts.find(item => item.id === factId)!
      emit({ type: 'user:adopted', sessionId, adoption: { factId, content: fact.content, kind: fact.kind, roundNumber: state.roundNumber, sourceEventIds: fact.sourceEventIds } })
      return state
    },
    async end() {
      control.ends++
      const synthesis = synthesizeHostDraft(state, { final: true })
      if (minutesNeedRevision(state)) synthesis.document = { title: 'Plugin loading plan', body: 'Load the plugin on entry. Measure time to the first statement before choosing a preload policy.' }
      emit({ type: 'host:synthesis', sessionId, roundId: roundId(), synthesis })
      emit({ type: 'session:ended', sessionId })
      return state
    },
    async export(_id, format) { return exportRoundtableMarkdown(state, format, i18n.language) },
    async buildBundle() { throw new Error('No checkout in the browser fixture') },
    async applyBundle() { throw new Error('No checkout in the browser fixture') },
  }
  Object.assign(window, { __room: control })
  Object.assign(window.electron, { roundtable: api })
  return control
}
declare global { interface Window { __room: ReturnType<typeof installRoundtableFixture> } }
