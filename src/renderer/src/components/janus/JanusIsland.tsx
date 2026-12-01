import { ScrollArea } from '@janusx/ui'
import { lazy, Suspense, useState, useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { isSuperAgentEnabled } from '@/lib/superagent-plugin'
import { Download, X } from 'lucide-react'
import { openExtensionView } from '@/extensions/workbench'
import { useI18n } from '@/i18n/useI18n'
import { JanusCompanion, JanusDockBackplate, JanusWorkspaceHint, type CompanionPose } from './JanusCompanion'
import { JanusQuickAsk } from './JanusQuickAsk'
import { askAboutChange, gitReviewDragType, useJanusGitReview } from '@/stores/janus-git-review'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useIslandGesture } from './useIslandGesture'
import { useJanusGaze, type JanusGazeControls } from './useJanusGaze'
import { useIslandSpeak, type IslandSpeakControls } from './useIslandSpeak'
import { IslandNotificationCenter, notificationClock } from './IslandNotificationCenter'
import { useJanusState } from './useJanusState'
import { formatKnowledgeMatch } from './islandKnowledgePeek'
import {
  assembleNotifications,
  capsuleTier,
  EMPTY_CAPSULE_NOTIFICATION_ID,
  isEmptyCapsuleRequested,
  knowledgeNotification,
  memoryNotification,
  notificationActionLabelKey,
  notificationKickerKey,
  productNotification,
  topNotification,
  type IslandNotificationActionId,
} from './islandNotifications'
import { JanusIslandExpandedShell } from './JanusIslandExpandedShell'
import { pluginRequest, usePluginSnapshot } from '@/extensions/plugin-runtime'
import { pluginIslandNotifications, PluginIslandPreview } from '@/extensions/plugin-island'
import '@/extensions/plugin-surfaces.css'
import { useExtensionViews } from '@/extensions/react'
import { openPluginManager } from '@/extensions/plugin-configuration-navigation'
import { useIslandStore } from '@/stores/island'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useWorkspaceStore } from '@/stores/workspace'
import { revealSuperAgentWorkers } from '@/lib/superagent-navigation'
import { getActiveScopePath, getScopePathForWorkspace, loadWorkspaceFileTree } from '@/features/workspace/actions'
import { useAutomationIslandLayout } from '../automations/useAutomationIslandLayout'
import { useAutomationsStore, subscribeAutomations, openAutomationRun } from '@/stores/automations'
import { automationNotification } from './islandNotifications'
import { useBrowserOcclusionStore } from '@/stores/browser-occlusion'
import { useOutsidePress } from '@/hooks/useOutsidePress'
import {
  JanusAuxiliaryIsland,
  type JanusAuxiliaryModuleDescriptor,
  type JanusAuxiliaryModuleType,
} from './JanusAuxiliaryIsland'
import type { AgentWorkState } from '../../../../shared/roundtable/events'

/** i18n keys for the six card states shown in the agent-result eyebrow. */
const ROUNDTABLE_CARD_STATUS_KEYS: Record<AgentWorkState, string> = {
  queued: 'janus:roundtable.cardDetail.status.queued',
  working: 'janus:roundtable.cardDetail.status.working',
  completed: 'janus:roundtable.cardDetail.status.completed',
  failed: 'janus:roundtable.cardDetail.status.failed',
  'awaiting-input': 'janus:roundtable.cardDetail.status.awaitingInput',
  cancelled: 'janus:roundtable.cardDetail.status.cancelled',
}
import { faceClass } from './janusIslandRuntime'
import { ISLAND_CHAT_ONLY } from './janusIslandTypes'

import { roundtablePluginEnabled } from '../../../../shared/roundtable/plugin'
import { PERSONAL_PROFILE_PLUGIN, PROFILE_WORKBENCH } from '../../../../shared/personal-profile-plugin'
import type { JanusExpandedView, JanusIslandProps } from './janusIslandTypes'
import type { RoundtableState } from '../../../../shared/roundtable/events'
import type { RoundtableToolCall } from './agentWorkProjection'
import { useProjectRunning } from './useProjectRunning'
import { useIslandPresence } from '../island/islandMotion'
import { useAuxiliaryIslandLayout } from './useAuxiliaryIslandLayout'

const RoundtableMeetingMinutes = lazy(() => import('./JanusRoundtableParchment').then(module => ({ default: module.RoundtableMeetingMinutes })))
const JanusRoundtableQuestions = lazy(() => import('./JanusRoundtableQuestions').then(module => ({ default: module.JanusRoundtableQuestions })))

export function JanusIsland({
  dockHost = typeof document !== 'undefined' ? document.body : null,
  stage = 'collapsed',
  onSingleActivate,
  onDoubleActivate,
  onDismiss,
  messages,
  pendingContent,
  isStreaming,
  error,
  modelOptions,
  activeModel,
  modelNotice,
  onChatSelectModel,
  onChatSend,
  onChatRewrite,
  onChatStop,
  onChatRetry,
  onChatClear,
  conversationController = null,
  resourceController,
  toolTraces = [],
  knowledgeTrace = null,
  knowledgePeekActive = false,
  knowledgePeekEmpty = false,
  productNotice = null,
  onOpenProductFile,
}: JanusIslandProps) {
  const { t } = useI18n(['janus', 'git'])
  const automationNotices = useAutomationsStore(state => state.notices)
  const workerNotices = useSuperAgentUIStore(state => state.notices)
  const workspaces = useWorkspaceStore(state => state.workspaces)
  const removedAutomations = useAutomationsStore(state => state.removedIds)
  useEffect(subscribeAutomations, [])
  const { mode, workspaceGlance, activeWorkspace, hasRunning } = useJanusState()
  const { janusRunning } = useProjectRunning(activeWorkspace)
  const eyeContainerRef = useRef<HTMLDivElement>(null)
  const shellRef = useRef<HTMLDivElement | null>(null)
  const automationLayout = useIslandStore(state => state.companionToolId === 'automations' || (state.companionToolId === 'memo' && state.automationLocked))
  const [view, setStoredView] = useState<JanusExpandedView>('chat')
  const companionVeil = useAutomationIslandLayout(shellRef, stage === 'expanded' && view === 'chat' && automationLayout)
  const pluginSnapshot = usePluginSnapshot()
  const roundtableEnabled = roundtablePluginEnabled(pluginSnapshot)
  const setView = useCallback((next: JanusExpandedView) => {
    setStoredView(ISLAND_CHAT_ONLY && !(next === 'roundtable' && roundtableEnabled) ? 'chat' : next)
  }, [roundtableEnabled])
  const hostCovered = useBrowserOcclusionStore(s => s.count > 0)
  const pluginViews = useExtensionViews()
  const pluginViewRequest = useIslandStore(s => s.pluginViewRequest)
  const lastPluginRequest = useRef(0)
  const [pluginActionFailure, setPluginActionFailure] = useState('')
  useEffect(() => {
    if (pluginViewRequest && pluginViewRequest.sequence !== lastPluginRequest.current && pluginViews.some(view => view.id === pluginViewRequest.viewId && view.location === 'island')) {
      lastPluginRequest.current = pluginViewRequest.sequence; setView(pluginViewRequest.viewId)
    }
  }, [pluginViewRequest, pluginViews, setView])
  useEffect(() => {
    useIslandStore.setState({ activePluginViewId: stage === 'expanded' && view.startsWith('extension:') ? view as `extension:${string}/${string}` : null })
  }, [stage, view])
  useEffect(() => {
    if (view.startsWith('extension:') && !pluginViews.some(item => item.id === view && item.location === 'island')) setView('monitor')
  }, [view, pluginViews, setView])

  const chatLoading = isStreaming || pendingContent.length > 0
  // P4 通知中心展开态（island 整体纵向变大；非 stage）
  const [notifOpen, setNotifOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [faceFocused, setFaceFocused] = useState(false)
  const [nodding, setNodding] = useState(false)
  const nodTimer = useRef<ReturnType<typeof setTimeout>>()
  const nod = useCallback(() => {
    clearTimeout(nodTimer.current)
    setNodding(true)
    nodTimer.current = setTimeout(() => setNodding(false), 520)
  }, [])
  useEffect(() => () => clearTimeout(nodTimer.current), [])
  const reviewSource = useJanusGitReview(state => state.source)
  const reviewAnswer = useJanusGitReview(state => state.answer)
  const receiving = useJanusGitReview(state => state.dragging)
  const reviewDirection = useJanusGitReview(state => state.direction)
  useEffect(() => { if (reviewAnswer?.status === 'answered') nod() }, [reviewAnswer, nod])
  useBrowserOcclusion(stage === 'collapsed' && (quickOpen || notifOpen), 'workspace')
  const focusCompanion = useCallback(() =>
    shellRef.current?.querySelector<HTMLElement>('.janus-island')?.focus({ preventScroll: true }), [])
  const closeQuick = useCallback(() => {
    setQuickOpen(false)
    focusCompanion()
  }, [focusCompanion])
  useOutsidePress(quickOpen && !hostCovered, target => Boolean(shellRef.current?.contains(target)), () => setQuickOpen(false))
  useEffect(() => {
    if (!quickOpen) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopImmediatePropagation()
      closeQuick()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [quickOpen, closeQuick])
  useEffect(() => { setQuickOpen(false) }, [activeWorkspace?.id, stage, hostCovered])

  const [trayOpen, setTrayOpen] = useState(false)
  const [selectedNoticeKey, setSelectedNoticeKey] = useState<string | null>(null)
  const notificationOpenerRef = useRef<HTMLElement | null>(null)

  // Legacy: the expanded island no longer drags, so a persisted offset from an
  // earlier build is dead state. Drop it once instead of leaving it behind.
  useEffect(() => {
    try {
      window.localStorage.removeItem('janus:island-drag-offset')
      window.localStorage.removeItem('janus:island-chat-pinned')
    } catch {
      /* persistence is best-effort */
    }
  }, [])
  const [parchmentOpen, setParchmentOpen] = useState(false)
  const [auxiliaryModule, setAuxiliaryModule] = useState<JanusAuxiliaryModuleType | null>(null)
  const [activeAgentCard, setActiveAgentCard] = useState<import('../../../../shared/roundtable/events').AgentResultCard | null>(null)
  const [roundtableState, setRoundtableState] = useState<RoundtableState | null>(null)
  const [roundtableToolCalls, setRoundtableToolCalls] = useState<RoundtableToolCall[]>([])
  const auxiliaryPresence = useIslandPresence(stage === 'expanded' && view === 'roundtable' && auxiliaryModule !== null)
  const lastAuxiliaryModule = useRef(auxiliaryModule)
  if (auxiliaryModule) lastAuxiliaryModule.current = auxiliaryModule
  const displayedAuxiliary = auxiliaryPresence.present ? auxiliaryModule ?? lastAuxiliaryModule.current : null
  const auxiliaryLayout = useAuxiliaryIslandLayout(shellRef, auxiliaryPresence.present, !auxiliaryModule || stage !== 'expanded' || view !== 'roundtable')
  const auxiliaryOpener = useRef<Element | null>(null)
  const openAuxiliary = (module: JanusAuxiliaryModuleType) => {
    if (!auxiliaryPresence.present) auxiliaryOpener.current = document.activeElement
    setAuxiliaryModule(module)
  }
  // Parchment detail export (mid-meeting DRAFT or ended FINAL). Read-only
  // snapshot: never advances the round or ends the meeting.
  const [parchmentExportBusy, setParchmentExportBusy] = useState(false)
  const [parchmentExportNotice, setParchmentExportNotice] = useState<string | null>(null)

  const handleParchmentExport = useCallback(async () => {
    const state = roundtableState
    if (!state?.sessionId || state.phase === 'idle' || state.phase === 'running' || parchmentExportBusy) return
    setParchmentExportBusy(true)
    setParchmentExportNotice(null)
    try {
      const { buildRoundtableFilename, fetchRoundtableMarkdown, saveMarkdownViaDialog, withDraftWatermark } = await import('./roundtableExport')
      const raw = await fetchRoundtableMarkdown(state.sessionId)
      const markdown = state.phase === 'ended' ? raw : withDraftWatermark(raw, state.roundNumber)
      const outcome = await saveMarkdownViaDialog(buildRoundtableFilename(state), markdown)
      setParchmentExportNotice(outcome === 'saved' ? 'saved' : 'canceled')
    } catch {
      setParchmentExportNotice('error')
    } finally {
      setParchmentExportBusy(false)
    }
  }, [roundtableState, parchmentExportBusy])

  const handleParchmentCopy = useCallback(async () => {
    const state = roundtableState
    if (!state?.sessionId || parchmentExportBusy) return
    setParchmentExportBusy(true)
    setParchmentExportNotice(null)
    try {
      const { copyTextToClipboard, fetchRoundtableMarkdown, withDraftWatermark } = await import('./roundtableExport')
      const raw = await fetchRoundtableMarkdown(state.sessionId)
      await copyTextToClipboard(state.phase === 'ended' ? raw : withDraftWatermark(raw, state.roundNumber))
      setParchmentExportNotice('copied')
    } catch {
      setParchmentExportNotice('error')
    } finally {
      setParchmentExportBusy(false)
    }
  }, [roundtableState, parchmentExportBusy])

  // Ending a meeting clears the dialog (pane reports null): drop the detail
  // island and its card/parchment state so no stale session stays visible.
  useEffect(() => {
    if (roundtableState) return
    setActiveAgentCard(null)
    setAuxiliaryModule((module) => (module === 'agent-result' || module === 'roundtable-parchment' || module === 'roundtable-questions' ? null : module))
    setParchmentOpen(false)
  }, [roundtableState])
  const personaEnabled = pluginSnapshot.plugins.some(plugin => plugin.manifest.id === PERSONAL_PROFILE_PLUGIN && plugin.enabled && plugin.state !== 'error')
  useEffect(() => {
    if (!roundtableEnabled && view === 'roundtable') setView('chat')
    if (view !== 'roundtable' || stage !== 'expanded' || !roundtableEnabled) {
      setRoundtableState(null)
      setRoundtableToolCalls(current => current.length ? [] : current)
    }
  }, [roundtableEnabled, view, stage, setView])

  const memoryPending = pluginSnapshot.pendingMemories ?? 0

  const janusGazeRef = useRef<JanusGazeControls | null>(null)
  const islandSpeakRef = useRef<IslandSpeakControls | null>(null)

  const selectNotice = useCallback((key: string | null) => {
    setSelectedNoticeKey(key)
    if (key) islandSpeakRef.current?.markRead(key)
  }, [])
  const prepareNoticeReader = useCallback((key?: string) => {
    notificationOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const speak = islandSpeakRef.current
    const history = speak?.snapshot.history ?? []
    selectNotice(key ?? speak?.snapshot.speaking?.key ?? [...history].reverse().find(item => !item.read)?.key ?? history.at(-1)?.key ?? null)
    speak?.silence()
  }, [selectNotice])
  const openNotifCenter = useCallback((key?: string) => {
    setQuickOpen(false)
    prepareNoticeReader(key)
    setNotifOpen(true)
  }, [prepareNoticeReader])
  const closeNotifications = useCallback((restoreFocus = true) => {
    setNotifOpen(false)
    setTrayOpen(false)
    if (restoreFocus) {
      // The opener may be hidden until the reader has actually unmounted.
      requestAnimationFrame(() => {
        const opener = notificationOpenerRef.current
        const target = opener?.isConnected && !opener.closest('[inert], [aria-hidden="true"]') && opener.getClientRects().length ? opener
          : shellRef.current?.querySelector<HTMLElement>('.janus-island')
        target?.focus({ preventScroll: true })
      })
    }
  }, [])
  const closeNotifCenter = useCallback(() => closeNotifications(), [closeNotifications])
  const toggleTray = useCallback(() => {
    if (trayOpen) closeNotifications()
    else { prepareNoticeReader(); setTrayOpen(true) }
  }, [trayOpen, closeNotifications, prepareNoticeReader])
  const handleDoubleTap = useCallback(() => {
    setQuickOpen(false)
    closeNotifications(false)
    onDoubleActivate()
  }, [closeNotifications, onDoubleActivate])
  const handleSingleTap = useCallback(() => {
    if (stage === 'collapsed') {
      if (notifOpen) closeNotifCenter()
      else if (quickOpen) closeQuick()
      else setQuickOpen(true)
      return
    }
    onSingleActivate()
  }, [stage, notifOpen, quickOpen, closeQuick, closeNotifCenter, onSingleActivate])

  const handleIslandKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.repeat || event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    handleSingleTap()
  }, [handleSingleTap])

  const handleSwipeDown = useCallback(() => {
    // 下拉达到阈值后松手展开通知面板；面板已展开时保持展开。
    if (stage === 'peek') onDismiss()
    if (!notifOpen) openNotifCenter()
  }, [stage, onDismiss, notifOpen, openNotifCenter])

  const handleOpenPlugins = useCallback(() => {
    onDismiss()
    openPluginManager()
  }, [onDismiss])

  // Eye gestures keep their companion animation; only explicit controls dismiss a notice.
  const handleQuickTap = useCallback(() => { janusGazeRef.current?.react('flinch') }, [])

  const {
    islandRef,
    pullHintRef,
    isDraggingRef,
    consumeClickSequence,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleClickCapture,
    handleDoubleClick,
  } = useIslandGesture({
    onSwipeDown: handleSwipeDown,
    onDoubleTap: handleDoubleTap,
    onSingleTap: handleSingleTap,
    onQuickTap: handleQuickTap,
    isRunning: janusRunning,
    enableComplexGestures: stage !== 'expanded',
    pullHint: notifOpen
      ? {
          keep: t('janus:island.pullHint.keepOpen'),
          release: t('janus:island.pullHint.releaseOpen'),
        }
      : {
          keep: t('janus:island.pullHint.keep'),
          release: t('janus:island.pullHint.release'),
        },
  })

  const collapseFromDock = () => {
    consumeClickSequence()
    onDismiss()
    requestAnimationFrame(focusCompanion)
  }

  // The expanded panel keeps the same eyes in a quiet reading pose with normal blinks.
  // Note: .agents/notes/workbench/island-hifi-optimized-alignment.md
  const expanded = stage === 'expanded'
  const eyeMode = expanded && mode === 'sleep' ? 'order' : mode
  const speakBusyRef = useRef(false)
  const janusGaze = useJanusGaze({
    faceRef: eyeContainerRef,
    islandRef,
    mode: eyeMode,
    enabled: stage !== 'peek' && !hostCovered,
    panelOpen: notifOpen,
    chatOpen: expanded,
    suspendRef: isDraggingRef,
    busyRef: speakBusyRef,
  })
  janusGazeRef.current = janusGaze

  const islandSpeak = useIslandSpeak()
  islandSpeakRef.current = islandSpeak
  speakBusyRef.current = islandSpeak.snapshot.speaking !== null
  const { enqueue, silence, setPaused, removeAutomation } = islandSpeak
  useEffect(() => { removedAutomations.forEach(removeAutomation) }, [removedAutomations, removeAutomation])
  const speaking = stage === 'collapsed' && !notifOpen && !quickOpen ? islandSpeak.snapshot.speaking : null

  useEffect(() => {
    if (stage !== 'collapsed' || notifOpen || trayOpen || quickOpen) silence()
  }, [stage, notifOpen, trayOpen, quickOpen, silence])
  useOutsidePress(!hostCovered && (notifOpen || trayOpen), target => {
    const surface = trayOpen ? shellRef.current?.querySelector('.janus-notify-anchor') : shellRef.current
    return Boolean(surface?.contains(target))
  }, () => closeNotifications(false))
  useEffect(() => {
    if (!notifOpen && !trayOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      closeNotifications()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [notifOpen, trayOpen, closeNotifications])
  useEffect(() => {
    if (stage !== 'collapsed') setNotifOpen(false)
    if (stage !== 'expanded') setTrayOpen(false)
  }, [stage])

  // A completed turn nods. A new error triggers the failure reaction.
  const prevStreamingRef = useRef(isStreaming)
  const prevErrorRef = useRef(error)
  useEffect(() => {
    const was = prevStreamingRef.current
    prevStreamingRef.current = isStreaming
    if (was && !isStreaming && !error) nod()
  }, [isStreaming, error, nod])
  useEffect(() => {
    const prev = prevErrorRef.current
    prevErrorRef.current = error
    if (!prev && error) janusGazeRef.current?.react('fail')
  }, [error])

  const runNotificationAction = useCallback((notificationId: string, actionId: IslandNotificationActionId, commandId?: string) => {
    const record = islandSpeakRef.current?.snapshot.history.find(item => item.id === notificationId)
    const notification = record?.notification
    if (record) islandSpeakRef.current?.markRead(record.key)
    closeNotifications(false)
    if (actionId === 'open-superagent' && notification?.work) {
      const target = notification.work
      const workspace = useWorkspaceStore.getState().workspaces.find(row => row.id === target.workspaceId)
      if (!workspace || !isSuperAgentEnabled(target.workspaceId)) { setPluginActionFailure(t('janus:superagent.workspaceUnavailable')); return }
      useWorkspaceStore.getState().setActiveWorkspace(workspace.id)
      conversationController?.selectConversation(target.conversationId)
      useSuperAgentUIStore.setState({ workFocus: { workspaceId: workspace.id, workId: target.workId } })
      revealSuperAgentWorkers()
      const scopePath = getScopePathForWorkspace(workspace.id, workspace.path)
      void loadWorkspaceFileTree(scopePath, () => getActiveScopePath() === scopePath).catch(() => {})
    } else if (actionId === 'open-automation') {
      const run = notification?.automation ?? useAutomationsStore.getState().notices.find(item => 'automation:' + item.id === notificationId)
      if (run) openAutomationRun(run)
      onDismiss()
    } else if (actionId === 'open-plugin') {
      const entry = notification?.plugin
      const command = commandId ?? notification?.actions[0]?.command
      if (entry && command) {
        onDismiss(); setPluginActionFailure('')
        void pluginRequest({ type: 'islandAction', pluginId: entry.pluginId, id: entry.id, instanceId: entry.instanceId, command })
          .catch(cause => setPluginActionFailure(cause instanceof Error ? cause.message : 'INTERNAL_ERROR'))
      }
    } else if (actionId === 'open-knowledge') {
      if (!openExtensionView(PROFILE_WORKBENCH)) handleOpenPlugins()
      onDismiss()
    } else if (actionId === 'open-memory') {
      if (!openExtensionView('extension:official.personal-profile/memories')) handleOpenPlugins()
      onDismiss()
    } else if (actionId === 'open-blueprint' || actionId === 'open-maintenance') {
      handleOpenPlugins()
    } else if (actionId === 'open-product' && notification?.productPath) {
      onOpenProductFile?.(notification.productPath)
    }
  }, [closeNotifications, handleOpenPlugins, onDismiss, onOpenProductFile, conversationController, t])

  // Minimal stage-B tool trace for the agent-result detail: the pane owns the
  // full work projection, the Island only mirrors tool calls so the detail can
  // show reads/failures next to evidence without re-plumbing props.
  useEffect(() => {
    if (!roundtableEnabled || view !== 'roundtable' || stage !== 'expanded') return
    return window.electron.roundtable?.onEvent((event) => {
      if (event.type === 'workspace:tool-started') {
        setRoundtableToolCalls((items) => items.some((item) => item.toolCallId === event.toolCallId)
          ? items
          : [...items.slice(-19), { toolCallId: event.toolCallId, toolName: event.toolName, workspaceId: event.workspaceId, agentId: event.agentId, roundId: event.roundId, status: 'started' as const }])
      } else if (event.type === 'workspace:tool-completed') {
        setRoundtableToolCalls((items) => {
          const record: RoundtableToolCall = { toolCallId: event.toolCallId, toolName: event.toolName, workspaceId: event.workspaceId, agentId: event.agentId, roundId: event.roundId, status: 'completed' }
          const index = items.findIndex((item) => item.toolCallId === event.toolCallId)
          if (index < 0) return [...items.slice(-19), record]
          const next = [...items]; next[index] = record; return next
        })
      } else if (event.type === 'workspace:tool-failed') {
        setRoundtableToolCalls((items) => {
          const record: RoundtableToolCall = { toolCallId: event.toolCallId, toolName: event.toolName, workspaceId: event.workspaceId, agentId: event.agentId, roundId: event.roundId, status: 'failed', errorCode: event.errorCode, error: event.error }
          const index = items.findIndex((item) => item.toolCallId === event.toolCallId)
          if (index < 0) return [...items.slice(-19), record]
          const next = [...items]; next[index] = record; return next
        })
      } else if (event.type === 'workspace:tool-cancelled') {
        setRoundtableToolCalls((items) => {
          const record: RoundtableToolCall = { toolCallId: event.toolCallId, toolName: event.toolName, workspaceId: event.workspaceId, agentId: event.agentId, roundId: event.roundId, status: 'cancelled' }
          const index = items.findIndex((item) => item.toolCallId === event.toolCallId)
          if (index < 0) return [...items.slice(-19), record]
          const next = [...items]; next[index] = record; return next
        })
      }
    })
  }, [roundtableEnabled, view, stage])

  // Notification projection (Note: island-hifi-optimized-alignment.md):
  // peek/expanded surfaces render from IslandNotification only; the former
  // per-kind title/subtitle/status chains live in islandNotifications.ts.
  const notifications = useMemo(() => assembleNotifications([
    ...workerNotices.filter(notice => isSuperAgentEnabled(notice.workspaceId)).map(notice => ({ id: notice.id, kind: 'agent' as const,
      severity: notice.kind === 'failure' ? 'failed' as const : notice.kind === 'question' ? 'attention' as const : 'success' as const,
      copy: { titleKey: 'janus:superagent.heading', titleText: notice.title,
        subtitleText: `${workspaces.find(row => row.id === notice.workspaceId)?.name ?? notice.workspaceId} · ${notice.summary}` },
      work: { workspaceId: notice.workspaceId, workId: notice.workId, conversationId: notice.conversationId },
      actions: [{ id: 'open-superagent' as const, primary: true }], createdAt: notice.createdAt, silent: notice.silent })),
    ...automationNotices.map(automationNotification),
    productNotification(productNotice),
    knowledgeNotification({
      active: knowledgePeekActive,
      empty: knowledgePeekEmpty,
      trace: knowledgeTrace,
      matchLabel: knowledgeTrace?.topHit ? formatKnowledgeMatch(knowledgeTrace.topHit.score, t) : undefined,
    }),
    personaEnabled ? memoryNotification({ pendingHabitCount: memoryPending }) : null,
    ...pluginIslandNotifications(pluginSnapshot),
  ]), [workerNotices, workspaces, automationNotices, knowledgePeekActive, knowledgePeekEmpty, knowledgeTrace, memoryPending, productNotice, personaEnabled, t, pluginSnapshot])
  const visibleNotifications = useMemo(() => {
    const retained = new Set(islandSpeak.snapshot.history.map(entry => entry.id))
    return notifications.filter(notification => retained.has(notification.id))
  }, [notifications, islandSpeak.snapshot.history])
  const topNotificationItem = topNotification(visibleNotifications)
  // The knowledge surface (recall result or empty capsule) owns the peek
  // capsule while it presents; a sticky product notice yields to it and stays
  // reachable through the click intent instead (islandInteraction).
  const capsuleNotifications = useMemo(
    () => knowledgePeekActive
      ? visibleNotifications.filter((notification) => notification.kind !== 'product')
      : visibleNotifications,
    [knowledgePeekActive, visibleNotifications],
  )
  const capsuleTopNotification = topNotification(capsuleNotifications)
  const emptyCapsule = isEmptyCapsuleRequested(knowledgePeekEmpty, capsuleNotifications)
  const capsuleTierValue = capsuleTier(capsuleTopNotification, emptyCapsule)
  // Split compact (hifi DI pattern): when the knowledge surface is NOT
  // presenting and 2+ notifications are alive, the capsule splits into one
  // clickable cell per notification; the knowledge surface keeps capsule
  // ownership when it presents (product yields, tray keeps everything).
  const splitCapsule = !knowledgePeekActive && capsuleNotifications.length >= 2

  const modeStatusFallback = janusRunning
    ? t('janus:island.status.runningActive')
    : mode === 'analytics'
      ? t('janus:island.status.analyticsProcessing')
      : t('janus:island.status.orderIdle')
  const statusText = topNotificationItem?.copy.metaKey
    ? t(topNotificationItem.copy.metaKey, topNotificationItem.copy.metaValues)
    : modeStatusFallback

  // Every source feeds the same history, including arrivals while Chat is active.
  // Baseline notices are retained silently. Only the idle capsule auto-presents new occurrences.
  const previousNoticeIds = useRef<Set<string> | null>(null)
  useEffect(() => {
    const previous = previousNoticeIds.current
    const present = previous !== null && stage === 'collapsed' && !notifOpen && !trayOpen && !quickOpen
    previousNoticeIds.current = new Set(notifications.map(item => item.id))
    for (const notification of [...notifications].sort((a, b) => a.createdAt - b.createdAt)) {
      const showCard = notification.severity === 'attention' || notification.severity === 'failed' || notification.groupKey?.startsWith('reminder:')
      if (present && !showCard && !notification.silent && notification.severity === 'success' && !previous?.has(notification.id)) nod()
      enqueue({
        id: notification.id,
        title: notification.copy.titleText ?? t(notification.copy.titleKey),
        body: notification.copy.subtitleKey ? t(notification.copy.subtitleKey, notification.copy.subtitleValues)
          : notification.copy.subtitleText || notification.copy.titleText || t(notification.copy.titleKey),
        kicker: notification.plugin?.pluginId ?? t(notificationKickerKey(notification.kind)),
        at: notification.createdAt,
        groupKey: notification.groupKey,
        notification,
      }, Boolean(present && !notification.silent && showCard))
    }
  }, [notifications, stage, notifOpen, trayOpen, quickOpen, enqueue, nod, t])

  // P3 念词伴随：开讲时眼神扫向文字侧。
  const prevSpeakIdRef = useRef<string | null>(null)
  useEffect(() => {
    const id = islandSpeak.snapshot.speaking?.id ?? null
    if (id && id !== prevSpeakIdRef.current) {
      janusGazeRef.current?.lookAt(1.8, 0, 2000)
    }
    prevSpeakIdRef.current = id
  }, [islandSpeak.snapshot.speaking])

  const modeLabel = mode === 'analytics' ? t('janus:island.modeLabel.analytics') : mode === 'running' ? t('janus:island.modeLabel.running') : t('janus:island.modeLabel.order')
  const modeColor = mode === 'running' ? 'var(--status-success)' : 'var(--primary)'
  const workspaceLabel = activeWorkspace?.name ?? t('janus:island.workspaceFallback')
  const messageCount = messages.length
  const prevMessageCountRef = useRef(messageCount)

  useEffect(() => {
    if (stage === 'peek') setView('monitor')
  }, [stage, setView])

  useEffect(() => {
    if (stage === 'expanded' && view === 'roundtable') return
    setAuxiliaryModule(null)
    if (stage === 'collapsed') setParchmentOpen(false)
  }, [stage, view])

  const requestCloseAuxiliary = useCallback(() => {
    setAuxiliaryModule(null)
    setParchmentOpen(false)
  }, [])

  useEffect(() => {
    if (auxiliaryPresence.present) return
    const opener = auxiliaryOpener.current
    auxiliaryOpener.current = null
    if (stage === 'expanded' && view === 'roundtable' && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
  }, [auxiliaryPresence.present, stage, view])

  useEffect(() => {
    if (!auxiliaryModule) return
    const handleAuxiliaryEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      requestCloseAuxiliary()
    }
    document.addEventListener('keydown', handleAuxiliaryEscape, true)
    return () => document.removeEventListener('keydown', handleAuxiliaryEscape, true)
  }, [auxiliaryModule, requestCloseAuxiliary])

  // A newly arrived user turn follows into the chat view from the monitor
  // overview. Streaming/thinking ticks (isStreaming, pendingContent) never
  // steal the view, so loading never yanks the island around — and the
  // roundtable keeps its own discussion while the main chat streams.
  useEffect(() => {
    const grew = messageCount > prevMessageCountRef.current
    prevMessageCountRef.current = messageCount
    if (!grew) return
    if (stage === 'expanded' && view === 'monitor') {
      setView('chat')
    }
  }, [messageCount, stage, view, setView])

  // Collapsing does not stop the conversation stream.
  useOutsidePress(stage !== 'collapsed' && !hostCovered, target => {
    const targetElement = target instanceof Element ? target : target.parentElement
    const shell = shellRef.current
    return !shell || shell.contains(target) || Boolean(targetElement?.closest('[data-select-dropdown], [data-island-companion]'))
  }, () => onDismiss('outside'))
  useEffect(() => {
    if (stage === 'collapsed') return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (stage === 'expanded' && trayOpen) {
        setTrayOpen(false)
        return
      }
      onDismiss()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onDismiss, stage, trayOpen])

  const auxiliaryDescriptor: JanusAuxiliaryModuleDescriptor | null = displayedAuxiliary === 'roundtable-parchment'
    ? {
        id: 'janus-roundtable-parchment-detail',
        type: 'roundtable-parchment',
        title: t('janus:roundtable.auxiliary.parchmentTitle'),
        ariaLabel: t('janus:roundtable.auxiliary.parchmentAria'),
      }
    : displayedAuxiliary === 'agent-result' ? { id: 'janus-agent-result-detail', type: 'agent-result', title: t('janus:roundtable.auxiliary.agentResultTitle'), ariaLabel: t('janus:roundtable.auxiliary.agentResultAria') }
    : displayedAuxiliary === 'roundtable-questions' ? { id: 'janus-roundtable-questions-detail', type: 'roundtable-questions', title: t('janus:roundtable.auxiliary.questionsTitle'), ariaLabel: t('janus:roundtable.auxiliary.questionsAria') } : null

  // §37.10: question pool projection shared by the questions detail island.
  const roundtableOpenQuestions = (roundtableState?.facts ?? [])
    .filter((fact) => fact.kind === 'question' && fact.status !== 'resolved' && fact.status !== 'rejected')
    .map((fact) => ({ id: fact.id, text: fact.content, updatedAt: fact.updatedAt }))
  const roundtableAnsweredQuestions = (roundtableState?.facts ?? [])
    .filter((fact) => fact.kind === 'question' && fact.status === 'resolved')
    .slice(-10)
    .map((fact) => ({ id: fact.id, text: fact.content, updatedAt: fact.updatedAt }))

  useEffect(() => {
    document.body.classList.toggle('is-running', janusRunning)
    document.body.classList.toggle('has-running', hasRunning)
    return () => {
      document.body.classList.remove('is-running')
      document.body.classList.remove('has-running')
    }
  }, [janusRunning, hasRunning])

  // Keep the viewport backdrop outside the panel and its animated layout ancestors.
  const veil = stage === 'expanded' && !hostCovered && typeof document !== 'undefined'
    ? createPortal(
      <div className="janus-veil" aria-hidden="true" style={{ zIndex: 1999, ...(companionVeil ?? {}) }} />,
      document.body,
    )
    : null

  let pose: CompanionPose = 'idle'
  if (janusGaze.pointerNear || faceFocused || quickOpen || expanded) pose = 'listen'
  if (nodding) pose = 'done'
  if (reviewAnswer?.status === 'reading') pose = 'read'
  if (speaking || notifOpen || reviewAnswer?.status === 'error') pose = 'attention'
  if (receiving) pose = 'receive'
  const canGlance = pose === 'idle' || pose === 'listen'
  const glance = canGlance ? workspaceGlance : undefined
  const activateFace = stage === 'collapsed' || (stage === 'peek' && !splitCapsule)

  return (
    <>
      {veil}
      {!hostCovered && dockHost && createPortal(
        <JanusDockBackplate expanded={expanded} label={t('janus:island.aria.collapseChat')} onCollapse={collapseFromDock} />,
        dockHost,
      )}
    <div
      ref={shellRef}
      style={{ visibility: hostCovered ? 'hidden' : undefined }}
      className={`janus-island-shell ${faceClass(mode)}`}
      data-stage={stage}
      data-view={view}
      data-plugin-active={view.startsWith('extension:') ? 'true' : 'false'}
      data-mode={mode}
      data-auxiliary-open={auxiliaryModule ? 'true' : 'false'}
      data-auxiliary-module={auxiliaryDescriptor?.type ?? 'none'}
      data-peek-kind={splitCapsule ? 'split' : capsuleTopNotification?.kind ?? 'empty'}
      data-peek-layout={splitCapsule ? 'split' : 'single'}
      data-capsule-tier={capsuleTierValue}
      data-loading={chatLoading ? 'true' : 'false'}
      data-quick={quickOpen}
      data-speaking={speaking ? 'true' : 'false'}
      data-notif={notifOpen ? 'true' : 'false'}
      data-notif-empty={islandSpeak.snapshot.historyCount === 0}
      onPointerDown={event => { if (reviewSource && stage === 'collapsed') event.stopPropagation() }}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {stage === 'collapsed' && (pluginSnapshot.island?.length ?? 0) > 0 && <button type="button" className="plugin-island-count"
        data-plugin-island-count aria-label={t('plugins:islandStatusCount', { count: pluginSnapshot.island!.length })}
        onClick={() => useIslandStore.getState().dispatch({ type: 'plugin-peek' })}>{pluginSnapshot.island!.length}</button>}
      <div ref={pullHintRef} className="pull-hint" />
      {stage === 'collapsed' && !hostCovered && !quickOpen && canGlance && activeWorkspace &&
        <JanusWorkspaceHint workspace={activeWorkspace} />}
      <div
        ref={islandRef}
        data-mode={mode}
        data-stage={stage}
        className="janus-island"
        data-presence={pose === 'idle' && !glance ? 'quiet' : 'active'}
        data-workspace-glance={glance?.direction}
        data-glance-tucked={glance?.tucked || undefined}
        role={activateFace && !speaking && !notifOpen ? 'button' : undefined}
        tabIndex={activateFace ? 0 : undefined}
        aria-expanded={stage === 'collapsed' ? quickOpen || notifOpen : undefined}
        aria-controls={stage === 'collapsed' && !notifOpen ? 'janus-quick-ask' : undefined}
        aria-label={activateFace ? (stage === 'collapsed'
          ? t(notifOpen ? 'janus:island.aria.closeNotif' : 'git:review.ask')
          : capsuleTopNotification?.kind === 'product' && productNotice
            ? t('janus:island.aria.openProductPreview', { path: productNotice.relPath })
            : t('janus:island.aria.closeKnowledgePeek')) : undefined}
        onKeyDown={activateFace ? handleIslandKeyDown : undefined}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={event => setPaused(event.currentTarget.contains(document.activeElement))}
        onDragOver={event => {
          if (stage !== 'collapsed' || !receiving || !event.dataTransfer.types.includes(gitReviewDragType)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }}
        onDrop={event => {
          if (stage !== 'collapsed' || !receiving || !reviewSource || event.dataTransfer.getData(gitReviewDragType) !== reviewSource.path) return
          event.preventDefault()
          setQuickOpen(false)
          void askAboutChange(t('git:review.explain'), activeModel)
        }}
        onFocusCapture={event => {
          setFaceFocused(event.target === event.currentTarget)
          setPaused(true)
        }}
        onBlurCapture={event => {
          setFaceFocused(false)
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(event.currentTarget.matches(':hover'))
        }}
        onClickCapture={handleClickCapture}
        onDoubleClick={handleDoubleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div className="janus-collapsed-core">
          <div ref={eyeContainerRef} className="janus-face-mini">
            <JanusCompanion pose={pose} direction={reviewDirection} label={expanded ? modeLabel : undefined} />
          </div>
        </div>

        {speaking && <div className="janus-speak-strip" onDoubleClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
          <button type="button" className="janus-speak-read" onClick={() => openNotifCenter(speaking.key)} aria-label={t('janus:island.notif.readNotice', { title: speaking.title })}>
            <span className="janus-speak-kicker">{speaking.kicker}<time>{notificationClock(speaking.at)}</time>{speaking.count > 1 && <span>×{speaking.count}</span>}</span>
            <span className="janus-speak-body" role="status">{speaking.body}</span>
          </button>
          <button type="button" className="janus-speak-close" aria-label={t('janus:island.notif.collapse')} onClick={() => islandSpeak.dismiss()}><X size={13} /></button>
          <div className="janus-speak-actions">
            <button type="button" onClick={() => openNotifCenter(speaking.key)}>{t('janus:island.notif.read')}</button>
            {speaking.notification?.actions[0] && <button type="button" className="janus-notif-action" onClick={() => {
              const action = speaking.notification!.actions[0]
              runNotificationAction(speaking.id, action.id, action.command)
              islandSpeak.silence()
            }}>{speaking.notification.actions[0].label ?? t(notificationActionLabelKey(speaking.notification.actions[0].id))}</button>}
          </div>
        </div>}

        {notifOpen && <div className="janus-notif-sheet">
          <IslandNotificationCenter entries={islandSpeak.snapshot.history} unreadCount={islandSpeak.snapshot.unreadCount}
            selectedKey={selectedNoticeKey} onSelect={selectNotice} onClose={closeNotifCenter}
            onClear={islandSpeak.clear} onAction={runNotificationAction} />
        </div>}

        <div className="janus-peek-shell">
          <div className="janus-peek-core">
            {emptyCapsule ? (
              <div className="janus-capsule" key={EMPTY_CAPSULE_NOTIFICATION_ID}>
                <div className="janus-capsule-row">
                  <span className="janus-capsule-led sev-info" aria-hidden="true" />
                  <div className="janus-capsule-copy">
                    <span className="janus-capsule-kicker">{t('janus:island.capsule.kicker.janus')}</span>
                    <span className="janus-capsule-title">{t('janus:island.capsule.empty.title')}</span>
                    <span className="janus-capsule-subtitle">{t('janus:island.capsule.empty.subtitle')}</span>
                  </div>
                </div>
              </div>
            ) : splitCapsule ? (
              <div className="janus-capsule janus-capsule-split" key={`split:${capsuleNotifications.map((notification) => notification.id).join('|')}`}>
                {capsuleNotifications.slice(0, 3).map((notification) => (
                  <button
                    key={notification.id}
                    type="button"
                    className="janus-capsule-cell"
                    title={notification.copy.titleText ?? t(notification.copy.titleKey)}
                    onClick={(event) => {
                      event.stopPropagation()
                      onDismiss()
                      openNotifCenter(notification.groupKey ?? notification.id)
                    }}
                  >
                    <span className={`janus-capsule-led sev-${notification.severity}`} aria-hidden="true" />
                    <span className="janus-capsule-cell-copy">
                      <span className="janus-capsule-kicker">{notification.plugin?.pluginId ?? t(notificationKickerKey(notification.kind))}</span>
                      <span className="janus-capsule-cell-title">{notification.copy.titleText ?? t(notification.copy.titleKey)}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : capsuleTopNotification ? (
              <div className="janus-capsule" key={capsuleTopNotification.id}>
                <div className="janus-capsule-row">
                  <span className={`janus-capsule-led sev-${capsuleTopNotification.severity}`} aria-hidden="true" />
                  <div className="janus-capsule-copy">
                    <span className="janus-capsule-kicker">{capsuleTopNotification.plugin?.pluginId ?? t(notificationKickerKey(capsuleTopNotification.kind))}</span>
                    <span className="janus-capsule-title">{capsuleTopNotification.copy.titleText ?? t(capsuleTopNotification.copy.titleKey)}</span>
                    {capsuleTopNotification.copy.subtitleKey ? (
                      <span className="janus-capsule-subtitle">{t(capsuleTopNotification.copy.subtitleKey, capsuleTopNotification.copy.subtitleValues)}</span>
                    ) : capsuleTopNotification.copy.subtitleText ? (
                      <span className="janus-capsule-subtitle">{capsuleTopNotification.copy.subtitleText}</span>
                    ) : null}
                    <PluginIslandPreview notification={capsuleTopNotification} />
                  </div>
                  {capsuleTopNotification.copy.metaKey ? (
                    <span className="janus-capsule-meta">{t(capsuleTopNotification.copy.metaKey, capsuleTopNotification.copy.metaValues)}</span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <JanusIslandExpandedShell
          roundtableEnabled={roundtableEnabled}
          pluginActionFailure={pluginActionFailure}
          stage={stage}
          view={view}
          setView={setView}
          parchmentOpen={parchmentOpen}
          parchmentDetailOpen={auxiliaryModule === 'roundtable-parchment'}
          onToggleParchment={() => {
            if (auxiliaryModule === 'roundtable-parchment') {
              requestCloseAuxiliary()
              return
            }
            setParchmentOpen(true)
            openAuxiliary('roundtable-parchment')
          }}
          onOpenParchmentDetail={() => {
            setParchmentOpen(true)
            openAuxiliary('roundtable-parchment')
          }}
          onOpenAgentResult={(card) => { setActiveAgentCard(card); openAuxiliary('agent-result') }}
          onOpenQuestionsDetail={() => openAuxiliary('roundtable-questions')}
          onRequestAuxiliaryClose={requestCloseAuxiliary}
          onRoundtableStateChange={setRoundtableState}
          mode={mode}
          janusRunning={janusRunning}
          workspaceLabel={workspaceLabel}
          modeLabel={modeLabel}
          modeColor={modeColor}
          statusText={statusText}
          onOpenPlugins={handleOpenPlugins}
          notificationCenter={{ entries: islandSpeak.snapshot.history, unreadCount: islandSpeak.snapshot.unreadCount,
            selectedKey: selectedNoticeKey, onSelect: selectNotice, onClose: closeNotifCenter,
            onClear: islandSpeak.clear, onAction: runNotificationAction }}
          trayOpen={trayOpen}
          onToggleTray={toggleTray}
          messages={messages}
          pendingContent={pendingContent}
          isStreaming={isStreaming}
          error={error}
          modelOptions={modelOptions}
          activeModel={activeModel}
          modelNotice={modelNotice}
          onChatSelectModel={onChatSelectModel}
          onChatSend={onChatSend}
          onChatRewrite={onChatRewrite}
          onChatStop={onChatStop}
          onChatRetry={onChatRetry}
          onChatClear={onChatClear}
          conversationController={conversationController}
          resourceController={resourceController}
          toolTraces={toolTraces}
        />
      </div>
      {stage === 'collapsed' && <JanusQuickAsk key={reviewSource ? JSON.stringify([reviewSource.cwd, reviewSource.path, reviewSource.staged]) : activeWorkspace?.id ?? 'workspace'}
        open={quickOpen} source={reviewSource} busy={reviewSource ? reviewAnswer?.status === 'reading' : isStreaming}
        unread={islandSpeak.snapshot.unreadCount} onClose={closeQuick} onChat={handleDoubleTap} onNotifications={() => openNotifCenter()}
        onAsk={question => {
          if (reviewSource) {
            setQuickOpen(false)
            reviewSource.focus()
            void askAboutChange(question, activeModel)
          } else {
            handleDoubleTap()
            onChatSend(question)
          }
        }} />}
      {stage === 'expanded' && auxiliaryDescriptor && auxiliaryLayout ? (
        <JanusAuxiliaryIsland
          module={auxiliaryDescriptor}
          phase={auxiliaryPresence.phase}
          layout={auxiliaryLayout}
          onClose={requestCloseAuxiliary}
          actions={displayedAuxiliary === 'roundtable-parchment' && roundtableState?.sessionId && roundtableState.phase !== 'idle' ? (
            <>
              {parchmentExportNotice ? (
                <span className="janus-auxiliary-export-notice" role="status">{
                  parchmentExportNotice === 'saved' ? t('janus:roundtable.export.saved') : parchmentExportNotice === 'copied' ? t('janus:roundtable.export.copied') : parchmentExportNotice === 'canceled' ? t('janus:roundtable.export.canceled') : t('janus:roundtable.export.failed')
                }</span>
              ) : null}
              {parchmentExportNotice === 'error' ? (
                <button type="button" className="janus-auxiliary-export" disabled={parchmentExportBusy} onClick={() => void handleParchmentCopy()}>
                  {t('janus:roundtable.export.copy')}
                </button>
              ) : null}
              <button
                type="button"
                className="janus-auxiliary-export"
                aria-label={t('janus:roundtable.export.actionAria')}
                title={roundtableState.phase === 'running' ? t('janus:roundtable.export.lockedTitle') : t('janus:roundtable.export.actionTitle')}
                disabled={parchmentExportBusy || roundtableState.phase === 'running'}
                onClick={() => void handleParchmentExport()}
              >
                <Download size={15} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </>
          ) : undefined}
        >
          {displayedAuxiliary === 'roundtable-parchment' ? <Suspense fallback={null}><RoundtableMeetingMinutes state={roundtableState} /></Suspense> : displayedAuxiliary === 'roundtable-questions' ? <Suspense fallback={null}><JanusRoundtableQuestions roundNumber={roundtableState?.roundNumber ?? 0} open={roundtableOpenQuestions} answered={roundtableAnsweredQuestions} /></Suspense> : <ScrollArea key={activeAgentCard?.id ?? 'agent-result-empty'} className="janus-agent-result-detail" data-detailed="true">
            <div className="janus-agent-result-detail__eyebrow">{t('janus:roundtable.cardDetail.eyebrow')} // {activeAgentCard?.status ? t(ROUNDTABLE_CARD_STATUS_KEYS[activeAgentCard.status]) : t('janus:roundtable.cardDetail.waiting')}</div>
            <h2>{activeAgentCard?.title ?? t('janus:roundtable.cardDetail.titleFallback')}</h2>
            <p className="janus-agent-result-detail__summary">{activeAgentCard?.summary ?? t('janus:roundtable.cardDetail.summaryFallback')}</p>
            {activeAgentCard?.sections?.map((section) => <section key={section.id}><h3>{section.title}</h3><p>{section.markdown}</p></section>)}
            {!!activeAgentCard?.evidenceRefs?.length && <div className="janus-agent-result-detail__evidence"><strong>{t('janus:roundtable.cardDetail.evidence')}</strong><span>{activeAgentCard.evidenceRefs.map((ref) => ref.kind === 'workspace-file' ? `${ref.workspaceId}/${ref.relativePath}${typeof ref.lineStart === 'number' ? `#L${ref.lineStart}${typeof ref.lineEnd === 'number' && ref.lineEnd !== ref.lineStart ? `-${ref.lineEnd}` : ''}` : ''}${ref.sha256 ? ` · ${ref.sha256.slice(0, 8)}` : ''}` : ref.kind === 'agent-card' ? ref.cardId : ref.eventId).join(' · ')}</span></div>}
            {(() => {
              const tools = roundtableToolCalls.filter((item) => item.agentId === activeAgentCard?.agentId)
              if (!tools.length) return null
              return <div className="janus-agent-result-detail__evidence"><strong>{t('janus:roundtable.cardDetail.workspaceReads')}</strong><span>{tools.map((item) => `${item.toolName}:${item.status}${item.errorCode ? `(${item.errorCode})` : ''}`).join(' · ')}</span></div>
            })()}
            {activeAgentCard && <div className="janus-agent-result-detail__evidence"><strong>{t('janus:roundtable.cardDetail.sourceIndex')}</strong><span>{activeAgentCard.sourceEventIds.join(', ') || t('janus:roundtable.cardDetail.noSources')}</span></div>}
            {activeAgentCard && <small>{t('janus:roundtable.cardDetail.updated', { time: new Date(activeAgentCard.updatedAt || activeAgentCard.createdAt).toLocaleString() })}</small>}
          </ScrollArea>}
        </JanusAuxiliaryIsland>
      ) : null}
    </div>
    </>
  )
}
