import { z } from 'zod'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { workflowPlanSchema } from '@janus-agent/janus-agent/superagent/workflow-store'
import { projectWorkflowKey, projectWorkflowOrigin, type ProjectWorkflowSelection } from '../../../shared/project-workflow'
import type { WorkerBackend } from '../../../shared/superagent'
import type { DesktopSuperAgentService } from './desktop-service'
import { saveProjectWorkflow } from './project-workflow-library'

export type CoordinatorTool = NonNullable<ChatTurnPorts['localTools']>[number]
export interface AdmittedWorkflowInput {
  eventId: string
  resourceId: string
  text: string
  selection?: ProjectWorkflowSelection
  backend?: WorkerBackend
}

const uuid = z.string().uuid()
const revision = z.number().int().positive()
const readRules = z.object({ id: uuid.optional(), version: revision.optional(), name: z.string().optional(), offset: z.number().int().nonnegative().default(0) }).strict()
const override = z.object({ key: workflowPlanSchema.shape.key, engineLabel: z.number().int().positive().optional(), workerBackend: z.enum(['codex', 'claude']).optional(), instruction: workflowPlanSchema.shape.goal.optional() }).strict()
const runRules = z.object({ inputId: uuid, id: uuid, version: revision, goal: workflowPlanSchema.shape.goal,
  overrides: z.array(override).max(8).default([]), environmentSelection: workflowPlanSchema.shape.environmentSelection }).strict()

/** Each chip in the authored sentence needs an explicit step binding, including unchanged defaults. */
function validateEngineLabels(text: string, overrides: z.infer<typeof override>[]) {
  const labels = Array.from(text.matchAll(/\[\[engine:(claude|codex)\]\]/g), match => match[1])
  const assigned = new Set<number>()
  for (const { engineLabel, workerBackend } of overrides) {
    if (engineLabel !== undefined) {
      if (!workerBackend || labels[engineLabel - 1] !== workerBackend) throw new Error('Engine label and step override disagree')
      assigned.add(engineLabel - 1)
    } else if (workerBackend) {
      const index = labels.indexOf(workerBackend)
      if (index >= 0 && labels.lastIndexOf(workerBackend) === index) assigned.add(index)
    }
  }
  if (labels.some((_, index) => !assigned.has(index))) throw new Error('Assign each inline engine label to its requested step in overrides')
}

export const projectWorkflowInstructions = [
  'Named project workflows are reusable rules for this workspace, available across conversations. When asked to use or change a named workflow, use project_workflow_read, then project_workflow_run or project_workflow_save. A name mentioned in a question authorizes reading only.',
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
      const { selection, resourceId, text, backend } = admitted(args.inputId)
      if (selection && !(selection.action === 'save' && !args.id && args.sourceWorkflowId === selection.id
        || selection.action === 'edit' && args.id === selection.id && args.expectedVersion === selection.version && !args.sourceWorkflowId)) {
        throw new Error('Use the project workflow and operation selected in this input')
      }
      const missing = await unreadInput(resourceId)
      if (missing) return { content: JSON.stringify({ blocked: true, reasonCode: 'context-missing', required: [missing], recovery: 'Use work_read_resource for the missing original input, then retry.' }) }
      if (args.sourceWorkflowId) {
        if (args.id) throw new Error('Saving a run creates a new definition')
        const flow = (await service.workflowSnapshot(workspaceId)).workflows.find(row => row.id === args.sourceWorkflowId)
        if (!flow) throw new Error('Source run not found in this project')
        if (flow.nodes.length !== args.nodes.length) throw new Error('Preserve all source steps')
        args.nodes.forEach((node, index) => {
          const source = flow.nodes[index]
          if (node.key !== source.key || node.role !== source.role || node.dependencies.length !== source.dependencies.length
            || node.dependencies.some(key => !source.dependencies.includes(key)) || node.workerBackend && node.workerBackend !== source.workerBackend) {
            throw new Error('Preserve source step keys, roles, engines and dependencies')
          }
          node.workerBackend = source.workerBackend
        })
        args.maxRepairRounds = flow.maxRepairRounds
      }
      if (backend) {
        if (args.nodes.some(node => node.workerBackend && node.workerBackend !== backend)) throw new Error('WORKER_BACKEND_CONFLICT')
        for (const node of args.nodes) node.workerBackend = backend
      }
      for (const match of text.matchAll(/\[\[engine:(claude|codex)\]\]/g)) {
        if (!args.nodes.some(node => node.workerBackend === match[1])) throw new Error('Preserve the inline engine assignment when saving project rules')
      }
      const saved = await library.save(workspaceId, args, () => { signal.throwIfAborted(); admitted(args.inputId); service.removal?.assertAccepting() })
      return { content: JSON.stringify({ id: saved.id, name: saved.name, version: saved.version, steps: saved.nodes.map(node => node.label) }) }
    }),
    tool('project_workflow_run', 'Start a saved definition at a specific version. Supply the current task and optional per-step instructions or engine overrides for this run only.', runRules, async (call, signal) => {
      const args = runRules.parse(call.arguments)
      return service.projectWorkflowStarts.run(async () => {
        const { selection, text, backend } = admitted(args.inputId)
        if (selection && (selection.action !== 'run' || selection.id !== args.id || selection.version !== args.version)) throw new Error('Run the project workflow version selected in this input')
        const previous = (await service.workflowSnapshot(workspaceId)).workflows.find(flow => flow.sourceInputId === args.inputId && projectWorkflowOrigin(flow.key)?.id === args.id)
        const definition = await library.read(workspaceId, args.id, previous ? args.version : undefined)
        if (definition.version !== args.version || previous && previous.key !== projectWorkflowKey(args.id, args.version)) throw new Error('Project workflow version changed; read the current rules and select the version again')
        const overrides = new Map(args.overrides.map(row => [row.key, row]))
        if (overrides.size !== args.overrides.length || args.overrides.some(row => !definition.nodes.some(node => node.key === row.key))) throw new Error('Overrides must identify distinct steps in this definition')
        validateEngineLabels(text, args.overrides)
        const nodes = definition.nodes.map(node => {
          const change = overrides.get(node.key)
          if (backend && change?.workerBackend && change.workerBackend !== backend) throw new Error('WORKER_BACKEND_CONFLICT')
          return { ...node, workerBackend: backend ?? change?.workerBackend ?? node.workerBackend ?? previous?.nodes.find(row => row.key === node.key)?.workerBackend,
            goal: change?.instruction ? node.goal + '\n\n' + change.instruction : node.goal }
        })
        const plan = workflowPlanSchema.parse({ key: projectWorkflowKey(definition.id, definition.version), inputId: args.inputId, title: definition.name,
          goal: args.goal, nodes, maxRepairRounds: definition.maxRepairRounds, environmentSelection: args.environmentSelection })
        signal.throwIfAborted()
        admitted(args.inputId)
        return runPlan({ ...call, name: 'work_plan', arguments: plan }, signal)
      })
    }),
  ]
}
