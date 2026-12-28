// weave:agent-superagent-dependencies
import { z } from 'zod'
import { workflowPlanSchema } from '@janus-agent/janus-agent/superagent/workflow-store'
import type { WorkerBackend } from '../../../shared/superagent'
import { parallelNode } from './parallel-plan'
import { taskModel } from './worker-task-settings'

export const engineLabel = z.number().int().positive().describe('1-based position of the engine label for this step in the current user input').optional()
export const inlineWorkflowPlan = workflowPlanSchema.extend({
  workerSettings: taskModel.optional(),
  nodes: z.array(parallelNode.extend({ engineLabel, workerSettings: taskModel.optional() })).min(2).max(8),
})

export function inputEngineLabels(text: string): WorkerBackend[] {
  return Array.from(text.matchAll(/\[\[engine:(claude|codex)\]\]/g), match => match[1] as WorkerBackend)
}

/** Consume each authored label once. Only resolved backends belong to the durable plan. */
export function bindEngineLabels<T extends { engineLabel?: number; workerBackend?: WorkerBackend }>(
  text: string, steps: T[],
) {
  const labels = inputEngineLabels(text), assigned = new Set<number>()
  const nodes = steps.map(({ engineLabel, ...step }) => {
    if (engineLabel === undefined) return step
    const index = engineLabel - 1
    const backend = labels[index]
    if (!backend || step.workerBackend && step.workerBackend !== backend) throw new Error('Input engine label and step backend disagree')
    if (assigned.has(index)) throw new Error('An inline engine label may identify only one step')
    assigned.add(index)
    return { ...step, workerBackend: backend }
  })
  // Older calls identify the step by backend. This is sufficient only for a unique 1:1 match.
  for (const [index, backend] of labels.entries()) {
    if (assigned.has(index)) continue
    const candidates = steps.filter(step => step.engineLabel === undefined && step.workerBackend === backend)
    if (labels.indexOf(backend) !== labels.lastIndexOf(backend) || candidates.length !== 1)
      throw new Error('Assign each inline engine label to its requested step with engineLabel')
  }
  return nodes
}
