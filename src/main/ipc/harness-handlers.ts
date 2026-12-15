// Note: .agents/notes/blueprint/workflowx-v2-adoption.md
import { ipcMain, type BrowserWindow } from 'electron'
import { registerHarnessDocumentHandlers } from '../harness/document-handlers'
import { registerRemoteHarnessHandler } from '../workspace/remote-harness'
import { requireBlueprintPlugin } from '../plugins/legacy-blueprint'
import { harnessNoteService } from '../harness/service'
import { listNoteChatChanges } from '../harness/note-chat'
import { closeoutTaskRun, getTaskRunState, listTaskRunStates, listTaskThreads, readTaskHandoff, readTaskThread } from '../harness/execution-adapter'
import { readTaskTranscript } from '../harness/task-transcript'
import { HARNESS_COMMAND_CHANNELS, HARNESS_EVENT_CHANNELS, type HarnessFailure, type HarnessRunCloseoutResult, type HarnessRunState } from '../../shared/ipc/harness'

const throwFailure = (code: HarnessFailure['code'], message: string, extra?: Partial<HarnessFailure>): never => {
  throw { code, message, ...extra } satisfies HarnessFailure
}

const RUN_FAILURE_CODES: ReadonlySet<string> = new Set([
  'NOT_FOUND',
  'SCHEMA_INVALID',
  'UNSUPPORTED_SCHEMA',
  'CONFLICT',
  'NOT_READY',
  'STALE_BASELINE',
  'DEPENDENCY_UNSATISFIED',
  'APPROVAL_REQUIRED',
  'PERMISSION_DENIED',
  'BUSY',
  'RECOVERY_REQUIRED',
  'INVALID_RELATION',
  'UNRESOLVED_REFERENCE',
  'CAPABILITY_UNAVAILABLE',
  'IO_ERROR',
])

/** First dispatcher diagnostic becomes the IPC failure; codes stay in the shared envelope. */
function throwRunFailure(errors: Array<{ code: string; message: string; path?: string }>): never {
  const first = errors[0]
  const code = (first && RUN_FAILURE_CODES.has(first.code) ? first.code : 'SCHEMA_INVALID') as HarnessFailure['code']
  throw { code, message: first?.message ?? 'run operation failed', ...(first?.path ? { path: first.path } : {}) } satisfies HarnessFailure
}

async function withRoot(cwd: string): Promise<string> {
  const resolved = await harnessNoteService.resolveRoot(cwd)
  if (!resolved.ok || !resolved.root) {
    throwFailure('NOT_FOUND', resolved.diagnostics[0]?.message ?? `no project notes under ${cwd}`)
  }
  return resolved.root as string
}

export function registerHarnessHandlers(getWindow: () => BrowserWindow | null): void {
  const handle = registerRemoteHarnessHandler(ipcMain, getWindow)
  registerHarnessDocumentHandlers(handle)
  harnessNoteService.onChange(event => {
    getWindow()?.webContents.send(HARNESS_EVENT_CHANNELS.changed, { root: event.root, rev: event.rev,
      kinds: [...new Set(event.events.map(e => e.type))], external: event.external, error: event.error })
  })
  handle(
    HARNESS_COMMAND_CHANNELS.runStatus,
    async (_e, cwd: string, runId: string): Promise<HarnessRunState> => {
      const root = await withRoot(cwd)
      if (typeof runId !== 'string' || !runId) throwFailure('SCHEMA_INVALID', 'run status needs a run id', { path: 'runId' })
      return getTaskRunState(root, runId)
    },
  )

  handle(
    HARNESS_COMMAND_CHANNELS.runList,
    async (_e, cwd: string): Promise<HarnessRunState[]> => {
      const root = await withRoot(cwd)
      return listTaskRunStates(root)
    },
  )

  handle(
    HARNESS_COMMAND_CHANNELS.runCloseout,
    async (_e, cwd: string, runId: string): Promise<HarnessRunCloseoutResult> => {
      const root = await withRoot(cwd)
      if (typeof runId !== 'string' || !runId) throwFailure('SCHEMA_INVALID', 'run closeout needs a run id', { path: 'runId' })
      const report = await closeoutTaskRun(root, runId, { repoRoot: root })
      if (!report.ok) throwRunFailure(report.errors)
      return report.data
    },
  )

  handle(HARNESS_COMMAND_CHANNELS.runTranscript, async (_e, cwd: string, runId: string) => {
    const root = await withRoot(cwd)
    try {
      return await readTaskTranscript(root, runId)
    } catch (error) {
      const failure = error as { code?: HarnessFailure['code']; message?: string }
      const code = failure.code ?? 'IO_ERROR'
      // Electron serializes Error.message; thrown records become "[object Object]".
      throw Object.assign(new Error(`${code}: ${failure.message ?? 'Cannot read implementation history'}`), { code })
    }
  })

  handle(
    HARNESS_COMMAND_CHANNELS.runHandoffRead,
    async (_e, cwd: string, runId: string): Promise<{ path: string; markdown: string }> => {
      const root = await withRoot(cwd)
      if (typeof runId !== 'string' || !runId) throwFailure('SCHEMA_INVALID', 'run handoff read needs a run id', { path: 'runId' })
      const handoff = await readTaskHandoff(root, runId)
      if (!handoff.ok) throwRunFailure(handoff.errors)
      return handoff.data
    },
  )

  handle(
    HARNESS_COMMAND_CHANNELS.runThreads,
    async (_e, cwd: string) => {
      const root = await withRoot(cwd)
      return listTaskThreads(root)
    },
  )

  handle(
    HARNESS_COMMAND_CHANNELS.runThread,
    async (_e, cwd: string, runId: string) => {
      const root = await withRoot(cwd)
      if (typeof runId !== 'string' || !runId) throwFailure('SCHEMA_INVALID', 'run thread needs a run id', { path: 'runId' })
      return readTaskThread(root, runId)
    },
  )

  handle(HARNESS_COMMAND_CHANNELS.noteChatChanges, async (_e, cwd: string, conversationId: string) => {
    // Note: preserve useful diagnostics through Electron's Error serialization — see .agents/notes/blueprint/workspaces/requirements/blueprint-empty-init.md
    try {
      if (typeof conversationId !== 'string' || !conversationId.trim() || conversationId.length > 128) throwFailure('SCHEMA_INVALID', 'Invalid conversation id')
      return await listNoteChatChanges(await withRoot(cwd), conversationId)
    } catch (error) {
      if (error instanceof Error) throw error
      const failure = error as Partial<HarnessFailure> | null
      const code = failure?.code ?? 'IO_ERROR'
      throw Object.assign(new Error(`${code}: ${failure?.message ?? 'Cannot read Note change history'}`), { code })
    }
  })

  // Legacy conversion runs inside the installed plugin, preserving original data.
  for (const channel of [HARNESS_COMMAND_CHANNELS.migratePreview, HARNESS_COMMAND_CHANNELS.migrateApply]) {
    handle(channel, async () => requireBlueprintPlugin())
  }
}
