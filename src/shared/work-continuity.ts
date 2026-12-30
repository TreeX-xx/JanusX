// weave:agent-superagent-continuity
import type { WorkerBackend } from './superagent'
import type { SuperAgentScheduleStatus } from './superagent-scheduling'

export type WorkRef = { workspaceId: string; workId: string }
export interface WorkQuery {
  workspaceId?: string
  query?: string
  offset?: number
  since?: number
  before?: number
  backend?: WorkerBackend
  status?: 'open' | 'closed' | 'active' | 'ready' | 'attention'
  /** Local list preferences. Apply before pagination, without changing work state. */
  list?: { archived: Record<string, number>; archivedOnly?: boolean; unread?: string[] }
}

export interface WorkHit extends WorkRef {
  project: string
  title: string
  goal: string
  updatedAt: number
  closed: boolean
  revision: number
  backend?: WorkerBackend
  state?: SuperAgentScheduleStatus
  summary?: string
  matched?: string
  matchedReportId?: string
  rounds?: number
  result?: WorkCheckpoint['kind']
}
export function inHistoryList(row: Pick<WorkHit, 'workId' | 'workspaceId' | 'state' | 'revision'>, list: WorkQuery['list']) {
  if (!list) return true
  const key = JSON.stringify([row.workspaceId, row.workId])
  const settled = !row.state || ['closed','ready','stopped','cancelled'].includes(row.state)
  const archived = settled && list.archived[key] === row.revision
  return archived === !!list.archivedOnly && (!list.unread || list.unread.includes(key))
}
export interface WorkPage { total: number; nextOffset: number | null; works: WorkHit[]; unavailable: string[] }

export interface WorkVersion {
  path: string
  branch: string
  head: string
  dirty: boolean
  repositoryIdentity: string
  directoryIdentity: string
  fingerprint?: string
}
export interface WorkCheckpoint {
  reportId: string
  executionId: string
  assignmentRevision?: number
  kind: 'ready' | 'failure' | 'question'
  capturedAt: number
  version?: WorkVersion
  changedFiles?: string[]
}
export interface WorkReview {
  source: WorkHit
  original?: WorkVersion
  current?: WorkVersion
  originalAvailable: boolean
  transferBusy: boolean
  versionSource?: 'report' | 'environment'
  checkpoints: WorkCheckpoint[]
  changes: string[]
  diagnostic?: string
  recipes?: HistoryRecipe[]
}

export type RecipeText = Record<'zh-CN' | 'en', string>
export type HistoryRecipe = {
  id: string
  version: string
  label: RecipeText
  description: RecipeText
  action: 'fix' | 'extend'
}

export type WorkAction = 'new' | 'continue' | 'reopen' | 'extend' | 'fix' | 'handoff' | 'reference'
export interface HistoryAction extends WorkRef {
  conversationId: string
  eventId: string
  revision: number
  action: Exclude<WorkAction, 'new' | 'reference'>
  target: 'current' | 'original'
  instruction: string
  workerBackend?: WorkerBackend
  recipe?: Pick<HistoryRecipe, 'id' | 'version'> & { language: keyof RecipeText }
}
export interface WorkArtifact { path: string; sha256: string; bytes: number }
export interface HistoryExcerpt { id: string; version: string; text: string; excerpt: boolean }
export interface WorkMaterial extends WorkRef {
  title: string
  historicalEvidenceOnly: true
  reportId?: string
  lastReport?: string
  version?: string
  goal?: string
  constraints?: string[]
  instruction?: HistoryExcerpt
  recent?: HistoryExcerpt[]
  earlierInputsOmitted?: boolean
  completed?: string[]
  checks?: [string, string][]
  limitations?: string[]
  currentChanges?: string[]
}
export interface WorkOutcome {
  reportId: string
  executionId: string
  assignmentRevision: number
  summary: string
  reportVersion: string
  version: WorkVersion
  artifacts: WorkArtifact[]
  limitations: string[]
  checks: string[]
}
export interface WorkStep {
  accessMode?: 'read-only' | 'write'
  key: string
  workspaceId: string
  title: string
  goal: string
  dependencies: string[]
  outputs: string[]
  action: WorkAction
  source?: WorkRef & { revision: number; title: string }
  workerBackend?: WorkerBackend
  target: WorkVersion
  background?: WorkMaterial
  workId?: string
  schedule?: SuperAgentScheduleStatus
  queuePosition?: number
  state: 'waiting' | 'dispatching' | 'active' | 'done' | 'blocked' | 'unknown' | 'stale' | 'cancelled'
  stopReason?: 'closed'
  diagnostic?: string
  result?: WorkOutcome
}
export interface WorkGroup {
  review?: {
    required: boolean
    changes: {
      key: string
      reason: 'files' | 'head' | 'branch' | 'identity'
      before: WorkVersion
      after: WorkVersion
      files: string[]
    }[]
  }
  id: string
  conversationId: string
  title: string
  parentId?: string
  retryable?: boolean
  revision: number
  createdAt: number
  updatedAt: number
  state: 'proposed' | 'running' | 'interrupted' | 'blocked' | 'completed' | 'cancelled' | 'stale'
  steps: WorkStep[]
}
export type WorkGroupControl = { id: string; revision: number; action: 'approve' | 'refresh' | 'restrict' | 'resume' | 'retry' | 'cancel' | 'verify' }

export function canRestrictGroup(group: WorkGroup) {
  return group.state === 'proposed' && group.steps.some(n => n.accessMode !== 'read-only') &&
    group.steps.every(n => (n.action === 'new' || n.action === 'reference') &&
      !n.outputs.length && n.state === 'waiting' && !n.workId)
}

const groupStates: Record<NonNullable<WorkQuery['status']>, WorkGroup['state'][]> = {
  active: ['running'], attention: ['proposed', 'blocked', 'interrupted', 'stale'], ready: ['completed'],
  open: ['proposed', 'blocked', 'interrupted', 'running', 'stale'], closed: ['completed', 'cancelled'],
}

export function matchesWorkGroup(group: WorkGroup, filter: WorkQuery) {
  if (filter.since && group.updatedAt < filter.since || filter.before && group.updatedAt >= filter.before) return false
  if (filter.status && !groupStates[filter.status].includes(group.state)) return false
  const query = filter.query?.trim().normalize('NFKC').toLowerCase()
  return group.steps.some(row => (!filter.workspaceId || row.workspaceId === filter.workspaceId)
    && (!filter.backend || row.workerBackend === filter.backend)
    && (!query || [group.title, row.title, row.goal, row.source?.title, row.result?.summary, ...row.outputs].join(' ')
      .normalize('NFKC').toLowerCase().includes(query)))
}
