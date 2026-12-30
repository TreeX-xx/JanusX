import { CODEX_ENGINE, codexModel, superAgentSelection, type CodexEffort, type SuperAgentSelection } from '../../../../shared/superagent-engine'
import { reviewUnavailable } from './deliveryStatus'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import i18n from '@/i18n'
import {
  answerChatQuestion,
  chatStream,
  getTerminalDefault,
  getTerminalProviders,
  listModels,
  getChatModelBudget,
  saveTerminalProvider,
  cancelSteerChat,
  steerChat,
  type ChatMessage,
} from '@/services/llm'
import { useWorkspaceStore } from '@/stores/workspace'
import { currentForkContext, refreshForkReview } from '@/stores/conversation-fork'
import { forkChatIntent } from '../../../../shared/conversation-fork'
import { useIslandStore } from '@/stores/island'
import { activateAutomationCompanion } from '@/stores/automations'
import { isAutomationRequest } from '../automations/automationIntent'
import { memoBinding, useMemoStore } from '@/stores/memo'
import type { MemoBinding } from '../../../../shared/memo'
import { useNoteChatStore } from '@/stores/note-chat'
import { useNoteFocusStore } from '@/stores/note-focus'
import { openPluginManager } from '@/extensions/plugin-configuration-navigation'
import type { Workspace } from '@/types'
import type { KnowledgeRecallTrace } from '../../../../shared/knowledge'
import { normalizeAgentApprovalMode, type AgentApprovalMode, type AgentSession, type ApprovalRequest } from '../../../../shared/ipc/agent-runtime'
import { getAgentSettings } from '@/services/agent-settings'
import type { ChatToolTraceEntry, ChatWorkspaceResource } from '../../../../shared/ipc/llm'
import { emptyChatTimeline, mergeTimelineTrace, reduceChatTimeline, reduceTimelineRuntime, settleChatTimeline, type ChatTimelineSnapshot } from '../../../../shared/chat-timeline'
import type { ChatQuestionAnswer, ChatTodoItem } from '../../../../shared/ipc/llm'
import { validChatModelLimits, type ChatModelLimits } from '../../../../shared/chat-model-limits'
import type { JanusPendingQuestion } from './janusRuntimeState'
import type {
  JanusChatMessage,
  JanusChatStorageSnapshot,
  PersistedJanusConversation,
  EngineeringContext,
} from '../../../../shared/ipc/janus-chat'
import {
  MAX_TOOL_TRACES,
  NEW_CONVERSATION_TITLE,
  capChatMessages,
  bindProjectConversation,
  continueConversation,
  createJanusConversation,
  getRetryTurn,
  createInitialSnapshot,
  parseCompactCommand,
  titleFromMessages,
} from './janusChatConversations'
import {
  JANUS_RESOURCE_STORAGE_KEY,
  parseJanusResourcePreferences,
  type WorkspaceResource,
} from './janusResources'
import {
  appendReasoningDelta,
  emptyReasoning,
  type ReasoningSnapshot,
} from './janusReasoning'
import { consumeSteeredIds, removeMessageById } from './janusSteering'
import {
  EMPTY_JANUS_RUNTIME_STATE,
  INITIAL_JANUS_CHAT_STATUS,
  chatStatusForEvent,
  reduceChatAgentEvent,
  reduceJanusRuntimeState,
  runtimeEventSessionId,
  type JanusChatStatus,
  type JanusRuntimeState,
  type JanusToolActivity,
} from './janusRuntimeState'

import { eligibleTopic, routingText, topicBrief } from './topicIndex'
import { ChatPersistence } from './chatPersistence'
import { completedInspections, preparationTimings, TopicScheduler, recoverTopics } from './topicScheduler'
import { isSuperAgentEnabled } from '@/lib/superagent-plugin'

export type Message = JanusChatMessage

function matchesWorkerResult(message: Message, kind: 'report' | 'review', workspaceId: string, reportId: string) {
  const prefix = 'worker-' + kind + ':'
  return message.role === 'assistant' && message.id.startsWith(prefix) && message.workspaceId === workspaceId && (message.workerReportId ?? message.id.slice(prefix.length)) === reportId
}

export interface ConversationSummary {
  id: string
  title: string
  updatedAt: number
  messageCount: number
  isStreaming: boolean
  hasError: boolean
  /** The memo this session maintains, when it has one. */
  memoId?: string
}

export interface ChatModelOption {
  providerId: string
  providerName: string
  modelId: string
  /** Display only. A CLI default keeps its stable modelId when the underlying model changes. */
  modelLabel?: string
  label: string
  isDefault: boolean
  isProviderDefault: boolean
}

async function getSuperAgentPreference(): Promise<SuperAgentSelection | null> {
  const stored = await window.electron.llm.getSuperAgentDefault?.()
  if (stored == null) return null
  const selection = superAgentSelection(stored)
  if (!selection) throw new Error(i18n.t('llm:configuration.engineUnavailable'))
  return selection
}

async function getSuperAgentModel(selected?: PersistedJanusConversation['superAgentModel']): Promise<SuperAgentSelection> {
  if (selected) return selected
  const preferred = await getSuperAgentPreference()
  if (preferred) return preferred
  const configured = await getTerminalDefault('janus')
  if (!configured?.provider.id || configured.provider.enabled === false || !configured.modelId) {
    throw new Error(i18n.t('janus:chat.model.settingsRequired'))
  }
  return { providerId: configured.provider.id, modelId: configured.modelId }
}

export type { WorkspaceResource } from './janusResources'
export type { ReasoningSnapshot } from './janusReasoning'

export interface JanusResourceController {
  resources: WorkspaceResource[]
  availableWorkspaces: Workspace[]
  attachWorkspace: (workspaceId: string) => void
  detachWorkspace: (workspaceId: string) => void
  activities: JanusToolActivity[]
  pendingApprovals: ApprovalRequest[]
  resolveApproval: (approvalId: string, approved: boolean) => Promise<boolean>
}

export interface UseJanusChatReturn {
  pendingTimeline?: ChatTimelineSnapshot
  activeTurnId?: string
  contextStatus?: import('../../../../shared/chat-context').ChatContextStatus
  setModelLimits?: (limits: ChatModelLimits | null) => Promise<void>
  engineeringContext?: EngineeringContext
  setEngineeringContext: (context: EngineeringContext) => void
  /** @deprecated Downloaded Blueprint owns repair and maintenance conversations. */
  repairNote: (planId: string, text: string) => boolean
  /** @deprecated Opens plugin management for legacy callers. */
  proposeMaintenance: (taskId: string, text: string) => void
  conversationId: string
  conversationTitle: string
  conversations: ConversationSummary[]
  messages: Message[]
  pendingContent: string
  /** 本轮流式推理快照（仅 UI 展示，永不计入正文与回复判定）。 */
  pendingReasoning: ReasoningSnapshot
  /** 已提交 assistant 消息的思维链快照（key 为消息 id，默认收起回看）。 */
  reasoningByTurn: Record<string, ReasoningSnapshot>
  isStreaming: boolean
  /** 本轮开始时间（毫秒时间戳，agentX Activity parity；未在途为 null）。 */
  turnStartedAt: number | null
  /** 本轮状态行（agentX store.ts parity：思考/输出/工具/等待）。 */
  turnStatus: JanusChatStatus
  error: string | null
  superAgentModel?: PersistedJanusConversation['superAgentModel']
  superAgentDefault?: SuperAgentSelection | null
  superAgentDefaultError?: string
  resetSuperAgentModel?: () => void
  modelOptions: ChatModelOption[]
  activeModel: ChatModelOption | null
  modelNotice: string | null
  latestRecallTrace: KnowledgeRecallTrace | null
  /** Tool-call trace entries recorded for this conversation, used to inline tool cards under messages. */
  toolTraces: ChatToolTraceEntry[]
  /** Latest agent todo snapshot for the sticky bar above the composer. */
  todos: ChatTodoItem[]
  /** Open mid-turn questions awaiting a renderer answer. */
  pendingQuestions: JanusPendingQuestion[]
  /** Answer (or cancel) one pending mid-turn question. */
  answerQuestion: (callId: string, answer: ChatQuestionAnswer) => void | Promise<void>
  resourceController: JanusResourceController
  send: (text: string) => void
  rewrite: (messageId: string, text: string) => void
  stop: () => void
  retry: () => void
  clear: () => void
  /**
   * R6-full：在途 steering 条目 id（= 乐观追加的用户消息 id）。
   * 主侧 steering_consumed 到达或请求结束即清除；文本永远留在历史里。
   */
  pendingSteerIds: string[]
  cancelSteeredMessage: (queueId: string) => void
  selectModel: (providerId: string, modelId: string, superAgent?: boolean, effort?: CodexEffort) => void
  refreshModels: () => Promise<ChatModelOption[]>
  createConversation: () => string
  selectConversation: (conversationId: string) => void
  renameConversation: (conversationId: string, title: string) => void
  deleteConversation: (conversationId: string) => void
  /** Records the session's memo, or ends the session when switching/leaving. */
  bindMemo: (memoId: string | null) => void
  approvalMode: AgentApprovalMode
  setApprovalMode: (mode: AgentApprovalMode) => void
}

export interface UseJanusChatRegistryReturn {
  topicConversations: PersistedJanusConversation[]
  topicContext: (id: string) => UseJanusChatReturn['contextStatus']
  streamingIds: ReadonlySet<string>
  attentionIds: ReadonlySet<string>
  topics: TopicScheduler
  islandConversationId: string
  persistenceReady: boolean
  bindProject: (context: EngineeringContext, workspaceIds: string[], title: string) => string
  /**
   * Blueprint panel slot: find-or-create WITHOUT hijacking the island
   * conversation. Ephemeral: excluded from island lists and persistence,
   * hence valid until restart; the panel clears it on workspace switch.
   */
  bindPanelProject: (context: EngineeringContext, workspaceIds: string[], title: string) => string
  getController: (conversationId?: string) => UseJanusChatReturn
  /** Includes ephemeral project panels without exposing them in the island list. */
  getProjectController: (viewRef: NonNullable<EngineeringContext['viewRef']>) => UseJanusChatReturn | null
}

interface ConversationRuntime {
  pendingTimeline: ChatTimelineSnapshot
  contextStatus?: import('../../../../shared/chat-context').ChatContextStatus
  pendingContent: string
  pendingReasoning: ReasoningSnapshot
  reasoningByTurn: Record<string, ReasoningSnapshot>
  /** R6-full：在途 steering 条目 id；badge 用，请求结束即清（文本留历史）。 */
  pendingSteerIds: string[]
  isStreaming: boolean
  /** 本轮开始时间（毫秒时间戳；未在途为 null，供状态行计时）。 */
  turnStartedAt: number | null
  /** 本轮状态行（agentX store.ts parity）。 */
  turnStatus: JanusChatStatus
  error: string | null
  modelNotice: string | null
  latestRecallTrace: KnowledgeRecallTrace | null
  agent: JanusRuntimeState
  approvalMode: AgentApprovalMode
}

interface RuntimeHandles {
  ready: Promise<string | null>
  settleReady: ((requestId: string | null) => void) | null
  timeline: ChatTimelineSnapshot
  usingAgentEvents: boolean
  generation: number
  active: boolean
  abort: (() => void) | null
  assistantMessageId: string | null
  pendingBuffer: string
  reasoning: ReasoningSnapshot
  flushTimer: number | null
  noticeTimer: number | null
  sessions: Map<string, AgentSession>
}


function emptyRuntime(approvalMode: AgentApprovalMode = 'per-action'): ConversationRuntime {
  return {
    pendingTimeline: emptyChatTimeline(),
    pendingContent: '',
    pendingReasoning: emptyReasoning(),
    reasoningByTurn: {},
    pendingSteerIds: [],
    isStreaming: false,
    turnStartedAt: null,
    turnStatus: INITIAL_JANUS_CHAT_STATUS,
    error: null,
    modelNotice: null,
    latestRecallTrace: null,
    agent: EMPTY_JANUS_RUNTIME_STATE,
    approvalMode,
  }
}

function createRuntimeHandles(): RuntimeHandles {
  return {
    ready: Promise.resolve(null),
    settleReady: null,
    timeline: emptyChatTimeline(),
    usingAgentEvents: false,
    generation: 0,
    active: false,
    abort: null,
    assistantMessageId: null,
    pendingBuffer: '',
    reasoning: emptyReasoning(),
    flushTimer: null,
    noticeTimer: null,
    sessions: new Map(),
  }
}

function workspaceResources(
  conversation: PersistedJanusConversation,
  workspaces: Workspace[],
): WorkspaceResource[] {
  const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]))
  return conversation.attachedWorkspaceIds.flatMap((id) => {
    const workspace = byId.get(id)
    return workspace
      ? [{ workspaceId: workspace.id, workspacePath: workspace.path, workspaceName: workspace.name }]
      : []
  })
}

export function useJanusChat(): UseJanusChatRegistryReturn {
  const availableWorkspaces = useWorkspaceStore((state) => state.workspaces)
  const initialRef = useRef<JanusChatStorageSnapshot>()
  initialRef.current ??= createInitialSnapshot()

  const [conversations, setConversations] = useState(initialRef.current.conversations)
  const [islandConversationId, setIslandConversationId] = useState(initialRef.current.activeConversationId)
  const islandOpenSequence = useIslandStore(state => state.openSequence)
  const appliedIslandOpen = useRef(0)
  const [runtimeStates, setRuntimeStates] = useState<Record<string, ConversationRuntime>>({})
  const [modelOptions, setModelOptions] = useState<ChatModelOption[]>([])
  const [superAgentDefault, setSuperAgentDefault] = useState<SuperAgentSelection | null>()
  const [superAgentDefaultError, setSuperAgentDefaultError] = useState<string>()
  const catalogRequest = useRef<symbol>()
  const [persistenceReady, setPersistenceReady] = useState(false)
  const [chatPersistence] = useState(() => new ChatPersistence())
  const [defaultApprovalMode, setDefaultApprovalMode] = useState<AgentApprovalMode>('per-action')

  const conversationsRef = useRef(conversations)
  const runtimesRef = useRef(runtimeStates)
  const workspacesRef = useRef(availableWorkspaces)
  const modelOptionsRef = useRef(modelOptions)
  /** Blueprint panel conversation ids: island-independent, never persisted. */
  const ephemeralIdsRef = useRef<Set<string>>(new Set())
  const panelWorkspaceRef = useRef<string | null>(null)
  const handlesRef = useRef(new Map<string, RuntimeHandles>())
  const topicSettlements = useRef(new Map<string, { resolve(): void; reject(error: Error): void }>())
  const topicSchedulerRef = useRef<TopicScheduler | null>(null)
  const legacyResourcesRef = useRef(parseJanusResourcePreferences(
    typeof localStorage === 'undefined' ? null : localStorage.getItem(JANUS_RESOURCE_STORAGE_KEY),
  ))

  // Writes advance these refs synchronously. Rendering an earlier queued state
  // must not rewind a just-submitted input or restore an old streaming guard.
  workspacesRef.current = availableWorkspaces
  modelOptionsRef.current = modelOptions

  const setRuntime = useCallback((id: string, update: (current: ConversationRuntime) => ConversationRuntime) => {
    // Queue completion can start the next turn before React commits a render.
    // The controller's imperative guards must see the same state immediately.
    const next = { ...runtimesRef.current, [id]: update(runtimesRef.current[id] ?? emptyRuntime()) }
    runtimesRef.current = next
    setRuntimeStates(next)
  }, [])

  const updateConversations = useCallback((
    update: (current: PersistedJanusConversation[]) => PersistedJanusConversation[],
  ) => {
    const next = update(conversationsRef.current)
    conversationsRef.current = next
    setConversations(next)
  }, [])

  const updateConversation = useCallback((
    id: string,
    update: (current: PersistedJanusConversation) => PersistedJanusConversation,
  ) => {
    updateConversations(current => {
      const index = current.findIndex(conversation => conversation.id === id)
      if (index < 0) return current
      const changed = update(current[index])
      if (changed === current[index]) return current
      const next = current.slice()
      next[index] = changed
      return next
    })
  }, [updateConversations])

  const loadOpeningWorkspace = useCallback(() => {
    const sequence = useIslandStore.getState().openSequence
    if (!persistenceReady || sequence === appliedIslandOpen.current) return
    const { activeWorkspaceId, workspaces } = useWorkspaceStore.getState()
    if (activeWorkspaceId && !workspaces.some(workspace => workspace.id === activeWorkspaceId)) return
    const conversation = conversationsRef.current.find(item => item.id === islandConversationId)
      ?? conversationsRef.current.find(item => !item.topic && !ephemeralIdsRef.current.has(item.id))
    if (!conversation) return
    if (conversation.id !== islandConversationId) setIslandConversationId(conversation.id)
    appliedIslandOpen.current = sequence
    if (!activeWorkspaceId) return
    updateConversation(conversation.id, conversation => conversation.attachedWorkspaceIds[0] === activeWorkspaceId
      ? conversation
      : { ...conversation, attachedWorkspaceIds: [activeWorkspaceId, ...conversation.attachedWorkspaceIds.filter(id => id !== activeWorkspaceId)], updatedAt: Date.now() })
  }, [islandConversationId, persistenceReady, updateConversation])
  useEffect(loadOpeningWorkspace, [islandOpenSequence, availableWorkspaces, loadOpeningWorkspace])

  // Important Worker reports enter the owning conversation once, without starting a model turn.
  // Ordinary native progress is handled only by the work cards.
  useEffect(() => {
    const api = window.electron.superAgent
    if (!api || !persistenceReady) return
    let cancelled = false
    const unsubscribe = api.onChanged(change => {
      if (change.kind !== 'report' && change.kind !== 'review' && change.kind !== 'work') return
      const canRead = () => !cancelled && isSuperAgentEnabled(change.workspaceId) && useWorkspaceStore.getState().workspaces.some(row => row.id === change.workspaceId)
      if (!canRead()) return
      void (async () => {
        const [records, scheduling] = await Promise.all([api.snapshot(change.workspaceId), api.schedule(change.workspaceId)])
        if (!canRead()) return
        for (const work of records.works) {
          const review = work.review
          if (!review || reviewUnavailable(review) || ['pending', 'reviewing', 'report_passed'].includes(review.state)) continue
          const conversationId = scheduling.entries.find(row => row.workId === work.id)?.conversationId
            ?? records.inputs.find(row => row.id === work.sourceInputId)?.conversationId
          const conversation = conversationsRef.current.find(row => row.id === conversationId)
          if (!conversation) continue
          const content = i18n.t(`janus:superagent.review.${review.state}`) + ' · ' + work.title + '\n\n' + review.summary
            + (review.findings.length ? '\n\n' + review.findings.map(text => '- ' + text).join('\n') : '')
          updateConversation(conversation.id, current => {
            const previous = current.messages.find(row => matchesWorkerResult(row, 'review', change.workspaceId, review.reportId))
            if (previous && previous.timestamp >= review.updatedAt) return current
            const message = { id: previous?.id ?? 'worker-review:' + crypto.randomUUID(), workerReportId: review.reportId, role: 'assistant' as const, timestamp: review.updatedAt, workspaceId: change.workspaceId, content }
            return { ...current, updatedAt: Math.max(current.updatedAt, review.updatedAt), messages: capChatMessages(previous
              ? current.messages.map(row => row === previous ? message : row) : [...current.messages, message]) }
          })
        }
        for (const report of records.reports) {
          const work = records.works.find(row => row.id === report.workId && row.latestReportId === report.id && row.closedAt === null)
          if (!work) continue
          const conversationId = scheduling.entries.find(row => row.workId === work.id)?.conversationId
            ?? records.inputs.find(row => row.id === work.sourceInputId)?.conversationId
          const conversation = conversationsRef.current.find(row => row.id === conversationId)
          const delivered = (row: Message) => matchesWorkerResult(row, 'report', change.workspaceId, report.id)
          if (!conversation || conversation.messages.some(delivered)) continue
          const body = await api.readResource(change.workspaceId, report.resourceId)
          if (!canRead()) return
          updateConversation(conversation.id, current => current.messages.some(delivered) ? current : {
            ...current, updatedAt: Date.now(), messages: capChatMessages([...current.messages, {
              id: 'worker-report:' + crypto.randomUUID(), workerReportId: report.id, role: 'assistant', timestamp: report.receivedAt, workspaceId: change.workspaceId,
              content: i18n.t('janus:superagent.report') + ' · ' + work.title + '\n\n' + body.text,
            }]),
          })
        }
      })().catch(error => { if (!cancelled) console.error('[superagent] report delivery failed', error) })
    })
    return () => { cancelled = true; unsubscribe() }
  }, [persistenceReady, updateConversation])

  const routeIslandRequest = useCallback((id: string, text: string) => {
    const active = conversationsRef.current.find(item => item.id === islandConversationId)
      ?? conversationsRef.current.find(item => !item.topic && !ephemeralIdsRef.current.has(item.id))
    if (id !== active?.id) return
    if (isAutomationRequest(text)) activateAutomationCompanion()
    loadOpeningWorkspace()
  }, [islandConversationId, loadOpeningWorkspace])

  const getHandles = useCallback((id: string) => {
    let handles = handlesRef.current.get(id)
    if (!handles) {
      handles = createRuntimeHandles()
      handlesRef.current.set(id, handles)
    }
    return handles
  }, [])

  const clearFlushTimer = useCallback((handles: RuntimeHandles) => {
    if (handles.flushTimer === null) return
    window.clearTimeout(handles.flushTimer)
    handles.flushTimer = null
  }, [])

  const flushPending = useCallback((id: string): string => {
    const handles = getHandles(id)
    clearFlushTimer(handles)
    const content = handles.pendingBuffer
    setRuntime(id, (current) => current.pendingContent === content && current.pendingTimeline === handles.timeline
      ? current
      : { ...current, pendingContent: content, pendingTimeline: handles.timeline })
    return content
  }, [clearFlushTimer, getHandles, setRuntime])

  const scheduleFlush = useCallback((id: string) => {
    const handles = getHandles(id)
    if (handles.flushTimer !== null) return
    handles.flushTimer = window.setTimeout(() => {
      handles.flushTimer = null
      setRuntime(id, (current) => {
        const pendingContent = handles.pendingBuffer
        const pendingReasoning = handles.reasoning
        return current.pendingContent === pendingContent && current.pendingReasoning.text === pendingReasoning.text && current.pendingTimeline === handles.timeline
          ? current
          : { ...current, pendingContent, pendingReasoning, pendingTimeline: handles.timeline }
      })
    }, 16)
  }, [getHandles, setRuntime])

  const appendPending = useCallback((id: string, delta: string) => {
    if (!delta) return
    const handles = getHandles(id)
    handles.pendingBuffer += delta
    if (!handles.usingAgentEvents) handles.timeline = reduceChatTimeline(handles.timeline, {
      type: 'text_delta', requestId: handles.timeline.requestId || handles.assistantMessageId || 'legacy', delta,
    })
    scheduleFlush(id)
  }, [getHandles, scheduleFlush])

  const appendReasoning = useCallback((id: string, delta: string) => {
    if (!delta) return
    const handles = getHandles(id)
    handles.reasoning = appendReasoningDelta(handles.reasoning, delta)
    scheduleFlush(id)
  }, [getHandles, scheduleFlush])

  /**
   * 收敛本轮思维链：清显示态；正文成功落库时把快照挂到该 assistant 消息下供收起回看。
   * 推理永不进入 messages/toolTraces/模型上下文，仅 UI 展示。
   * durationMs 由调用方按 turnStartedAt 结算（agentX done 行 parity）。
   */
  const snapshotReasoning = useCallback((id: string, messageId: string | undefined, store: boolean, durationMs?: number) => {
    const handles = getHandles(id)
    const snapshot = handles.reasoning
    handles.reasoning = emptyReasoning()
    const settled = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0
      ? { ...snapshot, durationMs }
      : snapshot
    setRuntime(id, (current) => ({
      ...current,
      pendingReasoning: emptyReasoning(),
      ...(store && messageId && settled.chars > 0
        ? { reasoningByTurn: { ...current.reasoningByTurn, [messageId]: settled } }
        : {}),
    }))
  }, [getHandles, setRuntime])

  const cancelSessions = useCallback((handles: RuntimeHandles) => {
    const sessions = [...handles.sessions.values()]
    handles.sessions.clear()
    for (const session of sessions) {
      void window.electron.agentRuntime.cancelSession(session.id).catch(() => undefined)
    }
  }, [])

  const invalidateRuntime = useCallback((id: string, cancelAgentSessions = false) => {
    topicSettlements.current.get(id)?.reject(new Error('Conversation ended'))
    topicSettlements.current.delete(id)
    const handles = getHandles(id)
    handles.generation += 1
    handles.active = false
    handles.abort?.()
    handles.abort = null
    clearFlushTimer(handles)
    if (handles.noticeTimer !== null) window.clearTimeout(handles.noticeTimer)
    handles.noticeTimer = null
    handles.pendingBuffer = ''
    handles.reasoning = emptyReasoning()
    if (cancelAgentSessions) cancelSessions(handles)
  }, [cancelSessions, clearFlushTimer, getHandles])

  useEffect(() => {
    void getAgentSettings().then((settings) => setDefaultApprovalMode(normalizeAgentApprovalMode(settings.approvalMode))).catch(() => undefined)
  }, [])

  useEffect(() => {
    let cancelled = false
    const persistence = window.electron.janusChat
    if (!persistence) {
      setPersistenceReady(true)
      return
    }
    void chatPersistence.load(persistence).then((snapshot) => {
      if (cancelled || !snapshot?.conversations.length) return
      // Discard old panel snapshots on restart and always retain a personal
      // fallback; an ephemeral panel must never become the island controller.
      const visible = recoverTopics(snapshot.conversations.filter((item) => item.engineeringContext?.viewRef?.viewId !== 'workspace-dialog'))
      if (!visible.length) visible.push(createJanusConversation())
      if (!visible.some(item => !item.topic)) visible.unshift(createJanusConversation())
      const activeId = visible.some((item) => !item.topic && item.id === snapshot.activeConversationId)
        ? snapshot.activeConversationId
        : visible.find(item => !item.topic)!.id
      conversationsRef.current = visible
      setConversations(visible)
      setIslandConversationId(activeId)
    }).catch((error:unknown) => {
      if (!cancelled) setRuntime(initialRef.current!.activeConversationId, current => ({
        ...current,error:error instanceof Error ? error.message : String(error),
      }))
    }).finally(() => {
      if (!cancelled) setPersistenceReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [chatPersistence,setRuntime])

  useEffect(() => {
    if (!persistenceReady || conversationsRef.current !== conversations) return
    const snapshot: JanusChatStorageSnapshot = {
      version: 1,
      activeConversationId: islandConversationId,
      conversations: conversations.filter((conversation) => !ephemeralIdsRef.current.has(conversation.id)),
    }
    if (window.electron.janusChat) void chatPersistence.save(window.electron.janusChat, snapshot).then(() => {
      if (conversationsRef.current !== conversations || !window.electron.janusChat?.commitHistory) return
      const cooled = chatPersistence.cool(conversations)
      if (cooled !== conversations) { conversationsRef.current = cooled; setConversations(cooled) }
    }).catch(() => undefined)
  }, [chatPersistence, conversations, islandConversationId, persistenceReady])

  const loadConfiguredModels = useCallback(async (): Promise<ChatModelOption[]> => {
    const generation = Symbol()
    catalogRequest.current = generation
    try {
      const [providers, defaultProvider] = await Promise.all([getTerminalProviders('janus'), getTerminalDefault('janus')])
      if (generation !== catalogRequest.current) return modelOptionsRef.current
      const enabledProviders = providers.filter(provider => provider.enabled !== false && provider.id !== CODEX_ENGINE)
      const buildOptions = (catalogs?: string[][]) => enabledProviders.flatMap((provider, index) => {
        const modelIds = Array.from(new Set([
          ...(catalogs?.[index] ?? []), ...(provider.models || []), provider.defaultModelId, provider.modelId,
          defaultProvider?.provider.id === provider.id ? defaultProvider.modelId : undefined,
        ].filter((value): value is string => !!value)))
        return modelIds.map((modelId) => ({
          providerId: provider.id,
          providerName: provider.name,
          modelId,
          label: `${provider.name} / ${modelId}`,
          isDefault: defaultProvider?.provider.id === provider.id && defaultProvider.modelId === modelId,
          isProviderDefault: (provider.defaultModelId || provider.modelId) === modelId,
        }))
      })
      // The saved models are usable immediately, even when a provider's remote catalog is slow.
      const saved = buildOptions()
      modelOptionsRef.current = saved
      setModelOptions(saved)
      const catalogs = await Promise.all(enabledProviders.map(async provider =>
        (await listModels('janus', provider.id).catch(() => [])).map(model => model.id)))
      if (generation !== catalogRequest.current) return modelOptionsRef.current
      const options = buildOptions(catalogs)
      modelOptionsRef.current = options
      setModelOptions(options)
      return options
    } catch (error) {
      if (generation !== catalogRequest.current) return modelOptionsRef.current
      console.error('Failed to load chat model options:', error)
      modelOptionsRef.current = []
      setModelOptions([])
      return []
    }
  }, [])

  useEffect(() => {
    let request = 0
    const refresh = (event?: Event) => {
      const current = ++request
      void getSuperAgentPreference().then(selection => {
        if (current !== request) return
        setSuperAgentDefault(selection)
        setSuperAgentDefaultError(undefined)
      }, () => {
        if (current !== request) return
        setSuperAgentDefault(undefined)
        setSuperAgentDefaultError(i18n.t('llm:configuration.engineUnavailable'))
      })
      if (!(event as CustomEvent | undefined)?.detail?.superAgent) void loadConfiguredModels()
    }
    refresh()
    window.addEventListener('janus:llm-config-changed', refresh)
    return () => {
      request++
      catalogRequest.current = undefined
      window.removeEventListener('janus:llm-config-changed', refresh)
    }
  }, [loadConfiguredModels])

  useEffect(() => {
    const legacy = legacyResourcesRef.current
    if (availableWorkspaces.length === 0 || legacy.attachedWorkspaceIds.length === 0) return
    legacyResourcesRef.current = { version: 1, attachedWorkspaceIds: [] }
    updateConversation(islandConversationId, (conversation) => conversation.attachedWorkspaceIds.length > 0
      ? conversation
      : { ...conversation, attachedWorkspaceIds: legacy.attachedWorkspaceIds, updatedAt: Date.now() })
    localStorage.removeItem(JANUS_RESOURCE_STORAGE_KEY)
  }, [availableWorkspaces, islandConversationId, updateConversation])

  useEffect(() => {
    if (availableWorkspaces.length === 0) return
    const validIds = new Set(availableWorkspaces.map((workspace) => workspace.id))
    updateConversations((current) => {
      let changed = false
      const next = current.map((conversation) => {
        const attachedWorkspaceIds = conversation.attachedWorkspaceIds.filter((id) => validIds.has(id))
        if (attachedWorkspaceIds.length === conversation.attachedWorkspaceIds.length) return conversation
        changed = true
        const handles = handlesRef.current.get(conversation.id)
        if (handles) {
          for (const [workspaceId, session] of handles.sessions) {
            if (validIds.has(workspaceId)) continue
            handles.sessions.delete(workspaceId)
            void window.electron.agentRuntime.cancelSession(session.id).catch(() => undefined)
          }
        }
        return { ...conversation, attachedWorkspaceIds, updatedAt: Date.now() }
      })
      return changed ? next : current
    })
  }, [availableWorkspaces, updateConversations])

  useEffect(() => window.electron.agentRuntime.onEvent((event) => {
    const sessionId = runtimeEventSessionId(event)
    if (!sessionId) return
    for (const [conversationId, handles] of handlesRef.current) {
      if (![...handles.sessions.values()].some((session) => session.id === sessionId)) continue
      if (handles.active) {
        handles.timeline = reduceTimelineRuntime(handles.timeline, event)
        scheduleFlush(conversationId)
      }
      setRuntime(conversationId, (current) => ({
        ...current,
        agent: reduceJanusRuntimeState(current.agent, event),
        ...(handles.active && event.type === 'approval-requested' ? { turnStatus: { kind: 'awaiting' as const } } : {}),
      }))
      break
    }
  }), [scheduleFlush, setRuntime])

  useEffect(() => {
    const topicScheduler = topicSchedulerRef.current, allHandles = handlesRef.current
    topicScheduler?.activate()
    return () => {
      topicScheduler?.dispose()
      for (const handles of allHandles.values()) {
        handles.abort?.()
        clearFlushTimer(handles)
        if (handles.noticeTimer !== null) window.clearTimeout(handles.noticeTimer)
        cancelSessions(handles)
      }
      allHandles.clear()
    }
  }, [cancelSessions, clearFlushTimer])

  const ensureAgentSessions = useCallback(async (
    id: string,
    requestedResources: WorkspaceResource[],
    automaticWorkspace: boolean,
  ): Promise<ChatWorkspaceResource[]> => {
    const handles = getHandles(id)
    const approvalMode = runtimesRef.current[id]?.approvalMode ?? defaultApprovalMode
    const resolved = await Promise.all(requestedResources.map(async (resource) => {
      let session = handles.sessions.get(resource.workspaceId)
      if (!session || session.status !== 'running') {
        session = await window.electron.agentRuntime.createSession({
          workspaceId: resource.workspaceId,
          workspaceRoot: resource.workspacePath,
          approvalMode,
        })
        handles.sessions.set(resource.workspaceId, session)
      }
      const conversation = conversationsRef.current.find((item) => item.id === id)
      // Automatic scope is fixed at send time; switching the foreground must
      // not cancel the session being created for an already submitted message.
      const current = conversation && (automaticWorkspace
        ? workspacesRef.current.some(item => item.id === resource.workspaceId && item.path === resource.workspacePath) && resource
        : workspaceResources(conversation, workspacesRef.current).find((item) =>
            item.workspaceId === resource.workspaceId && item.workspacePath === resource.workspacePath))
      if (!current) {
        handles.sessions.delete(resource.workspaceId)
        await window.electron.agentRuntime.cancelSession(session.id).catch(() => undefined)
        return null
      }
      return { ...current, agentSessionId: session.id }
    }))
    return resolved.filter((resource): resource is ChatWorkspaceResource => resource !== null)
  }, [defaultApprovalMode, getHandles])

  const sources = useRef(new Map<string, Set<string>>())
  const commitAssistant = useCallback((id: string, content: string, messageId?: string, cancelled = false) => {
    const verified = [...sources.current.get(id) ?? []]
    sources.current.delete(id)
    const timeline = settleChatTimeline(getHandles(id).timeline, Date.now(), cancelled)
    if (!content.trim() && !timeline.blocks.length && !timeline.weaveReceipt) return
    const assistantMessageId = messageId ?? crypto.randomUUID()
    updateConversation(id, (conversation) => {
      const appended = [...conversation.messages, {
        id: assistantMessageId,
        ...(verified.length ? { sources:verified } : {}),
        role: 'assistant' as const,
        content,
        ...(timeline.blocks.length || timeline.truncated || timeline.weaveReceipt ? { timeline } : {}),
        timestamp: Date.now(),
      }]
      const messages = ephemeralIdsRef.current.has(id) ? appended : capChatMessages(appended)
      return { ...conversation, messages, updatedAt: Date.now() }
    })
  }, [getHandles, updateConversation])

  // bounded recovery preserves evidence and avoids replaying writes — see weave:blueprint-maintenance-discussion
  const startRequest = useCallback((id: string, history: Message[], userMessage: Message, recovery?: { startedAt: number; error: string }, compact?: { keepRecentUnits: number }, boundMemo?: { binding?: MemoBinding }) => {
    userMessage = { ...userMessage, workspaceId: userMessage.workspaceId === undefined ? useWorkspaceStore.getState().activeWorkspaceId : userMessage.workspaceId }
    if (!compact) routeIslandRequest(id, userMessage.content)
    const runtime = runtimesRef.current[id]
    const conversation = conversationsRef.current.find((item) => item.id === id)
    const handles = getHandles(id)
    if (!conversation || (!recovery && runtime?.isStreaming) || handles.active) return
    sources.current.delete(id)
    const agentMode = conversation.topic ? 'superagent' : 'ordinary'
    const islandChat = !conversation.topic && !ephemeralIdsRef.current.has(id)
    const conversationFork = !compact && !recovery && !conversation.topic?.inspect && forkChatIntent.test(userMessage.content)
      ? currentForkContext(userMessage.workspaceId) : undefined
    const requestMemoBinding = !window.electron.memo || compact ? undefined : boundMemo ? boundMemo.binding : memoBinding(id, userMessage.id)
    const generation = handles.generation + 1
    handles.generation = generation
    handles.active = true
    handles.ready = new Promise(resolve => { handles.settleReady = resolve })
    handles.abort?.()
    handles.abort = null
    handles.assistantMessageId = crypto.randomUUID()
    clearFlushTimer(handles)
    handles.pendingBuffer = ''
    handles.reasoning = emptyReasoning()

    handles.timeline = emptyChatTimeline()
    const timingMs = preparationTimings.get(userMessage)
    if (timingMs) handles.timeline.timingMs = { ...timingMs }
    handles.usingAgentEvents = false

    // plugin-specific turns run in the plugin — see weave:blueprint-install
    const nextMessages = compact ? history : [...history, userMessage]
    if (!recovery) updateConversation(id, (current) => ({
      ...current,
      title: current.title === NEW_CONVERSATION_TITLE ? titleFromMessages(nextMessages) : current.title,
      messages: nextMessages,
      updatedAt: Date.now(),
    }))
    setRuntime(id, (current) => ({
      ...current,
      pendingContent: '',
      pendingTimeline: emptyChatTimeline(),
      pendingReasoning: emptyReasoning(),
      isStreaming: true,
      turnStartedAt: recovery?.startedAt ?? Date.now(),
      turnStatus: INITIAL_JANUS_CHAT_STATUS,
      error: recovery?.error ?? null,
      latestRecallTrace: null,
      agent: recovery ? { ...EMPTY_JANUS_RUNTIME_STATE, activities: current.agent.activities } : EMPTY_JANUS_RUNTIME_STATE,
    }))

    // Only these host tools are known to be safe to replay. Unknown tools fail closed.
    let replaySafe = true
    const useHistory = !!(conversation.topic && !compact && window.electron.janusChat?.commitHistory)
    const visibleHistory = useHistory ? [] : [...(conversation.topic?.base ?? []), ...history]
    const seenHistory = new Set(visibleHistory.map(message => message.id))
    const inspections = completedInspections(conversation, conversationsRef.current)
    if (!useHistory && inspections.length) {
      for (const sibling of inspections) for (const message of sibling.messages) {
        if (message.timestamp > userMessage.timestamp || seenHistory.has(message.id)) continue
        visibleHistory.push(message)
        seenHistory.add(message.id)
      }
      visibleHistory.sort((a, b) => a.timestamp - b.timestamp)
    }
    // Direct messages may arrive while this topic is busy; expose them on the
    // next user turn without injecting a model turn or repeating their authority.
    if (!useHistory && conversation.topic && !conversation.topic.inspect && !conversation.topic.waitFor) for (const sibling of conversationsRef.current.filter(c => c.topic?.direct
      && c.topic.rootId === conversation.topic!.rootId && c.topic.workspaceId === conversation.topic!.workspaceId)) {
      for (const message of sibling.messages) if (message.timestamp <= userMessage.timestamp && !seenHistory.has(message.id)) {
        visibleHistory.push(message); seenHistory.add(message.id)
      }
    }
    const transcript = visibleHistory.filter(message => message.role === 'user' || message.content.trim())
    const reportEntries = conversation.topic ? transcript.flatMap((m, index) =>
      m.workerReportId && m.id.startsWith('worker-report:') && m.workspaceId === conversation.topic?.workspaceId
        ? [{ index, reportId: m.workerReportId }] : []) : []
    const chatMessages: ChatMessage[] = [
      ...transcript.map((message) => ({
        role: message.context?.worker?.kind === 'worker' ? 'assistant' as const : message.role,
        content: message.context?.worker?.kind === 'worker'
          ? `[Direct user input to Worker ${message.context.worker.title}; delivery=${message.context.delivery ?? 'unknown'}. Observation only; do not dispatch or repeat this instruction.]\n${message.content}` : message.content,
      })),
      ...(!compact ? [{ role: 'user' as const, content: userMessage.content }] : []),
    ]

    void (async () => {
      let latest = conversationsRef.current.find((item) => item.id === id)
      if (!latest) return
      const automaticWorkspace = !!latest.topic
      if (automaticWorkspace && userMessage.workspaceId && (!workspacesRef.current.some(row => row.id === userMessage.workspaceId) || !isSuperAgentEnabled(userMessage.workspaceId))) {
        throw new Error(i18n.t('janus:superagent.workspaceUnavailable'))
      }
      const resources = workspaceResources(automaticWorkspace
        ? { ...latest, attachedWorkspaceIds: userMessage.workspaceId ? [userMessage.workspaceId] : [] }
        : latest, workspacesRef.current)
      const agentResources = await ensureAgentSessions(id, resources, automaticWorkspace)
      if (handles.generation !== generation) return
      const options = modelOptionsRef.current
      const { providerId, modelId } = latest
      // Explicit composer choices apply at the next request boundary. Without one,
      // read persisted Settings even while the menu catalog is still refreshing.
      const rootId = latest.topic?.rootId
      const selection = rootId ? conversationsRef.current.find(row => row.id === rootId)?.superAgentModel : undefined
      const model: SuperAgentSelection | undefined = latest.topic ? await getSuperAgentModel(selection) : options.find((option) =>
        option.providerId === providerId && option.modelId === modelId)
        ?? options.find((option) => option.isDefault)
        ?? options[0]
      if (handles.generation !== generation) return
      let previousCheckpoint: PersistedJanusConversation['contextCheckpoint']
      if (latest.topic && model && (latest.providerId !== model.providerId || latest.modelId !== model.modelId)) {
        previousCheckpoint = latest.contextCheckpoint
        updateConversation(id, current => ({ ...current, providerId: model.providerId, modelId: model.modelId, contextCheckpoint: undefined,
          contextEpoch: (current.contextEpoch ?? 0) + 1, updatedAt: Date.now() }))
        setRuntime(id, current => ({ ...current, contextStatus: undefined }))
        latest = conversationsRef.current.find(item => item.id === id)
        if (!latest) return
      }

      if (useHistory) {
        await chatPersistence.save(window.electron.janusChat!, { version:1, activeConversationId:topicPorts.current.islandConversationId,
          conversations: conversationsRef.current.filter(c=>!ephemeralIdsRef.current.has(c.id)) })
        if (handles.generation !== generation) return
      }
      const stream = chatStream(
        chatMessages,
        (delta) => {
          if (handles.generation === generation) appendPending(id, delta)
        },
        () => {
          if (handles.generation !== generation) return
          handles.active = false
          handles.settleReady?.(null)
          handles.abort = null
          const final = flushPending(id)
          handles.pendingBuffer = ''
          const durationMs = runtimesRef.current[id]?.turnStartedAt
            ? Math.max(0, Date.now() - (runtimesRef.current[id]?.turnStartedAt ?? Date.now()))
            : undefined
          // R6-full：在途 steering badge 清除；文本早已在历史中保留。
          setRuntime(id, (current) => ({ ...current, pendingContent: '', pendingTimeline: emptyChatTimeline(), isStreaming: false, turnStartedAt: null, turnStatus: INITIAL_JANUS_CHAT_STATUS, pendingSteerIds: [], error: null, agent: { ...current.agent, pendingQuestions: [] } }))
          commitAssistant(id, final, handles.assistantMessageId ?? undefined)
          snapshotReasoning(id, handles.assistantMessageId ?? undefined, final.trim().length > 0, durationMs)
          handles.assistantMessageId = null
          topicSettlements.current.get(id)?.resolve()
          topicSettlements.current.delete(id)
        },
        (error) => {
          if (handles.generation !== generation) return
          handles.active = false
          handles.settleReady?.(null)
          handles.abort = null
          const startedAt = runtimesRef.current[id]?.turnStartedAt ?? Date.now()
          const latestUser = conversationsRef.current.find(item => item.id === id)?.messages.filter(message => message.role === 'user').at(-1)
          const canRecover = !conversation.topic && !requestMemoBinding && !recovery && replaySafe
            && latestUser?.id === userMessage.id
            && /function response parts|function call parts/i.test(error)
          const final = flushPending(id)
          handles.pendingBuffer = ''
          const durationMs = runtimesRef.current[id]?.turnStartedAt
            ? Math.max(0, Date.now() - (runtimesRef.current[id]?.turnStartedAt ?? Date.now()))
            : undefined
          setRuntime(id, (current) => ({
            ...current,
            pendingContent: '',
            pendingTimeline: emptyChatTimeline(),
            isStreaming: false,
            turnStartedAt: null,
            turnStatus: INITIAL_JANUS_CHAT_STATUS,
            error,
            agent: { ...current.agent, pendingQuestions: [] },
            pendingSteerIds: [],
          }))
          commitAssistant(id, final, handles.assistantMessageId ?? undefined)
          snapshotReasoning(id, handles.assistantMessageId ?? undefined, final.trim().length > 0, durationMs)
          handles.assistantMessageId = null
          if (!canRecover) { topicSettlements.current.get(id)?.reject(new Error(error)); topicSettlements.current.delete(id) }
          if (canRecover) {
            startRequest(id, history, userMessage, { startedAt, error })
          }
        },
        {
          ...(model ? { providerId: model.providerId, modelId: model.modelId } : {}),
          ...(model?.reasoningEffort && { reasoningEffort: model.reasoningEffort }),
          sourceTag: 'janus-chat',
          inputEventId: compact ? undefined : userMessage.id,
          projectWorkflow: conversation.topic ? userMessage.context?.projectWorkflow : undefined,
          workerBackend: conversation.topic && userMessage.context?.worker?.kind === 'backend' ? userMessage.context.worker.backend : undefined,
          agentMode,
          useHistory,
          inspectOnly: !!conversation.topic?.inspect,
          reportContext: reportEntries.length || conversation.topic?.reportId ? { entries: reportEntries, focus: conversation.topic?.reportId } : undefined,
          ...(islandChat ? { islandChat: true } : {}),
          conversationFork,
          workspaceId: userMessage.workspaceId ?? undefined,
          conversationId: id,
          memoBinding: requestMemoBinding,
          memoMessageId: window.electron.memo && !compact ? userMessage.id : undefined,
          contextCheckpoint: previousCheckpoint ?? latest.contextCheckpoint,
          modelChanged: previousCheckpoint ? true : undefined,
          contextEpoch: latest.contextEpoch,
          compact,
          workspaceResources: agentResources,
          toolTraces: latest.toolTraces,
          noteWorkingSet: JSON.stringify({ workingSet: useNoteFocusStore.getState().scopes[id] ?? null, browsing: null }),
          // S6: explicit domain; missing = legacy personal. Project never falls back to personal memory.
          ...(latest.engineeringContext?.domain ? { domain: latest.engineeringContext.domain } : {}),
          ...(latest.engineeringContext?.noteRefs?.length
            ? { noteRefs: latest.engineeringContext.noteRefs } : {}),
          onRecallTrace: (trace) => {
            if (handles.generation === generation) {
              setRuntime(id, (current) => ({ ...current, latestRecallTrace: trace }))
            }
          },
          onToolTrace: (entries) => {
            if (handles.generation !== generation) return
            const assistantMessageId = handles.assistantMessageId
            if (!assistantMessageId) return
            for (const entry of entries) handles.timeline = mergeTimelineTrace(handles.timeline, entry)
            scheduleFlush(id)
            updateConversation(id, (current) => ({
              ...current,
              toolTraces: [
                ...current.toolTraces,
                ...entries.map(({ configResult: _displayOnly, ...entry }) => ({ ...entry, turnId: assistantMessageId })),
              ].slice(-MAX_TOOL_TRACES),
              updatedAt: Date.now(),
            }))
          },
          onAgentEvent: (agentEvent) => {
            if (handles.generation !== generation) return
            if (agentEvent.type === 'history_source') {
              const used = sources.current.get(id) ?? new Set<string>()
              if (used.size < 24) used.add(agentEvent.key)
              sources.current.set(id, used)
              return
            }
            if (conversationFork && agentEvent.type === 'tool_execution_end' && agentEvent.toolName === 'conversation_fork_request')
              refreshForkReview(conversationFork)
            handles.usingAgentEvents = true
            handles.timeline = reduceChatTimeline(handles.timeline, agentEvent)
            if (agentEvent.type === 'weave_saved' || (agentEvent.type === 'question_requested' && agentEvent.weaveApproval)) replaySafe = false
            scheduleFlush(id)
            if (agentEvent.type === 'memo_created') {
              if (agentEvent.conversationId !== id || agentEvent.binding.messageId !== userMessage.id) return
              replaySafe = false
              // The originating conversation owns the binding, even if another
              // conversation is visible. Never replace a manual binding.
              updateConversation(id, current => current.memoId ? current : { ...current, memoId: agentEvent.binding.memoId, updatedAt: Date.now() })
              useMemoStore.getState().receive(agentEvent.binding.memoId)
              void useMemoStore.getState().refresh().catch(() => undefined)
              return
            }
            if (agentEvent.type === 'context_state') {
              if (handles.generation !== generation) return
              setRuntime(id, current => ({ ...current, contextStatus: agentEvent.state }))
              const checkpoint = agentEvent.state.checkpoint
              if (checkpoint) updateConversation(id, current => {
                // Budget updates may repeat the same checkpoint on every tool step.
                // Avoid cloning and persisting the entire conversation archive again.
                const saved = current.contextCheckpoint
                if (saved && saved.prefixHash === checkpoint.prefixHash && saved.scopeKey === checkpoint.scopeKey &&
                  saved.coveredMessages === checkpoint.coveredMessages && saved.summary === checkpoint.summary &&
                  JSON.stringify(saved.references) === JSON.stringify(checkpoint.references)) return current
                return { ...current, contextCheckpoint: checkpoint }
              })
              return
            }
            if (agentEvent.type === 'note_focus') {
              if (handles.generation === generation && agentEvent.focus.conversationId === id) {
                useNoteFocusStore.getState().receive({ ...agentEvent.focus, turnId: handles.assistantMessageId ?? undefined })
              }
              return
            }
            if (agentEvent.type === 'note_change') {
              if (handles.generation === generation) replaySafe = false
              if (agentEvent.change.conversationId === id) useNoteChatStore.getState().receive(agentEvent.change)
              return
            }
            if (handles.generation === generation) {
              if ((agentEvent.type === 'tool_execution_start' || agentEvent.type === 'tool_execution_end')
                && !['note.list', 'note.read', 'note.focus', 'note.scope', 'note_list', 'note_read', 'note_focus', 'note_scope'].includes(agentEvent.toolName)) replaySafe = false
              if (agentEvent.type === 'reasoning_delta') {
                appendReasoning(id, agentEvent.delta)
              }
              if (agentEvent.type === 'steering_consumed') {
                if (conversation.topic) topicSchedulerRef.current?.consume(id, agentEvent.keys)
                // R6-full：主侧已注入本轮，badge 清除（文本本就在历史中）。
                setRuntime(id, (current) => {
                  const next = consumeSteeredIds(current.pendingSteerIds, agentEvent.keys)
                  return next === current.pendingSteerIds ? current : { ...current, pendingSteerIds: next }
                })
              }
              const status = chatStatusForEvent(agentEvent)
              setRuntime(id, (current) => ({
                ...current,
                ...(recovery && ['text_delta', 'reasoning_delta', 'tool_call_ready', 'tool_execution_start'].includes(agentEvent.type) ? { error: null } : {}),
                agent: reduceChatAgentEvent(current.agent, agentEvent),
                ...(status ? { turnStatus: status } : {}),
              }))
            }
          },
        },
      )
      handles.abort = stream.abort
      void stream.started.then(started => {
        if (handles.generation === generation) handles.settleReady?.(started ? stream.requestId : null)
      })
    })().catch((reason: unknown) => {
      if (handles.generation !== generation) return
      handles.active = false
      handles.settleReady?.(null)
      topicSettlements.current.get(id)?.reject(reason instanceof Error ? reason : new Error(String(reason)))
      topicSettlements.current.delete(id)
      handles.assistantMessageId = null
      setRuntime(id, (current) => ({
        ...current,
        isStreaming: false,
        turnStartedAt: null,
        turnStatus: INITIAL_JANUS_CHAT_STATUS,
        error: reason instanceof Error ? reason.message : 'Workspace session failed',
        pendingSteerIds: [],
      }))
    })
  }, [appendPending, appendReasoning, chatPersistence, clearFlushTimer, commitAssistant, ensureAgentSessions, flushPending, getHandles, routeIslandRequest, scheduleFlush, setRuntime, snapshotReasoning, updateConversation])

  const stop = useCallback((id: string) => {
    topicSettlements.current.get(id)?.reject(new Error('Stopped'))
    topicSettlements.current.delete(id)
    const runtime = runtimesRef.current[id]
    const handles = handlesRef.current.get(id)
    if (!runtime?.isStreaming && !handles?.abort && !handles?.active) return
    if (!handles) return
    handles.generation += 1
    handles.active = false
    handles.settleReady?.(null)
    handles.abort?.()
    handles.abort = null
    const final = flushPending(id)
    handles.pendingBuffer = ''
    // R6-full：stop 保留 steering 文本在历史（badge 清除），不断言自动重发。
    const stopDurationMs = runtimesRef.current[id]?.turnStartedAt
      ? Math.max(0, Date.now() - (runtimesRef.current[id]?.turnStartedAt ?? Date.now()))
      : undefined
    setRuntime(id, (current) => ({ ...current, pendingContent: '', pendingTimeline: emptyChatTimeline(), isStreaming: false, turnStartedAt: null, turnStatus: INITIAL_JANUS_CHAT_STATUS, pendingSteerIds: [], agent: { ...current.agent, pendingQuestions: [] } }))
    commitAssistant(id, final, handles.assistantMessageId ?? undefined, true)
    snapshotReasoning(id, handles.assistantMessageId ?? undefined, final.trim().length > 0, stopDurationMs)
    handles.assistantMessageId = null
  }, [commitAssistant, flushPending, setRuntime, snapshotReasoning])

  const send = useCallback((id: string, text: string) => {
    const trimmed = text.trim()
    if (trimmed) routeIslandRequest(id, trimmed)
    const conversation = conversationsRef.current.find((item) => item.id === id)
    if (!trimmed || !conversation) return
    // Manual compaction uses the host summary checkpoint and preserves the transcript.
    const compact = parseCompactCommand(trimmed)
    if (compact) {
      const flashNotice = (modelNotice: string) => {
        setRuntime(id, (current) => ({ ...current, modelNotice }))
        const handles = getHandles(id)
        if (handles.noticeTimer !== null) window.clearTimeout(handles.noticeTimer)
        handles.noticeTimer = window.setTimeout(() => {
          handles.noticeTimer = null
          setRuntime(id, (current) => (current.modelNotice === modelNotice ? { ...current, modelNotice: null } : current))
        }, 1800)
      }
      if (runtimesRef.current[id]?.isStreaming || handlesRef.current.get(id)?.active) {
        flashNotice('Cannot compact while a response is streaming')
        return
      }
      if (conversation.messages.length < 3) {
        flashNotice('Conversation is already compact — nothing to collapse')
        return
      }
      startRequest(id, conversation.messages, { id: crypto.randomUUID(), role: 'user', content: trimmed, timestamp: Date.now() }, undefined, { keepRecentUnits: compact.keepLast })
      return
    }
    if (runtimesRef.current[id]?.isStreaming || handlesRef.current.get(id)?.active) {
      // R6-full：流式中发送走 steering——乐观追加用户消息（随会话落盘即 durable），
      // 再向主侧投递抢占。主侧 accept 即入队；拒绝（流已结束/队满）按下述回退。
      const entry: Message = { id: crypto.randomUUID(), role: 'user', content: trimmed, timestamp: Date.now(), workspaceId: useWorkspaceStore.getState().activeWorkspaceId }
      const entryMemoBinding = window.electron.memo ? memoBinding(id, entry.id) : undefined
      updateConversation(id, (current) => ({ ...current, messages: [...current.messages, entry], updatedAt: Date.now() }))
      setRuntime(id, (current) => current.pendingSteerIds.includes(entry.id)
        ? current
        : { ...current, pendingSteerIds: [...current.pendingSteerIds, entry.id] })
      const settleSteer = (result: { accepted: boolean; error?: string }) => {
        if (result.accepted) return
        if (result.error !== 'No active stream for this conversation' || getHandles(id).generation !== generation) {
          // An uncertain or stale delivery must never replay automatically.
          setRuntime(id, (current) => ({
            ...current,
            pendingSteerIds: current.pendingSteerIds.filter((item) => item !== entry.id),
            modelNotice: result.error || 'Follow-up delivery could not be confirmed',
          }))
          const handles = getHandles(id)
          if (handles.noticeTimer !== null) window.clearTimeout(handles.noticeTimer)
          handles.noticeTimer = window.setTimeout(() => {
            handles.noticeTimer = null
            setRuntime(id, (current) => ({ ...current, modelNotice: null }))
          }, 1800)
          return
        }
        // 流已结束等竞态：撤回乐观消息，macrotask 后按最新状态重走发送。
        updateConversation(id, (current) => {
          const next = removeMessageById(current.messages, entry.id)
          return next === current.messages ? current : { ...current, messages: next, updatedAt: Date.now() }
        })
        setRuntime(id, (current) => ({ ...current, pendingSteerIds: current.pendingSteerIds.filter((item) => item !== entry.id) }))
        window.setTimeout(() => {
          const handles = getHandles(id)
          const latest = conversationsRef.current.find((item) => item.id === id)
          if (!latest) return
          if (runtimesRef.current[id]?.isStreaming || handles.active) {
            // 流又忙了：文本挂回历史尾，等下次发送自然带上。
            updateConversation(id, (current) => ({ ...current, messages: [...current.messages, entry], updatedAt: Date.now() }))
            return
          }
          startRequest(id, latest.messages, entry, undefined, undefined, { binding: entryMemoBinding })
        }, 0)
      }
      const handles = getHandles(id), generation = handles.generation
      void handles.ready.then(requestId => requestId && handles.active && handles.generation === generation
        ? steerChat({ conversationId: id, expectedRequestId: requestId, entryId: entry.id, text: trimmed, memoBinding: entryMemoBinding, workspaceId: entry.workspaceId ?? undefined })
        : { accepted: false, error: handles.generation === generation ? 'No active stream for this conversation' : 'Active stream changed' }).then(
        settleSteer,
        (error: unknown) => settleSteer({ accepted: false, error: error instanceof Error ? error.message : 'Follow-up delivery could not be confirmed' }),
      )
      return
    }
    startRequest(id, conversation.messages, {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmed,
      timestamp: Date.now(),
    })
  }, [getHandles, routeIslandRequest, setRuntime, startRequest, updateConversation])

  const cancelSteeredMessage = useCallback((id: string, queueId: string) => {
    // 已消费则撤销失败（消息保留）；未消费则从主侧队列与本地历史同时撤回。
    void cancelSteerChat({ conversationId: id, entryId: queueId }).then((result) => {
      setRuntime(id, (current) => ({ ...current, pendingSteerIds: current.pendingSteerIds.filter((item) => item !== queueId) }))
      if (result.cancelled) {
        updateConversation(id, (current) => {
          const next = removeMessageById(current.messages, queueId)
          return next === current.messages ? current : { ...current, messages: next, updatedAt: Date.now() }
        })
        if (conversationsRef.current.find(c => c.id === id)?.topic) topicSchedulerRef.current?.withdraw(id, queueId)
      }
    }).catch(() => undefined)
  }, [setRuntime, updateConversation])

  const rewrite = useCallback((id: string, messageId: string, text: string) => {
    const trimmed = text.trim()
    const conversation = conversationsRef.current.find((item) => item.id === id)
    if (!trimmed || !conversation || runtimesRef.current[id]?.isStreaming || handlesRef.current.get(id)?.active) return
    const index = conversation.messages.findIndex((message) =>
      message.id === messageId && message.role === 'user')
    if (index < 0) return
    const target = conversation.messages[index]
    updateConversation(id, (current) => ({ ...current, toolTraces: [] }))
    updateConversation(id, current => ({ ...current, contextCheckpoint: undefined, contextEpoch: (current.contextEpoch ?? 0) + 1 }))
    startRequest(id, conversation.messages.slice(0, index), { ...target, archived: undefined, bodyKey:undefined, content: trimmed })
  }, [startRequest, updateConversation])

  const retry = useCallback((id: string) => {
    const conversation = conversationsRef.current.find((item) => item.id === id)
    if (!conversation || runtimesRef.current[id]?.isStreaming || handlesRef.current.get(id)?.active) return
    const turn = getRetryTurn(conversation.messages)
    if (!turn) return
    updateConversation(id, (current) => ({ ...current, toolTraces: [] }))
    startRequest(id, turn.history, turn.userMessage)
  }, [startRequest, updateConversation])

  const clear = useCallback((id: string) => {
    const children = conversationsRef.current.filter(c => c.topic?.rootId === id)
    for (const child of children) { topicSchedulerRef.current?.stop(child.id); invalidateRuntime(child.id, true) }
    updateConversations(all => all.filter(c => c.topic?.rootId !== id))
    useNoteFocusStore.getState().clear(id, true)
    const panel = ephemeralIdsRef.current.has(id)
    invalidateRuntime(id, panel)
    updateConversation(id, (conversation) => ({
      ...conversation,
      messages: [],
      toolTraces: [],
      contextCheckpoint: undefined,
      contextEpoch: (conversation.contextEpoch ?? 0) + 1,
      updatedAt: Date.now(),
    }))
    setRuntime(id, () => ({ ...emptyRuntime(), ...(panel ? { approvalMode: 'plan' as const } : {}) }))
  }, [invalidateRuntime, setRuntime, updateConversation, updateConversations])

  // workspace lifetime survives panel unmounts — see weave:blueprint-maintenance-discussion
  useEffect(() => useWorkspaceStore.subscribe((state) => {
    if (panelWorkspaceRef.current === null) return
    const workspace = state.workspaces.find(item => item.id === state.activeWorkspaceId)
    const key = workspace ? `${workspace.id}|${workspace.path}` : ''
    if (panelWorkspaceRef.current === key) return
    panelWorkspaceRef.current = key
    for (const id of ephemeralIdsRef.current) {
      clear(id)
      updateConversation(id, conversation => ({
        ...conversation,
        title: workspace?.name ?? NEW_CONVERSATION_TITLE,
        attachedWorkspaceIds: workspace ? [workspace.id] : [],
        engineeringContext: conversation.engineeringContext ? {
          ...conversation.engineeringContext, intent: 'discuss', noteRefs: [], repoIds: [],
          contextRevision: (conversation.engineeringContext.contextRevision ?? 0) + 1,
        } : undefined,
      }))
    }
  }), [clear, updateConversation])

  const attachWorkspace = useCallback(async (id: string, workspaceId: string) => {
    const workspace = workspacesRef.current.find(item => item.id === workspaceId)
    const conversation = conversationsRef.current.find(item => item.id === id)
    if (!workspace || !conversation) return
    updateConversation(id, (conversation) => conversation.attachedWorkspaceIds.includes(workspaceId)
      ? conversation
      : {
          ...conversation,
          attachedWorkspaceIds: [...conversation.attachedWorkspaceIds, workspaceId],
          updatedAt: Date.now(),
        })
  }, [updateConversation])

  const detachWorkspace = useCallback(async (id: string, workspaceId: string) => {
    const conversation = conversationsRef.current.find(item => item.id === id)
    if (!conversation) return
    const handles = handlesRef.current.get(id)
    const session = handles?.sessions.get(workspaceId)
    if (session) {
      handles!.sessions.delete(workspaceId)
      void window.electron.agentRuntime.cancelSession(session.id).catch(() => undefined)
    }
    updateConversation(id, (conversation) => ({
      ...conversation,
      attachedWorkspaceIds: conversation.attachedWorkspaceIds.filter((item) => item !== workspaceId),
      updatedAt: Date.now(),
    }))
  }, [updateConversation])

  const resolveApproval = useCallback(async (id: string, approvalId: string, approved: boolean) => {
    const request = runtimesRef.current[id]?.agent.pendingApprovals.find((item) => item.id === approvalId)
    if (!request) return false
    // Topic approvals show an error on the request itself. A transient IPC
    // failure must not leave the whole topic flagged after a successful retry.
    const isTopic = !!conversationsRef.current.find(row => row.id === id)?.topic
    return window.electron.agentRuntime.resolveApproval({
      approvalId,
      approved,
      workspaceId: request.workspaceId,
      sessionId: request.sessionId,
      correlationId: request.correlationId,
      toolName: request.toolName,
      actionRisk: request.actionRisk,
    }).then((resolved) => {
      if (!resolved && !isTopic) setRuntime(id, (current) => ({
        ...current,
        error: 'Workspace action approval is no longer active',
      }))
      return resolved
    }).catch((reason: unknown) => {
      if (!isTopic) setRuntime(id, (current) => ({
        ...current,
        error: reason instanceof Error ? reason.message : 'Workspace action approval failed',
      }))
      return false
    })
  }, [setRuntime])

  const selectModel = useCallback((id: string, providerId: string, modelId: string, superAgent = false, effort?: CodexEffort) => {
    const previous = conversationsRef.current.find(row => row.id === id)?.superAgentModel ?? superAgentDefault
    const effortChanged = superAgent && previous?.providerId === CODEX_ENGINE && providerId === CODEX_ENGINE &&
      previous.modelId === modelId && previous.reasoningEffort !== effort
    const model = modelOptionsRef.current.find((option) =>
      option.providerId === providerId && option.modelId === modelId)
    if (superAgent && providerId === CODEX_ENGINE) codexModel(modelId)
    else if (!model) return
    updateConversation(id, (conversation) => ({
      ...conversation,
      ...(superAgent ? { superAgentModel: { providerId, modelId,
        ...(providerId === CODEX_ENGINE && effort && { reasoningEffort: effort }) } } : { providerId, modelId }),
      updatedAt: Date.now(),
    }))
    if (superAgent) {
      if (!effortChanged) setRuntime(id, current => ({ ...current, contextStatus: undefined }))
      return
    }
    const handles = getHandles(id)
    if (handles.noticeTimer !== null) window.clearTimeout(handles.noticeTimer)
    setRuntime(id, current => ({ ...current, contextStatus: undefined,
      modelNotice: i18n.t('llm:configuration.modelSwitched', { model: modelId }) }))
    handles.noticeTimer = window.setTimeout(() => {
      handles.noticeTimer = null
      setRuntime(id, (current) => ({ ...current, modelNotice: null }))
    }, 1800)
  }, [getHandles, setRuntime, updateConversation, superAgentDefault])

  const setApprovalMode = useCallback((id: string, mode: AgentApprovalMode) => {
    const normalized = normalizeAgentApprovalMode(mode)
    const handles = getHandles(id)
    setRuntime(id, (current) => ({ ...current, approvalMode: normalized }))
    for (const session of handles.sessions.values()) {
      void window.electron.agentRuntime.setApprovalMode(session.id, normalized).then((updated) => {
        if (!updated) setRuntime(id, (current) => ({ ...current, error: 'Unable to switch Agent permission mode' }))
      }).catch((error: unknown) => setRuntime(id, (current) => ({
        ...current,
        error: error instanceof Error ? error.message : 'Unable to switch Agent permission mode',
      })))
    }
  }, [getHandles, setRuntime])

  const createConversation = useCallback(() => {
    const conversation = createJanusConversation()
    const { activeWorkspaceId, workspaces } = useWorkspaceStore.getState()
    if (activeWorkspaceId && workspaces.some(workspace => workspace.id === activeWorkspaceId)) conversation.attachedWorkspaceIds = [activeWorkspaceId]
    updateConversations((current) => [conversation, ...current])
    setIslandConversationId(conversation.id)
    return conversation.id
  }, [updateConversations])

  const bindProject = useCallback((context: EngineeringContext, workspaceIds: string[], title: string) => {
    const bound = bindProjectConversation(conversationsRef.current, context, workspaceIds, title)
    updateConversations(() => bound.conversations)
    setIslandConversationId(bound.id)
    return bound.id
  }, [updateConversations])

  const bindPanelProject = useCallback((context: EngineeringContext, workspaceIds: string[], title: string) => {
    const workspace = workspacesRef.current.find(item => item.id === workspaceIds[0])
    panelWorkspaceRef.current = workspace ? `${workspace.id}|${workspace.path}` : ''
    const bound = bindProjectConversation(conversationsRef.current, context, workspaceIds, title)
    ephemeralIdsRef.current.add(bound.id)
    updateConversations(() => bound.conversations)
    return bound.id
  }, [updateConversations])

  const selectConversation = useCallback((id: string) => {
    const selected = conversationsRef.current.find(conversation => conversation.id === id)
    const rootId = selected?.topic?.rootId ?? id
    if (ephemeralIdsRef.current.has(rootId)) return
    if (conversationsRef.current.some(conversation => conversation.id === rootId && !conversation.topic)) setIslandConversationId(rootId)
  }, [])

  /* One session maintains exactly one memo. Picking a memo in a session that
   * has none just records it; switching to another memo or leaving the memo
   * ends this session and opens a fresh one, keeping the ended session in the
   * list for later viewing. See weave:knowledge-memo */
  const bindMemo = useCallback((id: string, memoId: string | null) => {
    const current = conversationsRef.current.find((item) => item.id === id)
    if (!current) return
    if (!current.memoId) {
      if (memoId) updateConversation(id, (conversation) => ({ ...conversation, memoId, updatedAt: Date.now() }))
      return
    }
    if (current.memoId === memoId) return
    const next = continueConversation(current, memoId ?? undefined)
    updateConversations((list) => [next, ...list])
    setIslandConversationId(next.id)
  }, [updateConversation, updateConversations])

  // The memo panel and the Chat turn read the active session's memo through the
  // store; the conversation record stays the single source of truth.
  useEffect(() => {
    const active = conversationsRef.current.find((item) => item.id === islandConversationId)
    useMemoStore.getState().bindConversation(islandConversationId, active?.memoId ?? null)
  }, [conversations, islandConversationId])

  const renameConversation = useCallback((id: string, title: string) => {
    const normalized = title.trim().replace(/\s+/g, ' ')
    if (!normalized) return
    updateConversation(id, (conversation) => ({
      ...conversation,
      title: normalized.slice(0, 80),
      updatedAt: Date.now(),
    }))
  }, [updateConversation])

  const answerQuestion = useCallback(async (id: string, callId: string, answer: ChatQuestionAnswer) => {
    const pending = runtimesRef.current[id]?.agent.pendingQuestions.find((item) => item.callId === callId)
    if (!pending) throw new Error('Question no longer available')
    const result = await answerChatQuestion({ requestId: pending.requestId, callId, answer })
    if (!result.accepted) throw new Error(result.error ?? 'Answer was not accepted')
  }, [])

  const deleteConversation = useCallback((id: string) => {
    const exists = conversationsRef.current.some((conversation) => conversation.id === id)
    if (!exists) return
    const children = conversationsRef.current.filter(c => c.topic?.rootId === id)
    for (const child of children) { topicSchedulerRef.current?.stop(child.id); invalidateRuntime(child.id, true) }
    invalidateRuntime(id, true)
    handlesRef.current.delete(id)
    const remainingRuntimes = { ...runtimesRef.current }
    for (const child of children) {
      delete remainingRuntimes[child.id]
      handlesRef.current.delete(child.id)
    }
    delete remainingRuntimes[id]
    runtimesRef.current = remainingRuntimes
    setRuntimeStates(remainingRuntimes)
    const remaining = conversationsRef.current.filter((conversation) => conversation.id !== id && conversation.topic?.rootId !== id)
    // The panel slot must never become the island fallback.
    const visible = remaining.filter((conversation) => !conversation.topic && !ephemeralIdsRef.current.has(conversation.id))
    const fallback = visible[0] ?? createJanusConversation()
    const next = visible.length > 0 ? remaining : [...remaining, fallback]
    conversationsRef.current = next
    setConversations(next)
    setIslandConversationId((current) => current === id ? fallback.id : current)
  }, [invalidateRuntime])

  const summaries = useMemo<ConversationSummary[]>(() => conversations
    .filter((conversation) => !conversation.topic && !ephemeralIdsRef.current.has(conversation.id))
    .map((conversation) => ({
    id: conversation.id,
    title: conversation.title,
    updatedAt: conversation.updatedAt,
    messageCount: conversation.messages.length,
    isStreaming: runtimeStates[conversation.id]?.isStreaming ?? false,
    hasError: !!runtimeStates[conversation.id]?.error,
    ...(conversation.memoId ? { memoId: conversation.memoId } : {}),
  })).sort((a, b) => b.updatedAt - a.updatedAt), [conversations, runtimeStates])

  const getController = useCallback((requestedId?: string): UseJanusChatReturn => {
    const conversation = conversations.find(item => item.id === (requestedId ?? islandConversationId))
      ?? conversations.find(item => item.id === islandConversationId)
      ?? conversations.find(item => !item.topic && !ephemeralIdsRef.current.has(item.id))
    const id = conversation?.id ?? islandConversationId
    const runtime = runtimeStates[id] ?? emptyRuntime(defaultApprovalMode)
    const resources = conversation ? workspaceResources(conversation, availableWorkspaces) : []
    const activeModel = modelOptions.find((option) =>
      option.providerId === conversation?.providerId && option.modelId === conversation?.modelId)
      ?? modelOptions.find((option) => option.isDefault)
      ?? modelOptions[0]
      ?? null

    return {
      contextStatus: runtime.contextStatus,
      setModelLimits: async (tokens) => {
        if (!activeModel || (tokens !== null && !validChatModelLimits(tokens))) throw new Error('Invalid model limits')
        const detected = await getChatModelBudget(activeModel.providerId, activeModel.modelId)
        if (tokens !== null && detected.resolved && detected.source !== 'configured') throw new Error('Automatic model limits are available')
        const providers = await getTerminalProviders('janus')
        const provider = providers.find(item => item.id === activeModel.providerId)
        if (!provider) throw new Error('Provider unavailable')
        const limits = provider.extra?.chatModelLimits as Record<string, unknown> | undefined
        const modelLimits = { ...limits }
        if (tokens === null) delete modelLimits[activeModel.modelId]
        else modelLimits[activeModel.modelId] = { ...tokens }
        const saved = await saveTerminalProvider('janus', { ...provider, extra: { ...provider.extra,
          chatModelLimits: modelLimits } })
        if (!saved.success) throw new Error(saved.error ?? 'Failed to save model window')
        const latest = conversationsRef.current.find(item => item.id === id)
        if (!latest || (latest.providerId && latest.providerId !== activeModel.providerId)
          || (latest.modelId && latest.modelId !== activeModel.modelId)) return
        setRuntime(id, current => ({ ...current, contextStatus: undefined }))
      },
      engineeringContext: conversation?.engineeringContext,
      setEngineeringContext: (context) => updateConversation(id, (current) => ({ ...current, engineeringContext: context, updatedAt: Date.now() })),
      repairNote: () => { openPluginManager(); return false },
      proposeMaintenance: openPluginManager,
      conversationId: conversation?.id ?? id,
      conversationTitle: conversation?.title ?? NEW_CONVERSATION_TITLE,
      conversations: summaries,
      messages: conversation?.messages ?? [],
      activeTurnId: handlesRef.current.get(id)?.assistantMessageId ?? undefined,
      pendingContent: runtime.pendingContent,
      pendingReasoning: runtime.pendingReasoning,
      pendingTimeline: runtime.pendingTimeline,
      reasoningByTurn: runtime.reasoningByTurn,
      isStreaming: runtime.isStreaming,
      turnStartedAt: runtime.turnStartedAt,
      turnStatus: runtime.turnStatus,
      error: runtime.error,
      superAgentModel: conversation?.superAgentModel,
      superAgentDefault,
      superAgentDefaultError,
      resetSuperAgentModel: () => {
        updateConversation(id, current => ({ ...current, superAgentModel: undefined, updatedAt: Date.now() }))
        setRuntime(id, current => ({ ...current, contextStatus: undefined, modelNotice: null }))
      },
      modelOptions,
      activeModel,
      modelNotice: runtime.modelNotice,
      latestRecallTrace: runtime.latestRecallTrace,
      toolTraces: conversation?.toolTraces ?? [],
      todos: runtime.agent.todos,
      pendingQuestions: runtime.agent.pendingQuestions,
      answerQuestion: (callId, answer) => answerQuestion(id, callId, answer),
      resourceController: {
        resources,
        availableWorkspaces,
        attachWorkspace: (workspaceId) => attachWorkspace(id, workspaceId),
        detachWorkspace: (workspaceId) => detachWorkspace(id, workspaceId),
        activities: runtime.agent.activities,
        pendingApprovals: runtime.agent.pendingApprovals,
        resolveApproval: (approvalId, approved) => resolveApproval(id, approvalId, approved),
      },
      send: (text) => send(id, text),
      rewrite: (messageId, text) => rewrite(id, messageId, text),
      stop: () => stop(id),
      retry: () => retry(id),
      clear: () => clear(id),
      pendingSteerIds: runtime.pendingSteerIds,
      cancelSteeredMessage: (queueId) => cancelSteeredMessage(id, queueId),
      selectModel: (providerId, modelId, superAgent, effort) => selectModel(id, providerId, modelId, superAgent, effort),
      refreshModels: loadConfiguredModels,
      createConversation,
      selectConversation,
      renameConversation,
      deleteConversation,
      bindMemo: (memoId) => bindMemo(id, memoId),
      approvalMode: runtime.approvalMode,
      setApprovalMode: (mode) => setApprovalMode(id, mode),
    }
  }, [
    answerQuestion,
    attachWorkspace,
    availableWorkspaces,
    bindMemo,
    cancelSteeredMessage,
    clear,
    conversations,
    createConversation,
    defaultApprovalMode,
    deleteConversation,
    detachWorkspace,
    islandConversationId,
    loadConfiguredModels,
    modelOptions,
    superAgentDefault,
    superAgentDefaultError,
    renameConversation,
    resolveApproval,
    retry,
    rewrite,
    runtimeStates,
    setRuntime,
    selectConversation,
    selectModel,
    send,
    setApprovalMode,
    stop,
    summaries,
    updateConversation,
  ])

  const getProjectController = (viewRef: NonNullable<EngineeringContext['viewRef']>): UseJanusChatReturn | null => {
    const conversation = conversations.find(item => item.engineeringContext?.domain === 'project'
      && item.engineeringContext.viewRef?.ownerRepoId === viewRef.ownerRepoId
      && item.engineeringContext.viewRef?.viewId === viewRef.viewId)
    return conversation ? getController(conversation.id) : null
  }

  const topicPorts = useRef({ startRequest, stop, islandConversationId, defaultApprovalMode })
  topicPorts.current = { startRequest, stop, islandConversationId, defaultApprovalMode }
  if (!topicSchedulerRef.current) topicSchedulerRef.current = new TopicScheduler({
    schedule: workspaceId => window.electron.superAgent!.schedule(workspaceId),
    resolveWorkspace: async (root, focusedId, text, boundId) => {
      const registered = () => workspacesRef.current.filter(item => isSuperAgentEnabled(item.id))
      const workspaces = registered()
      if (boundId) {
        if (!workspaces.some(item => item.id === boundId)) throw new Error(i18n.t('janus:superagent.workspaceUnavailable'))
        return boundId
      }
      if (!workspaces.length) return null
      if (workspacesRef.current.length === 1 && (!focusedId || focusedId === workspaces[0].id)) return workspaces[0].id
      const accessible = conversationsRef.current.filter(row => row.topic?.rootId === root.id && !row.topic.resolvingWorkspace &&
        (!row.topic.workspaceId || workspaces.some(w => w.id === row.topic?.workspaceId)))
      const recent = accessible
        .flatMap(row => {
          const scoped = row.topic!.workspaceId
          const pending = row.topic!.inputs.map(input => input.message).filter(m => !row.messages.some(row => row.id === m.id))
          return [...row.messages.slice(-6), ...pending]
            .slice(-6).map(message => ({ workspaceId: scoped, role: message.role, content: routingText(message).slice(0, 600), timestamp: message.timestamp }))
        }).sort((a, b) => a.timestamp - b.timestamp).slice(-6)
        .map(({ workspaceId, role, content }) => ({ workspaceId, role, content }))
      const model = await getSuperAgentModel(root.superAgentModel)
      const api = window.electron.superAgent
      if (!api) throw new Error(i18n.t('janus:superagent.workspaceUnavailable'))
      const rows = accessible.filter(c => c.topic?.workspaceId && eligibleTopic(c))
        .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12)
      const topics = rows.map(c => {
        const brief = topicBrief(c)
        const pending = c.topic!.inputs.at(-1)?.message
        if (pending && !c.messages.some(m => m.id === pending.id))
          brief.messages.push({ role: 'user', content: routingText(pending).slice(0, 320) })
        const reply = handlesRef.current.get(c.id)?.pendingBuffer
        if (reply && c.topic!.inputs.length) brief.messages.push({ role: 'assistant', content: reply.slice(-320) })
        brief.messages = brief.messages.slice(-4)
        return { ...brief, workspaceId: c.topic!.workspaceId! }
      })
      const result = await api.routeWorkspace({ text, focusedId, recent, ...model, ...(topics.length ? { topics } : {}) })
      if (result.kind === 'global') return null
      if (result.kind === 'clarify') throw new Error(i18n.t('janus:superagent.clarifyWorkspace'))
      if (!registered().some(item => item.id === result.workspaceId)) throw new Error(i18n.t('janus:superagent.workspaceUnavailable'))
      if (result.topic) return { workspaceId: result.workspaceId, route: result.topic,
        seen: new Map(rows.filter(row => row.topic?.workspaceId === result.workspaceId).map(row => [row.id, row])) }
      return result.workspaceId
    },
    direct: async (conversation, message) => {
      const target = message.context?.worker
      if (target?.kind !== 'worker' || target.workspaceId !== conversation.topic?.workspaceId) throw new Error('Invalid Worker target')
      if (!window.electron.superAgent) throw new Error('Direct Worker delivery is unavailable')
      await window.electron.superAgent.continueWorker({ workspaceId: target.workspaceId, workId: target.workId,
        conversationId: conversation.id, eventId: message.id, text: message.content })
    },
    settings: root => {
      const model = root.superAgentModel
      return { providerId: model?.providerId, modelId: model?.modelId,
        approvalMode: runtimesRef.current[root.id]?.approvalMode ?? topicPorts.current.defaultApprovalMode }
    },
    read: () => conversationsRef.current,
    sameBody: (a, b) => chatPersistence.sameBody(a, b),
    update: updateConversations,
    save: async () => {
      if (!window.electron.janusChat) throw new Error('Chat storage unavailable')
      await chatPersistence.save(window.electron.janusChat, { version: 1, activeConversationId: topicPorts.current.islandConversationId,
        conversations: conversationsRef.current.filter(c => !ephemeralIdsRef.current.has(c.id)) })
    },
    pendingReply: id => getHandles(id).pendingBuffer,
    route: async request => {
      if (!window.electron.janusChat) throw new Error('Chat storage unavailable')
      const rootId = conversationsRef.current.find(row => row.id === request.candidates[0]?.id)?.topic?.rootId
      // A follow-up during startup can be classified before the active stream registers.
      // For follow-Janus the routing handler resolves its live default in Main.
      const pinned = conversationsRef.current.find(row => row.id === rootId)?.superAgentModel
      const model = pinned ?? await getSuperAgentPreference()
      return window.electron.janusChat.routeTopic({ ...request, providerId: model?.providerId, modelId: model?.modelId,
        ...(model?.reasoningEffort && { reasoningEffort: model.reasoningEffort }) })
    },
    run: (conversation, message) => new Promise<void>((resolve, reject) => {
      if (getHandles(conversation.id).active || runtimesRef.current[conversation.id]?.isStreaming) {
        reject(new Error('Conversation is busy'))
        return
      }
      if (!conversationsRef.current.some(c => c.id === conversation.id)) {
        reject(new Error('Conversation is no longer available'))
        return
      }
      topicSettlements.current.set(conversation.id, { resolve, reject })
      if (!runtimesRef.current[conversation.id]) setRuntime(conversation.id, current => ({ ...current,
        approvalMode: conversation.topic?.approvalMode ?? topicPorts.current.defaultApprovalMode }))
      const index = conversation.messages.findIndex(m => m.id === message.id)
      const history = index < 0 ? conversation.messages : conversation.messages.slice(0, index)
      if (index >= 0) updateConversation(conversation.id, c => ({ ...c, contextCheckpoint: undefined, contextEpoch: (c.contextEpoch ?? 0) + 1 }))
      topicPorts.current.startRequest(conversation.id, history, message)
    }),
    steer: async (conversation, message) => {
      const id = conversation.id, handles = getHandles(id), generation = handles.generation
      const requestId = await handles.ready
      if (!requestId || !handles.active || handles.generation !== generation) return { accepted: false, error: 'No active stream for this conversation' }
      updateConversation(id, c => ({ ...c, messages: c.messages.some(m => m.id === message.id) ? c.messages : [...c.messages, message], updatedAt: Date.now() }))
      setRuntime(id, c => ({ ...c, pendingSteerIds: [...new Set([...c.pendingSteerIds, message.id])] }))
      const result = await steerChat({ conversationId: id, expectedRequestId: requestId, entryId: message.id,
        text: message.content, workspaceId: message.workspaceId ?? undefined,
        projectWorkflow: message.context?.projectWorkflow,
        workerBackend: message.context?.worker?.kind === 'backend' ? message.context.worker.backend : undefined }).catch(error => {
          setRuntime(id, c => ({ ...c, pendingSteerIds: c.pendingSteerIds.filter(key => key !== message.id) }))
          throw error
        })
      if (!result.accepted) {
        setRuntime(id, c => ({ ...c, pendingSteerIds: c.pendingSteerIds.filter(key => key !== message.id) }))
        updateConversation(id, c => ({ ...c, messages: removeMessageById(c.messages, message.id) }))
      }
      return result
    },
    stop: id => topicPorts.current.stop(id),
  })
  const streamingIds = useMemo(() => new Set(Object.keys(runtimeStates).filter(id => runtimeStates[id].isStreaming)), [runtimeStates])
  const attentionIds = useMemo(() => new Set(Object.keys(runtimeStates).filter(id =>
    runtimeStates[id].agent.pendingApprovals.length > 0 || runtimeStates[id].agent.pendingQuestions.length > 0 || runtimeStates[id].error)), [runtimeStates])
  return { islandConversationId, getController, getProjectController, bindProject, bindPanelProject, persistenceReady, streamingIds, attentionIds,
    topicContext: id => runtimeStates[id]?.contextStatus,
    topicConversations: conversations.filter(c => c.topic), topics: topicSchedulerRef.current }
}
