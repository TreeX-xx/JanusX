import type {
  SuperAgentChange, SuperAgentInputReceipt, SuperAgentResourceContent,
  SuperAgentSnapshot, SuperAgentSubmitInput, SuperAgentWorkDetail,
} from '../superagent'
import type { SuperAgentEnvironmentChange, SuperAgentEnvironmentDecision, SuperAgentEnvironmentSnapshot, SuperAgentGitOperation } from '../superagent-environment'
import type { SuperAgentAppendInput, SuperAgentContinueInput, SuperAgentNativeLog, SuperAgentPreparedWork, SuperAgentWorkerControl, SuperAgentWorkerSnapshot } from '../superagent-worker'
import type { SuperAgentQueueControl, SuperAgentScheduleEntry, SuperAgentScheduleSnapshot, SuperAgentWorkControl } from '../superagent-scheduling'
import type { WorkerModelSettings, WorkerSettingsIdentity, WorkerSettingsState } from '../superagent-worker-settings'
import type { WorkerPolicy } from '../superagent-worker-settings'
import type { SuperAgentWorkflow, SuperAgentWorkflowControl, SuperAgentWorkflowSnapshot, WorkflowSelection } from '../superagent-workflow'

import type { ProjectWorkflowDefinition, ProjectWorkflowDelete, ProjectWorkflowSave, ProjectWorkflowSummary } from '../project-workflow'
import type { HistoryAction, WorkGroup, WorkGroupControl, WorkPage, WorkQuery, WorkRef, WorkReview } from '../work-continuity'

export interface SuperAgentWorkspaceRequest {
  topics?: Array<import('../conversation-topics').TopicRouteRequest['candidates'][number] & { workspaceId: string }>
  reasoningEffort?: import('../superagent-engine').CodexEffort
  text: string
  focusedId: string | null
  recent: Array<{ workspaceId: string | null; role: 'user' | 'assistant'; content: string }>
  providerId?: string
  modelId?: string
}

export type SuperAgentWorkspaceRoute = { kind: 'workspace'; workspaceId: string; topic?: import('../conversation-topics').TopicRoute } | { kind: 'global' } | { kind: 'clarify' }

/** Desktop receipts are separate from delivery of an input to a native Worker. */
export interface WorkerInboxItem {
  id: string
  workspaceId: string
  workId: string
  conversationId: string
  title: string
  summary: string
  kind: 'ready' | 'question' | 'failure' | 'blocked' | 'interrupted' | 'awaiting-approval'
  createdAt: number
  resourceId?: string
  receivedAt?: number
  readAt?: number
  /** When delivery is unconfirmed, only due attempts may request an automatic receipt. */
  deliver: boolean
  retryAt?: number
}

export interface WorkerInboxAck { received: string[]; read: string[] }

export const SUPERAGENT_CHANNELS = {
  searchHistory: 'superagent:search-history',
  inspectHistory: 'superagent:inspect-history',
  planHistory: 'superagent:plan-history',
  workGroups: 'superagent:work-groups',
  controlWorkGroup: 'superagent:control-work-group',
  workGroupsChanged: 'superagent:work-groups-changed',
  parallel: 'superagent:parallel',
  advice: 'superagent:advice',
  adviceChanged: 'superagent:advice-changed',
  parallelChanged: 'superagent:parallel-changed',
  controlParallel: 'superagent:control-parallel',
  inbox: 'superagent:inbox',
  acknowledgeInbox: 'superagent:acknowledge-inbox',
  inboxChanged: 'superagent:inbox-changed',
  available: 'superagent:available',
  routeWorkspace: 'superagent:route-workspace',
  codexModels: 'superagent:codex-models',
  workerModels: 'superagent:worker-models',
  workflows: 'superagent:workflows',
  projectWorkflows: 'superagent:project-workflows',
  projectWorkflow: 'superagent:project-workflow',
  saveProjectWorkflow: 'superagent:save-project-workflow',
  deleteProjectWorkflow: 'superagent:delete-project-workflow',
  projectWorkflowTopics: 'superagent:project-workflow-topics',
  projectWorkflowSources: 'superagent:project-workflow-sources',
  projectWorkflowsChanged: 'superagent:project-workflows-changed',
  controlWorkflow: 'superagent:control-workflow',
  decideWorkflow: 'superagent:decide-workflow',
  workflowsChanged: 'superagent:workflows-changed',
  workerPolicy: 'superagent:worker-policy',
  updateWorkerPolicy: 'superagent:update-worker-policy',
  workerDefaults: 'superagent:worker-defaults',
  workerIdleTimeoutMinutes: 'superagent:worker-idle-timeout-minutes',
  updateWorkerIdleTimeoutMinutes: 'superagent:update-worker-idle-timeout-minutes',
  updateWorkerDefaults: 'superagent:update-worker-defaults',
  workerSettings: 'superagent:worker-settings',
  configureWorker: 'superagent:configure-worker',
  refreshWorkerModels: 'superagent:refresh-worker-models',
  submitInput: 'superagent:submit-input',
  snapshot: 'superagent:snapshot',
  workDetail: 'superagent:work-detail',
  readResource: 'superagent:read-resource',
  changed: 'superagent:changed',
  environments: 'superagent:environments',
  decideEnvironmentOperation: 'superagent:decide-environment-operation',
  environmentsChanged: 'superagent:environments-changed',
  prepareWorker: 'superagent:prepare-worker',
  startWorker: 'superagent:start-worker',
  appendWorker: 'superagent:append-worker',
  continueWorker: 'superagent:continue-worker',
  workers: 'superagent:workers',
  controlWorker: 'superagent:control-worker',
  workerChanged: 'superagent:worker-changed',
  workerLog: 'superagent:worker-log',
  workerReply: 'superagent:worker-reply',
  schedule: 'superagent:schedule',
  configureCapacity: 'superagent:configure-capacity',
  controlWork: 'superagent:control-work',
  controlQueue: 'superagent:control-queue',
  scheduleChanged: 'superagent:schedule-changed',
} as const

/** Renderer can submit user input and read records, never forge worker reports or delivery. */
export interface SuperAgentAPI {
  searchHistory(query: WorkQuery): Promise<WorkPage>
  inspectHistory(ref: WorkRef): Promise<WorkReview>
  planHistory(input: HistoryAction): Promise<WorkGroup>
  workGroups(): Promise<WorkGroup[]>
  controlWorkGroup(input: WorkGroupControl): Promise<void>
  onWorkGroupsChanged(callback: () => void): () => void
  parallel(workspaceId: string): Promise<import('../parallel-work').ParallelActivity[]>
  controlParallel(value: import('../parallel-work').ParallelControl): Promise<void>
  advice(workspaceId: string): Promise<import('../worker-advice').WorkerAdvice[]>
  onAdviceChanged(callback: (change: { workspaceId: string }) => void): () => void
  onParallelChanged(callback: (change: {workspaceId:string}) => void): () => void
  inbox(workspaceId: string): Promise<WorkerInboxItem[]>
  acknowledgeInbox(workspaceId: string, ack: WorkerInboxAck): Promise<void>
  onInboxChanged(callback: (change: { workspaceId: string }) => void): () => void
  available(workspaceId?: string): Promise<boolean>
  routeWorkspace(request: SuperAgentWorkspaceRequest): Promise<SuperAgentWorkspaceRoute>
  codexModels(): Promise<string[]>
  workerModels(backend: 'codex' | 'claude'): Promise<import('../conversation-display').ConversationModelOption[]>
  workflows(workspaceId: string): Promise<SuperAgentWorkflowSnapshot>
  projectWorkflows(workspaceId: string): Promise<ProjectWorkflowSummary[]>
  projectWorkflow(workspaceId: string, id: string, version?: number): Promise<ProjectWorkflowDefinition>
  saveProjectWorkflow(input: ProjectWorkflowSave): Promise<ProjectWorkflowDefinition>
  deleteProjectWorkflow(input: ProjectWorkflowDelete): Promise<void>
  projectWorkflowTopics(workspaceId: string, query: string): Promise<Array<{ ref: string; title: string }>>
  projectWorkflowSources(workspaceId: string, refs: string[]): Promise<import('../superagent-workflow').WorkflowKnowledge[]>
  onProjectWorkflowsChanged(callback: (change: { workspaceId: string }) => void): () => void
  controlWorkflow(control: SuperAgentWorkflowControl): Promise<SuperAgentWorkflow>
  decideWorkflow(selection: WorkflowSelection): Promise<SuperAgentWorkflow>
  onWorkflowsChanged(callback: (change: { workspaceId: string }) => void): () => void
  workerPolicy(): Promise<WorkerPolicy>
  updateWorkerPolicy(policy: WorkerPolicy): Promise<WorkerPolicy>
  workerDefaults(backend?: 'codex' | 'claude'): Promise<WorkerModelSettings>
  workerIdleTimeoutMinutes(): Promise<number>
  updateWorkerIdleTimeoutMinutes(minutes: number): Promise<number>
  updateWorkerDefaults(settings: WorkerModelSettings): Promise<WorkerModelSettings>
  workerSettings(identity: WorkerSettingsIdentity): Promise<WorkerSettingsState>
  configureWorker(identity: WorkerSettingsIdentity, settings: WorkerModelSettings | null): Promise<WorkerSettingsState>
  refreshWorkerModels(identity: WorkerSettingsIdentity): Promise<WorkerSettingsState>
  submitInput(input: SuperAgentSubmitInput): Promise<SuperAgentInputReceipt>
  snapshot(workspaceId: string): Promise<SuperAgentSnapshot>
  workDetail(workspaceId: string, workId: string): Promise<SuperAgentWorkDetail>
  readResource(workspaceId: string, resourceId: string): Promise<SuperAgentResourceContent>
  onChanged(callback: (change: SuperAgentChange) => void): () => void
  environments(workspaceId: string): Promise<SuperAgentEnvironmentSnapshot>
  decideEnvironmentOperation(decision: SuperAgentEnvironmentDecision): Promise<SuperAgentGitOperation>
  onEnvironmentsChanged(callback: (change: SuperAgentEnvironmentChange) => void): () => void
  prepareWorker(input: SuperAgentSubmitInput): Promise<SuperAgentPreparedWork>
  startWorker(workspaceId: string, workId: string): Promise<SuperAgentScheduleEntry>
  appendWorker(input: SuperAgentAppendInput): Promise<SuperAgentWorkerSnapshot>
  continueWorker(input: SuperAgentContinueInput & { accessMode?: 'read-only' }): Promise<SuperAgentPreparedWork>
  workers(workspaceId: string): Promise<SuperAgentWorkerSnapshot[]>
  controlWorker(control: SuperAgentWorkerControl): Promise<SuperAgentWorkerSnapshot>
  onWorkerChanged(callback: (snapshot: SuperAgentWorkerSnapshot) => void): () => void
  workerLog(workspaceId: string, executionId: string): Promise<SuperAgentNativeLog>
  workerReply?(workspaceId: string, workId: string, reportId: string): Promise<import('../worker-reply').WorkerReply | undefined>
  schedule(workspaceId: string): Promise<SuperAgentScheduleSnapshot>
  configureCapacity(maxConcurrentWorkers: number): Promise<number>
  controlWork(control: SuperAgentWorkControl): Promise<unknown>
  controlQueue(control: SuperAgentQueueControl): Promise<SuperAgentScheduleSnapshot>
  onScheduleChanged(callback: (change: { workspaceId: string }) => void): () => void
}
