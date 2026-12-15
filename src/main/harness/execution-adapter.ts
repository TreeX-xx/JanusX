// Note: .agents/notes/blueprint/workflowx-v2-adoption.md
import { closeoutRun, listRuns, loadRun, type CloseoutCheck, type HarnessRun, type OpResult } from '@janus-agent/janus-agent'
import { assertAssetPath, listTaskResults, readTaskResult, type TaskResult } from '@janus-agent/harness-node'
import type { Diagnostic } from '@janus-agent/harness-core'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { HarnessRunState, HarnessThreadDetail, HarnessThreadSummary } from '../../shared/ipc/harness'
import { loadTaskThread, type TaskThread } from './task-thread'

// Note: desktop and terminal read the same portable proof - see .agents/notes/agent/harness/harness-execution-adapter-s8.md
function resultState(result: TaskResult, run?: HarnessRun): HarnessRunState {
  const execution = result.execution!
  return { runId: run?.runId ?? result.taskUri, taskUri: result.taskUri, mode: execution.mode, state: execution.state,
    attempt: execution.attempt, executor: run?.executor ?? 'unknown', closeout: execution.closeout,
    receipts: execution.receipts.length, updatedAt: run?.updatedAt ?? '', local: Boolean(run), validity: result.validity,
    repairBudget: run ? { maxAuto: run.repairBudget.maxAuto, usedAuto: run.repairBudget.usedAuto } : { maxAuto: 1, usedAuto: 0 } }
}

export async function listTaskRunStates(root: string): Promise<HarnessRunState[]> {
  const results = await listTaskResults(root)
  const runs = await listRuns(root)
  return results.filter((result) => result.execution).map((result) => resultState(result, runs.find((run) => run.taskUri === result.taskUri)))
}

export async function getTaskRunState(root: string, ref: string): Promise<HarnessRunState> {
  const run = ref.startsWith('note://') ? undefined : await loadRun(root, ref)
  const result = await readTaskResult(root, run?.taskUri ?? ref)
  if (!result.execution) throw result.errors[0] ?? { code: 'NOT_READY', message: 'task has no execution' }
  return resultState(result, run)
}

function diag(code: Diagnostic['code'], message: string, path?: string): Diagnostic {
  return path === undefined ? { code, message } : { code, message, path }
}

/** Checks the closeout strategy: commit reachability or explicit worktree grant. */
export async function closeoutTaskRun(
  root: string,
  runId: string,
  check: CloseoutCheck,
): Promise<OpResult<{ satisfied: boolean; detail: string }>> {
  if (runId.startsWith('note://')) {
    const result = await readTaskResult(check.repoRoot, runId, { closeout: true })
    if (!result.closeout) return { ok: false, run: null, errors: result.errors.length ? result.errors : [diag('NOT_READY', 'task has no completed result')], data: { satisfied: false, detail: 'unverified task' } }
    return { ok: true, run: null, errors: [], data: result.closeout }
  }
  const report = await closeoutRun(root, runId, check)
  if (!report.ok || !report.run) return report as OpResult<{ satisfied: boolean; detail: string }>
  return {
    ok: report.ok,
    run: report.run,
    errors: report.errors,
    data: { satisfied: report.data.satisfied, detail: report.data.detail },
  }
}

function threadSummary(run: HarnessRun, stored: TaskThread | null): HarnessThreadSummary {
  const attempts = stored?.attempts ?? []
  const lastVerdict = attempts.at(-1)?.reviewVerdict
  return {
    runId: run.runId, taskUri: run.taskUri, mode: run.mode, state: run.state,
    attempt: run.attempt, receipts: run.receipts.length, updatedAt: run.updatedAt,
    hasThread: Boolean(stored), attempts: attempts.length, hasModel: Boolean(stored?.model),
    ...(lastVerdict ? { lastVerdict } : {}),
  }
}

export async function listTaskThreads(root: string): Promise<HarnessThreadSummary[]> {
  const runs = await listRuns(root)
  const threads: HarnessThreadSummary[] = []
  for (const run of runs) {
    const stored = await loadTaskThread(root, run.runId).catch(() => null)
    threads.push(threadSummary(run, stored))
  }
  return threads
}

/** Projects results from older checkouts, including runs without a thread file. */
export async function readTaskThread(root: string, runId: string): Promise<HarnessThreadDetail> {
  const run = await loadRun(root, runId)
  const stored = await loadTaskThread(root, run.runId)
  return {
    ...threadSummary(run, stored),
    ...(stored?.model ? { model: stored.model } : {}),
    ...(stored?.reviewerModel ? { reviewerModel: stored.reviewerModel } : {}),
    ...(stored?.reviewer ? { reviewer: stored.reviewer } : {}),
    history: (stored?.attempts ?? []).map(({ attempt, manifestHash, checks, at, reviewVerdict, receiptId }) => ({
      attempt, manifestHash, at, checks: checks.map(({ id, kind, status }) => ({ id, kind, status })),
      ...(reviewVerdict ? { reviewVerdict } : {}), ...(receiptId ? { receiptId } : {}),
    })),
  }
}

/**
 * Reads a written handoff for display and copy. The path mirrors the
 * kernel's run-store handoff location; the kernel owns the write, this only
 * reads. Missing handoffs refuse instead of inventing content.
 */
export async function readTaskHandoff(root: string, runId: string): Promise<OpResult<{ path: string; markdown: string }>> {
  let run: HarnessRun
  try {
    run = await loadRun(root, runId)
  } catch (error) {
    const failure = error as { code?: Diagnostic['code']; message?: string }
    return { ok: false, run: null, errors: [diag(failure.code ?? 'IO_ERROR', failure.message ?? 'load failed')], data: { path: '', markdown: '' } }
  }
  const relative = `.agents/.local/runs/${runId}/handoff.md`
  const path = join(root, relative)
  try {
    await assertAssetPath(root, relative)
    const markdown = await readFile(path, 'utf8')
    if (!markdown.trim()) return { ok: false, run, errors: [diag('NOT_READY', `handoff is empty for run ${runId}`)], data: { path, markdown: '' } }
    return { ok: true, run, errors: [], data: { path, markdown } }
  } catch {
    return { ok: false, run, errors: [diag('NOT_FOUND', `no handoff written for run ${runId}`)], data: { path, markdown: '' } }
  }
}
