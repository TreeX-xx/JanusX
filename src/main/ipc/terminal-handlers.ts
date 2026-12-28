import { bindPreviewTerminal, forgetPreviewTerminal } from '../computer/preview'
import { codexLive } from '../computer/codex-preview'
import type { SubagentRequest } from '../../shared/conversation-subagents'
import { observePetHook, observePetRequests, clearPetRequests } from '../terminal/pet-requests'
import { ipcMain, BrowserWindow, app, dialog } from 'electron'
import { exportConversationImage } from '../terminal/conversation-image-export'
import { selectNativeConversationImages } from '../lib/conversation-attachment'
import { randomUUID } from 'node:crypto'
import { DESIGN_CHANNELS, type DesignRequest } from '../../shared/ipc/design'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { designWorktree, projectDesignSource } from '../design/project'
import { listDesigns, saveDesign } from '../design/library'
import { designPageServices } from '../design/pages'
import { previewSources } from '../design/preview-sources'
import { designAvailable, designAsset, designVersion } from '../design/plugin'
import { isStandalone } from '../../shared/design/standalone'
import { resolveIndependent } from '../design/files'
import { beginDesignTurn, endDesignTurn } from '../design/history'
import { libraryAction } from '../design/library-actions'
import { designCommand, isLibraryCommand } from '../design/commands'
import { designClientPath } from '../design/client-path'
import { runCanvasCommand } from '../design/canvas'
import { terminalManager } from '../terminal/manager'
import { AgyConversation } from '../terminal/agy-conversation'
import { readNativeInputHistory } from '../terminal/input-history'
import { CODEX_INPUT_CONFIG, DesktopCodexConversation } from '../terminal/codex-conversation'
import type { QuotaReadReason } from '../../shared/codex-quota'
import { openCodexSideChat } from '../terminal/codex-side-chat'
import { forkCodexReply } from '../terminal/codex-fork'
import { ConversationForks } from '../terminal/conversation-fork'
import type { ConversationFork } from '../../shared/conversation-fork'
import { NativeSideChats, validateSideChatCommand } from '../terminal/native-side-chat'
import { ClaudeConversation, claudeSessionUpdateEnv } from '../terminal/claude-conversation'
import { PiConversation, DshConversation } from '../terminal/extension-conversation'
import { OpenCodeConversation } from '../terminal/opencode-conversation'
import { supportsConversation } from '../../shared/conversation-display'
import { conversations, type ConversationController } from '../terminal/conversations'
import type { DesktopConversationCommand } from '../../shared/conversation-display'
import type { CodexPredictionRequest } from '../../shared/ipc/terminal'
import type { ConversationHistoryRequest } from '../../shared/conversation-history'
import { createRemoteTerminal } from '../terminal/remote-pty'
import { parseRuntimeResource } from '../../shared/workspace-runtime'
import { remoteBackendRequest } from '../workspace/remote-harness'
import { resolveRuntimeResource, runtimeRequest } from '../workspace/runtime'
import { TerminalTurnChangeTracker } from '../terminal/turn-change-tracker'
import { useWorkspaceStorage as acquireWorkspaceStorage } from '@janus-agent/agent-core'
import { requestWorkspaceMaintenance } from '../storage/service'
import type { CheckpointEngine } from '@janus-agent/agent-core'
import { agentSessionRegistry, type AgentSessionRecord } from '../sessions/session-registry'
import { buildContinueHandoff } from '../sessions/continue-handoff'
import { deliverHandoff, deliverConversationHandoff, type HandoffTransport } from '../sessions/handoff-delivery'
import { prepareSessionRecovery, type SessionRecoveryEnvironment } from '../sessions/session-recovery'
import { isTerminalPreset, resolveTerminalLaunchProgram } from '../../shared/terminalLaunch'
import { resolveCLIPath } from '../janus-runner/cli-resolver'
import { localRuntimeContext, localSystem } from '../platform/runtime-context'
import { providerLaunchPaths, providerPathContext } from '../external-cli/provider-paths'
import { subAgentRunRegistry } from '../janus-runner/subagent-run-registry'
import type { SubAgentRunEngine } from '../../shared/subAgentRun'
import { AgentHookBridge } from '../notifications/agent-hook-bridge'
import { AgentHookConfigManager } from '../notifications/agent-hook-config'
import { assertHookCleanupIdle } from '../notifications/retire-legacy-hooks'
import { AgentHookCoordinator, getRawString } from '../notifications/agent-hook-coordinator'
import { AGENT_ENGINE_CAPABILITIES } from '../notifications/agent-engine-capabilities'
import { AgentTurnSentinel } from '../notifications/agent-turn-sentinel'
import {
  JANUSX_SYNTHETIC_HOOK_EVENTS,
  type AgentHookPayload,
  type AgentHookSource,
} from '../notifications/agent-hook-types'
import {
  AgentHookDiagnostics,
  summarizeCoordinatorEvent,
  summarizeHookPayload,
} from '../notifications/agent-hook-diagnostics'
import { logTerminalDiagnostic } from '../terminal/diagnostics'
import { getDefaultShellCommand, resolveShellProfileLaunch } from '../terminal/shell-profiles'
import { profileTerminalRecorder as agentTurnRecorder } from '../personal-profile/terminal'
import { readAssistantExcerpt } from '../sessions/transcript-excerpt'
import { appShutdown } from '../shutdown/AppShutdown'
import { officecliManager } from '../office/officecli-manager'
import { basename, isAbsolute, resolve, win32 } from 'node:path'
import { buildOfficeAgentSession, mergeOfficeAgentEnv } from '../office/office-agent-policy'
import { projectWorkflowLaunch, workflowCliArgs, workflowMcp } from '../plugins/session-mcp'
import { capabilityPromptParts, scenarioShortcut } from '../../shared/conversation-capabilities'
import { connectBlueprint, sessionBlueprintTools } from '../plugins/workflow-chat'
import { codexWorkflowCliArgs } from '../plugins/codex-session-mcp'
import { remoteSessions } from '../plugins/remote-sessions'
import {
  TERMINAL_EVENT_CHANNELS,
  TERMINAL_INVOKE_CHANNELS,
  TERMINAL_SEND_CHANNELS,
  type TerminalCreateRequest,
  type TerminalInputPayload,
  type TerminalResizePayload,
  type TerminalSubmitLinePayload,
  type TerminalWarmupRequest,
} from '../../shared/ipc/terminal'
import { AGENT_CHANNELS } from '../../shared/ipc/janus-runner'
import { buildContinueResumeArgs, buildProviderResumeArgs, isNativeResumeEngine, type SessionContinueInput } from '../../shared/ipc/session'
import { companionSessionState } from '../companion/session-state'
import { rollbackTerminalCreation } from '../companion/terminal-creation-rollback'
import { terminalContextCoordinator } from '../runtime-telemetry/coordinator'
import { createTerminalColorQueryResponder } from '../../shared/terminalColorQuery'
import { configService } from '../config/service'
import { CodexTerminalSignals, isTerminalInterrupt } from '../notifications/terminal-turn-signals'

// Track lifecycle state per terminal
interface TerminalState {
  designToken?: string
  blueprintToken?: string
  cwd: string
  workspaceId: string
  engine: CheckpointEngine
  // AC6: per-id creation lock. True while a terminal:create for this id is
  // in flight; concurrent create requests with the same id are rejected.
  creationLocked: boolean
  // Retained for lifecycle cleanup compatibility. AI activity status is
  // sourced exclusively from agent hooks, never inferred from PTY output.
  flowStatus: 'wait' | 'running'
  flowTimer: ReturnType<typeof setTimeout> | null
  lastDataAt: number
  codexSignals?: CodexTerminalSignals
  // Last status accepted by the hook coordinator.
  hookStatus?: 'running' | 'wait' | 'needs-input' | 'needs-approval' | 'degraded' | 'error'
  // Set when JanusX itself initiated the kill (kill IPC / same-id replace) so
  // pty exit with an open turn reads as a silent user interrupt, not a crash.
  userKillRequested?: boolean
}

const terminalStates = new Map<string, TerminalState>()

let companionTerminalCreator: ((config: TerminalCreateRequest) => Promise<{ pid: number }>) | null = null

/** 直启程序；shell 条目解析失败时用 error 占位，错误在调用方已有 try 内抛出。 */
type ResolvedLaunchProgram = { command: string; args: string[] } | { error: string } | undefined

/** Absolute registeredCLIs command, when the user pointed Claude at a real binary. */
function configuredClaudeCommand(command: string): string {
  if (command !== 'claude') return command
  const entry = configService.getRegisteredCLIs().find((item) => item.id === 'claude-code')
  const configured = entry?.command?.trim()
  if (!configured) return command
  if (isAbsolute(configured) || win32.isAbsolute(configured)) return configured
  return command
}

export type ContinueSessionOptions = Omit<SessionContinueInput, 'sessionId'>

/** Only session:continue resolves these arguments and paths from the original record. */
interface SessionContinuation {
  initialView?: SessionContinueInput['initialView']
  resume?: { args: string[]; id: string; transcriptPath?: string; environment?: SessionRecoveryEnvironment }
}

let continueSessionImpl:
  | ((sessionId: string, opts?: ContinueSessionOptions) => Promise<{ sessionId: string; terminalId: string }>)
  | null = null

/** Continue in New Session: fresh terminal plus focused handoff for one task. */
// internal opencode rows resume natively via --session instead �?see weave:sessions-records-opencode
export function continueAgentSession(
  sessionId: string,
  opts?: ContinueSessionOptions,
): Promise<{ sessionId: string; terminalId: string }> {
  if (!continueSessionImpl) throw new Error('Terminal session lifecycle is not available')
  return continueSessionImpl(sessionId, opts)
}

// In-flight focused-handoff deliveries keyed by new session id. Killing the
// terminal marks its delivery dead so a late write cannot land in a recycled
// pty, and the handoff stays on the record for manual resend.
const handoffDeliveries = new Map<string, { cancelled: boolean }>()

function clearHandoffDeliveryForTerminal(terminalId: string): void {
  const sessionId = agentSessionRegistry.sessionIdForTerminal(terminalId)
  if (!sessionId) return
  const delivery = handoffDeliveries.get(sessionId)
  if (delivery) {
    delivery.cancelled = true
    handoffDeliveries.delete(sessionId)
  }
}

/**
 * The pty side of handoff delivery. Writes go to the pty directly so a refused
 * write is a real signal instead of the silent best-effort `terminalManager.write`.
 */
function buildHandoffTransport(terminalId: string): HandoffTransport {
  const owner = conversations.get(terminalId)
  const epoch = owner?.state.controlEpoch
  return {
    isAlive: () => Boolean(terminalManager.getInstance(terminalId)),
    write: (data) => {
      const instance = terminalManager.getInstance(terminalId)
      if (!instance || conversations.get(terminalId) !== owner ||
          (owner && (owner.state.mode !== 'terminal' || owner.state.controlEpoch !== epoch))) return false
      try {
        instance.pty.write(data)
        return true
      } catch {
        return false
      }
    },
    observeOutput: (handler) => {
      const instance = terminalManager.getInstance(terminalId)
      if (!instance) return () => {}
      // node-pty appends listeners, so this sidecar tap never displaces the
      // primary handler that feeds the renderer.
      const disposable = instance.pty.onData(handler)
      return () => {
        try {
          disposable.dispose()
        } catch {
          // already gone
        }
      }
    },
  }
}

function deliverSessionHandoff(terminalId: string, handoff: string) {
  const conversation = conversations.get(terminalId)
  return conversation?.state.mode === 'conversation'
    ? deliverConversationHandoff(conversation, handoff, () => conversations.get(terminalId) === conversation)
    : deliverHandoff({ transport: buildHandoffTransport(terminalId), handoff })
}

/**
 * Redeliver a focused handoff that landed nowhere or whose delivery could not
 * be confirmed. The card keeps the text until a delivery is confirmed, so this
 * never has to reconstruct what the user was promised.
 */
export async function resendSessionHandoff(
  sessionId: string,
): Promise<{ delivered: boolean; verdict: string }> {
  const record = agentSessionRegistry.getSession(sessionId)
  if (!record) throw new Error(`Session not found: ${sessionId}`)
  const handoff = record.pendingHandoff
  if (!handoff) throw new Error('Session has no pending handoff to resend')
  const terminalId = record.terminalIds.at(-1)
  if (!terminalId) throw new Error('Session has no terminal to deliver into')
  if (handoffDeliveries.has(sessionId)) throw new Error('Session handoff is already being delivered')

  const delivery: { cancelled: boolean } = { cancelled: false }
  handoffDeliveries.set(sessionId, delivery)
  const result = await deliverSessionHandoff(terminalId, handoff).finally(() => {
    if (handoffDeliveries.get(sessionId) === delivery) handoffDeliveries.delete(sessionId)
  })
  if (delivery.cancelled) return { delivered: false, verdict: 'failed' }

  if (result.verdict === 'delivered') {
    agentSessionRegistry.notePrompt(terminalId, handoff)
    recordSubmittedPrompt(terminalId, handoff)
    agentSessionRegistry.setPendingHandoff(sessionId, undefined)
  } else {
    agentSessionRegistry.setPendingHandoff(sessionId, handoff, result.verdict)
    console.error(`[sessions] handoff resend ${result.verdict}${result.reason ? `: ${result.reason}` : ''}`)
  }
  return { delivered: result.verdict === 'delivered', verdict: result.verdict }
}

/**
 * 当前主窗口 getter：由 registerTerminalHandlers 注入。
 * 事件发送方每次调用取最新窗口，窗口重建后不再持有旧引用（audit M1）。
 */
let getHostWindow: () => BrowserWindow | null = () => null
let forkChatHost: { forks: ConversationForks; workspaceRoot: ResolveWorkspaceRoot } | undefined

// The chat orchestrator and the review panel must use the same live native controllers.
export function getForkChatHost(sender: unknown, frame: unknown) {
  const host = getHostWindow()?.webContents
  if (host && !host.isDestroyed() && host === sender && host.mainFrame === frame) return forkChatHost
}

/** 窗口 closed 时的终端侧清理；由 register.ts 在每个新窗口上挂载。 */
let hostWindowClosedHandler: (() => void) | null = null

export function handleTerminalHostWindowClosed(): void {
  hostWindowClosedHandler?.()
}

/*-- P3: pty 输出 IPC 合批。每 chunk 一次 send 在编译输出等场景可达每秒数千次，
     按终端 id 累积 ~16ms 再 flush；replay/exit/kill 前强制 flush 保证顺序一致。 --*/
const TERMINAL_DATA_FLUSH_MS = 16

interface PendingTerminalData {
  data: string
  seq: number
  timer: ReturnType<typeof setTimeout> | null
}

const pendingTerminalData = new Map<string, PendingTerminalData>()

function flushTerminalData(id: string): void {
  const pending = pendingTerminalData.get(id)
  if (!pending) return
  if (pending.timer) clearTimeout(pending.timer)
  pendingTerminalData.delete(id)
  if (pending.data) {
    sendToRenderer(getHostWindow(), TERMINAL_EVENT_CHANNELS.data, { id, data: pending.data, seq: pending.seq })
  }
}

function queueTerminalData(id: string, data: string, seq: number): void {
  const pending = pendingTerminalData.get(id)
  if (pending) {
    pending.data += data
    pending.seq = seq
    return
  }
  const entry: PendingTerminalData = { data, seq, timer: null }
  pendingTerminalData.set(id, entry)
  entry.timer = setTimeout(() => flushTerminalData(id), TERMINAL_DATA_FLUSH_MS)
}

function dropPendingTerminalData(id: string): void {
  const pending = pendingTerminalData.get(id)
  if (!pending) return
  if (pending.timer) clearTimeout(pending.timer)
  pendingTerminalData.delete(id)
}

export function createCompanionTerminal(config: TerminalCreateRequest): Promise<{ pid: number }> {
  if (!companionTerminalCreator) throw new Error('Terminal lifecycle is not available')
  return companionTerminalCreator(config)
}

const nativeSideChats = new NativeSideChats()

async function disposeConversation(conversation: ConversationController): Promise<void> {
  try { await nativeSideChats.dispose(conversation) }
  finally { await conversation.dispose() }
}

function sendToRenderer(mainWindow: BrowserWindow | null, channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return
  try {
    mainWindow.webContents.send(channel, payload)
  } catch (err) {
    // AC2: webContents.send can throw synchronously when the window is torn down
    // between the liveness check and the send (TOCTOU). Swallow so a native
    // pty callback cannot crash the main process.
    console.error(`[terminal] sendToRenderer(${channel}) failed:`, err)
  }
}

function normalizeSubmittedPrompt(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trimEnd()
}

// snapshots retired; weave:sessions-records-replay
function recordSubmittedPrompt(id: string, text: string): void {
  const prompt = normalizeSubmittedPrompt(text)
  if (prompt.trim() && terminalStates.has(id)) agentSessionRegistry.notePrompt(id, prompt)
}

export function submitCompanionTerminalLine(id: string, text: string): void {
  terminalManager.write(id, text + '\r')
  recordSubmittedPrompt(id, text)
}

const terminalStorageReleases = new Map<string, () => void>()
function forgetTerminalState(id: string): void {
  remoteSessions.close(id)
  clearPetRequests(id)
  forgetPreviewTerminal(id)
  codexLive?.end(id)
  terminalStates.delete(id)
  terminalStorageReleases.get(id)?.()
  terminalStorageReleases.delete(id)
  requestWorkspaceMaintenance()
}

const AGENT_CLI_COMMANDS = ['claude', 'codex', 'opencode', 'janus', 'pi', 'dsh', 'agy'] as const
type WarmupEngine = (typeof AGENT_CLI_COMMANDS)[number]

function isWarmupEngine(value: string): value is WarmupEngine {
  return (AGENT_CLI_COMMANDS as readonly string[]).includes(value)
}

function resolveOfficecliLaunchAssets(): {
  pathDir: string | undefined
  binaryPath: string | undefined
} {
  // initializeOfficecliProvider runs before the window opens. Missing or broken
  // Office support must not put capability probes on the terminal startup path.
  const binary = officecliManager.getVerifiedBinary()
  return {
    pathDir: officecliManager.resolveAgentPathDir(),
    binaryPath: binary?.path,
  }
}

export function registerTerminalHandlers(getMainWindow: () => BrowserWindow | null, workspaceRoot: ResolveWorkspaceRoot): void {
  // The controller still owns history, pending requests and native PTY replies.
  // weave:workbench-long-session
  const conversationInterest = new WeakMap<Electron.WebContents, Set<string | null>>()
  ipcMain.on(TERMINAL_SEND_CHANNELS.conversationInterest, (event, ids: unknown) => {
    const sender = event.sender
    if (sender !== getMainWindow()?.webContents || event.senderFrame !== sender.mainFrame || !Array.isArray(ids)) return
    if (!conversationInterest.has(sender)) sender.once('render-process-gone', () => conversationInterest.delete(sender))
    conversationInterest.set(sender, new Set(ids.filter((id): id is string | null => id === null || typeof id === 'string')))
  })
  // Subscribe only the visible footer. A subscription can precede terminal creation.
  const speedInterest = new WeakMap<Electron.WebContents, Set<string>>()
  function watchSpeed(id: string, enabled: boolean) {
    const owner = conversations.get(id)
    if (!(owner instanceof DesktopCodexConversation || owner instanceof ClaudeConversation)) return
    owner.outputSpeed.watch(enabled ? speed => {
      const window = getMainWindow()
      if (window && speedInterest.get(window.webContents)?.has(id) && conversations.get(id) === owner) {
        sendToRenderer(window, TERMINAL_EVENT_CHANNELS.outputSpeed, { id, speed })
      }
    } : undefined)
  }
  ipcMain.on(TERMINAL_SEND_CHANNELS.outputSpeedInterest, (event, ids: unknown) => {
    const sender = event.sender
    if (sender !== getMainWindow()?.webContents || event.senderFrame !== sender.mainFrame || !Array.isArray(ids)) return
    if (!speedInterest.has(sender)) sender.once('render-process-gone', () => {
      for (const id of speedInterest.get(sender) ?? []) watchSpeed(id, false)
      speedInterest.delete(sender)
    })
    const next = new Set(ids.filter((id): id is string => typeof id === 'string'))
    for (const id of speedInterest.get(sender) ?? []) if (!next.has(id)) watchSpeed(id, false)
    speedInterest.set(sender, next)
    for (const id of next) watchSpeed(id, true)
  })
  getHostWindow = getMainWindow
  const hookDiagnostics = new AgentHookDiagnostics()
  const turnChangeTracker = new TerminalTurnChangeTracker(event => {
    sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.turnChanges, event)
  })
  agentTurnRecorder.setEventSink((event) => {
    hookDiagnostics.record({
      stage: `knowledge-${event.type}`,
      source: event.engine,
      event: event.hookEvent,
      terminalId: event.terminalId,
      workspaceId: event.workspaceId,
      engine: event.engine,
      reason: event.reason,
      detail: event.observationId ?? event.workspacePath,
    })
  })
  // Single ingest point for CLI-origin (bridge) and main-process synthetic
  // (sentinel / pty-exit) hook payloads: identical diagnostics + coordinator path.
  function ingestHookPayload(payload: AgentHookPayload): void {
    const parent = payload.terminalId && conversations.get(payload.terminalId)
    // The managed OpenCode server reports events for all of its sessions.
    // Only the TUI-selected session owns this terminal's lifecycle and ledger.
    if (payload.source === 'opencode' && parent instanceof OpenCodeConversation &&
      payload.sessionId && payload.sessionId !== parent.state.threadId) return
    hookDiagnostics.record(summarizeHookPayload(payload))
    hookCoordinator.handleHookPayload(payload)
  }

  // Confirm abnormal ends from the provider's transcript. Terminal output
  // also contains user prompts and redraws of earlier errors.
  const turnSentinel = new AgentTurnSentinel({
    onSignal: (signal) => {
      ingestHookPayload({
        source: signal.engine,
        event:
          signal.kind === 'api-error'
            ? JANUSX_SYNTHETIC_HOOK_EVENTS.apiError
            : JANUSX_SYNTHETIC_HOOK_EVENTS.interrupted,
        terminalId: signal.terminalId,
        message: signal.message,
        timestamp: new Date().toISOString(),
      })
    },
    onDiagnostic: (record) => {
      hookDiagnostics.record({
        stage: `sentinel-${record.stage}`,
        terminalId: record.terminalId,
        detail: record.detail,
      })
    },
  })

  const hookCoordinator = new AgentHookCoordinator(getMainWindow, {
    onEvent: (event) => {
      hookDiagnostics.record(summarizeCoordinatorEvent(event))
      sendToRenderer(getMainWindow(), AGENT_CHANNELS.hookEvent, event)
    },
    onTurnStarted: (turn) => {
      turnChangeTracker.start(turn.terminalId)
      agentSessionRegistry.noteProviderSession(turn.terminalId, turn.sessionId, turn.transcriptPath)
      if (!AGENT_ENGINE_CAPABILITIES[turn.source].sentinel) return
      // Managed Codex already receives live app-server events, including in TUI mode.
      // A legacy cwd-only hook cannot identify the owner of a screen preview.
      const live = turn.explicitTerminal && turn.engine === 'codex' && !conversations.has(turn.terminalId) ? codexLive : undefined
      live?.end(turn.terminalId)
      turnSentinel.beginTurn({
        onCodexItem: live && ((turnId, item) => live.observe(turn.terminalId, turnId, item)),
        terminalId: turn.terminalId,
        engine: turn.engine,
        transcriptPath: turn.transcriptPath,
        providerTurnId: turn.providerTurnId,
        sessionId: turn.sessionId,
      })
    },
    onTurnEnded: (terminalId) => {
      if (!conversations.has(terminalId)) codexLive?.end(terminalId, true)
      endDesignTurn(terminalId)
      turnSentinel.endTurn(terminalId)
      terminalStates.get(terminalId)?.codexSignals?.endTurn()
    },
    onResolvedPayload: async (payload, terminal, semantic) => {
      const state = terminalStates.get(terminal.terminalId)
      const event = payload.event.toLowerCase()
      const startsTurn = semantic.type === 'turn-start'
      if (startsTurn && !semantic.resume) beginDesignTurn(terminal.terminalId, getRawString(payload.raw, ['prompt', 'user_prompt']))
      const completesTurn = semantic.type === 'session-close' && semantic.interruptedTurn === true || semantic.type === 'turn-end' && semantic.kind !== 'failed'
      const failsTurn = semantic.type === 'turn-end' && semantic.kind === 'failed'
      const needsApproval = semantic.type === 'waiting-user' && semantic.kind === 'approval'
      const needsInput = semantic.type === 'waiting-user' && semantic.kind === 'input'
      if (payload.sessionId) agentSessionRegistry.noteProviderSession(terminal.terminalId, payload.sessionId,
        getRawString(payload.raw, ['transcript_path', 'transcriptPath']))
      if (!conversations.has(terminal.terminalId)) observePetHook(payload, terminal, semantic)
      companionSessionState.handleLifecycle(terminal.terminalId, semantic)
      // Keep habit content out of the capture branch entirely while disabled.
      void (async () => {
        if (!await agentTurnRecorder.isCaptureEnabled(terminal.terminalId)) return
        await agentTurnRecorder.handleHookPayload({ ...payload, terminalId: terminal.terminalId, raw: {
          ...(payload.raw && typeof payload.raw === 'object' ? payload.raw : {}),
          transcriptPath: getRawString(payload.raw, ['transcript_path', 'transcriptPath'])
            ?? agentSessionRegistry.transcriptPathForTerminal(terminal.terminalId),
        } }, semantic)
      })().catch(error => console.warn('[hook] habit capture failed:', error))
      if (state && (startsTurn || completesTurn || failsTurn || needsApproval || needsInput)) {
        // Turn 级失败（429 限流 / 5xx 过载 / StopFailure / session.error）时 CLI
        // 进程仍活着：上报 'degraded' 保持终端可用且可见，失败通知仍由
        // hookCoordinator.deliverCompletion 独立下发，不受影响。
        // 只有 'orphaned'（turn 未结束时 pty 已死，后续 onExit 会确认）才上报
        // 'error'，与 TerminalStatus“pty 非零退出”的语义对齐，避免误弹遮罩锁死输入。
        // 等待授权 / 等待选项输入各有独立状态，不再坍缩进 'wait'。
        const ptyDead = event === JANUSX_SYNTHETIC_HOOK_EVENTS.orphaned
        if (startsTurn) state.hookStatus = 'running'
        else if (ptyDead) state.hookStatus = 'error'
        else if (needsApproval) state.hookStatus = 'needs-approval'
        else if (needsInput) state.hookStatus = 'needs-input'
        else if (failsTurn) state.hookStatus = 'degraded'
        else state.hookStatus = 'wait'
        sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.status, {
          id: terminal.terminalId,
          status: state.hookStatus,
        })
      }
      // Session ledger and Island boundaries are independent of retired snapshots.
      if (state && (completesTurn || failsTurn)) {
        const kind = failsTurn
          ? 'failed'
          : semantic.type === 'session-close' || semantic.type === 'turn-end' && semantic.kind === 'interrupted'
            ? 'interrupted'
            : 'done'
        // A turn end closes an open turn only: SessionEnd after Stop and
        // duplicate ends must not fabricate phantom turns. An end with no
        // open hook turn and no pending submit is ignored.
        const openTurn =
          turnChangeTracker.hasActiveTurn(terminal.terminalId) ||
          agentSessionRegistry.hasPendingTurn(terminal.terminalId)
        // Capture the boundary before transcript reads; duplicate end hooks are ignored.
        void turnChangeTracker.finish(terminal.terminalId, kind, null)
        if (openTurn) {
          // Answer prose resolves per engine capability (hook raw first,
          // session record second). Failures yield undefined and never block.
          const attachExcerpt = agentSessionRegistry.recordTurnEnd(terminal.terminalId, kind)
          const excerpt = await readAssistantExcerpt({
            transcriptPath:
              getRawString(payload.raw, ['transcript_path', 'transcriptPath']) ??
              agentSessionRegistry.transcriptPathForTerminal(terminal.terminalId),
            sessionId:
              payload.sessionId ??
              agentSessionRegistry.providerSessionIdForTerminal(terminal.terminalId),
            threadId: getRawString(payload.raw, ['thread_id', 'threadId']),
            cwd: state.cwd,
            engine: terminal.engine,
          })
          attachExcerpt?.(excerpt)
        }
      }

    },
  })
  const hookBridge = new AgentHookBridge({
    onRemote(id, token) {
      const state = terminalStates.get(id)
      if (state?.engine !== 'codex' || state.userKillRequested || appShutdown.isQuitting) return
      return remoteSessions.authorize(id, token)
    },
    onBlueprint(id, token) {
      const state = terminalStates.get(id)
      if (!state || !token || state.blueprintToken !== token || state.userKillRequested) return
      const run = connectBlueprint(state.workspaceId, state.cwd)
      if (!run) return
      const session = conversations.get(id)
      const turn = session?.state.turnId
      return sessionBlueprintTools({ run, valid(scenario) {
        if (terminalStates.get(id) !== state || state.userKillRequested) return false
        if (!scenario) return true
        if (!session || conversations.get(id) !== session || !turn || session.state.turnId !== turn) return false
        const input = [...session.state.items].reverse().find(item => item.turnId === turn && item.type === 'userMessage')
        return !!input && (capabilityPromptParts(input.text).capabilities.includes('scenario') || scenarioShortcut(input.text) !== undefined)
      } })
    },
    // weave:plugins-design-design-preview
    onDesign: async (id, token, command) => {
      const state = terminalStates.get(id)
      if (!state || state.designToken !== token) return false
      const active = () => terminalStates.get(id) === state && !state.userKillRequested && designAvailable(state.workspaceId)
      if (!active()) return false
      const scope = { workspaceId: state.workspaceId, worktree: state.cwd }
      const root = await designWorktree(workspaceRoot, scope)
      if (!active()) return false
      if (command.action === 'capabilities') {
        const updated = !!designAsset('runtime/agent.mjs', false)
        return { desktop: app.getVersion(), plugin: designVersion(scope.workspaceId), protocol: 2,
          commands: [...designCommand.optionsMap.keys()].filter(action => updated ||
            ['open','save','list','sources','services','capabilities','history','archive','checkpoint','restore','diff','relink','assets','import','fork','bundle','create','independent'].includes(String(action))),
          updatePlugin: !updated, scope: 'worktree' }
      }
      if (isLibraryCommand(command)) {
        const result = await libraryAction(root,scope.workspaceId,command,active)
        if (!active()) return false
        if (['archive','create','fork','relink'].includes(command.action) || (command.action === 'pages' && command.change) || (command.action === 'independent' && command.operation === 'create')) {
          const independent = command.action === 'independent' || ('source' in command && isStandalone(command.source))
          sendToRenderer(getMainWindow(), DESIGN_CHANNELS.libraryChanged, independent ? undefined : scope)
        }
        return result
      }
      switch (command.action) {
        case 'open': {
          const source = command.source === null ? null : isStandalone(command.source)
            ? (await resolveIndependent(root,command.source)).source : await projectDesignSource(root, command.source)
          const window = getMainWindow()
          if (!active() || !window || window.isDestroyed() || window.webContents.isDestroyed()) return false
          window.webContents.send(DESIGN_CHANNELS.requested, { ...scope, terminalId: id, source } satisfies DesignRequest)
          return true
        }
        case 'save': {
          const entry = await saveDesign(root, command.source, command.name, active)
          sendToRenderer(getMainWindow(), DESIGN_CHANNELS.libraryChanged, scope)
          return entry
        }
      }
      if (command.action === 'list' || command.action === 'sources' || command.action === 'services') {
        const data = command.action === 'list' ? await listDesigns(root)
          : command.action === 'sources' ? await previewSources(root)
          : await designPageServices(scope.workspaceId, root)
        return active() ? data : false
      }
      const window = getMainWindow()
      if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return false
      const data = await runCanvasCommand(window, root, { ...scope, terminalId: id }, command, active)
      return active() ? data : false
    },
    onPayload: (payload) => {
      ingestHookPayload(payload)
    },
  })
  const hookConfigManager = new AgentHookConfigManager()
  /** Per-session gate so second+ Claude/Codex/OpenCode creates skip hook file IO. */
  const hooksInstalledThisSession = new Set<string>()

  async function ensureHooksInstalled(
    engine: Exclude<CheckpointEngine, 'shell' | 'manual'>,
    manager = hookConfigManager,
  ): Promise<void> {
    const key = engine === 'claude' ? manager.getClaudeSettingsPath()
      : engine === 'codex' ? manager.getCodexHooksPath() : engine
    if (hooksInstalledThisSession.has(key)) return
    await manager.ensureInstalled(engine)
    hooksInstalledThisSession.add(key)
  }

  // Fire-and-forget: first create should not wait on listen() or cold where.exe.
  void hookBridge.start().catch((err) => {
    console.error('Agent hook bridge prestart failed:', err)
  })
  // Usage accounting is hook-free: the corpus scan covers closed terminals,
  // offline periods and sessions JanusX never opened.
  terminalContextCoordinator.startCorpusScan()
  for (const command of AGENT_CLI_COMMANDS) {
    void resolveCLIPath(command).catch(() => undefined)
  }

  // Register terminal/hook cleanup into the unified shutdown path.
  // Window close without full quit still needs local cleanup.
  appShutdown.configure({
    stopRuntimeTelemetry: () => terminalContextCoordinator.shutdown(),
    flushAgentSessions: () => agentSessionRegistry.flush(),
    stopHookBridge: () => hookBridge.stop(),
    disposeTerminalSession: async () => {
      remoteSessions.clear()
      await Promise.all([...conversations.values()].map(disposeConversation))
      conversations.clear()
      for (const id of [...pendingTerminalData.keys()]) dropPendingTerminalData(id)
      terminalStates.clear()
      hooksInstalledThisSession.clear()
      hookCoordinator.dispose()
      turnSentinel.dispose()
      companionSessionState.clear()
      agentTurnRecorder.dispose()
      agentTurnRecorder.setEventSink(undefined)
    },
  })

  // 窗口 closed 清理逻辑；由 register.ts 在每个新窗口的 closed 事件上触发，
  // 窗口重建后仍然生效（旧实现只挂在首个窗口上，audit M1）。
  hostWindowClosedHandler = () => {
    if (appShutdown.isQuitting) return
    // Non-darwin: index mainWindow.closed triggers app.quit -> AppShutdown.
    // AC8: synchronously kill all ptys first so no native pty callback can
    // reach a destroyed webContents during the finalize window. Final state
    // cleanup still runs in AppShutdown.
    if (process.platform !== 'darwin') {
      try {
        void terminalManager.killAll()
      } catch (err) {
        console.error('[terminal] killAll on window close failed:', err)
      }
      return
    }

    // Darwin keeps the app process alive after the last window closes.
    void Promise.resolve().then(() => {
        void terminalManager.killAll()
        remoteSessions.clear()
        terminalStates.clear()
        hooksInstalledThisSession.clear()
        hookCoordinator.dispose()
        turnSentinel.dispose()
        companionSessionState.clear()
        agentTurnRecorder.dispose()
        agentTurnRecorder.setEventSink(undefined)
        void hookBridge.stop()
      })
  }

  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.warmup, async (_event, payload?: TerminalWarmupRequest) => {
    const requested = Array.isArray(payload?.engines)
      ? payload.engines.filter((engine): engine is WarmupEngine => typeof engine === 'string' && isWarmupEngine(engine))
      : []

    await Promise.all([
      hookBridge.start().catch(() => undefined),
      ...requested.map((engine) => resolveCLIPath(engine).catch(() => null)),
      ...requested.map(async (engine) => {
        try {
          await ensureHooksInstalled(engine)
        } catch {
          // Warmup is best-effort; create path still retries setup.
        }
      }),
    ])

    return { ok: true as const }
  })

  const remoteCreations = new Map<string, Promise<{ pid: number }>>()
  const createRemoteLifecycle = async (config: TerminalCreateRequest): Promise<{ pid: number }> => {
    const resource = parseRuntimeResource(config.cwd)
    if (!resource || resource.workspaceId !== config.workspaceId) throw new Error('Terminal workspace does not match its directory')
    const existing = terminalManager.getInstance(config.id)
    if (existing) {
      if (!existing.remote || existing.config.workspaceId !== config.workspaceId || existing.config.cwd !== config.cwd) throw new Error('Terminal identity is already in use')
      return { pid: existing.pty.pid }
    }
    if (remoteCreations.has(config.id)) throw new Error('Terminal is already connecting')
    const pending = (async () => {
      const remote = await createRemoteTerminal(config, error => {
        sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.status, { id: config.id, status: error ? 'degraded' : 'wait' })
        if (error) logTerminalDiagnostic('remote terminal connection', { id: config.id, error })
      })
      const { instance } = remote
      if (appShutdown.isQuitting) { instance.remote!.detach(); throw new Error('Application is closing; the remote terminal remains available') }
      terminalManager.adopt(instance)
      if (config.preset && config.preset !== 'shell') {
        agentSessionRegistry.createSession({ terminalId: config.id, workspaceId: config.workspaceId!,
          engine: config.preset, cwd: config.cwd, shell: instance.config.shell, preset: config.preset })
      }
      instance.pty.onData(data => {
        if (terminalManager.getInstance(config.id) !== instance) return
        const seq = terminalManager.appendOutput(config.id, data)
        if (seq !== null) queueTerminalData(config.id, data, seq)
      })
      instance.pty.onExit(({ exitCode }) => {
        if (terminalManager.getInstance(config.id) !== instance) return
        flushTerminalData(config.id)
        instance.status = 'exited'
        agentSessionRegistry.noteProcessExit(config.id, exitCode)
        sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.exit, { id: config.id, exitCode })
      })
      sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.created, {
        id: config.id, workspaceId: config.workspaceId!, cwd: config.cwd,
        preset: isTerminalPreset(config.preset) ? config.preset : 'shell', shell: instance.config.shell, pid: instance.pty.pid,
      })
      remote.start()
      return { pid: instance.pty.pid }
    })()
    remoteCreations.set(config.id, pending)
    try { return await pending } finally { remoteCreations.delete(config.id) }
  }

  const createTerminalLifecycle = async (config: TerminalCreateRequest, continuation?: SessionContinuation) => {
    if (config.conversationEnabled && (!supportsConversation(config.preset ?? '', localSystem().platform) || parseRuntimeResource(config.cwd) || config.extraArgs?.length)) {
      throw new Error('Dual mode requires a new local supported agent session')
    }
    if (parseRuntimeResource(config.cwd)) return createRemoteLifecycle(config)
    assertHookCleanupIdle()
    const launchStartedAt = performance.now()
    const { id, cwd, shell, preset, command, args, cols, rows, extraArgs, shellProfileId, shellCommand } = config

    const workspaceId = typeof config.workspaceId === 'string' ? config.workspaceId : ''
    const engine: CheckpointEngine =
      isTerminalPreset(preset) && preset !== 'shell' ? preset : 'shell'
    const resume = continuation?.resume
    const recoveryEnv = resume?.environment
    const initialView = continuation?.initialView ?? config.initialView
    const managedContinuation = (continuation?.initialView === 'conversation' || continuation?.initialView === 'terminal')
      && supportsConversation(engine, localSystem().platform)
    const launchHookManager = hookConfigManager

    // AC6: per-id creation lock. Concurrent terminal:create with the same id
    // (e.g. double-click preset, retry during launch) is rejected so the
    // second caller does not race terminal lifecycle preparation on the same
    // cwd or collide with the first pty spawn (Vector B/F).
    const priorState = terminalStates.get(id)
    if (priorState?.creationLocked) {
      const existingInstance = terminalManager.getInstance(id)
      if (existingInstance) return { pid: existingInstance.pty.pid }
      throw new Error(`Terminal ${id} is already being created`)
    }

    // AC5: replacing an existing terminal with the same id. Tear down the
    // old pty and clear stale flow timer / run registry so the old onExit
    // callback cannot kill the new pty and the old flowTimer cannot push
    // status events into the new terminal (Vector A/D/E).
    if (priorState) {
      remoteSessions.close(id)
      // Same-id replace is a user action; the old pty's exit must not read as a crash.
      priorState.userKillRequested = true
      if (priorState.flowTimer) {
        clearTimeout(priorState.flowTimer)
        priorState.flowTimer = null
      }
      // 旧 pty 未 flush 的合批数据不再属于新终端，丢弃
      dropPendingTerminalData(id)
      // Release the terminal's session binding so the replacement mints its
      // own row. createSession is idempotent per terminalId, so leaving the
      // old binding in place would reuse the previous conversation's row.
      agentSessionRegistry.detachTerminal(id)
      if (priorState.engine && priorState.engine !== 'shell') {
        try {
          subAgentRunRegistry.finishRun(
            `terminal:${id}`,
            'cancelled',
            'Replaced by new terminal with same id',
          )
        } catch (err) {
          console.error(`[terminal] finishRun on replace failed for ${id}:`, err)
        }
      }
    }
    try {
      terminalManager.kill(id)
    } catch (err) {
      console.error(`[terminal] kill-on-replace failed for ${id}:`, err)
    }

    // Pre-stub a locked state so concurrent callers see the lock immediately.
    // This is replaced by the full state below once the pty is spawned.
    terminalStates.set(id, {
      cwd,
      workspaceId,
      engine,
      creationLocked: true,
      flowStatus: 'wait',
      flowTimer: null,
      lastDataAt: 0,
      hookStatus: undefined,
    })

    let instance
    let designToken: string | undefined
    let blueprintToken: string | undefined
    let remoteAccess: Awaited<ReturnType<typeof remoteSessions.open>>
    let conversation: ConversationController | undefined
    let nativeBinding: { providerSessionId: string; transcriptPath?: string } | undefined
    let baselinePromise: Promise<void> | undefined
    let baselineMs = 0
    try {
      // Both preparations are read-only with respect to the working tree. Keep
      // the creation lock until they settle, and never start an agent early.
      const baselineStartedAt = performance.now()
      baselinePromise = (engine !== 'shell' ? turnChangeTracker.register(id, cwd) : Promise.resolve()).then(() => {
        baselineMs = Math.round(performance.now() - baselineStartedAt)
      })
      const launchProgram = resolveTerminalLaunchProgram(
        isTerminalPreset(preset) ? preset : { command, args },
      )

      // 普通终端按用户自建 shell 条目直启（默认条目或本次临时选择），CLI 预设仍走上面解析。
      // Shell errors and rejected preparation both use the same rollback below.
      const runtimeContext = localRuntimeContext()
      const resolveProgramPromise = (async (): Promise<ResolvedLaunchProgram> => {
        if (engine === 'shell') {
          const shellLaunch = await resolveShellProfileLaunch({
            ...(shellProfileId ? { id: shellProfileId } : {}),
            ...(shellCommand ? { commandLine: shellCommand } : {}),
          })
          if (shellLaunch.error) return { error: shellLaunch.error }
          return shellLaunch.program
        }
        if (!launchProgram) return undefined
        try {
          const resolved = await resolveCLIPath(configuredClaudeCommand(launchProgram.command), runtimeContext)
          // Launch the resolved installation, matching detection and post-install verification.
          if (resolved) {
            return { command: resolved, args: launchProgram.args }
          }
        } catch (error) {
          if (error instanceof Error && error.name === 'ClaudeNativeBinaryError') throw error
          return { error: `Could not resolve ${launchProgram.command}: ${error instanceof Error ? error.message : String(error)}` }
        }
        return { error: `${launchProgram.command} CLI was not found. Install or repair it in CLI settings, then retry.` }
      })()

      let hookLaunchArgs: string[] = []
      const hookEnvPromise = (async (): Promise<Record<string, string> | undefined> => {
        // shell spawns no agent and needs no hook env.
        if (engine === 'shell') return undefined
        try {
          await hookBridge.start()
          await ensureHooksInstalled(engine, launchHookManager)
          const program = await resolveProgramPromise
          if (engine === 'codex' && program && 'command' in program) await launchHookManager.checkCodexLaunchVersion(program.command)
          const openCodeMajor = engine === 'opencode' && program && 'command' in program
            ? await launchHookManager.getOpenCodeMajor(program.command) : undefined
          hookLaunchArgs = await launchHookManager.getLaunchArgs(engine, openCodeMajor)
          return launchHookManager.buildTerminalEnv(
            {
              terminalId: id,
              workspaceId,
              engine,
              openCodeMajor,
            },
            { ...hookBridge.getEnv(), JANUSX_HOOK_DESIGN_TOKEN: randomUUID() },
          )
        } catch (err) {
          hookLaunchArgs = []
          const message = err instanceof Error ? err.message : String(err)
          console.error('Agent hook setup failed:', err)
          const event = {
            type: 'ignored',
            terminalId: id,
            engine,
            source: engine,
            hookEvent: 'setup',
            reason: message,
            delivered: false,
          } as const
          hookDiagnostics.record(summarizeCoordinatorEvent(event))
          sendToRenderer(getMainWindow(), AGENT_CHANNELS.hookEvent, event)
          return undefined
        }
      })()

      const [resolvedProgram, hookEnvBase] = await Promise.all([
        resolveProgramPromise,
        hookEnvPromise,
      ])

      designToken = hookEnvBase?.JANUSX_HOOK_DESIGN_TOKEN
      if (hookEnvBase && designToken) {
        hookEnvBase.JANUSX_DESIGN_CLIENT = designClientPath()
      }
      const launchProgramError = resolvedProgram && 'error' in resolvedProgram ? resolvedProgram.error : undefined
      const launchProgramResolved = resolvedProgram && 'command' in resolvedProgram ? resolvedProgram : undefined

      const programArgs = [...(launchProgramResolved?.args ?? []), ...hookLaunchArgs, ...(extraArgs ?? [])]
      const preparationMs = Math.round(performance.now() - launchStartedAt)

      logTerminalDiagnostic('terminal create requested', {
        id,
        workspaceId,
        cwd,
        shell,
        preset,
        engine,
        program: launchProgramResolved?.command,
        argumentCount: programArgs.length,
      })

      if (terminalStates.get(id)?.userKillRequested || appShutdown.isQuitting) throw new Error('Terminal launch cancelled')
      if (launchProgramError) throw new Error(launchProgramError)
      await baselinePromise
      if (terminalStates.get(id)?.userKillRequested || appShutdown.isQuitting) throw new Error('Terminal launch cancelled')
      const office = resolveOfficecliLaunchAssets()
      const officeMcpEntry = resolve(__dirname, '..', 'office-mcp.js')
      const officeSession = buildOfficeAgentSession(engine, cwd, office.binaryPath, officeMcpEntry)
      if (officeSession.limitation) {
        logTerminalDiagnostic('Office automation policy-only mode', { engine, limitation: officeSession.limitation })
      }
      const hookEnv = mergeOfficeAgentEnv(hookEnvBase, officeSession)
      const launchEnv = {
        ...runtimeContext.env,
        ...hookEnv,
        ...(runtimeContext.identity.platform === 'darwin' ? { JANUSX_HOOK_PREVIEW: bindPreviewTerminal(id) } : {}),
        ...(engine === 'claude' ? claudeSessionUpdateEnv() : {}),
        ...(recoveryEnv?.claudeConfigDir ? { CLAUDE_CONFIG_DIR: recoveryEnv.claudeConfigDir } : {}),
        ...(recoveryEnv?.codexHome ? { CODEX_HOME: recoveryEnv.codexHome } : {}),
      }
      const workflow = engine === 'claude' || engine === 'codex' ? await workflowMcp(workspaceId) : undefined
      const providerLaunch = providerLaunchPaths(engine, providerPathContext({ env: launchEnv, cwd, args: programArgs }))
      Object.assign(launchEnv, providerLaunch.env)
      if (engine === 'codex' && (config.conversationEnabled || managedContinuation) && hookEnvBase) {
        remoteAccess = await remoteSessions.open(id, workspaceId, cwd, hookEnvBase.JANUSX_HOOK_PORT)
      }
      if ((workflow || remoteAccess) && launchProgramResolved) {
        const plan = providerLaunch.args.some((arg, i, args) =>
          arg === '--permission-mode=plan' || arg === '--permission-mode' && args[i + 1] === 'plan')
        const blueprintUrl = workflow && (config.conversationEnabled || managedContinuation) && hookEnvBase && !plan && connectBlueprint(workspaceId, cwd)
          ? 'http://127.0.0.1:' + hookEnvBase.JANUSX_HOOK_PORT + '/api/blueprint/' + encodeURIComponent(id) : undefined
        if (blueprintUrl) {
          blueprintToken = randomUUID()
          terminalStates.get(id)!.blueprintToken = blueprintToken
          Object.assign(launchEnv, { JANUSX_HOOK_BLUEPRINT_TOKEN: blueprintToken })
        }
        if (engine === 'codex') {
          providerLaunch.args = await codexWorkflowCliArgs(workflow, launchProgramResolved.command, providerLaunch.args, cwd, launchEnv, blueprintUrl, remoteAccess?.url)
          if (remoteAccess && !providerLaunch.args.some(arg => arg.includes(remoteAccess!.url))) {
            remoteAccess.close()
            remoteAccess = undefined
          }
        } else if (workflow) {
          const mcp = workflowCliArgs(engine, projectWorkflowLaunch(workflow, cwd, { readOnly: plan }))
          if (blueprintUrl) {
            const config = JSON.parse(mcp[1])
            config.mcpServers.janusx_blueprint = { type: 'http', url: blueprintUrl,
              headers: { Authorization: 'Bearer ${JANUSX_HOOK_BLUEPRINT_TOKEN}' } }
            mcp[1] = JSON.stringify(config)
          }
          providerLaunch.args = [...mcp, ...providerLaunch.args]
        }
      }
      let runtimeProgram = launchProgramResolved?.command
      let runtimeArgs = [...providerLaunch.args, ...(resume?.args ?? [])]
      const runtimeStartedAt = performance.now()
      if (config.conversationEnabled || managedContinuation || engine === 'agy') {
        if (!runtimeProgram || (!hookEnvBase && engine !== 'agy') || (engine === 'claude' && !hookLaunchArgs.includes('--settings')) || (engine === 'codex' && !hookLaunchArgs.includes('--no-daemon')) || (engine === 'pi' && !hookLaunchArgs.includes('--extension'))) throw new Error('Dual mode requires working isolated launch hooks')
        if (!supportsConversation(engine, runtimeContext.identity.platform ?? 'unknown')) throw new Error('Conversation mode is unavailable for this engine on this platform. Open a terminal session instead.')
        const adapter = { claude: ClaudeConversation, codex: DesktopCodexConversation, pi: PiConversation, opencode: OpenCodeConversation, dsh: DshConversation, agy: AgyConversation }[engine]
        let readyRecorded = false
        const managed = new adapter(id,
          snapshot => {
            if (managed instanceof DesktopCodexConversation) managed.syncQuotaThread()
            if (!readyRecorded && snapshot.connection === 'ready') {
              readyRecorded = true
              logTerminalDiagnostic('terminal conversation ready', { id, engine, totalMs: Math.round(performance.now() - launchStartedAt) })
            }
            void nativeSideChats.reconcile(managed, snapshot.threadId).catch(error => console.error('[terminal] side chat cleanup failed:', error))
            if (conversations.get(id) === managed) {
              agentSessionRegistry.noteSidebarSnapshot(id, snapshot, managed instanceof OpenCodeConversation && managed.awaitingNativeSelection)
              observePetRequests(snapshot, workspaceId, (preset || engine) + ' · ' + basename(cwd))
            }
            const window = getMainWindow()
            const interest = window && conversationInterest.get(window.webContents)
            if (interest?.has(id) || interest?.has(null)) {
              sendToRenderer(window, TERMINAL_EVENT_CHANNELS.conversation, snapshot)
            }
          },
          (threadId, transcriptPath) => {
            if (conversations.get(id) !== managed) return
            nativeBinding = { providerSessionId: threadId, transcriptPath }
            if (engine === 'codex') hookCoordinator.bindCodexThread(id, threadId)
            remoteAccess?.bind(threadId)
            agentSessionRegistry.noteProviderSession(id, threadId, transcriptPath)
            // Only the owned adapter can confirm the visible thread, never a hook.
            if (conversations.get(id) === managed && (engine === 'codex' || engine === 'agy' || engine === 'claude')) {
              terminalContextCoordinator.bindNativeSession(id, threadId)
            }
          })
        if (managed instanceof AgyConversation) {
          managed.onEvent = (event, sessionId, message, prompt) => {
            if (conversations.get(id) !== managed) return
            ingestHookPayload({ source: 'agy', terminalId: id, workspaceId, cwd, event, sessionId, message,
              timestamp: new Date().toISOString(), raw: { prompt, transcript_path: sessionId && managed.transcriptPath(sessionId) } })
          }
          managed.onTelemetry = telemetry => terminalContextCoordinator.observeAgy(id, telemetry)
        }
        conversation = managed
        if (managed instanceof DesktopCodexConversation) {
          managed.onQuota = event => {
            if (conversations.get(id) === managed) sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.codexQuota, event)
          }
        }
        conversations.set(id, conversation)
        const host = getMainWindow()?.webContents
        if (host && speedInterest.get(host)?.has(id)) watchSpeed(id, true)
        if (initialView === 'conversation') await managed.command({ type: 'mode', mode: 'conversation' })
        const managedLaunch = { command: runtimeProgram, args: providerLaunch.args, cwd,
          env: { ...process.env, ...launchEnv, ...(remoteAccess ? { JANUSX_HOOK_REMOTE_TOKEN: remoteAccess.token } : {}) },
          pathDir: office.pathDir, assetsDir: resolve(app.getPath('userData'), 'janusx', 'conversations') }
        // Codex and OpenCode own a server and select the history on its client.
        // The other adapters run the original CLI with its provider resume arguments.
        const remote = await managed.start({
          ...managedLaunch,
          args: managed instanceof DesktopCodexConversation || managed instanceof OpenCodeConversation ? providerLaunch.args : runtimeArgs,
          resumeSessionId: resume?.id,
          resumeTranscriptPath: resume?.transcriptPath,
          foreground: managedContinuation,
        })
        if (managed instanceof DesktopCodexConversation) {
          const isolated = { ...managedLaunch,
            env: Object.fromEntries(Object.entries(managedLaunch.env).filter(([name]) => !name.startsWith('JANUSX_HOOK_'))) }
          nativeSideChats.bind(managed, (_threadId, signal) => openCodexSideChat(isolated, managed.snapshot(), signal))
          forks.bind(managed, (threadId, item, target) => forkCodexReply(isolated, threadId, item.turnId, target, item.id))
        } else if (!(managed instanceof AgyConversation)) {
          nativeSideChats.bind(managed, (threadId, signal) => managed.openSideChat(threadId, signal))
          if (managed instanceof ClaudeConversation || managed instanceof OpenCodeConversation)
            forks.bind(managed, (threadId, item, target) => managed.forkReply(threadId, item, target))
        }
        runtimeProgram = remote.command; runtimeArgs = remote.args
        if ('env' in remote) Object.assign(launchEnv, remote.env)
      } else if (engine === 'codex') {
        runtimeArgs = ['-c', CODEX_INPUT_CONFIG, ...runtimeArgs]
      }
      if (terminalStates.get(id)?.userKillRequested || appShutdown.isQuitting) throw new Error('Terminal launch cancelled')
      const runtimeMs = Math.round(performance.now() - runtimeStartedAt)
      terminalStorageReleases.set(id, acquireWorkspaceStorage(cwd))
      assertHookCleanupIdle()
      const ptyStartedAt = performance.now()
      instance = terminalManager.create({
        id,
        workspaceId,
        cwd,
        shell,
        program: runtimeProgram,
        programArgs: runtimeArgs,
        providerStorePath: providerLaunch.paths.store ?? undefined,
        ...(runtimeProgram ? { launch: { identity: runtimeContext.identity, program: runtimeProgram, args: runtimeArgs, cwd, env: launchEnv, source: engine } } : {}),
        cols: typeof cols === 'number' ? cols : undefined,
        rows: typeof rows === 'number' ? rows : undefined,
        env: launchEnv as Record<string, string>,
      }, office.pathDir)
      const ptyMs = Math.round(performance.now() - ptyStartedAt)
      if (conversation) {
        const owned = conversation
        const nativePty = instance.pty
        owned.setNativeInput(text => nativePty.write(text))
        instance.disposeRuntime = () => {
          remoteAccess?.close()
          const stopped = disposeConversation(owned)
          if (conversations.get(id) === owned) { conversations.delete(id); clearPetRequests(id) }
          return stopped
        }
      }
      logTerminalDiagnostic('terminal launch timing', {
        id, engine, preparationMs, baselineMs, runtimeMs, ptyMs,
        totalMs: Math.round(performance.now() - launchStartedAt),
      })
    } catch (err) {
      turnChangeTracker.unregister(id)
      await baselinePromise?.catch(() => {})
      if (conversation) await disposeConversation(conversation)
      if (conversations.get(id) === conversation) { conversations.delete(id); clearPetRequests(id) }
      logTerminalDiagnostic('terminal create failed', {
        id,
        workspaceId,
        cwd,
        shell,
        preset,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      })
      // Release the creation lock stub so a later retry is not blocked.
      forgetTerminalState(id)
      throw err
    }

    try {
    // Hook/turn/runner registries cover every agent CLI: janus emits from its
    // own binary, pi via the JanusX-owned --extension flag (see below).
    if (engine !== 'shell') {
      hookCoordinator.registerTerminal({
        terminalId: id,
        engine,
        workspaceId,
        cwd,
      })
      if (conversation instanceof DesktopCodexConversation) {
        hookCoordinator.bindCodexThread(id, conversation.state.threadId)
      }
      companionSessionState.registerTerminal({
        terminalId: id,
        engine,
        workspaceId,
        cwd,
      })
      agentTurnRecorder.registerTerminal({
        terminalId: id,
        engine,
        workspaceId,
        cwd,
      })

      subAgentRunRegistry.upsertRun({
        id: `terminal:${id}`,
        terminalId: id,
        rootRunId: `terminal:${id}`,
        rootTerminalId: id,
        missionId: id,
        workspaceId,
        workspacePath: cwd,
        source: 'terminal',
        engine: engine as SubAgentRunEngine,
        role: 'main',
        status: 'running',
        title: `${engine} terminal`,
        lastEvent: 'Terminal session started',
      })
    }

    const codexSignals = engine === 'codex' ? new CodexTerminalSignals() : undefined
    terminalStates.set(id, {
      cwd,
      workspaceId,
      engine,
      codexSignals,
      designToken,
      blueprintToken,
      creationLocked: false,
      flowStatus: 'wait',
      flowTimer: null,
      lastDataAt: 0,
      hookStatus: undefined,
    })

    // Agent terminals own a stable session; shell terminals stay ephemeral.
    if (engine !== 'shell') {
      agentSessionRegistry.createSession({
        terminalId: id,
        workspaceId,
        engine,
        cwd,
        shell,
        preset,
        command,
        args,
        providerStorePath: instance.config.providerStorePath,
      })
      if (nativeBinding) {
        agentSessionRegistry.noteProviderSession(id, nativeBinding.providerSessionId, nativeBinding.transcriptPath)
        if (conversation) agentSessionRegistry.noteSidebarSnapshot(id, conversation.state)
      }
    }

    // AC5/AC6: capture the pid of the pty we are about to register callbacks
    // on. If this terminal is later replaced by a new pty with the same id
    // (AC5 cleanup path), the old pty's native onData/onExit callbacks can
    // still fire asynchronously and would otherwise mutate the new terminal's
    // state (Vector A/E). The guard skips stale callbacks whose pty no longer
    // matches the current instance for this id.
    const registeredPid = instance.pty.pid
    const colorQueryResponder = engine === 'codex'
      ? createTerminalColorQueryResponder(() => configService.getCachedTheme())
      : null

    // PTY output: keep a bounded replay buffer so remounted terminals can recover
    // after workspace switches, then forward live data to the renderer.
    let firstOutputReceived = false
    instance.pty.onData((data: string) => {
      // AC3: isolate native pty callback exceptions so a single terminal's
      // failure cannot crash the main process or other terminals.
      try {
        // AC5: skip stale callbacks from a replaced pty.
        const current = terminalManager.getInstance(id)
        if (current && current.pty.pid !== registeredPid) return

        if (!firstOutputReceived && data.length > 0) {
          firstOutputReceived = true
          logTerminalDiagnostic('terminal first output', {
            id, engine, totalMs: Math.round(performance.now() - launchStartedAt),
          })
        }

        codexSignals?.push(data, kind => {
          if (!hookCoordinator.hasActiveTurn(id) || terminalStates.get(id)?.codexSignals !== codexSignals) return
          ingestHookPayload({
            terminalId: id, source: 'codex',
            event: kind === 'api-error' ? JANUSX_SYNTHETIC_HOOK_EVENTS.apiError : JANUSX_SYNTHETIC_HOOK_EVENTS.interrupted,
            timestamp: new Date().toISOString(),
          })
        })
        if (conversation instanceof DesktopCodexConversation) conversation.observeStartupOutput(data)
        const colorQueryResponse = colorQueryResponder?.push(data)
        if (colorQueryResponse) {
          terminalManager.write(id, colorQueryResponse)
        }

        const seq = terminalManager.appendOutput(id, data)
        // kill 后窗口期实例已移除，appendOutput 返回 null：跳过转发，避免 seq undefined 的乱序数据。
        if (seq === null) return
        queueTerminalData(id, data, seq)
        // Hook-free attribution input: pty activity is the correlation signal
        // for binding this terminal to its native session file.
        terminalContextCoordinator.noteTerminalActivity(id, Date.now())

        // PTY output includes user input echo, prompt redraws and ANSI repaint
        // sequences. It is deliberately not used to infer AI activity.
      } catch (err) {
        console.error(`[terminal ${id}] onData error:`, err)
      }
    })

    // Terminal exit releases lifecycle state.
    instance.pty.onExit(({ exitCode }: { exitCode: number }) => {
      // AC3: isolate onExit callback exceptions; a throw here must not crash
      // the main process or leave the terminal in a half-cleaned state.
      try {
        // AC5: if this onExit is from a replaced pty (a new pty with the same
        // id now lives in the manager), skip all cleanup — the new terminal
        // owns the state now. A missing instance means the pty was killed
        // without replacement (user close / shutdown), so cleanup proceeds.
        const current = terminalManager.getInstance(id)
        if (current && current.pty.pid !== registeredPid) return

        // I-3 [P2] AC5: a replacement create is in flight (pre-stub locked).
        // The old pty's onExit was scheduled asynchronously by the AC5
        // kill-old step and can fire during the new create's `await
        // Promise.all` window, after the pre-stub state has been set but
        // before the new pty is spawned (getInstance is undefined in this
        // gap, so the registeredPid guard above does not return). Skip
        // cleanup so the new create's pre-stub state (incl. creationLocked)
        // is not deleted out from under it — otherwise AC6's lock is
        // dropped early and a concurrent same-id create can race
        // terminal lifecycle preparation (Vector B/F). This also subsumes
        // the I-4 double-finishRun noise: the early return skips the
        // stale finishRun call entirely.
        const state0 = terminalStates.get(id)
        if (state0?.creationLocked) return

        // Turn-end reconciliation: a pty death with a turn still open means no
        // completion hook will ever arrive. Route a synthetic end through the
        // hook pipeline before teardown so sidebar status and desktop
        // notification both settle. JanusX-initiated kills and app shutdown
        // are user actions: correct silently instead of raising a failure toast.
        if (state0 && state0.engine !== 'shell' && hookCoordinator.hasActiveTurn(id)) {
          const silent = state0.userKillRequested === true || appShutdown.isQuitting
          ingestHookPayload({
            source: state0.engine as AgentHookSource,
            event: silent
              ? JANUSX_SYNTHETIC_HOOK_EVENTS.interrupted
              : JANUSX_SYNTHETIC_HOOK_EVENTS.orphaned,
            terminalId: id,
            message: silent
              ? undefined
              : `${state0.engine} process exited (code ${exitCode}) while a turn was still running`,
            timestamp: new Date().toISOString(),
          })
        }

        flushTerminalData(id)
        sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.exit, { id, exitCode })
        terminalManager.kill(id)

        const state = terminalStates.get(id)
        if (state?.flowTimer) {
          clearTimeout(state.flowTimer)
          state.flowTimer = null
        }
        if (state?.engine && state.engine !== 'shell') {
          subAgentRunRegistry.finishRun(
            `terminal:${id}`,
            exitCode === 0 ? 'done' : 'failed',
            exitCode === 0 ? 'Terminal completed' : `Terminal exited with code ${exitCode}`
          )
        }
        forgetTerminalState(id)
        turnChangeTracker.unregister(id)
        clearHandoffDeliveryForTerminal(id)
        companionSessionState.unregisterTerminal(id)
        hookCoordinator.unregisterTerminal(id)
        clearPetRequests(id)
        agentTurnRecorder.unregisterTerminal(id)
        agentSessionRegistry.detachTerminal(id)
        void terminalContextCoordinator.releaseTerminal(id)
      } catch (err) {
        console.error(`[terminal ${id}] onExit error:`, err)
        // Best-effort cleanup so a partial failure does not leak state.
        try { forgetTerminalState(id) } catch {}
        turnChangeTracker.unregister(id)
        try { clearHandoffDeliveryForTerminal(id) } catch {}
        try { companionSessionState.unregisterTerminal(id) } catch {}
        try { hookCoordinator.unregisterTerminal(id) } catch {}
        clearPetRequests(id)
        try { agentTurnRecorder.unregisterTerminal(id) } catch {}
        try { agentSessionRegistry.detachTerminal(id) } catch {}
        void terminalContextCoordinator.releaseTerminal(id)
      }
    })


    const claude = conversation instanceof ClaudeConversation ? conversation : undefined
    const ownsIdentity = Boolean(conversation && (engine === 'codex' || engine === 'agy' || claude))
    terminalContextCoordinator.trackTerminal(id, engine, cwd, telemetry => {
      if (claude && telemetry.sessionBinding === 'exact' && telemetry.filePath && telemetry.sessionId &&
        conversations.get(id) === claude && claude.telemetryIdentity().sessionId === telemetry.sessionId) {
        agentSessionRegistry.noteProviderSession(id, telemetry.sessionId, telemetry.filePath)
      }
      sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.telemetry, { id, telemetry })
    }, recoveryEnv?.codexHome, ownsIdentity, claude && (() => claude.telemetryIdentity()))
    // Native selection may finish before PTY registration. Reconcile it once
    // tracking exists; subsequent /new and /resume selections use the callback.
    const nativeThreadId = conversation?.snapshot().threadId
    if (nativeThreadId && ownsIdentity) {
      terminalContextCoordinator.bindNativeSession(id, nativeThreadId)
      if (conversation instanceof AgyConversation) agentSessionRegistry.noteProviderSession(id, nativeThreadId, conversation.transcriptPath(nativeThreadId))
    }
    // Hook-free attribution: bind this terminal to its native session as soon
    // as its first pty output lands, without waiting for the poll cadence.
    void terminalContextCoordinator.runAttributionPass().catch(() => undefined)
    sendToRenderer(getMainWindow(), TERMINAL_EVENT_CHANNELS.created, {
      ...(conversation ? { conversationEnabled: true, initialView: conversation.snapshot().mode } : {}),
      id, workspaceId, cwd, preset: engine, shell, pid: instance.pty.pid,
    })
    return { pid: instance.pty.pid }
    } catch (error) {
      rollbackTerminalCreation({
        clearState: () => {
          turnChangeTracker.unregister(id)
          forgetTerminalState(id)
          clearHandoffDeliveryForTerminal(id)
          // Discard, not detach: a create that never came up must not leave a
          // live-looking session card pointing at a terminal that does not exist.
          agentSessionRegistry.discardTerminal(id)
        },
        unregisterCompanion: () => companionSessionState.unregisterTerminal(id),
        unregisterHook: () => hookCoordinator.unregisterTerminal(id),
        unregisterRecorder: () => agentTurnRecorder.unregisterTerminal(id),
        unregisterTelemetry: () => terminalContextCoordinator.unbindTerminal(id),
        removeRun: () => subAgentRunRegistry.removeRun(`terminal:${id}`),
        killPty: () => terminalManager.kill(id),
      })
      throw error
    }
  }
  // History supplies the provider identity and recovery environment. The desktop
  // supplies the preferred view. See weave:sessions-records-resume.
  const spawnResumeTerminal = async (
    source: Pick<AgentSessionRecord, 'id' | 'engine' | 'workspaceId' | 'cwd' | 'branch' | 'providerSessionId' | 'transcriptPath' | 'codexHistoryPrefix'>,
    resumeArgs: string[],
    shell: string,
    opts?: ContinueSessionOptions,
    fork?: { link: ConversationFork; answer?: string },
  ): Promise<{ sessionId: string; terminalId: string }> => {
    const prepared = isNativeResumeEngine(source.engine) ? await prepareSessionRecovery(source) : undefined
    const preset = isTerminalPreset(source.engine) ? source.engine : undefined
    // External rows carry no workspace of their own; without a fallback the
    // created terminal lands in an empty workspace snapshot and never shows.
    const workspaceId = source.workspaceId || opts?.workspaceId || ''
    const terminalId = randomUUID()
    const record = agentSessionRegistry.createSession({
      terminalId,
      workspaceId,
      engine: source.engine,
      cwd: source.cwd,
      shell,
      preset,
      branch: source.branch,
      providerSessionId: source.providerSessionId,
      transcriptPath: prepared?.transcriptPath ?? source.transcriptPath,
      ...(fork ? { fork: fork.link, forkAnswer: fork.answer } :
        { continuedFrom: source.id, historyFrom: prepared ? source.id : undefined }),
    })
    try {
      await createTerminalLifecycle({
        id: terminalId,
        workspaceId: workspaceId || undefined,
        cwd: source.cwd,
        shell,
        preset,
        // 普通终端沿用记录里的启动行：continue 不会把旧终端换成当前默认 shell。
        ...(preset === 'shell' ? { shellCommand: shell } : {}),
      }, { initialView: opts?.initialView, resume: { args: resumeArgs, id: source.providerSessionId!.trim(),
        transcriptPath: prepared?.transcriptPath ?? source.transcriptPath, environment: prepared?.environment } })
    } catch (err) {
      agentSessionRegistry.discardTerminal(terminalId)
      throw err
    }
    return { sessionId: record.id, terminalId }
  }
  // weave:workbench-conversation-fork
  const forks = new ConversationForks(agentSessionRegistry, conversations, nativeSideChats, {
    launch: async (parent, cwd, child, link, answer) => {
      const args = buildProviderResumeArgs(parent.engine, child.threadId, child.transcriptPath)
      if (!args) throw new Error('This engine cannot resume a native fork.')
      return spawnResumeTerminal({ engine: parent.engine, workspaceId: parent.workspaceId, id: parent.id,
        cwd, branch: link.checkout?.branch ?? parent.branch, providerSessionId: child.threadId, transcriptPath: child.transcriptPath },
        args, parent.shell ?? getDefaultShellCommand(), { initialView: 'conversation' }, { link, answer })
    },
    resume: row => continueAgentSession(row.id, { mode: 'resume', initialView: 'conversation', workspaceId: row.workspaceId }),
  })
  forkChatHost = { forks, workspaceRoot }
  companionTerminalCreator = createTerminalLifecycle
  continueSessionImpl = async (sessionId, opts) => {
    const source = agentSessionRegistry.getSession(sessionId)
    if (!source) throw new Error(`Session not found: ${sessionId}`)
    if (source.identityConflict) throw new Error('This provider session ID belongs to multiple history files. Review the original files before resuming.')
    if (parseRuntimeResource(source.cwd)) {
      if (opts?.engine && opts.engine !== source.engine) throw new Error('Remote session resume must use its original provider')
      const resource = (await resolveRuntimeResource(source.cwd))!
      const terminals = await runtimeRequest<Array<{ id: string; exitCode: number | null }>>(resource.runtime, 'terminal.list', { workspaceId: resource.workspaceId })
      const live = terminals.find(terminal => source.terminalIds.includes(terminal.id) && terminal.exitCode === null)
      if (live) {
        await createRemoteLifecycle({ id: live.id, workspaceId: resource.workspaceId, cwd: source.cwd, shell: '/bin/sh', preset: isTerminalPreset(source.engine) ? source.engine : 'shell', attachOnly: true })
        return { sessionId: source.id, terminalId: live.id }
      }
      const resume = await remoteBackendRequest<{ args: string[]; cwd: string; engine: string; command: string }>(source.cwd, 'session.resume', [`${source.engine}:${source.providerSessionId}`])
      const terminalId = randomUUID()
      const preset = isTerminalPreset(source.engine) ? source.engine : undefined
      const record = agentSessionRegistry.createSession({ terminalId, workspaceId: resource.workspaceId,
        cwd: source.cwd, engine: source.engine, preset, shell: '/bin/sh', providerSessionId: source.providerSessionId,
        transcriptPath: source.transcriptPath, continuedFrom: source.id, historyFrom: source.id })
      try {
        await createRemoteLifecycle({ id: terminalId, workspaceId: resource.workspaceId, cwd: source.cwd, shell: '/bin/sh',
          preset, command: resume.command, args: resume.args })
      } catch (error) { agentSessionRegistry.discardTerminal(terminalId); throw error }
      return { sessionId: record.id, terminalId }
    }
    const explicitResume = opts?.mode === 'resume' || (source.external === true && opts?.mode !== 'continue')
    if (explicitResume) {
      if (opts?.engine && opts.engine !== source.engine) throw new Error('Resume cannot change the session engine')
      const resumeArgs = buildProviderResumeArgs(source.engine, source.providerSessionId, source.transcriptPath)
      if (!resumeArgs) {
        throw new Error(`Native resume is unavailable for this ${source.engine} session; its original history identity is missing`)
      }
      return spawnResumeTerminal(source, resumeArgs, source.shell ?? getDefaultShellCommand(), opts)
    }
    const nativeResumeArgs = buildContinueResumeArgs(source, opts?.engine)
    if (nativeResumeArgs) {
      return spawnResumeTerminal(source, nativeResumeArgs, source.shell ?? getDefaultShellCommand(), opts)
    }
    const engine = (opts?.engine ?? source.engine) as CheckpointEngine
    // External rows carry no shell capture: their terminals were never ours.
    const shell = source.external === true ? (source.shell ?? getDefaultShellCommand()) : source.shell
    if (!shell) {
      throw new Error('Session predates shell capture; open a terminal manually')
    }
    // Imported rows carry no preset; without the engine fallback the spawn
    // resolves to a bare shell and the new session gets no claude/codex CLI.
    const preset = isTerminalPreset(engine) ? engine : source.preset
    const workspaceId = source.workspaceId || opts?.workspaceId || ''
    const terminalId = randomUUID()
    const record = agentSessionRegistry.createSession({
      terminalId,
      workspaceId,
      engine,
      cwd: source.cwd,
      shell,
      preset,
      command: source.command,
      args: source.args,
      branch: source.branch,
      continuedFrom: source.id,
      // A handoff is a new provider conversation; borrowing the old identity
      // would make transcript reads and scanner dedup target the wrong one.
    })
    try {
      await createTerminalLifecycle({
        id: terminalId,
        workspaceId: workspaceId || undefined,
        cwd: source.cwd,
        shell,
        preset,
        command: source.command,
        args: source.args,
      }, { initialView: opts?.initialView })
    } catch (err) {
      agentSessionRegistry.discardTerminal(terminalId)
      throw err
    }
    const handoff = buildContinueHandoff(source)
    agentSessionRegistry.setPendingHandoff(record.id, handoff)
    const delivery: { cancelled: boolean } = { cancelled: false }
    handoffDeliveries.set(record.id, delivery)
    // Fire and forget: the panel reads the verdict off the record, and a dead
    // terminal at any point leaves the handoff there for manual resend.
    void deliverSessionHandoff(terminalId, handoff)
      .then(({ verdict, reason }) => {
        if (delivery.cancelled) return
        handoffDeliveries.delete(record.id)
        if (verdict === 'delivered') {
          agentSessionRegistry.notePrompt(terminalId, handoff)
          recordSubmittedPrompt(terminalId, handoff)
          agentSessionRegistry.setPendingHandoff(record.id, undefined)
          return
        }
        // Nothing usable landed, or it landed somewhere unseen: keep the
        // handoff and say which happened so the card can offer a resend.
        agentSessionRegistry.setPendingHandoff(record.id, handoff, verdict)
        console.error(`[sessions] handoff ${verdict}${reason ? `: ${reason}` : ''}`)
      })
      .catch((err) => {
        if (delivery.cancelled) return
        handoffDeliveries.delete(record.id)
        agentSessionRegistry.setPendingHandoff(record.id, handoff, 'failed')
        console.error('[sessions] handoff delivery failed:', err)
      })
    return { sessionId: record.id, terminalId }
  }
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.create, async (_event, config: TerminalCreateRequest) => (
    createTerminalLifecycle(config)
  ))
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.conversation, (_event, { id }: { id: string }) => conversations.get(id)?.snapshot() ?? null)
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.codexFigma, async (event, { id, threadId, epoch, action }) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame ||
        !['check', 'retry', 'connect'].includes(action) || typeof threadId !== 'string') throw new Error('Invalid Figma request')
    const session = conversations.get(id)
    const cwd = terminalStates.get(id)?.cwd
    if (!(session instanceof DesktopCodexConversation) || !cwd) return 'unavailable'
    const current = () => conversations.get(id) === session && session.state.connection === 'ready' &&
      session.state.mode === 'conversation' && session.state.controlEpoch === epoch && session.state.threadId === threadId
    return current() ? session.figma.run(action, threadId, cwd, current) : 'unavailable'
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.readCodexQuota, async (event, { id, reason }: { id: string; reason: QuotaReadReason }) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid quota frame')
    if (!['visible', 'details', 'manual', 'reset'].includes(reason)) throw new Error('Invalid quota read')
    const conversation = conversations.get(id)
    if (conversation instanceof DesktopCodexConversation) await conversation.readQuota(reason)
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.codexPrediction, (event, { id, request }: { id: string; request: CodexPredictionRequest }) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid prediction frame')
    const conversation = conversations.get(id)
    return conversation instanceof DesktopCodexConversation ? conversation.predictions.request(request) : null
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.fork, (event, value: unknown) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame)
      throw new Error('Invalid conversation fork frame')
    return forks.execute(value)
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.sideChat, (event, value: unknown) => {
    const window = getMainWindow()
    if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid side chat frame')
    const command = validateSideChatCommand(value)
    const conversation = conversations.get(command.owner.terminalId)
    if (!conversation) {
      if (command.type === 'ask') throw new Error('The parent terminal conversation is unavailable.')
      return
    }
    return nativeSideChats.command(conversation, command, update => sendToRenderer(window, TERMINAL_EVENT_CHANNELS.sideChat, update))
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.subagent, (event, { id, request }: { id: string; request: SubagentRequest }) => {
    if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame)
      throw new Error('Invalid subagent frame')
    const session = conversations.get(id)
    if (!session?.subagents) throw new Error('Native subagent unavailable')
    return session.subagents.request(request, () => conversations.get(id) === session)
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.conversationHistory, (event, { id, request }: { id: string; request: ConversationHistoryRequest }) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid history frame')
    const conversation = conversations.get(id)
    if (!conversation?.readHistory) throw new Error('Native history pagination is unavailable for this session')
    return conversation.readHistory(request)
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.saveConversationImage, async (event, { id, itemId, imageId }: { id: string; itemId: string; imageId: string }) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid image export frame')
    return exportConversationImage(conversations.get(id)?.state, itemId, imageId, extension =>
      dialog.showSaveDialog({ defaultPath: 'generated-image.' + extension, filters: [{ name: 'Image', extensions: [extension] }] }))
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.inputHistory, (_event, { id }: { id: string }) => {
    const terminal = terminalManager.getInstance(id)
    const state = terminalStates.get(id)
    if (!terminal || terminal.remote || !state) return []
    return readNativeInputHistory(state.engine, terminal.config.cwd, { ...process.env, ...terminal.config.env })
  })
  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.conversationCommand, async (event, { id, command }: { id: string; command: DesktopConversationCommand }) => {
    const conversation = conversations.get(id)
    if (!conversation) throw new Error('No managed conversation for this terminal')
    if (command.type === 'agyAuth') {
      if (event.senderFrame !== event.sender.mainFrame || !(conversation instanceof AgyConversation)) throw new Error('Antigravity sign-in is unavailable for this session')
      return conversation.manageAuth(command)
    }
    if (command.type === 'agyMode') {
      if (!(conversation instanceof AgyConversation)) throw new Error('Antigravity session unavailable')
      return conversation.setModeOption(command)
    }
    if (command.type === 'codexUpdate') {
      const instance = terminalManager.getInstance(id)
      if (!(conversation instanceof DesktopCodexConversation) || !instance) throw new Error('No live Codex update prompt')
      return conversation.chooseUpdate(command, key => instance.pty.write(key))
    }
    if (command.type === 'send' && (conversation instanceof DesktopCodexConversation || conversation instanceof AgyConversation) && Array.isArray(command.imagePaths)) {
      const imagePaths = await selectNativeConversationImages(command.imagePaths)
      return conversation.command({ ...command, imagePaths })
    }
    if (command.type === 'interrupt' && conversation instanceof DesktopCodexConversation &&
        conversation.state.turnId && command.controlEpoch === conversation.state.controlEpoch) {
      const signals = terminalStates.get(id)?.codexSignals
      if (signals) {
        signals.interruptRequested = true
        try { return await conversation.command(command) }
        catch (error) { signals.interruptRequested = false; throw error }
      }
    }
    return conversation.command(command)
  })

  // Ctrl+C ends the active turn without exiting the interactive CLI process.
  ipcMain.on(TERMINAL_SEND_CHANNELS.input, (_event, { id, data }: TerminalInputPayload) => {
    if (conversations.get(id)?.acceptsTerminalInput(data) === false) return
    const state = terminalStates.get(id)
    if (state?.codexSignals && data === '\x1b' && hookCoordinator.hasActiveTurn(id)) state.codexSignals.interruptRequested = true
    if (state && state.engine !== 'shell' && isTerminalInterrupt(data) && hookCoordinator.hasActiveTurn(id)) {
      ingestHookPayload({
        source: state.engine as AgentHookSource,
        event: JANUSX_SYNTHETIC_HOOK_EVENTS.interrupted,
        terminalId: id,
        timestamp: new Date().toISOString(),
      })
    }
    terminalManager.write(id, data)
  })

  // Submit-line handler: renderer sends one complete user input transaction.
  ipcMain.on(TERMINAL_SEND_CHANNELS.submitLine, (_event, { id, text }: TerminalSubmitLinePayload) => {
    if (conversations.get(id)?.state.mode === 'conversation') return
    recordSubmittedPrompt(id, text)
  })

  ipcMain.on(TERMINAL_SEND_CHANNELS.resize, (_event, { id, cols, rows }: TerminalResizePayload) => {
    terminalManager.resize(id, cols, rows)
  })

  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.replay, async (_event, { id }: { id: string }) => {
    // 先把未 flush 的合批数据发出去再取快照，保证快照 seq 之后到达的事件不含快照内数据
    flushTerminalData(id)
    return terminalManager.getOutputReplay(id) ?? { data: '', seq: 0 }
  })

  ipcMain.handle(TERMINAL_INVOKE_CHANNELS.kill, async (_event, { id }: { id: string }) => {
    if (await terminalManager.endRemote(id)) {
      dropPendingTerminalData(id)
      return { success: true }
    }
    const st = terminalStates.get(id)
    if (st) {
      st.userKillRequested = true
      remoteSessions.close(id)
      if (st.flowTimer) {
        clearTimeout(st.flowTimer)
        st.flowTimer = null
      }
    }
    if (!terminalManager.getInstance(id)) {
      const conversation = conversations.get(id)
      if (conversation) await disposeConversation(conversation)
      conversations.delete(id)
      clearPetRequests(id)
    }
    dropPendingTerminalData(id)
    clearHandoffDeliveryForTerminal(id)
    turnChangeTracker.unregister(id)
    terminalManager.kill(id)
    return { success: true }
  })
}
