import { localHistorySources, readHistorySourceSettings } from '../sessions/history-source-service'
import { ipcMain, type BrowserWindow } from 'electron'
import {
  SESSION_CHANNELS,
  RECENT_SESSION_COUNT,
  RECENT_SESSION_LOOKUP_LIMIT,
  type RecentSessionQuery,
  type SessionContinueInput,
  type SessionFilter,
  type SessionHistoryRequest,
  type ShellRestoreManifest,
} from '../../shared/ipc/session'
import { agentSessionRegistry } from '../sessions/session-registry'
import { LiveSessionTitles } from '../sessions/live-session-titles'
import { scanExternalSessions, type ExternalScanSummary } from '../sessions/external-session-scanner'
import { readTranscriptDetail } from '../sessions/transcript-reader'
import { continueAgentSession, resendSessionHandoff } from './terminal-handlers'
import { scanRemoteSessions, readRemoteTranscript } from '../workspace/remote-sessions'
import { parseRuntimeResource } from '../../shared/workspace-runtime'

// Panel mounts, scope tabs, and boot each trigger a scan; one pass walks
// hundreds of transcript files for ~60s. Overlapping passes redo the same
// work and emit duplicate event bursts, so concurrent callers share one
// in-flight pass instead of starting their own.
// See .agents/notes/sessions/records/session-flicker-storm.md
let scanInFlight: Promise<ExternalScanSummary> | null = null

export async function refreshExternalSessionSources(): Promise<void> {
  await scanInFlight?.catch(() => undefined)
  await runScanSerialized()
}

export function runScanSerialized(): Promise<ExternalScanSummary> {
  if (!scanInFlight) {
    scanInFlight = (async () => {
      const local = await scanExternalSessions(agentSessionRegistry, { sources: await localHistorySources() })
      const remote = await scanRemoteSessions()
      return { ...local, remote }
    })().finally(() => {
      scanInFlight = null
    })
  }
  return scanInFlight
}

export function registerSessionHandlers(getMainWindow: () => BrowserWindow | null): void {
  const liveTitles = new LiveSessionTitles(agentSessionRegistry)
  void agentSessionRegistry
    .load()
    .then(() => runScanSerialized().catch((err) => console.error('[sessions] boot backfill failed:', err)))
    .catch((err) => {
      console.error('[sessions] load failed:', err)
    })
  agentSessionRegistry.setChangeListener((sessionId) => {
    const window = getMainWindow()
    if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return
    try {
      window.webContents.send(SESSION_CHANNELS.event, { type: 'updated', sessionId })
    } catch (err) {
      console.error('[sessions] event send failed:', err)
    }
  })

  ipcMain.handle(SESSION_CHANNELS.list, async (_event, filter?: SessionFilter) => {
    await agentSessionRegistry.load().catch(() => undefined)
    return agentSessionRegistry.listSessions(filter)
  })

  ipcMain.handle(SESSION_CHANNELS.historyPage, async (_event, request: SessionHistoryRequest) => {
    await agentSessionRegistry.load()
    return agentSessionRegistry.historyPage(request)
  })

  const ids = (value: unknown, limit = RECENT_SESSION_LOOKUP_LIMIT) => Array.isArray(value)
    ? value.slice(0, limit).filter((id): id is string => typeof id === 'string' && id.length <= 256)
    : []
  ipcMain.handle(SESSION_CHANNELS.refreshLiveTitles, async (_event, terminalIds: unknown) => {
    await liveTitles.refresh(ids(terminalIds, RECENT_SESSION_COUNT), await readHistorySourceSettings())
  })
  ipcMain.handle(SESSION_CHANNELS.recent, async (_event, query?: Partial<RecentSessionQuery>) => {
    await agentSessionRegistry.load().catch(() => undefined)
    return agentSessionRegistry.recentSessions({
      workspaceIds: ids(query?.workspaceIds),
      terminalIds: ids(query?.terminalIds),
      historicalTerminalIds: ids(query?.historicalTerminalIds),
      sessionIds: ids(query?.sessionIds),
      hiddenSessionIds: ids(query?.hiddenSessionIds),
    })
  })

  ipcMain.handle(SESSION_CHANNELS.get, async (_event, { sessionId }: { sessionId: string }) => {
    await agentSessionRegistry.load().catch(() => undefined)
    return agentSessionRegistry.getSession(sessionId)
  })

  ipcMain.handle(SESSION_CHANNELS.continue, async (_event, input: SessionContinueInput) => {
    return continueAgentSession(input.sessionId, {
      engine: input.engine,
      mode: input.mode,
      initialView: input.initialView,
      workspaceId: input.workspaceId,
    })
  })

  ipcMain.handle(SESSION_CHANNELS.resendHandoff, async (_event, { sessionId }: { sessionId: string }) => {
    return resendSessionHandoff(sessionId)
  })

  ipcMain.handle(SESSION_CHANNELS.scanExternal, async () => {
    return runScanSerialized()
  })

  ipcMain.handle(SESSION_CHANNELS.getTranscript, async (_event, { sessionId }: { sessionId: string }) => {
    await agentSessionRegistry.load().catch(() => undefined)
    const record = agentSessionRegistry.getSession(sessionId)
    if (!record) return null
    if (parseRuntimeResource(record.cwd)) return readRemoteTranscript(record)
    // Janus history resolves from the provider session id when the record
    // carries no transcript path; other engines need the recorded path.
    if (!record.transcriptPath && record.engine !== 'janus') return null
    return readTranscriptDetail(record.transcriptPath ?? '', record.engine, record.providerSessionId, record.codexHistoryPrefix)
  })

  ipcMain.handle(SESSION_CHANNELS.saveLayout, async (_event, layout: ShellRestoreManifest) => {
    await agentSessionRegistry.saveLayout(layout)
    return { success: true }
  })

  ipcMain.handle(SESSION_CHANNELS.getLayout, async () => {
    return agentSessionRegistry.getLayout()
  })

  ipcMain.handle(SESSION_CHANNELS.clearLayout, async () => {
    await agentSessionRegistry.clearLayout()
    return { success: true }
  })
}
