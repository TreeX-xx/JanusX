// weave:agent-superagent-worker-results
import type { ConversationItem } from './conversation-display'

export type WorkerOperation = {
  action: 'edit' | 'run' | 'tool'
  status: 'completed' | 'failed' | 'interrupted'
}
export type WorkerReply = { text: string; truncated?: boolean; progress: string[]; operations?: WorkerOperation[] }

/** The bridge payload is coordinator evidence, including when embedded in a native tool trace. */
export function internalWorkerEvent(item: ConversationItem) {
  if (item.type === 'agentMessage') return /"schema"\s*:\s*"janus-worker-report\/1"/.test(item.text)
  const tool = /^(?:mcp__janus_worker__|janus_worker[.:/])?report_work\b/i
  return tool.test(item.activity ?? '') || tool.test(item.text) ||
    (item.type === 'mcpToolCall' && /"reportId"\s*:|"schema"\s*:\s*"janus-worker-report\/1"/.test(item.text))
}

// Codex marks the answer. Claude may send several text chunks after the last tool.
// Keep the original item identities so the live view and saved copy use the same boundary.
export function workerAnswerItems(items: ConversationItem[], turnId: string) {
  const tagged: ConversationItem[] = [], trailing: ConversationItem[] = []
  for (const row of items) {
    if (row.turnId !== turnId) continue
    if (row.type !== 'agentMessage') {
      if (!['reasoning', 'plan'].includes(row.type)) trailing.length = 0
      continue
    }
    if (row.status !== 'completed' || !row.text.trim() || internalWorkerEvent(row)) continue
    if (row.phase === 'final_answer') tagged.push(row)
    else if (!row.phase) trailing.push(row)
  }
  return tagged.length ? tagged : trailing
}

export function publicWorkerReply(items: ConversationItem[], turnId: string): WorkerReply | undefined {
  const answer = workerAnswerItems(items, turnId)
  if (!answer.length) return
  const final = new Set(answer)
  const progress: string[] = [], operations: WorkerOperation[] = []
  for (const row of items) {
    if (row.turnId !== turnId || internalWorkerEvent(row) || final.has(row)) continue
    if (row.type === 'agentMessage' && row.status === 'completed' && row.text.trim()) progress.push(row.text)
    // Keep only the action and outcome. Tool labels can contain arbitrary arguments.
    if (['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall'].includes(row.type)) operations.push({
      action: row.type === 'commandExecution' ? 'run' : row.type === 'fileChange' ? 'edit' : 'tool',
      status: row.status === 'completed' ? 'completed' : row.status === 'failed' ? 'failed' : 'interrupted',
    })
  }
  return { text: answer.map(row => row.text).join('\n\n'), truncated: answer.some(row => row.truncated),
    progress, ...(operations.length ? { operations } : {}) }
}
