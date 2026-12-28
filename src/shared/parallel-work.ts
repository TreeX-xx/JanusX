import type { SuperAgentWorkflowNodePlan } from './superagent-workflow'

export interface ParallelStep extends SuperAgentWorkflowNodePlan {
  writePaths?: string[]
}
export interface PlanChange {
  workflowId: string
  expectedRevision: number
  links: { target: string; requires: string }[]
}
export type ParallelRequest =
  | { kind: 'scan'; filter: string }
  | { kind: 'join'; workIds: string[] }
  | { kind: 'plan'; title: string; goal: string; reason: string; nodes: ParallelStep[]; change?: PlanChange }

export interface ParallelActivity {
  id: string
  conversationId: string
  workspaceId: string
  inputId: string
  createdAt: number
  revision: number
  status: 'proposed' | 'queued' | 'running' | 'waiting' | 'cancelling' | 'cancelled' | 'done' | 'failed' | 'unknown'
  request: ParallelRequest
  targetTitle?: string
  reports?: { workId: string; reportId: string; executionId: string; revision: number }[]
  output?: string
  workflowId?: string
}
export type ParallelControl = Pick<ParallelActivity, 'workspaceId' | 'id' | 'revision'> & {
  action: 'approve' | 'cancel' | 'dismiss'
}
