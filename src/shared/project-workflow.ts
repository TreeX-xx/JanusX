import { z } from 'zod'
import type { SuperAgentWorkflowNodePlan, WorkflowRules } from './superagent-workflow'

const selection = z.object({ workspaceId: z.string().min(1).max(256), id: z.string().uuid(), name: z.string().min(1).max(160) })
export const projectWorkflowSelection = z.discriminatedUnion('action', [
  selection.extend({ action: z.literal('run'), version: z.number().int().positive() }).strict(),
  selection.extend({ action: z.literal('edit'), version: z.number().int().positive() }).strict(),
  selection.extend({ action: z.literal('save') }).strict(),
])
export type ProjectWorkflowSelection = z.infer<typeof projectWorkflowSelection>
export interface ProjectWorkflowSummary {
  id: string
  name: string
  version: number
  description?: string
  steps?: number
  hasDecision?: boolean
}
export interface ProjectWorkflowRules extends WorkflowRules {
  name: string
  description?: string
  nodes: SuperAgentWorkflowNodePlan[]
  maxRepairRounds: number
}
export interface ProjectWorkflowDefinition extends ProjectWorkflowRules { id: string; version: number }
export interface ProjectWorkflowSave extends ProjectWorkflowRules {
  workspaceId: string
  eventId: string
  id?: string
  expectedVersion?: number
  sourceWorkflowId?: string
}
export interface ProjectWorkflowDelete {
  workspaceId: string
  eventId: string
  id: string
  expectedVersion: number
  name: string
}

/** The engine persists this key alongside the complete, immutable plan for a run. */
export function projectWorkflowKey(id: string, version: number) { return `project-${id}-v${version}` }
export function projectWorkflowOrigin(key: string) {
  const match = /^project-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-v([1-9]\d*)$/.exec(key)
  return match ? { id: match[1], version: Number(match[2]) } : undefined
}
