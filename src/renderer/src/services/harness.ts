import type {
  HarnessAPI,
  HarnessApplyResult,
  HarnessBinding,
  HarnessEditOp,
  HarnessGraphResult,
  HarnessResolveResult,
  HarnessRunCloseoutResult,
  HarnessRunState,
  HarnessShareImportPreview,
  HarnessShareImportResult,
  HarnessShareSelection,
  HarnessThreadDetail,
  HarnessTranscript,
  HarnessThreadSummary,
  HarnessUndoPreview,
  HarnessUndoResult,
  HarnessMigrationPreview,
  HarnessMigrationResult,
} from '../../../shared/ipc/harness'
import type { NoteReadSnapshot } from '../../../shared/notes'

export type {
  HarnessApplyResult,
  HarnessBinding,
  HarnessEditOp,
  HarnessGraphResult,
  HarnessResolveResult,
  HarnessRunCloseoutResult,
  HarnessRunState,
  HarnessShareImportPreview,
  HarnessShareImportResult,
  HarnessShareSelection,
  HarnessThreadDetail,
  HarnessThreadSummary,
  HarnessUndoPreview,
  HarnessUndoResult,
  HarnessMigrationPreview,
  HarnessMigrationResult,
}

export function resolveProject(cwd: string): Promise<HarnessResolveResult> {
  return window.electron.harness.resolve(cwd)
}

export function projectGraph(cwd: string): Promise<HarnessGraphResult | null> {
  return window.electron.harness.projectGraph(cwd)
}

export function readNoteSource(cwd: string, uri: string) {
  return window.electron.harness.noteRead(cwd, uri)
}

export function rescanProject(cwd: string): Promise<{ rev: number; ms: number }> {
  return window.electron.harness.rescan(cwd)
}

export function getIndexRev(cwd: string): Promise<number> {
  return window.electron.harness.getRev(cwd)
}

export function warmupIndex(cwd: string): Promise<{ rev: number; ms: number }> {
  return window.electron.harness.warmup(cwd)
}

export function fetchNoteSnapshot(cwd: string): Promise<NoteReadSnapshot> {
  return window.electron.harness.noteSnapshot(cwd)
}

export function applyEdits(cwd: string, operations: HarnessEditOp[], reason: string): Promise<HarnessApplyResult> {
  return window.electron.harness.apply(cwd, operations, reason)
}

export function getBindings(cwd: string): Promise<HarnessBinding[]> {
  return window.electron.harness.getBindings(cwd)
}

export function setBinding(cwd: string, binding: HarnessBinding): Promise<HarnessBinding[]> {
  return window.electron.harness.setBinding(cwd, binding)
}

export function sharePreview(cwd: string, selection: HarnessShareSelection): Promise<{ notes: number; json: string }> {
  return window.electron.harness.sharePreview(cwd, selection)
}

export function shareExport(
  cwd: string,
  selection: HarnessShareSelection,
  outPath: string,
): Promise<{ outPath: string; notes: number }> {
  return window.electron.harness.shareExport(cwd, selection, outPath)
}

export function shareImportPreview(cwd: string, snapshot: unknown): Promise<HarnessShareImportPreview> {
  return window.electron.harness.shareImportPreview(cwd, snapshot)
}

export function shareImportApply(cwd: string, snapshot: unknown): Promise<HarnessShareImportResult> {
  return window.electron.harness.shareImportApply(cwd, snapshot)
}

export function runStatus(cwd: string, runId: string): Promise<HarnessRunState> {
  return window.electron.harness.runStatus(cwd, runId)
}

export function runList(cwd: string): Promise<HarnessRunState[]> {
  return window.electron.harness.runList(cwd)
}

export function runCloseout(cwd: string, runId: string): Promise<HarnessRunCloseoutResult> {
  return window.electron.harness.runCloseout(cwd, runId)
}

export function runHandoffRead(cwd: string, runId: string): Promise<{ path: string; markdown: string }> {
  return window.electron.harness.runHandoffRead(cwd, runId)
}

export function runThreads(cwd: string): Promise<HarnessThreadSummary[]> {
  return window.electron.harness.runThreads(cwd)
}

export function runThread(cwd: string, runId: string): Promise<HarnessThreadDetail> {
  return window.electron.harness.runThread(cwd, runId)
}

export function runTranscript(cwd: string, runId: string): Promise<HarnessTranscript> {
  return window.electron.harness.runTranscript(cwd, runId)
}

export function undoPreview(cwd: string, txId?: string): Promise<HarnessUndoPreview> {
  return window.electron.harness.undoPreview(cwd, txId)
}

export function undoApply(cwd: string, txId?: string): Promise<HarnessUndoResult> {
  return window.electron.harness.undoApply(cwd, txId)
}

export function migratePreview(cwd: string, blueprintId: string): Promise<HarnessMigrationPreview> {
  return window.electron.harness.migratePreview(cwd, blueprintId)
}

export function migrateApply(cwd: string, blueprintId: string): Promise<HarnessMigrationResult> {
  return window.electron.harness.migrateApply(cwd, blueprintId)
}
export function onHarnessChanged(callback: (event: import('../../../shared/ipc/harness').HarnessChangedEvent) => void): () => void {
  return (window.electron.harness as HarnessAPI).onChanged(callback)
}
