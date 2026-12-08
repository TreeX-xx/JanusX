// Note: .agents/notes/sessions/threads/persistent-task-threads.md
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { assertAssetPath } from '@janus-agent/harness-node'

export interface TaskThreadModel {
  providerId: string
  modelId: string
}

export interface TaskThreadAttempt {
  attempt: number
  manifestHash: string
  checks: Array<{ id: string; kind: string; status: string }>
  reviewVerdict?: 'approved' | 'needs-fix' | 'blocked'
  receiptId?: string
  repair?: { failureReceiptId: string; summary: string; auto: boolean }
  at: string
}

export interface TaskThreadEvaluation {
  attempt: number
  reviewer: string
  verdict: 'approved' | 'needs-fix' | 'blocked'
  receiptId: string
  at: string
}

export interface TaskThread {
  schema: 'harness-thread/1'
  runId: string
  taskUri: string
  mode: string
  model?: TaskThreadModel
  reviewerModel?: TaskThreadModel
  reviewer?: string
  attempts: TaskThreadAttempt[]
  evaluations: TaskThreadEvaluation[]
  createdAt: string
  updatedAt: string
}

function isThread(value: unknown): value is TaskThread {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return record.schema === 'harness-thread/1'
    && typeof record.runId === 'string'
    && typeof record.taskUri === 'string'
    && Array.isArray(record.attempts)
}

/** Loads the thread for a run, or null when none was ever recorded. */
export async function loadTaskThread(root: string, runId: string): Promise<TaskThread | null> {
  let raw: string
  try {
    const relative = `.agents/.local/runs/${runId}/thread.json`
    await assertAssetPath(root, relative)
    raw = await readFile(join(root, relative), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error(`IO_ERROR: cannot read task thread for run ${runId}: ${(error as Error).message}`)
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isThread(parsed) || parsed.runId !== runId) return null
    if (!Array.isArray(parsed.evaluations)) parsed.evaluations = []
    return parsed
  } catch {
    return null
  }
}
