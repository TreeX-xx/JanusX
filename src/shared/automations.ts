import { z } from 'zod'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const branch = z.string().min(1).max(200).regex(/^(?!-)[a-zA-Z0-9_./-]+$/)
const source = z.enum(['git', 'folder']).optional()
const targetBranch = z.union([branch, z.literal('')]).default('')
export const automationTargetSchema = z.object({ workspaceId: id, source, branch: targetBranch }).strict()
export type AutomationTarget = z.infer<typeof automationTargetSchema>
export type AutomationBaselines = string | string[]
export const targetKey = (target: AutomationTarget) => target.workspaceId + (target.source === 'folder' ? ':folder' : ':git:' + target.branch.replace(/^refs\/heads\//, ''))
export function automationTargets(input: AutomationInput): AutomationTarget[] {
  return [{ workspaceId: input.workspaceId, branch: input.branch, source: input.source }, ...(input.additionalTargets ?? [])]
}
export function targetFields([first, ...others]: AutomationTarget[]) {
  return { workspaceId: first.workspaceId, branch: first.branch, source: first.source, additionalTargets: others.length ? others : undefined }
}
export const automationTaskSchema = z.object({
  id, kind: z.enum(['git', 'snapshot', 'command', 'agent.internal', 'agent.cli', 'artifact', 'notification']),
  message: z.string().trim().min(1).max(2000).optional(),
  input: z.string().max(128).optional(), prompt: z.string().max(8000).optional(),
  command: z.literal('diff-check').optional(),
}).strict()
export const automationInputSchema = z.object({
  cardId: id.optional(),
  name: z.string().trim().min(1).max(120), workspaceId: z.union([id, z.literal('')]),
  // The first target stays in the original fields so single-project files need no migration.
  source, branch: targetBranch, additionalTargets: z.array(automationTargetSchema).optional(),
  enabled: z.boolean(), timezone: z.string().max(80).refine(value => {
    try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false }
  }),
  schedule: z.enum(['manual', 'daily', 'weekdays', 'weekly', 'interval']),
  intervalMinutes: z.number().int().min(1).max(10080).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), weekday: z.number().int().min(0).max(6),
  providerId: z.string().max(128), modelId: z.string().max(128),
  // Persisted legacy field: these are execution steps within one independently scheduled task.
  tasks: z.array(automationTaskSchema).min(1).max(12),
}).strict().superRefine((value, context) => {
  if (value.schedule === 'interval' && !value.intervalMinutes) context.addIssue({ code: 'custom', message: 'Interval minutes are required' })
  if (value.tasks.some(task => task.kind === 'notification')) {
    if (value.tasks.length !== 1 || !value.tasks[0].message || value.tasks[0].input || value.workspaceId || value.source || value.additionalTargets?.length)
      context.addIssue({ code: 'custom', message: 'A reminder requires exactly one notification with a message, no input binding and no project' })
    return
  }
  if (!value.workspaceId) context.addIssue({ code: 'custom', message: 'A project is required for code review' })
  const targets = automationTargets(value)
  for (const target of targets) {
    if (target.source === 'folder' ? target.branch !== '' : !target.branch)
      context.addIssue({ code: 'custom', message: 'Only Git targets require a local branch' })
  }
  if (targets.some(target => target.source === 'folder') && value.tasks.some(task => task.kind === 'command'))
    context.addIssue({ code: 'custom', message: 'Remove git diff --check before including folders' })
  if (new Set(targets.map(targetKey)).size !== targets.length) context.addIssue({ code: 'custom', message: 'Duplicate review target' })
  const seen = new Set<string>()
  value.tasks.forEach((task, index) => {
    if (seen.has(task.id) || (index > 0 && (!task.input || !seen.has(task.input))))
      context.addIssue({ code: 'custom', message: 'Tasks require unique IDs and an earlier output binding' })
    seen.add(task.id)
    if ((task.kind === 'git' || task.kind === 'snapshot') !== (index === 0) || (task.kind === 'artifact') !== (index === value.tasks.length - 1))
      context.addIssue({ code: 'custom', message: 'Start with a snapshot or Git range and finish with an artifact' })
    if (task.kind === 'command' && task.command !== 'diff-check') context.addIssue({ code: 'custom', message: 'Only the diff-check template is available' })
  })
  if (!value.tasks.some(task => task.kind.startsWith('agent.'))) context.addIssue({ code: 'custom', message: 'A review task is required' })
  if (value.tasks.some(task => task.kind === 'agent.internal') && (!value.providerId || !value.modelId)) context.addIssue({ code: 'custom', message: 'Select a model for the internal Agent' })
})
export type AutomationInput = z.infer<typeof automationInputSchema>
export const automationCardInputSchema = z.object({ name: z.string().trim().min(1).max(120) }).strict()
export interface AutomationCard { id: string; name: string; revision: number; createdAt: string }
export interface AutomationDefinition extends AutomationInput {
  id: string; revision: number; root: string; createdAt: string; nextRunAt: string | null
}
export interface AutomationCursor { commit: string; epoch: number; partialCount: number; attention: boolean; lastRunId?: string; explicitBaseline?: boolean }
export const reviewSchema = z.object({
  summary: z.string().max(16000), coveredFiles: z.array(z.string()).max(500),
  incomplete: z.boolean(), findings: z.array(z.object({
    severity: z.enum(['info', 'warning', 'error']), category: z.string().max(120),
    path: z.string().max(1024), line: z.number().int().positive(),
    evidence: z.string().max(4000), suggestion: z.string().max(4000),
  }).strict()).max(200),
}).strict()
export type AutomationReview = z.infer<typeof reviewSchema>
export interface FolderRange {
  changes: Array<{ path: string; kind: 'added' | 'modified' | 'deleted'; hash?: string }>
  remaining: number
  excluded: number
}
export interface AutomationReport extends AutomationReview {
  folder?: FolderRange
  base: string; head: string; ruleVersion: string; files: string[]; skipped: string[];
  checks: Array<{ taskId: string; command: string; output: string; passed: boolean }>;
  verdict: 'clean' | 'findings' | 'incomplete'
}
export interface AutomationRun {
  batchId?: string; retryOf?: string
  batchSummary?: { total: number; succeeded: number; skipped: number; unresolved: number }
  message?: string;
  id: string; definitionId: string; occurrenceKey: string; trigger: 'manual' | 'scheduled';
  state: 'queued' | 'running' | 'needs_attention' | 'succeeded' | 'failed' | 'cancelled' | 'skipped' | 'interrupted';
  snapshot: AutomationDefinition; startedAt: string; finishedAt?: string; reason?: string;
  cursor: AutomationCursor; head?: string; report?: AutomationReport; cursorCommitted?: boolean; cursorApplied?: boolean; notified?: boolean;
  tasks: Array<{ id: string; state: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped'; output?: string }>;
}
export interface TargetPreview { folder?: FolderRange; root: string; head: string; base: string; files: string[]; noChanges: boolean }
export interface AutomationPreview extends TargetPreview { targets?: (TargetPreview & AutomationTarget)[] }
export interface AutomationDraft { baselines?: string[]; fromAgent?: boolean; input: AutomationInput; id?: string; revision?: number }
export interface AutomationsAPI {
  branches(workspaceId: string): Promise<string[]>;
  listCards(): Promise<AutomationCard[]>;
  saveCard(name: string, id?: string, revision?: number): Promise<AutomationCard>;
  removeCard(id: string, revision: number): Promise<void>;
  list(): Promise<AutomationDefinition[]>;
  save(input: AutomationInput, id?: string, revision?: number, baseline?: AutomationBaselines): Promise<AutomationDefinition>;
  preview(input: AutomationInput, id?: string, baseline?: AutomationBaselines): Promise<AutomationPreview>;
  retry(id: string, batchId: string, requestKey: string): Promise<AutomationRun>;
  run(id: string, requestKey: string): Promise<AutomationRun>;
  cancel(id: string): Promise<void>;
  remove(id: string, revision: number): Promise<void>;
  history(id: string): Promise<AutomationRun[]>;
  onChanged(callback: () => void): () => void;
  onRemoved(callback: (id: string) => void): () => void;
  onDraft(callback: (draft: AutomationDraft) => void): () => void;
  onCompleted(callback: (run: AutomationRun) => void): () => void;
  onFocus(callback: (run: AutomationRun) => void): () => void;
}
export function dailyReviewTemplate(workspaceId = ''): AutomationInput {
  return { name: '每日增量代码质量审查', workspaceId, branch: 'main', enabled: false,
    timezone: 'Asia/Shanghai', schedule: 'daily', time: '21:00', weekday: 1, providerId: '', modelId: '',
    tasks: [{ id: 'range', kind: 'git' }, { id: 'review', kind: 'agent.internal', input: 'range',
      prompt: '检查重复逻辑、模块耦合、异常处理、资源生命周期和测试缺口。区分新增问题与存量债务。只报告有证据的问题。' },
    { id: 'report', kind: 'artifact', input: 'review' }] }
}
export function folderReviewTemplate(workspaceId = ''): AutomationInput {
  const input = dailyReviewTemplate(workspaceId)
  input.name = '每日文件夹审查'
  input.source = 'folder'
  input.tasks[0].kind = 'snapshot'
  input.branch = ''
  input.tasks[1].prompt = '汇总文件变动，检查内容中的错误、不一致和遗漏。注明文件与证据，提出改进建议。'
  return input
}
export function reminderTemplate(message = ''): AutomationInput {
  return { name: message.slice(0, 120) || '提醒', workspaceId: '', branch: 'main', enabled: false,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, schedule: 'interval', intervalMinutes: 1,
    time: '09:00', weekday: 1, providerId: '', modelId: '', tasks: [{ id: 'notify', kind: 'notification', message }] }
}
export function isReminder(input: Pick<AutomationInput, 'tasks'>): boolean {
  return input.tasks.length === 1 && input.tasks[0].kind === 'notification'
}
export { AUTOMATIONS_CHANNELS } from './ipc/automations'

export function automationBatches(history: AutomationRun[]): AutomationRun[][] {
  const batches = new Map<string, AutomationRun[]>()
  for (const run of history) {
    const id = run.batchId ?? run.id
    if (!batches.has(id)) batches.set(id, [])
    batches.get(id)!.push(run)
  }
  return [...batches.values()]
}

export function retryableRuns(batch: AutomationRun[], history: AutomationRun[], revision: number) {
  if (batch.some(run => !run.finishedAt || run.snapshot.revision !== revision)) return []
  return batch.filter(run => {
    if (!['failed', 'interrupted', 'needs_attention'].includes(run.state) && !(run.state === 'succeeded' && run.report?.incomplete)) return false
    if (run.cursor.attention || (run.report?.incomplete && run.state === 'needs_attention')) return false
    return !history.some(other => other.retryOf === run.id || (other.startedAt > run.startedAt &&
      targetKey(other.snapshot) === targetKey(run.snapshot) && other.state !== 'skipped'))
  })
}
