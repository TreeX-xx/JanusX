export type WorkflowRole = 'host' | 'refiner' | 'challenger' | string

export interface ParticipantInstance {
  id: string
  role: WorkflowRole
  model?: string
  capabilities: string[]
}

export interface ParticipantSpec {
  role: WorkflowRole
  min: number
  max: number
  instances: ParticipantInstance[]
}

export interface WorkflowStage {
  id: string
  role: WorkflowRole
  fanOut?: string
  join?: string
  /**
   * §37: host整理模式。非 host stage 忽略；缺省 'synthesis'（旧行为：模型
   * 调用 → 结果卡），老模板零改动可跑。
   */
  hostMode?: 'intake' | 'merge' | 'synthesis'
}

export interface WorkflowTemplate {
  id: string
  version: string
  participants: ParticipantSpec[]
  stages: WorkflowStage[]
  termination: 'user-only' | string
}

export function validateWorkflowTemplate(template: WorkflowTemplate): void {
  if (!template.id || !template.version) throw new Error('Workflow template requires id and version')
  if (!template.participants.some((item) => item.role === 'host' && item.instances.length === 1)) {
    throw new Error('Workflow template requires exactly one host')
  }
  for (const participant of template.participants) {
    if (participant.min < 0 || participant.max < participant.min || participant.instances.length > participant.max) {
      throw new Error(`Invalid participant bounds for role ${participant.role}`)
    }
    if (participant.instances.length < participant.min) {
      throw new Error(`Participant role ${participant.role} has too few instances`)
    }
  }
  if (!template.stages.length) throw new Error('Workflow template requires at least one stage')
  for (const stage of template.stages) {
    if (stage.hostMode && stage.role !== 'host') throw new Error(`Stage ${stage.id} declares hostMode for non-host role`)
  }
}

export function participantsForRole(template: WorkflowTemplate, role: WorkflowRole): ParticipantInstance[] {
  return template.participants.find((item) => item.role === role)?.instances ?? []
}
