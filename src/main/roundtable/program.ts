// Note: .agents/notes/agent/roundtable/roundtable-plugin.md
import { z } from 'zod'
import { validateWorkflowTemplate } from '../../shared/roundtable/workflow-template'

const id = z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/)
const instance = z.object({ id, role: id, capabilities: z.array(id).max(16) }).strict()
const programSchema = z.object({
  id, version: z.string().min(1).max(40), termination: z.literal('user-only'),
  compatibleVersions: z.array(z.string().min(1).max(40)).max(8).optional(),
  resultFormat: z.enum(['json', 'markdown']).optional(),
  directedReplies: z.object({
    afterStage: id, targetStage: id, maxSeats: z.number().int().min(1).max(4),
    instruction: z.string().trim().min(1).max(4096),
  }).strict().optional(),
  participants: z.array(z.object({
    role: id, min: z.number().int().min(0).max(20), max: z.number().int().min(1).max(20),
    instances: z.array(instance).max(20),
  }).strict()).min(1).max(12),
  stages: z.array(z.object({
    id, role: id, fanOut: id.optional(), join: id.optional(),
    hostMode: z.enum(['intake', 'merge', 'synthesis']).optional(), instruction: z.string().trim().min(1).max(4096),
  }).strict()).min(1).max(24),
}).strict()

export type RoundtableProgram = z.infer<typeof programSchema>

export function parseRoundtableProgram(source: string): RoundtableProgram {
  const program = programSchema.parse(JSON.parse(source))
  validateWorkflowTemplate(program)
  const roles = new Set(program.participants.map(spec => spec.role))
  const seats = program.participants.flatMap(spec => spec.instances)
  if (roles.size !== program.participants.length || new Set(seats.map(seat => seat.id)).size !== seats.length
    || program.participants.some(spec => spec.instances.some(seat => seat.role !== spec.role))
    || new Set(program.stages.map(stage => stage.id)).size !== program.stages.length
    || program.stages.some(stage => !roles.has(stage.role))) throw new Error('Roundtable stages and seats must have distinct IDs and declared roles')
  return program
}
