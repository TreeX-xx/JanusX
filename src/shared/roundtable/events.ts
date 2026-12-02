import type { DirectedReplyPolicy, ParticipantInstance, WorkflowRole, WorkflowTemplate } from './workflow-template'

export type AgentWorkState = 'queued' | 'working' | 'completed' | 'failed' | 'awaiting-input' | 'cancelled'

export interface RoundtableMinutesDocument {
  title: string
  body: string
}

export interface AgentResultCard {
  id: string
  sessionId: string
  roundId: string
  agentId: string
  stageId?: string
  role: WorkflowRole
  title: string
  status: AgentWorkState
  summary: string
  createdAt: string
  updatedAt: string
  sourceEventIds: string[]
  /** For a closing host card, title and summary contain the complete reader-facing document. */
  minutes?: { roundNumber: number; adoptedFactIds: string[] }
  sections?: Array<{ id: string; title: string; markdown: string }>
  evidenceRefs?: RoundtableEvidenceRef[]
  requiresUserAction?: boolean
  questions?: string[]
  proposals?: RoundtableProposal[]
  replyRequest?: RoundtableReplyRequest
  repliesTo?: RoundtableDirectedChallenge[]
}

export interface RoundtableReplyRequest { targetCardId: string; question: string }
export interface RoundtableDirectedChallenge extends RoundtableReplyRequest { challengeCardId: string }
export interface RoundtableAdvanceOptions { expectedRound?: number; questionId?: string }
export interface RoundtableModelRef { providerId: string; modelId: string }
export interface RoundtableProposal { kind: 'action' | 'decision'; text: string }

export type RoundtableEvidenceRef =
  | { kind: 'workspace-file'; workspaceId: string; relativePath: string; sha256?: string; capturedAt?: string; sourceEventId?: string; workspaceVersion?: string; lineStart?: number; lineEnd?: number; origin?: 'snapshot' | 'tool' }
  | { kind: 'agent-card'; cardId: string; sourceEventId?: string }
  | { kind: 'event'; eventId: string }
export interface RoundtableWorkspaceResource {
  workspaceId: string
  workspacePath: string
  workspaceName: string
}

export type RoundtableFactStatus = 'confirmed' | 'proposal' | 'concern' | 'pending-validation' | 'rejected' | 'resolved'

export interface RoundtableFact {
  id: string
  kind: 'decision' | 'evidence' | 'risk' | 'action' | 'question' | 'requirement' | 'solution'
  status: RoundtableFactStatus
  title: string
  content: string
  sourceEventIds: string[]
  updatedAt: string
  fromAgentId?: string
  roundNumber?: number
  /** Structured questions are answered by an explicitly addressed user message. */
  explicitQuestion?: boolean
}

export interface ParchmentDocument {
  version: number
  title: string
  conclusion: string
  decisions: RoundtableFact[]
  evidence: RoundtableFact[]
  risks: RoundtableFact[]
  actions: RoundtableFact[]
  unresolved: RoundtableFact[]
  sourceEventIds: string[]
  humanReadable: HumanReadableParchment
  adoptions?: RoundtableAdoption[]
}

export interface HumanReadableParchment {
  title: string
  conclusion: string
  decisions: string[]
  evidence: string[]
  risks: string[]
  actions: string[]
  pending: string[]
  conflicts: Array<{ topic: string; status: string }>
  draft: boolean
  adoptions?: RoundtableAdoption[]
  sourceEventIds: string[]
}

export interface HostSynthesisConflict {
  id: string
  topic: string
  factIds: string[]
  status: 'open' | 'resolving' | 'resolved'
  basis?: 'directed' | 'inferred'
  sourceEventIds: string[]
}

export interface HostSynthesis {
  /** A final editorial revision when decisions changed after the last round. */
  document?: RoundtableMinutesDocument
  roundNumber: number
  final: boolean
  conclusion: string
  decisions: string[]
  evidence: string[]
  pending: string[]
  conflicts: HostSynthesisConflict[]
  risks: string[]
  actions: string[]
  /** §37.8: open/answered questions derived from question-kind facts. */
  questions: RoundtableQuestion[]
  adoptions?: RoundtableAdoption[]
  sourceEventIds: string[]
  createdAt: string
}

/**
 * §37.6/§37.8: a member question collected by the host into the pool.
 * `fromAgentId` is empty when the origin cannot be attributed (e.g. facts
 * recorded before per-agent attribution existed); renderers fall back to a
 * generic member label in that case.
 */
export interface RoundtableQuestion {
  id: string
  text: string
  fromAgentId: string
  roundNumber: number
  status: 'open' | 'answered'
  factId?: string
  sourceEventIds: string[]
}

/**
 * §37.3: host-only pool write. Agents propose deltas; only ops carried by
 * `host:pool-update` mutate the shared pool (add new entries, update content,
 * or transition status). `opId` + envelope `eventId` dedup make retries safe.
 */
export interface RoundtablePoolUpdateOp {
  opId: string
  action: 'add' | 'update' | 'set-status'
  fact: RoundtableFact
}

export interface RoundtableUserMessage {
  id: string
  text: string
  roundNumber: number
  createdAt: string
  sourceEventId?: string
  questionId?: string
}

export interface RoundtableAdoption {
  factId: string
  roundNumber: number
  kind: RoundtableFact['kind']
  content: string
  sourceEventIds: string[]
}

export interface RoundtableState {
  phase: 'idle' | 'running' | 'awaiting-user' | 'failed' | 'interrupted' | 'ended'
  workflowId?: string
  workflowVersion?: string
  toolTimeoutMs?: number
  startFingerprint?: string
  model?: RoundtableModelRef
  directedReplies?: DirectedReplyPolicy
  resultFormat?: WorkflowTemplate['resultFormat']
  sessionId?: string
  roundNumber: number
  userInput?: string
  participants: ParticipantInstance[]
  cards: AgentResultCard[]
  errors: string[]
  facts: RoundtableFact[]
  eventIds: string[]
  version: number
  workspaceResources: RoundtableWorkspaceResource[]
  workspaceContext?: string
  workspaceContextFiles?: string[]
  workspaceEvidenceRefs?: Extract<RoundtableEvidenceRef, { kind: 'workspace-file' }>[]
  hostDrafts?: HostSynthesis[]
  userMessages: RoundtableUserMessage[]
  /** Idempotency keys for advance retries: requestId -> created roundNumber. */
  advanceKeys?: Record<string, number>
  advanceOptions?: Record<string, RoundtableAdvanceOptions>
  adoptions?: RoundtableAdoption[]
  pendingSeats?: Array<{ slot: number; outcome: RoundtableSeatOutcome }>
  stage?: { id: string; roundId: string; seatIds: string[]; status: 'running' | 'completed' | 'interrupted' | 'failed' }
  passes?: Array<Extract<RoundtableSeatOutcome, { type: 'agent:passed' }> & { sourceEventId?: string }>
  seatFailures?: Array<Extract<RoundtableSeatOutcome, { type: 'agent:error' }> & { sourceEventId?: string }>
}

export type RoundtableSeatOutcome =
  | { type: 'agent:result'; sessionId: string; roundId: string; card: AgentResultCard }
  | { type: 'agent:error'; sessionId: string; roundId: string; stageId?: string; agentId: string; role: WorkflowRole; error: string; code?: 'timeout' | 'failed'; repliesTo?: RoundtableDirectedChallenge[] }
  | { type: 'agent:passed'; sessionId: string; roundId: string; stageId: string; agentId: string; role: WorkflowRole; reason: string; repliesTo: RoundtableDirectedChallenge[] }

export type RoundtableEvent =
  | ({ type: 'session:created'; sessionId: string; workflowId: string; workflowVersion: string; startFingerprint?: string; directedReplies?: DirectedReplyPolicy; resultFormat?: WorkflowTemplate['resultFormat']; initialMessage?: RoundtableUserMessage; toolTimeoutMs?: number; participants?: ParticipantInstance[]; workspaceResources?: RoundtableWorkspaceResource[]; workspaceContext?: string; workspaceContextFiles?: string[] })
  | ({ type: 'workspace:evidence-captured'; sessionId: string; refs: Extract<RoundtableEvidenceRef, { kind: 'workspace-file' }>[] })
  | ({ type: 'model:selected'; sessionId: string; model: RoundtableModelRef })
  | ({ type: 'workspace:tool-started'; sessionId: string; roundId: string; agentId: string; toolCallId: string; toolName: string; workspaceId: string })
  | ({ type: 'workspace:tool-completed'; sessionId: string; roundId: string; agentId: string; toolCallId: string; toolName: string; workspaceId: string; evidenceRef?: Extract<RoundtableEvidenceRef, { kind: 'workspace-file' }> })
  | ({ type: 'workspace:tool-failed'; sessionId: string; roundId: string; agentId: string; toolCallId: string; toolName: string; workspaceId: string; errorCode: string; error: string })
  | ({ type: 'workspace:tool-cancelled'; sessionId: string; roundId: string; agentId: string; toolCallId: string; toolName: string; workspaceId: string })
  | ({ type: 'round:started'; sessionId: string; roundId: string; roundNumber: number; trigger: 'initial-input' | 'user-advance'; userInput?: string; requestId?: string; options?: RoundtableAdvanceOptions; message?: RoundtableUserMessage })
  | ({ type: 'user:message'; sessionId: string; message: RoundtableUserMessage })
  | ({ type: 'user:adopted'; sessionId: string; adoption: RoundtableAdoption })
  | ({ type: 'stage:started' | 'stage:completed'; sessionId: string; roundId: string; stageId: string; seatIds: string[] })
  | ({ type: 'agent:queued'; sessionId: string; roundId: string; stageId?: string; agentId: string; role: WorkflowRole })
  | ({ type: 'agent:working'; sessionId: string; roundId: string; stageId?: string; agentId: string; role: WorkflowRole })
  | RoundtableSeatOutcome
  | ({ type: 'agent:prepared'; sessionId: string; roundId: string; slot: number; outcome: RoundtableSeatOutcome })
  | ({ type: 'agent:buffered'; sessionId: string; roundId: string; slot: number })
  | ({ type: 'round:failed' | 'round:interrupted'; sessionId: string; roundId: string; roundNumber: number; cause?: 'restart' })
  | ({ type: 'round:awaiting-user'; sessionId: string; roundId: string; roundNumber: number })
  | ({ type: 'host:synthesis'; sessionId: string; roundId: string; synthesis: HostSynthesis })
  | ({ type: 'host:pool-update'; sessionId: string; roundId: string; ops: RoundtablePoolUpdateOp[] })
  | ({ type: 'session:save-failed'; sessionId: string })
  | ({ type: 'session:ended'; sessionId: string })

export type RoundtableEventEnvelope = RoundtableEvent & { eventId: string; occurredAt: string; seq?: number }

export interface RoundtableSeatInput {
  signal: AbortSignal
  topic?: string
  sessionId: string
  roundId: string
  roundNumber: number
  userInput?: string
  priorCards: AgentResultCard[]
  priorFacts?: RoundtableFact[]
  /** Present only for the editor of the cumulative minutes. */
  minutesContext?: { previous: (RoundtableMinutesDocument & { roundNumber: number }) | null; userMessages: RoundtableUserMessage[] }
  workspaceResources?: RoundtableWorkspaceResource[]
  workspaceContext?: string
  stageId: string
  hostMode?: 'intake' | 'merge' | 'synthesis'
  workspaceTools?: RoundtableWorkspaceToolExecutor
  model?: RoundtableModelRef
  resultFormat?: WorkflowTemplate['resultFormat']
  replyTargets?: string[]
  directedChallenges?: RoundtableDirectedChallenge[]
  replyInstruction?: string
  answering?: { questionId: string; text: string }
  adoptions?: RoundtableAdoption[]
}
export type RoundtableSeatResult = string | { summary: string; questions?: string[]; proposals?: RoundtableProposal[]; requestReply?: RoundtableReplyRequest } | { pass: string }
export interface RoundtableSeat {
  run(input: RoundtableSeatInput): Promise<RoundtableSeatResult>
}
export type FixtureAgent = RoundtableSeat

export interface RoundtableWorkspaceToolExecutor {
  execute(name: 'workspace.list' | 'workspace.read' | 'workspace.readRange', input: Record<string, unknown>): Promise<unknown>
}
