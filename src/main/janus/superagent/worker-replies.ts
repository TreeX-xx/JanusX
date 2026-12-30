// weave:agent-superagent-worker-results
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { SuperAgentWorkerSnapshot } from '../../../shared/superagent-worker'
import type { SuperAgentWorkDetail } from '../../../shared/superagent'
import type { ConversationItem } from '../../../shared/conversation-display'
import { publicWorkerReply, type WorkerReply } from '../../../shared/worker-reply'
import { SerialQueue } from '../../lib/atomic-file'
import { writeRecordAtomic } from './persistence'

const saved = z.object({
  workspaceId: z.string(), workId: z.string(), executionId: z.string().uuid(), reportId: z.string(),
  threadId: z.string(), turnId: z.string(),
  reply: z.object({ text: z.string(), truncated: z.boolean().optional(), progress: z.array(z.string()),
    operations: z.array(z.object({ action: z.enum(['edit','run','tool']), status: z.enum(['completed','failed','interrupted']) })).optional() }),
})

/** Public, completed assistant text outlives both process retirement and diagnostic log rotation.
 * Never archive the dispatch envelope, reasoning, tool arguments or credentials from a snapshot. */
export class WorkerReplies {
  private readonly queue = new SerialQueue()
  private readonly written = new Map<string, string>()
  constructor(private directory: string) {}
  private file(id: string) { return join(this.directory, 'worker-replies', z.string().uuid().parse(id) + '.json') }

  observe(worker: SuperAgentWorkerSnapshot) {
    const { workspaceId, workId, executionId, conversation, report } = worker
    if (worker.retiredAt !== undefined) { this.written.delete(executionId); return }
    if (worker.restored || !report || report.executionId !== executionId || report.workId !== workId ||
      report.workspaceId !== workspaceId || conversation.turnId || !['ready', 'idle'].includes(worker.phase) ||
      this.written.get(executionId) === report.id) return
    const threadId = conversation.threadId, turnId = conversation.items.at(-1)?.turnId
    if (!threadId || !turnId) return
    const reply = publicWorkerReply(conversation.items, turnId)
    if (!reply) return
    this.written.set(executionId, report.id)
    void this.queue.run(() => writeRecordAtomic(this.file(executionId),
      JSON.stringify({ workspaceId, workId, executionId, reportId: report.id, threadId, turnId, reply }))).catch(error => {
      this.written.delete(executionId)
      console.error('[superagent] Could not save public Worker reply', error)
    })
  }

  async read(detail: Pick<SuperAgentWorkDetail, 'work' | 'reports' | 'executions'>, reportId: string,
    log?: (id: string) => Promise<{ text: string }>): Promise<WorkerReply | undefined> {
    const report = detail.reports.find(row => row.id === reportId && row.workId === detail.work.id && row.workspaceId === detail.work.workspaceId)
    const run = detail.executions.find(row => row.id === report?.executionId)
    if (!report || !run?.providerSessionId || !run.nativeTurnId || run.workspaceId !== report.workspaceId || run.workId !== report.workId) return
    const reply = await this.queue.run(async () => {
      try {
        const data = saved.parse(JSON.parse(await readFile(this.file(run.id), 'utf8')))
        if (data.executionId === run.id && data.workId === report.workId && data.workspaceId === report.workspaceId &&
          data.reportId === report.id && data.threadId === run.providerSessionId && data.turnId === run.nativeTurnId) return data.reply
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    })
    // Older Codex sessions predate public reply files. Recover only complete
    // messages from the exact bound turn, with a single unambiguous delivery.
    if (reply || !log || run.backend === 'claude' || detail.reports.filter(r => r.executionId === run.id).length !== 1) return reply
    const legacy = await log(run.id).catch(() => undefined)
    if (!legacy) return
    const items: ConversationItem[] = []
    for (const line of legacy.text.split('\n')) {
      if (!line.includes('item/completed')) continue
      try {
        const { method, params } = JSON.parse(line)
        if (method !== 'item/completed' || params?.threadId !== run.providerSessionId || params.turnId !== run.nativeTurnId) continue
        const item = params.item
        if (item?.type === 'agentMessage' && typeof item.text === 'string') {
          items.push({ id: item.id, turnId: run.nativeTurnId, type: item.type, status: 'completed', phase: item.phase, text: item.text })
        } else if (item?.type && item.tool !== 'report_work') items.push({ id: item.id, type: item.type, turnId: run.nativeTurnId, status: 'completed', text: '' })
      } catch { /* A rotated log may begin with a partial entry. */ }
    }
    return publicWorkerReply(items, run.nativeTurnId)
  }
  flush() { return this.queue.run(async () => {}) }
}
