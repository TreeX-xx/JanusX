import { realpath, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { AgentResultCard, RoundtableAdvanceOptions, RoundtableModelRef, RoundtableSeat, RoundtableSeatOutcome, RoundtableEvent, RoundtableEventEnvelope, RoundtableState, RoundtableWorkspaceResource, RoundtableEvidenceRef } from '../../shared/roundtable/events'
import { EMPTY_ROUNDTABLE_STATE, migrateRoundtableState, normalizeRoundtableText, reduceRoundtableEvent } from '../../shared/roundtable/state'
import { meetingTopic, minutesNeedRevision, projectRoundtableMinutes, splitMinutes } from '../../shared/roundtable/minutes'
import { synthesizeHostDraft } from '../../shared/roundtable/host-synthesis'
import { participantsForRole, validateWorkflowTemplate, type ParticipantInstance, type WorkflowStage, type WorkflowTemplate } from '../../shared/roundtable/workflow-template'
import { hostPoolUpdates } from './host-pool'
import { AgentRegistry } from './agent-registry'
import { janusWorkspaceFs } from '@janus-agent/agent-core'
import { executeRoundtableWorkspaceTool } from './workspace-tools'
import { directedTurns, dispatchSeats, type SeatTurn } from './scheduler'

type RoundContext = {
  sessionId: string
  roundId: string
  roundNumber: number
  userInput?: string
  cards: AgentResultCard[]
}

const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/

export interface RoundtableRuntimeOptions {
  /** Resolve a workspaceId to its canonical registered root. When provided,
   * start() re-resolves every resource and ignores client-supplied paths. */
  resolveWorkspace?: (workspaceId: string) => Promise<{ path: string; name?: string }>
  /** Per-tool timeout in milliseconds (default 30s). */
  toolTimeoutMs?: number
  seatTimeoutMs?: number
  persisted?: () => Promise<void> | undefined
  selectModel?: () => Promise<RoundtableModelRef | null>
}

function workspaceToolError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

/** Race a task against a timeout. Exported for unit tests. */
export function withTimeout<T>(task: Promise<T>, ms: number, code: string, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(workspaceToolError(code, message)), ms)
  })
  return Promise.race([task.finally(() => { if (timer) clearTimeout(timer) }), timeout])
}

async function interruptible<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort!: () => void
  const cancellation = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
  try { return await Promise.race([operation, cancellation]) }
  finally { signal.removeEventListener('abort', abort) }
}

export class RoundtableRuntime {
  private readonly agents: Map<string, RoundtableSeat>
  private readonly template: WorkflowTemplate
  private readonly listeners = new Set<(event: RoundtableEventEnvelope) => void>()
  private readonly controller = new AbortController()
  private finalizing?: Promise<RoundtableState>
  private readonly resolveWorkspace?: (workspaceId: string) => Promise<{ path: string; name?: string }>
  private toolTimeoutMs: number
  private state: RoundtableState = { ...EMPTY_ROUNDTABLE_STATE }

  constructor(agents: Record<string, RoundtableSeat> | AgentRegistry, template: WorkflowTemplate, private readonly options: RoundtableRuntimeOptions = {}) {
    validateWorkflowTemplate(template)
    this.agents = agents instanceof AgentRegistry
      ? new Map(agents.list().map((agent) => [agent.id, agent]))
      : new Map(Object.entries(agents))
    this.template = template
    this.resolveWorkspace = options.resolveWorkspace
    this.toolTimeoutMs = options.toolTimeoutMs ?? 30_000
  }

  onEvent(listener: (event: RoundtableEventEnvelope) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  /** Revocation stops the active model, workspace reads and all later stages. */
  cancel(): void { this.controller.abort() }
  getState(): RoundtableState { return migrateRoundtableState(this.state) }
  hydrate(state: RoundtableState): void {
    if (state.toolTimeoutMs !== undefined) this.toolTimeoutMs = state.toolTimeoutMs
    this.state = migrateRoundtableState(state)
  }

  recoverInterruption(): void {
    if (this.state.phase !== 'running') return
    for (const { outcome } of [...(this.state.pendingSeats ?? [])].sort((a, b) => a.slot - b.slot)) this.emit(outcome)
    const { sessionId, roundNumber } = this.state
    this.emit({ type: 'round:interrupted', sessionId: sessionId!, roundId: `${sessionId}-round-${roundNumber}`, roundNumber, cause: 'restart' })
  }

  private async resolveStartResources(resources: RoundtableWorkspaceResource[]): Promise<RoundtableWorkspaceResource[]> {
    const resolved: RoundtableWorkspaceResource[] = []
    for (const resource of resources) {
      if (!WORKSPACE_ID_PATTERN.test(resource.workspaceId)) throw workspaceToolError('WORKSPACE_TOOL_INVALID_WORKSPACE_ID', `Invalid workspace id: ${resource.workspaceId}`)
      if (this.resolveWorkspace) {
        let registration: { path: string; name?: string }
        try {
          registration = await this.resolveWorkspace(resource.workspaceId)
        } catch (error) {
          throw workspaceToolError('WORKSPACE_TOOL_NOT_ATTACHED', error instanceof Error ? error.message : `Workspace is not attached: ${resource.workspaceId}`)
        }
        const canonical = await this.canonicalDirectory(registration.path, resource.workspaceId)
        resolved.push({ workspaceId: resource.workspaceId, workspaceName: registration.name ?? resource.workspaceName, workspacePath: canonical })
      } else {
        // No registry available (fixture/tests): still enforce a real
        // directory boundary so fake or escaped paths fail closed.
        const canonical = await this.canonicalDirectory(resource.workspacePath, resource.workspaceId)
        resolved.push({ ...resource, workspacePath: canonical })
      }
    }
    return resolved
  }

  private async canonicalDirectory(candidate: string, workspaceId: string): Promise<string> {
    let canonical: string
    try {
      canonical = await realpath(candidate)
    } catch {
      throw workspaceToolError('WORKSPACE_TOOL_NOT_ATTACHED', `Workspace is unavailable: ${workspaceId}`)
    }
    try {
      if (!(await stat(canonical)).isDirectory()) throw workspaceToolError('WORKSPACE_TOOL_NOT_ATTACHED', `Workspace is not a directory: ${workspaceId}`)
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && error.code.startsWith('WORKSPACE_TOOL_')) throw error
      throw workspaceToolError('WORKSPACE_TOOL_NOT_ATTACHED', `Workspace is unavailable: ${workspaceId}`)
    }
    return canonical
  }

  async start(input: string | { prompt: string; workspaceResources?: RoundtableWorkspaceResource[] }, identity?: { sessionId: string; fingerprint: string }): Promise<RoundtableState> {
    const value = (typeof input === 'string' ? input : input.prompt).trim()
    const requestedResources = typeof input === 'string' ? [] : (input.workspaceResources ?? []).map((resource) => ({ ...resource }))
    if (!value || this.state.phase !== 'idle') throw new Error('A non-empty input is required to start an idle roundtable')
    const workspaceResources = await this.resolveStartResources(requestedResources)
    this.controller.signal.throwIfAborted()
    const sessionId = identity?.sessionId ?? 'session-' + randomUUID()
    const contextParts: string[] = []
    const contextFiles: string[] = []
    const evidenceRefs: Extract<RoundtableEvidenceRef, { kind: 'workspace-file' }>[] = []
    for (const resource of workspaceResources) {
      const result = await janusWorkspaceFs.collectTextEvidence(resource.workspacePath, resource.workspaceId, this.controller.signal, { maxFiles: 40, maxFileBytes: 12 * 1024, maxContextBytes: 96 * 1024 })
      if (result.ok) {
        contextParts.push(`\n### Workspace: ${resource.workspaceName} (${resource.workspacePath})\n${result.value.context}`)
        for (const file of result.value.manifest.files) {
          contextFiles.push(`${resource.workspaceName}/${file.path}`)
          evidenceRefs.push({ kind: 'workspace-file', workspaceId: resource.workspaceId, relativePath: file.path, sha256: file.sha256, capturedAt: new Date().toISOString(), workspaceVersion: result.value.manifest.gitHead, origin: 'snapshot' })
        }
      }
    }
    this.controller.signal.throwIfAborted()
    const initialMessage = { id: randomUUID(), text: value, roundNumber: 1, createdAt: new Date().toISOString() }
    if (this.state.phase !== 'idle') throw new Error('Roundtable has already started')
    this.emit({ type: 'session:created', sessionId, workflowId: this.template.id, workflowVersion: this.template.version, toolTimeoutMs: this.toolTimeoutMs,
      startFingerprint: identity?.fingerprint, directedReplies: this.template.directedReplies, initialMessage,
      resultFormat: this.template.resultFormat ?? (this.template.directedReplies ? 'json' : 'markdown'),
      participants: this.allParticipants(), workspaceResources, workspaceContext: contextParts.join('\n'), workspaceContextFiles: contextFiles })
    this.emit({ type: 'user:message', sessionId, message: initialMessage })
    if (evidenceRefs.length) this.emit({ type: 'workspace:evidence-captured', sessionId, refs: evidenceRefs })
    return this.runRound(value, 'initial-input')
  }

  async advance(input = '', requestId?: string, options?: RoundtableAdvanceOptions): Promise<RoundtableState> {
    const trimmed = input.trim()
    const { sessionId, advanceKeys } = this.state
    if (requestId && advanceKeys && Object.hasOwn(advanceKeys, requestId)) {
      const previous = this.state.userMessages.find(message => message.roundNumber === advanceKeys[requestId])?.text ?? ''
      const original = this.state.advanceOptions?.[requestId]
      if (previous !== trimmed || original?.expectedRound !== options?.expectedRound || original?.questionId !== options?.questionId) {
        throw new Error('Roundtable request ID was already used for different input')
      }
      return this.getState()
    }
    if (this.finalizing) throw new Error('The meeting is being finalized')
    if (!sessionId || !['awaiting-user', 'failed', 'interrupted'].includes(this.state.phase)) throw new Error('Roundtable is not waiting for user advance')
    if (options?.expectedRound !== undefined && options.expectedRound !== this.state.roundNumber) throw new Error('Roundtable round has changed')
    if (options?.questionId && (!trimmed || !this.state.facts.some(fact => fact.kind === 'question'
      && 'q-' + fact.id === options.questionId && fact.status !== 'resolved' && fact.status !== 'rejected'))) throw new Error('Answer requires an open question and non-empty input')
    this.controller.signal.throwIfAborted()
    return this.runRound(trimmed || undefined, 'user-advance', requestId, options)
  }

  async adopt(factId: string): Promise<RoundtableState> {
    if (this.finalizing) { await this.finalizing; return this.adopt(factId) }
    const { sessionId, roundNumber, adoptions } = this.state
    if (adoptions?.some(item => item.factId === factId)) return this.state.phase === 'ended' ? this.end() : this.getState()
    if (!sessionId || !['awaiting-user', 'failed', 'interrupted', 'ended'].includes(this.state.phase)) throw new Error('Wait for a settled round before adopting a proposal')
    const fact = this.state.facts.find(item => item.id === factId)
    const actionable = fact && (['decision', 'solution', 'action'].includes(fact.kind) || (fact.kind === 'evidence' && fact.status === 'proposal'))
    if (!fact || !actionable || !['proposal', 'pending-validation', 'confirmed'].includes(fact.status) || !fact.sourceEventIds.length) {
      throw new Error('Adoption requires a recorded proposal, decision or action')
    }
    this.emit({ type: 'user:adopted', sessionId, adoption: { factId, roundNumber, kind: fact.kind, content: fact.content, sourceEventIds: [...fact.sourceEventIds] } })
    return this.state.phase === 'ended' ? this.end() : this.getState()
  }

  async end(): Promise<RoundtableState> {
    if (this.finalizing) return this.finalizing
    const state = this.getState()
    if (!state.sessionId || state.phase === 'idle') throw new Error('Roundtable has not started')
    if (state.phase === 'running') throw new Error('A running round cannot be ended')
    const revise = minutesNeedRevision(state)
    if (state.phase === 'ended' && !revise) return state
    const sessionId = state.sessionId
    this.finalizing = Promise.resolve().then(() => this.finalize(state, sessionId, revise))
      .finally(() => { this.finalizing = undefined })
    return this.finalizing
  }

  private async finalize(state: RoundtableState, sessionId: string, revise: boolean): Promise<RoundtableState> {
    this.controller.signal.throwIfAborted()
    if (!revise && state.hostDrafts?.some(draft => draft.final && draft.roundNumber === state.roundNumber)) {
      // A journal can end between publishing the final draft and closing the session.
      this.emit({ type: 'session:ended', sessionId })
      return this.getState()
    }
    const roundId = sessionId + '-round-' + state.roundNumber
    const synthesis = synthesizeHostDraft(state, { final: true })
    const closing = this.template.stages.at(-1)!
    const editor = closing.role === 'host' && this.agents.get(participantsForRole(this.template, 'host')[0].id)
    if (revise && editor) {
      const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(this.options.seatTimeoutMs ?? 120_000)])
      const previous = projectRoundtableMinutes(state)
      const topic = meetingTopic(state)
      try {
        const result = await interruptible(editor.run({
          signal, sessionId, roundId, roundNumber: state.roundNumber, topic, userInput: state.userInput,
          stageId: closing.id, hostMode: 'synthesis', model: state.model, resultFormat: state.resultFormat,
          priorCards: state.cards.filter(card => card.roundId === roundId), priorFacts: state.facts, adoptions: state.adoptions,
          minutesContext: { previous, userMessages: state.userMessages },
        }), signal)
        signal.throwIfAborted()
        const text = typeof result === 'string' ? result : 'summary' in result ? result.summary : ''
        if (!text.trim()) throw new Error('The host returned an empty final document')
        synthesis.document = splitMinutes(text, previous?.title || topic)
      } catch (error) {
        // Ending the meeting still takes effect. A later end retries the unpublished revision.
        if (!this.controller.signal.aborted && state.phase !== 'ended') this.emit({ type: 'session:ended', sessionId })
        throw error
      }
    }
    this.controller.signal.throwIfAborted()
    this.emit({ type: 'host:synthesis', sessionId, roundId, synthesis })
    if (state.phase !== 'ended') this.emit({ type: 'session:ended', sessionId })
    return this.getState()
  }

  private async runRound(userInput: string | undefined, trigger: 'initial-input' | 'user-advance', requestId?: string, options?: RoundtableAdvanceOptions): Promise<RoundtableState> {
    const sessionId = this.state.sessionId!
    const roundNumber = trigger === 'initial-input' ? 1 : this.state.roundNumber + 1
    const roundId = `${sessionId}-round-${roundNumber}`
    const message = trigger === 'user-advance' && userInput ? { id: randomUUID(), text: userInput, questionId: options?.questionId, roundNumber, createdAt: new Date().toISOString() } : undefined
    this.emit({ type: 'round:started', sessionId, roundId, roundNumber, trigger, userInput, requestId, options, message })
    // The command and its supplement are in the same durable event. Keep the notification for existing clients.
    if (message) this.emit({ type: 'user:message', sessionId, message })
    await this.options.persisted?.()
    if (this.options.selectModel && !this.state.model && !this.controller.signal.aborted) {
      const model = await interruptible(this.options.selectModel(), this.controller.signal).catch(() => null)
      if (model && !this.controller.signal.aborted) {
        this.emit({ type: 'model:selected', sessionId, model })
        await this.options.persisted?.()
      }
    }
    const cards: AgentResultCard[] = []
    const policy = this.state.directedReplies
    const wave = async (stage: WorkflowStage, turns: SeatTurn[]) => {
      const state = { sessionId, roundId, roundNumber, userInput, cards: [...cards] }
      const stageEvent = { sessionId, roundId, stageId: stage.id, seatIds: turns.map(turn => turn.participant.id) }
      this.emit({ type: 'stage:started', ...stageEvent })
      for (const { participant } of turns) this.emit({ type: 'agent:queued', sessionId, roundId, stageId: stage.id, agentId: participant.id, role: participant.role })
      await dispatchSeats(turns, this.controller.signal, turn => this.runAgent(state, turn, stage),
        (outcome, slot) => this.emit({ type: 'agent:prepared', sessionId, roundId, outcome, slot }),
        outcome => {
          const published = this.emit(outcome)
          if (published.type === 'agent:result') cards.push(published.card)
        })
      if (!this.controller.signal.aborted) this.emit({ type: 'stage:completed', ...stageEvent })
      await this.options.persisted?.()
    }
    for (const stage of this.template.stages) {
      if (this.controller.signal.aborted) break
      if (stage.hostMode === 'intake' && !userInput) continue
      await wave(stage, participantsForRole(this.template, stage.role).map(participant => ({ participant })))
      if (policy?.afterStage === stage.id && !this.controller.signal.aborted) {
        const target = this.template.stages.find(item => item.id === policy.targetStage)!
        const turns = directedTurns(policy, participantsForRole(this.template, target.role), cards)
        if (turns.length) await wave({ id: 'directed-replies', role: target.role }, turns)
      }
    }
    const closing = this.template.stages.at(-1)!
    const missingSynthesis = closing.role === 'host' && (closing.hostMode ?? 'synthesis') === 'synthesis' && !cards.some(card => card.stageId === closing.id)
    if (this.controller.signal.aborted || !cards.length || missingSynthesis) {
      this.emit({ type: this.controller.signal.aborted ? 'round:interrupted' : 'round:failed', sessionId, roundId, roundNumber })
      return this.getState()
    }
    this.emit({ type: 'round:awaiting-user', sessionId, roundId, roundNumber })
    try {
      this.emit({ type: 'host:synthesis', sessionId, roundId, synthesis: synthesizeHostDraft(this.getState()) })
    } catch { /* draft is best-effort; facts remain queryable without it */ }
    return this.getState()
  }

  private async runAgent(state: RoundContext, { participant, challenges }: SeatTurn, stage: WorkflowStage): Promise<RoundtableSeatOutcome | undefined> {
    const { sessionId, roundId } = state
    const hostMode = participant.role === 'host' ? (stage.hostMode ?? 'synthesis') : undefined
    const turn = { sessionId, roundId, stageId: stage.id, agentId: participant.id, role: participant.role }
    this.emit({ type: 'agent:working', ...turn })
    const seat = new AbortController()
    const signal = AbortSignal.any([this.controller.signal, seat.signal])
    const timeout = setTimeout(() => seat.abort(new Error('Roundtable seat timed out')), this.options.seatTimeoutMs ?? 120_000)
    try {
      signal.throwIfAborted()
      if (hostMode) {
        for (const ops of hostPoolUpdates(this.state, roundId, hostMode, state.cards)) this.emit({ type: 'host:pool-update', sessionId, roundId, ops })
      }
      const agent = this.agents.get(participant.id)
      if (!agent) throw new Error('No agent for seat ' + participant.id)
      const evidence: RoundtableEvidenceRef[] = []
      const policy = this.state.directedReplies
      const replyTargets = stage.id === policy?.afterStage ? state.cards.filter(card => card.stageId === policy.targetStage).map(card => card.id) : undefined
      const questionId = this.state.userMessages.find(item => item.roundNumber === state.roundNumber)?.questionId
      const question = questionId && this.state.facts.find(fact => 'q-' + fact.id === questionId)
      const writesMinutes = hostMode === 'synthesis' && stage.id === this.template.stages.at(-1)?.id
      const topic = meetingTopic(this.state)
      const result = agent.run({
        signal, topic, sessionId, roundId, roundNumber: state.roundNumber,
        userInput: state.userInput, priorCards: state.cards, priorFacts: this.state.facts,
        ...(writesMinutes ? { minutesContext: { previous: projectRoundtableMinutes(this.state), userMessages: this.state.userMessages } } : {}),
        workspaceResources: this.state.workspaceResources, workspaceContext: this.state.workspaceContext,
        stageId: stage.id, hostMode, model: this.state.model, resultFormat: this.state.resultFormat,
        replyTargets, directedChallenges: challenges, replyInstruction: challenges && policy?.instruction,
        answering: questionId && question ? { questionId, text: question.content } : undefined, adoptions: this.state.adoptions,
        workspaceTools: { execute: (name, input) => this.executeWorkspaceTool(name, input, participant.id, roundId, evidence, signal) },
      })
      const output = await interruptible(result, signal)
      signal.throwIfAborted()
      if (typeof output !== 'string' && 'pass' in output) {
        if (!challenges?.length || !output.pass.trim()) throw new Error('A pass requires a directed challenge and a reason')
        return { type: 'agent:passed', ...turn, reason: output.pass.trim(), repliesTo: challenges }
      }
      const summary = (typeof output === 'string' ? output : output.summary).trim()
      if (!summary) throw new Error('Empty roundtable seat result')
      const questions = typeof output === 'string' ? undefined : [...new Set((output.questions ?? []).map(text => text.trim()).filter(Boolean))].slice(0, 4)
      const requested = typeof output === 'string' ? undefined : output.requestReply
      const replyRequest = requested && replyTargets?.includes(requested.targetCardId) && requested.question.trim()
        ? { targetCardId: requested.targetCardId, question: requested.question.trim() } : undefined
      const cited = new Set(challenges?.flatMap(item => [item.targetCardId, item.challengeCardId]))
      if (replyRequest) cited.add(replyRequest.targetCardId)
      const now = new Date().toISOString()
      const document = writesMinutes ? splitMinutes(summary, topic) : undefined
      const card: AgentResultCard = {
        id: `${roundId}/${stage.id}/${participant.id}`, sessionId, roundId, agentId: participant.id,
        stageId: stage.id, role: participant.role, title: document?.title ?? `${participant.role} result`, status: 'completed', summary: document?.body ?? summary,
        sections: [{ id: 'summary', title: 'Summary', markdown: document?.body ?? summary }],
        ...(document ? { minutes: { roundNumber: state.roundNumber, adoptedFactIds: (this.state.adoptions ?? []).map(item => item.factId) } } : {}),
        questions, proposals: typeof output === 'string' ? undefined : output.proposals?.slice(0, 4), replyRequest, repliesTo: challenges,
        evidenceRefs: [...evidence, ...state.cards.filter(item => cited.has(item.id) || summary.includes('[' + item.id + ']'))
          .map(item => ({ kind: 'agent-card' as const, cardId: item.id, sourceEventId: item.sourceEventIds[0] }))],
        createdAt: now, updatedAt: now, sourceEventIds: [],
      }
      return { type: 'agent:result', sessionId, roundId, card }
    } catch (error) {
      if (this.controller.signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      return { type: 'agent:error', ...turn, error: message, code: seat.signal.aborted ? 'timeout' : 'failed', repliesTo: challenges }
    } finally {
      clearTimeout(timeout)
      seat.abort()
    }
  }

  private allParticipants(): ParticipantInstance[] { return this.template.participants.flatMap((item) => item.instances) }
  private async executeWorkspaceTool(name: 'workspace.list' | 'workspace.read' | 'workspace.readRange', input: Record<string, unknown>, agentId: string, roundId: string, evidence: RoundtableEvidenceRef[], signal: AbortSignal): Promise<unknown> {
    if (signal.aborted) throw workspaceToolError('WORKSPACE_TOOL_CANCELLED', 'Roundtable workspace tool cancelled')
    const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId : ''
    const resource = this.state.workspaceResources.find((item) => item.workspaceId === workspaceId)
    // This throw becomes a tool-result error (not a fatal run error), so name
    // the valid ids: the model can retry with a corrected workspaceId.
    if (!resource) throw workspaceToolError('WORKSPACE_TOOL_NOT_ATTACHED', `Workspace "${workspaceId || '(empty)'}" is not attached to this roundtable. Attached ids: ${this.state.workspaceResources.map((item) => item.workspaceId).join(', ') || '(none)'}. Copy one exactly.`)
    const toolCallId = `tool-${Date.now()}-${Math.random().toString(36).slice(2)}`
    this.emit({ type: 'workspace:tool-started', sessionId: this.state.sessionId!, roundId, agentId, toolCallId, toolName: name, workspaceId })
    if (signal.aborted) {
      this.emit({ type: 'workspace:tool-cancelled', sessionId: this.state.sessionId!, roundId, agentId, toolCallId, toolName: name, workspaceId })
      throw workspaceToolError('WORKSPACE_TOOL_CANCELLED', 'Roundtable workspace tool cancelled')
    }
    const tool = new AbortController()
    const toolSignal = AbortSignal.any([signal, tool.signal])
    try {
      const task = interruptible(executeRoundtableWorkspaceTool(name, input, { workspaceId, workspaceRoot: resource.workspacePath, signal: toolSignal }), toolSignal)
      const result = this.toolTimeoutMs > 0
        ? await withTimeout(task, this.toolTimeoutMs, 'WORKSPACE_TOOL_TIMEOUT', `Workspace tool timed out: ${name}`)
        : await task
      signal.throwIfAborted()
      const value = result as { path?: string; sha256?: string; lineStart?: number; lineEnd?: number }
      const evidenceRef = value.sha256 && value.path ? { kind: 'workspace-file' as const, workspaceId, relativePath: value.path, sha256: value.sha256, capturedAt: new Date().toISOString(), lineStart: value.lineStart, lineEnd: value.lineEnd, origin: 'tool' as const } : undefined
      const logged = this.emit({ type: 'workspace:tool-completed', sessionId: this.state.sessionId!, roundId, agentId, toolCallId, toolName: name, workspaceId, evidenceRef })
      if (logged.type === 'workspace:tool-completed' && logged.evidenceRef) evidence.push(logged.evidenceRef)
      return result
    } catch (error) {
      if (this.state.phase !== 'running') throw error
      if (signal.aborted) this.emit({ type: 'workspace:tool-cancelled', sessionId: this.state.sessionId!, roundId, agentId, toolCallId, toolName: name, workspaceId })
      else this.emit({ type: 'workspace:tool-failed', sessionId: this.state.sessionId!, roundId, agentId, toolCallId, toolName: name, workspaceId, errorCode: error && typeof error === 'object' && 'code' in error ? String(error.code) : 'WORKSPACE_TOOL_FAILED', error: error instanceof Error ? error.message : String(error) })
      throw error
    } finally {
      tool.abort()
    }
  }
  private emit(event: RoundtableEvent): RoundtableEventEnvelope {
    const eventId = `${event.type}-${randomUUID()}`
    let normalizedEvent: RoundtableEvent = event
    if (event.type === 'agent:result') {
      const knownQuestions = new Set(this.state.facts.filter(fact => fact.kind === 'question').map(fact => normalizeRoundtableText(fact.content)))
      const requiresUserAction = event.card.questions?.some(text => !knownQuestions.has(normalizeRoundtableText(text))) ?? false
      normalizedEvent = { ...event, card: { ...event.card, requiresUserAction, sourceEventIds: [eventId] } }
    } else if (event.type === 'workspace:evidence-captured') {
      normalizedEvent = { ...event, refs: event.refs.map((ref) => ({ ...ref, sourceEventId: eventId })) }
    } else if (event.type === 'host:pool-update') {
      normalizedEvent = { ...event, ops: event.ops.map((op) => ({ ...op, fact: { ...op.fact, sourceEventIds: [...new Set([...op.fact.sourceEventIds, eventId])] } })) }
    } else if (event.type === 'workspace:tool-completed' && event.evidenceRef) {
      normalizedEvent = { ...event, evidenceRef: { ...event.evidenceRef, sourceEventId: eventId } }
    }
    const envelope: RoundtableEventEnvelope = { ...normalizedEvent, eventId, occurredAt: new Date().toISOString(), seq: this.state.version + 1 }
    this.state = reduceRoundtableEvent(this.state, envelope)
    this.listeners.forEach((listener) => listener(envelope))
    return envelope
  }
}
