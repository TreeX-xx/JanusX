import { z } from 'zod'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { workflowPlanSchema } from '@janus-agent/janus-agent/superagent/workflow-store'
import { projectWorkflowKey, projectWorkflowOrigin, type ProjectWorkflowSelection } from '../../../shared/project-workflow'
import type { WorkerBackend } from '../../../shared/superagent'
import type { DesktopSuperAgentService } from './desktop-service'
import { deleteProjectWorkflow, preserveSource, saveProjectWorkflow } from './project-workflow-library'
import { requireWorkflowIntent, type ProjectWorkflowIntent } from './project-workflow-intent'
import { bindEngineLabels, engineLabel, inlineWorkflowPlan } from './workflow-engine-labels'
import { taskModel } from './worker-task-settings'

export type CoordinatorTool = NonNullable<ChatTurnPorts['localTools']>[number]
export interface AdmittedWorkflowInput {
  eventId: string
  resourceId: string
  text: string
  selection?: ProjectWorkflowSelection
  backend?: WorkerBackend
  intent: ProjectWorkflowIntent
}

const uuid = z.string().uuid()
const revision = z.number().int().positive()
const readRules = z.object({ id: uuid.optional(), version: revision.optional(), name: z.string().optional(), offset: z.number().int().nonnegative().default(0) }).strict()
const override = z.object({ key: workflowPlanSchema.shape.key, engineLabel, workerBackend: z.enum(['codex', 'claude']).optional(),
  workerSettings: taskModel.optional(), instruction: workflowPlanSchema.shape.goal.optional() }).strict()
const runRules = z.object({ inputId: uuid, id: uuid, version: revision, goal: workflowPlanSchema.shape.goal,
  workerSettings: taskModel.optional(), overrides: z.array(override).max(8).default([]), environmentSelection: workflowPlanSchema.shape.environmentSelection }).strict()

export const projectWorkflowInstructions = [
  '常驻流程 are reusable rules in this project. Read with project_workflow_read before project_workflow_run (按名称做新目标), project_workflow_save (存为 or 以后都), or project_workflow_delete (explicitly delete the uniquely named current definition). For a question, only read. When operation is clarify, ask which workflow. When goal, ask only for the new target. If missing or stale keep the draft and ask the user. Never substitute work_plan or work_route for these operations.',
  'For explicit user decisions (等我选了再开发), use decisions[]. Each option names a sourceKey that delivers a proposal. All targets depend directly on every source. The host waits for an explicit user choice on the graph. Never choose for them. For required project knowledge use stable weaveRefs in the format weave:<topic-id> or weave:<topic-id>#<check-id>. Never store retrieved text or permission grants in a rule.',
  'When the user asks to save a run, read workflow_read, preserve the graph and engines and rewrite its responsibilities and acceptance as reusable rules. Omit the original task, paths, reports, and execution IDs. For a new definition from text, omit sourceWorkflowId. For permanent edits read the latest version and send its id and expectedVersion. Summarize the actual saved steps and changes. Saving alone does not start work.',
  'For a named run, supply the current goal, and use overrides for this run only. For every inline [[engine:...]] marker, explicitly assign its engine to the adjacent step by key in overrides, even when it matches the saved backend. For repeated labels use engineLabel (their 1-based position in the input). Clarify ambiguous associations before dispatch. For a supplement to an active run, use the existing work and its current revision. Use work_plan normally for one-off orchestration.',
].join('\n')

export function projectWorkflowTools(service: DesktopSuperAgentService, workspaceId: string,
  admitted: (id: string) => AdmittedWorkflowInput, unreadInput: (resourceId: string) => Promise<unknown>, lifetime: AbortSignal, runPlan: CoordinatorTool['execute']): CoordinatorTool[] {
  const library = service.projectWorkflows
  function tool(name: string, description: string, parameters: CoordinatorTool['parameters'],
    execute: CoordinatorTool['execute'], read = false): CoordinatorTool {
    return { name, description, parameters, coordinatorAccess: read ? 'read' : 'coordinate', executionMode: read ? 'parallel' : 'sequential',
      async execute(call, signal) {
        try {
          const active = AbortSignal.any([lifetime, signal])
          active.throwIfAborted()
          return await execute(call, active)
        } catch (error) { return { isError: true, content: error instanceof Error ? error.message : String(error) } }
      } }
  }
  return [
    tool('project_workflow_read', 'List current project workflow names, optionally filtering by name and paging by offset. With id, read complete versioned rules.', readRules, async call => {
      const { id, version, name, offset } = readRules.parse(call.arguments)
      if (id) return { content: JSON.stringify(await library.read(workspaceId, id, version)) }
      if (version) throw new Error('A definition id is required for version lookup')
      const rows = await library.list(workspaceId, name)
      return { content: JSON.stringify({ workflows: rows.slice(offset, offset + 20), nextOffset: rows.length > offset + 20 ? offset + 20 : null }) }
    }, true),
    tool('project_workflow_save', 'Create reusable project rules, or revise id at expectedVersion. When saving an existing run supply sourceWorkflowId, generalize node goals, and preserve roles, dependencies and backends.', saveProjectWorkflow, async (call, signal) => {
      const args = saveProjectWorkflow.parse(call.arguments)
      const { selection, resourceId, text, backend, intent } = admitted(args.inputId)
      if (selection && !(selection.action === 'save' && !args.id && args.sourceWorkflowId === selection.id
        || selection.action === 'edit' && args.id === selection.id && args.expectedVersion === selection.version && !args.sourceWorkflowId)) {
        throw new Error('Use the project workflow and operation selected in this input')
      }
      requireWorkflowIntent(intent, args.id ? 'edit' : 'save', args.id, args.expectedVersion)
      const missing = await unreadInput(resourceId)
      if (missing) return { content: JSON.stringify({ blocked: true, reasonCode: 'context-missing', required: [missing], recovery: 'Use work_read_resource for the missing original input, then retry.' }) }
      if (args.sourceWorkflowId) {
        const flow = (await service.workflowSnapshot(workspaceId)).workflows.find(row => row.id === args.sourceWorkflowId)
        preserveSource(args, flow)
      }
      if (backend) {
        if (args.nodes.some(node => node.workerBackend && node.workerBackend !== backend)) throw new Error('WORKER_BACKEND_CONFLICT')
        for (const node of args.nodes) node.workerBackend = backend
      }
      for (const match of text.matchAll(/\[\[engine:(claude|codex)\]\]/g)) {
        if (!args.nodes.some(node => node.workerBackend === match[1])) throw new Error('Preserve the inline engine assignment when saving project rules')
      }
      const saved = await service.projectWorkflowStarts.run(() =>
        library.save(workspaceId, args, () => { signal.throwIfAborted(); admitted(args.inputId); service.removal?.assertAccepting() }))
      return { content: JSON.stringify({ id: saved.id, name: saved.name, version: saved.version, steps: saved.nodes.map(node => node.label) }) }
    }),
    tool('project_workflow_delete', 'Remove an explicitly named project workflow from future use at the exact expectedVersion. Preserve runs and history. Never guess a target.', deleteProjectWorkflow, async (call, signal) => {
      const args = deleteProjectWorkflow.parse(call.arguments)
      const { intent, resourceId } = admitted(args.inputId)
      requireWorkflowIntent(intent, 'delete', args.id, args.expectedVersion)
      const missing = await unreadInput(resourceId)
      if (missing) return { content: JSON.stringify({ blocked: true, reasonCode: 'context-missing', required: [missing] }) }
      await service.projectWorkflowStarts.run(() =>
        library.delete(workspaceId, args, () => { signal.throwIfAborted(); admitted(args.inputId); service.removal?.assertAccepting() }))
      return { content: JSON.stringify({ deleted: true, id: args.id, version: args.expectedVersion, name: args.name }) }
    }),
    tool('project_workflow_run', 'Start a saved definition at a specific version. Supply the current task and optional per-step instructions or engine overrides for this run only.', runRules, async (call, signal) => {
      const args = runRules.parse(call.arguments)
      return service.projectWorkflowStarts.run(async () => {
        const { selection, text, backend, intent } = admitted(args.inputId)
        if (selection && (selection.action !== 'run' || selection.id !== args.id || selection.version !== args.version)) throw new Error('Run the project workflow version selected in this input')
        const previous = (await service.workflowSnapshot(workspaceId)).workflows.find(flow => flow.sourceInputId === args.inputId && projectWorkflowOrigin(flow.key)?.id === args.id)
        if (previous && previous.key !== projectWorkflowKey(args.id, args.version)) throw new Error('Project workflow version changed. Select it again.')
        requireWorkflowIntent(intent, 'run', args.id, args.version)
        const definition = await library.read(workspaceId, args.id, previous ? args.version : undefined)
        if (definition.version !== args.version) throw new Error('Project workflow version changed; read the current rules and select the version again')
        const overrides = new Map(bindEngineLabels(text, args.overrides).map(row => [row.key, row]))
        if (overrides.size !== args.overrides.length || args.overrides.some(row => !definition.nodes.some(node => node.key === row.key))) throw new Error('Overrides must identify distinct steps in this definition')
        const nodes = definition.nodes.map(node => {
          const change = overrides.get(node.key)
          if (backend && change?.workerBackend && change.workerBackend !== backend) throw new Error('WORKER_BACKEND_CONFLICT')
          return { ...node, workerBackend: backend ?? change?.workerBackend ?? node.workerBackend ?? previous?.nodes.find(row => row.key === node.key)?.workerBackend,
            ...(change?.workerSettings && { workerSettings: change.workerSettings }),
            goal: change?.instruction ? node.goal + '\n\n' + change.instruction : node.goal }
        })
        const plan = inlineWorkflowPlan.parse({ key: projectWorkflowKey(definition.id, definition.version), inputId: args.inputId, title: definition.name,
          ...(args.workerSettings && { workerSettings: args.workerSettings }),
          goal: args.goal, nodes, maxRepairRounds: definition.maxRepairRounds, environmentSelection: args.environmentSelection,
          description: definition.description || undefined, decisions: definition.decisions, weaveRefs: definition.weaveRefs })
        signal.throwIfAborted()
        admitted(args.inputId)
        return runPlan({ ...call, name: 'work_plan', arguments: plan }, signal)
      })
    }),
  ]
}
