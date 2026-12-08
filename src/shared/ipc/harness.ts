import type { HarnessWorkspaceStatus, HarnessInitPreview } from '@janusx/note-tools'
import type { Blueprint } from '../../../plugins/blueprint/src/shared/janus/types'
import type { WorkContract } from '@janus-agent/harness-core'
import type { NoteReadSnapshot, NoteSourceRead } from '../notes'

export const HARNESS_COMMAND_CHANNELS = {
  workspaceStatus: 'harness:workspace:status',
  initPreview: 'harness:init:preview',
  initApply: 'harness:init:apply',
  initUndo: 'harness:init:undo',
  noteChatChanges: 'harness:note:chat-changes',
  noteRead: 'harness:note:read',
  resolve: 'harness:resolve',
  projectGraph: 'harness:project-graph',
  rescan: 'harness:rescan',
  getRev: 'harness:index:rev',
  warmup: 'harness:index:warmup',
  noteSnapshot: 'harness:notes:snapshot',
  apply: 'harness:apply',
  bindingsGet: 'harness:bindings:get',
  bindingsSet: 'harness:bindings:set',
  sharePreview: 'harness:share:preview',
  shareExport: 'harness:share:export',
  shareImportPreview: 'harness:share:import-preview',
  shareImportApply: 'harness:share:import-apply',
  runStatus: 'harness:run:status',
  runList: 'harness:run:list',
  runCloseout: 'harness:run:closeout',
  runHandoffRead: 'harness:run:handoff-read',
  runThreads: 'harness:run:threads',
  runThread: 'harness:run:thread',
  runTranscript: 'harness:run:transcript',
  taskRead: 'harness:task:read',
  taskAdopt: 'harness:task:adopt',
  undoPreview: 'harness:undo:preview',
  undoApply: 'harness:undo:apply',
  migratePreview: 'harness:migrate:preview',
  migrateApply: 'harness:migrate:apply',
} as const

export const HARNESS_EVENT_CHANNELS = {
  changed: 'harness:changed',
} as const

/** Coded failure envelope. IPC transports plain data, never Error instances. */
export interface HarnessFailure {
  code: 'HARNESS_CONFLICT' | 'HARNESS_MANAGED' | 'HARNESS_READONLY' | 'NOT_FOUND' | 'SCHEMA_INVALID' | 'UNSUPPORTED_SCHEMA' | 'CONFLICT' | 'RECOVERY_REQUIRED' | 'APPROVAL_REQUIRED' | 'PERMISSION_DENIED' | 'IO_ERROR' | 'NOT_READY' | 'STALE_BASELINE' | 'BUSY' | 'DEPENDENCY_UNSATISFIED' | 'INVALID_RELATION' | 'UNRESOLVED_REFERENCE' | 'CAPABILITY_UNAVAILABLE'
  message: string
  path?: string
  expectedHash?: string
  currentHash?: string
}

export interface HarnessResolveResult {
  ok: boolean
  root?: string
  repoId?: string | null
  repoName?: string
  projectId?: string
  diagnostics: Array<{ code: string; message: string }>
}

export interface HarnessGraphResult {
  blueprint: Blueprint
  rev: number
  repoId: string | null
  repoName: string
  invalid: Array<{ relPath: string; diagnostics: Array<{ code: string; message: string }> }>
  adapterVersion: string
}

export type HarnessEditOp =
  | { kind: 'create'; nodeType: 'epic' | 'feature' | 'task' | 'issue'; title: string; parentUri?: string | null }
  | { kind: 'update'; uri: string; expectedHash: string; patch: Record<string, unknown> }
  | { kind: 'rename'; uri: string; expectedHash: string; relativePath: string }
  | { kind: 'reparent'; uri: string; expectedHash: string; parentUri: string | null }
  | { kind: 'archive'; uri: string; expectedHash: string; reason: string }

export interface HarnessApplyResult {
  txId: string
  applied: Array<{ operationId: string; uri: string; relPath?: string }>
}

export interface HarnessBinding {
  repoId: string
  checkoutId: string
  path: string
  selected: boolean
}

export interface HarnessShareSelection {
  ids?: string[]
}

export interface HarnessShareImportNote {
  id: string
  action: 'create' | 'replace' | 'identical' | 'invalid'
  reason?: string
}

export interface HarnessShareImportReceipt {
  id: string
  action: 'applied' | 'kept' | 'invalid' | 'conflict'
  reason?: string
}

export interface HarnessShareImportPreview {
  notes: HarnessShareImportNote[]
  receipts: HarnessShareImportReceipt[]
}

export interface HarnessShareImportResult {
  notes: Array<{ id: string; action: 'applied' | 'identical' | 'invalid'; reason?: string }>
  receipts: HarnessShareImportReceipt[]
}

export interface HarnessChangedEvent {
  root: string
  rev: number
  kinds: string[]
  external: boolean
  error?: string
}

export interface HarnessRunState {
  runId: string
  taskUri: string
  mode: string
  state: string
  attempt: number
  executor: string
  closeout: string
  receipts: number
  updatedAt: string
  local?: boolean
  validity?: 'unverified' | 'valid' | 'stale'
  repairBudget: { maxAuto: number; usedAuto: number }
}

export interface HarnessRunCloseoutResult {
  satisfied: boolean
  detail: string
}

export interface HarnessRunHandoff {
  path: string
  markdown: string
}

export interface HarnessThreadAttempt {
  attempt: number
  manifestHash: string
  checks: Array<{ id: string; kind: string; status: string }>
  reviewVerdict?: string
  receiptId?: string
  at: string
}

export interface HarnessThreadSummary {
  runId: string
  taskUri: string
  mode: string
  state: string
  attempt: number
  receipts: number
  updatedAt: string
  hasThread: boolean
  attempts: number
  lastVerdict?: string
  hasModel: boolean
}

export interface HarnessThreadDetail extends HarnessThreadSummary {
  model?: { providerId: string; modelId: string }
  reviewerModel?: { providerId: string; modelId: string }
  reviewer?: string
  history: HarnessThreadAttempt[]
}

export interface HarnessImplementationTurn {
  id: string
  taskUri: string
  attempt: number
  baselineHash: string
  providerId: string
  modelId: string
  status: 'running' | 'completed' | 'cancelled' | 'failed' | 'interrupted'
  text: string
  tools: Array<{ id: string; name: string; status: string; summary?: string }>
  error?: string
  truncated: boolean
  startedAt: string
  updatedAt: string
}

export interface HarnessTranscript {
  runId: string
  active: boolean
  turns: HarnessImplementationTurn[]
}

export interface HarnessUndoFile {
  operationId: string
  relPath: string
  status: 'reversible' | 'already-reverted' | 'conflict' | 'unsupported'
  beforeHash: string | null
  afterHash: string | null
}

export interface HarnessUndoPreview {
  txId: string
  changeSetId: string
  revision: number
  files: HarnessUndoFile[]
  reversible: boolean
}

export interface HarnessUndoResult {
  txId: string
  reverted: string[]
}

export interface HarnessMigrationNote {
  nodeId: string
  title: string
  kind: string
  lifecycle: string
  noteId: string
  uri: string
}

export interface HarnessMigrationPreview {
  blueprintId: string
  name: string
  nodeCount: number
  auditCount: number
  appliedAuditCount: number
  notes: HarnessMigrationNote[]
  relationCount: number
  warnings: string[]
  targetRepoId: string
}

export interface HarnessMigrationResult {
  txId: string
  uris: string[]
  reportUri: string
  archivedPath: string
}

export interface HarnessTaskContractInput {
  scope: string
  criteria: Array<{ id: string; text: string }>
  work: WorkContract
}

export interface HarnessTaskDraft {
  uri: string
  hash: string
  lifecycle: string
  repoId: string
  hasExecution: boolean
  contract: HarnessTaskContractInput
}

export interface HarnessAPI {
  workspaceStatus(cwd: string): Promise<HarnessWorkspaceStatus>
  initPreview(cwd: string, name: string): Promise<HarnessInitPreview>
  initApply(cwd: string, previewId: string, confirmForeign: boolean): Promise<{ refreshError?: string }>
  initUndo(cwd: string, previewId: string): Promise<{ refreshError?: string }>
  noteRead(cwd: string, uri: string): Promise<NoteSourceRead>
  taskRead(cwd: string, uri: string): Promise<HarnessTaskDraft>
  taskAdopt(cwd: string, uri: string, expectedHash: string, contract: HarnessTaskContractInput): Promise<HarnessTaskDraft>
  resolve(cwd: string): Promise<HarnessResolveResult>
  projectGraph(cwd: string): Promise<HarnessGraphResult | null>
  rescan(cwd: string): Promise<{ rev: number; ms: number }>
  getRev(cwd: string): Promise<number>
  warmup(cwd: string): Promise<{ rev: number; ms: number }>
  noteSnapshot(cwd: string): Promise<NoteReadSnapshot>
  apply(cwd: string, operations: HarnessEditOp[], reason: string): Promise<HarnessApplyResult>
  getBindings(cwd: string): Promise<HarnessBinding[]>
  setBinding(cwd: string, binding: HarnessBinding): Promise<HarnessBinding[]>
  sharePreview(cwd: string, selection: HarnessShareSelection): Promise<{ notes: number; json: string }>
  shareExport(cwd: string, selection: HarnessShareSelection, outPath: string): Promise<{ outPath: string; notes: number }>
  shareImportPreview(cwd: string, snapshot: unknown): Promise<HarnessShareImportPreview>
  shareImportApply(cwd: string, snapshot: unknown): Promise<HarnessShareImportResult>
  runStatus(cwd: string, runId: string): Promise<HarnessRunState>
  runList(cwd: string): Promise<HarnessRunState[]>
  runCloseout(cwd: string, runId: string): Promise<HarnessRunCloseoutResult>
  runHandoffRead(cwd: string, runId: string): Promise<HarnessRunHandoff>
  runThreads(cwd: string): Promise<HarnessThreadSummary[]>
  runThread(cwd: string, runId: string): Promise<HarnessThreadDetail>
  runTranscript(cwd: string, runId: string): Promise<HarnessTranscript>
  noteChatChanges(cwd: string, conversationId: string): Promise<import('../note-chat').NoteChatChange[]>
  undoPreview(cwd: string, txId?: string): Promise<HarnessUndoPreview>
  undoApply(cwd: string, txId?: string): Promise<HarnessUndoResult>
  migratePreview(cwd: string, blueprintId: string): Promise<HarnessMigrationPreview>
  migrateApply(cwd: string, blueprintId: string): Promise<HarnessMigrationResult>
  onChanged(callback: (event: HarnessChangedEvent) => void): () => void
}

export type { HarnessWorkspaceStatus, HarnessInitPreview } from '@janusx/note-tools'
