import { useState, useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { isSuperAgentEnabled } from '@/lib/superagent-plugin'
import { X } from 'lucide-react'
import { openExtensionView } from '@/extensions/workbench'
import { useI18n } from '@/i18n/useI18n'
import { JanusCompanion, JanusDockBackplate, JanusWorkspaceHint, type CompanionPose } from './JanusCompanion'
import { usePetSurface } from './usePetSurface'
import { JanusPetBadge, JanusPetRequest } from './JanusPetRequest'
import { focusPetRequest, revealPetRequest } from './revealPetRequest'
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
import { IslandActionRail } from '../island/IslandActionRail'
import { JanusIslandExpandedShell } from './JanusIslandExpandedShell'
import { pluginRequest, usePluginSnapshot } from '@/extensions/plugin-runtime'
import { pluginIslandNotifications, PluginIslandPreview } from '@/extensions/plugin-island'
import '@/extensions/plugin-surfaces.css'
import { useExtensionViews } from '@/extensions/react'
import { openPluginManager } from '@/extensions/plugin-configuration-navigation'
import { useIslandStore } from '@/stores/island'
import { inboxPhase, useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useWorkspaceStore } from '@/stores/workspace'
import { useThemeStore } from '@/stores/theme'
import { focusWorkspaceFront } from '@/lib/global-tool-entry'
import { revealSuperAgentWorkers } from '@/lib/superagent-navigation'
import { useAutomationIslandLayout } from '../automations/useAutomationIslandLayout'
import { useAutomationsStore, subscribeAutomations, openAutomationRun } from '@/stores/automations'
import { automationNotification } from './islandNotifications'
import { useBrowserOcclusionStore } from '@/stores/browser-occlusion'
import { useOutsidePress } from '@/hooks/useOutsidePress'
import { faceClass } from './janusIslandRuntime'
import { ISLAND_CHAT_ONLY } from './janusIslandTypes'

import { roundtablePluginEnabled } from '../../../../shared/roundtable/plugin'
import { PERSONAL_PROFILE_PLUGIN, PROFILE_WORKBENCH } from '../../../../shared/personal-profile-plugin'
import type { JanusExpandedView, JanusIslandProps } from './janusIslandTypes'
import { meetingKey, reminderKey, saved, savedObject, save, type RoundtableReminder } from './roundtableSession'
import { useProjectRunning } from './useProjectRunning'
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
  const pet = usePetSurface()
  const { gesture } = pet
  const detached = useThemeStore(state => state.preferences.janusDesktop)
  const outfit = useThemeStore(state => state.preferences.janusOutfit)
  const backplateColor = useThemeStore(state => state.preferences.janusBackplateColor)
  const automationNotices = useAutomationsStore(state => state.notices)
  const workerNotices = useSuperAgentUIStore(state => state.notices)
  const inbox = useSuperAgentUIStore(state => state.inbox)
  const workspaces = useWorkspaceStore(state => state.workspaces)
  const removedAutomations = useAutomationsStore(state => state.removedIds)
  useEffect(subscribeAutomations, [])
  const { mode, workspaceGlance, activeWorkspace, hasRunning } = useJanusState()
  const { janusRunning } = useProjectRunning(activeWorkspace)
  const eyeContainerRef = useRef<HTMLDivElement>(null)
  const shellRef = useRef<HTMLDivElement | null>(null)
  const [actionRail, setActionRail] = useState<HTMLDivElement | null>(null)
  const automationLayout = useIslandStore(state => state.companionToolId === 'automations' || (!!state.companionToolId && state.automationLocked))
  const [view, setStoredView] = useState<JanusExpandedView>('chat')
  const companionVeil = useAutomationIslandLayout(shellRef, stage === 'expanded' && (view === 'chat' || view === 'roundtable') && automationLayout)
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
  // Note: .agents/notes/workbench/island/ideas/janus-functional-character.md
  const hasPending = !detached && pet.requests.length > 0
  const titleRequest = hasPending && !hostCovered && !quickOpen && !notifOpen && stage === 'collapsed' && pet.request
  useBrowserOcclusion(!!titleRequest, 'workspace')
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
  useEffect(() => { setQuickOpen(false) }, [activeWorkspace?.id, stage, hostCovered, detached])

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
  const [reminder, setReminder] = useState(() => savedObject<RoundtableReminder>(reminderKey, true))
  const [requestedQuestion, setRequestedQuestion] = useState<RoundtableReminder | null>(null)
  const rememberQuestion = useCallback((value: RoundtableReminder | null) => {
    setReminder(previous => previous?.questionId === value?.questionId && previous?.sessionId === value?.sessionId && previous?.text === value?.text ? previous : value)
    save(reminderKey, value ? JSON.stringify(value) : null, true)
  }, [])
  const personaEnabled = pluginSnapshot.plugins.some(plugin => plugin.manifest.id === PERSONAL_PROFILE_PLUGIN && plugin.enabled && plugin.state !== 'error')
  useEffect(() => {
    if (!roundtableEnabled && view === 'roundtable') setView('chat')
  }, [roundtableEnabled, view, setView])

  const memoryPending = pluginSnapshot.pendingMemories ?? 0

  const janusGazeRef = useRef<JanusGazeControls | null>(null)
  const islandSpeakRef = useRef<IslandSpeakControls | null>(null)

  const selectNotice = useCallback((key: string | null) => {
    setSelectedNoticeKey(key)
    if (key) {
      islandSpeakRef.current?.markRead(key)
      useSuperAgentUIStore.getState().readInbox([key])
    }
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
  const openQuick = () => {
    if (notifOpen) closeNotifications(false)
    setQuickOpen(true)
    shellRef.current?.querySelector<HTMLInputElement>('#janus-quick-ask input')?.focus()
  }
  const openPending = () => {
    setQuickOpen(false)
    closeNotifications(false)
    if (!pet.request) pet.showPending()
  }
  const handleSingleTap = () => {
    if (stage !== 'collapsed') onSingleActivate()
    else if (hasPending) openPending()
    else openQuick()
  }

  const handleIslandKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.repeat || event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    if (stage === 'collapsed') gesture('play')
    handleSingleTap()
  }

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
  const handleQuickTap = useCallback(() => {
    if (stage === 'collapsed') gesture('play')
    else janusGazeRef.current?.react('flinch')
  }, [stage, gesture])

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

  useEffect(() => window.electron?.janusPet?.onCommand(async command => {
    if (command.type === 'reveal') {
      setQuickOpen(false)
      closeNotifications(false)
      if (stage !== 'collapsed') onDismiss()
      const { request } = command
      if (request.worker) {
        if (!isSuperAgentEnabled(request.workspaceId)) return false
        conversationController?.selectConversation(request.worker.conversationId)
        useSuperAgentUIStore.setState({ workFocus: { workspaceId: request.workspaceId, workId: request.worker.workId, target: 'decisions' } })
        revealSuperAgentWorkers()
        return focusPetRequest(request.key)
      }
      return revealPetRequest(request)
    }
    if (isStreaming) return false
    focusWorkspaceFront()
    setView('chat')
    if (stage !== 'expanded') handleDoubleTap()
    onChatSend(command.text)
    return true
  }), [stage, isStreaming, onDismiss, onChatSend, setView, handleDoubleTap, closeNotifications, conversationController])

  const collapseFromDock = () => {
    consumeClickSequence()
    onDismiss()
    requestAnimationFrame(focusCompanion)
  }

  // The expanded panel keeps the same eyes in a quiet reading pose with normal blinks.
  // Note: .agents/notes/workbench/island/island-hifi-optimized-alignment.md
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
  const { enqueue, silence, setPaused, removeAutomation, syncWorkerInbox } = islandSpeak
  useEffect(() => {
    syncWorkerInbox(new Map(inbox.filter(row => isSuperAgentEnabled(row.workspaceId)).map(row => [row.id, row.readAt !== undefined])))
  }, [inbox, syncWorkerInbox, pluginSnapshot])
  const clearNotices = useCallback((readOnly = false) => {
    const speak = islandSpeakRef.current
    if (!readOnly && speak) useSuperAgentUIStore.getState().readInbox(speak.snapshot.history.map(row => row.id))
    speak?.clear(readOnly)
  }, [])
  useEffect(() => { removedAutomations.forEach(removeAutomation) }, [removedAutomations, removeAutomation])
  const speaking = stage === 'collapsed' && !detached && !titleRequest && !notifOpen && !quickOpen ? islandSpeak.snapshot.speaking : null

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
    if (record) {
      islandSpeakRef.current?.markRead(record.key)
      useSuperAgentUIStore.getState().readInbox([record.id])
    }
    closeNotifications(false)
    if (actionId === 'open-superagent' && notification?.work) {
      const target = notification.work
      const workspace = useWorkspaceStore.getState().workspaces.find(row => row.id === target.workspaceId)
      if (!workspace || !isSuperAgentEnabled(target.workspaceId)) { setPluginActionFailure(t('janus:superagent.workspaceUnavailable')); return }
      conversationController?.selectConversation(target.conversationId)
      useSuperAgentUIStore.setState({ workFocus: { workspaceId: workspace.id, workId: target.workId } })
      revealSuperAgentWorkers()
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

  // Notification projection (Note: island-hifi-optimized-alignment.md):
  // peek/expanded surfaces render from IslandNotification only; the former
  // per-kind title/subtitle/status chains live in islandNotifications.ts.
  const notifications = useMemo(() => assembleNotifications([
    ...[...workerNotices, ...inbox.filter(row => row.readAt === undefined).map(row => ({ ...row, silent: true,
      summary: row.summary || t(`janus:superagent.phase.${inboxPhase(row)}`) }))]
      .filter(notice => isSuperAgentEnabled(notice.workspaceId)).map(notice => ({ id: notice.id, kind: 'agent' as const,
      severity: notice.kind === 'failure' ? 'failed' as const : notice.kind === 'ready' ? 'success' as const : 'attention' as const,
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
  ]), [workerNotices, inbox, workspaces, automationNotices, knowledgePeekActive, knowledgePeekEmpty, knowledgeTrace, memoryPending, productNotice, personaEnabled, t, pluginSnapshot])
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
      const presentNotice = present && !notification.work
      if (presentNotice && !showCard && !notification.silent && notification.severity === 'success' && !previous?.has(notification.id)) nod()
      enqueue({
        id: notification.id,
        title: notification.copy.titleText ?? t(notification.copy.titleKey),
        body: notification.copy.subtitleKey ? t(notification.copy.subtitleKey, notification.copy.subtitleValues)
          : notification.copy.subtitleText || notification.copy.titleText || t(notification.copy.titleKey),
        kicker: notification.plugin?.pluginId ?? t(notificationKickerKey(notification.kind)),
        at: notification.createdAt,
        groupKey: notification.groupKey,
        notification,
      }, Boolean(presentNotice && !notification.silent && showCard))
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
    if (stage === 'peek' && view !== 'roundtable') setView('monitor')
  }, [stage, view, setView])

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
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (stage === 'expanded' && trayOpen) {
        setTrayOpen(false)
        return
      }
      onDismiss()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onDismiss, stage, trayOpen])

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
  if (pet.requests.length && !quickOpen && !expanded) pose = 'attention'
  if (pet.motion) pose = 'listen'
  if (nodding) pose = 'done'
  if (reviewAnswer?.status === 'reading') pose = 'read'
  if (speaking || notifOpen || reviewAnswer?.status === 'error') pose = 'attention'
  if (receiving) pose = 'receive'
  const behavior = pet.motion ?? (pet.requests.length ? 'request' : undefined)
  const canGlance = stage === 'collapsed' && !detached && !hostCovered && !quickOpen && !behavior && (pose === 'idle' || pose === 'listen')
  const glance = canGlance ? workspaceGlance : undefined
  const activateFace = stage === 'collapsed' || (stage === 'peek' && !splitCapsule)

  return (
    <IslandActionRail.Provider value={actionRail}>
      {veil}
      {!hostCovered && dockHost && createPortal(
        <JanusDockBackplate expanded={expanded} outfit={outfit} label={t('janus:island.aria.collapseChat')} backplateColor={backplateColor} onCollapse={collapseFromDock} />,
        dockHost,
      )}
    <div
      ref={shellRef}
      style={{ visibility: hostCovered || (detached && stage === 'collapsed') ? 'hidden' : undefined }}
      className={`janus-island-shell ${faceClass(mode)}`}
      data-stage={stage}
      data-view={view === 'roundtable' ? 'chat' : view}
      data-roundtable={view === 'roundtable' || undefined}
      data-plugin-active={view.startsWith('extension:') ? 'true' : 'false'}
      data-mode={mode}
      data-peek-kind={splitCapsule ? 'split' : capsuleTopNotification?.kind ?? 'empty'}
      data-peek-layout={splitCapsule ? 'split' : 'single'}
      data-capsule-tier={capsuleTierValue}
      data-loading={chatLoading ? 'true' : 'false'}
      data-quick={quickOpen}
      data-speaking={speaking ? 'true' : 'false'}
      data-notif={notifOpen ? 'true' : 'false'}
      data-notif-empty={islandSpeak.snapshot.historyCount === 0}
      onClickCapture={event => {
        // An explicit action supersedes any face tap still waiting for a double click.
        if ((event.target as Element).closest('.janus-pet-badge, .janus-pet-request')) consumeClickSequence()
      }}
      onPointerDown={event => { if (reviewSource && stage === 'collapsed') event.stopPropagation() }}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {stage === 'collapsed' && (pluginSnapshot.island?.length ?? 0) > 0 && <button type="button" className="plugin-island-count"
        data-plugin-island-count aria-label={t('plugins:islandStatusCount', { count: pluginSnapshot.island!.length })}
        onClick={() => useIslandStore.getState().dispatch({ type: 'plugin-peek' })}>{pluginSnapshot.island!.length}</button>}
      {hasPending && stage === 'collapsed' && <JanusPetBadge count={pet.requests.length} onClick={openPending} />}
      <div ref={pullHintRef} className="pull-hint" />
      {stage === 'collapsed' && roundtableEnabled && !hostCovered && !quickOpen && !notifOpen && reminder && reminder.sessionId === saved(meetingKey, true) &&
        <button className="rt-reminder" title={reminder.text} aria-label={t('room.reminder') + ' · ' + reminder.text} onClick={() => {
          setRequestedQuestion({ ...reminder }); setView('roundtable'); handleDoubleTap()
        }}>{t('room.reminder')}</button>}
      {canGlance && activeWorkspace &&
        <JanusWorkspaceHint workspace={activeWorkspace} />}
      <div
        ref={islandRef}
        data-mode={mode}
        data-stage={stage}
        className="janus-island"
        data-presence={pose === 'idle' && !glance ? 'quiet' : 'active'}
        data-workspace-glance={glance}
        role={activateFace && !speaking && !notifOpen ? 'button' : undefined}
        tabIndex={activateFace ? 0 : undefined}
        aria-expanded={stage === 'collapsed' ? (hasPending ? !!titleRequest : quickOpen || notifOpen) : undefined}
        aria-controls={stage === 'collapsed' && !notifOpen && !hasPending ? 'janus-quick-ask' : undefined}
        aria-label={activateFace ? (stage === 'collapsed'
          ? t(hasPending ? 'janus:wardrobe.pending' : notifOpen ? 'janus:island.aria.closeNotif' : 'git:review.ask')
          : capsuleTopNotification?.kind === 'product' && productNotice
            ? t('janus:island.aria.openProductPreview', { path: productNotice.relPath })
            : t('janus:island.aria.closeKnowledgePeek')) : undefined}
        onContextMenu={stage === 'collapsed' ? event => {
          if ((event.target as Element).closest('button,input')) return
          event.preventDefault()
          void pet.menu(false, () => { setQuickOpen(false); closeNotifications(false) })
        } : undefined}
        onKeyDown={activateFace ? event => {
          if (stage === 'collapsed' && event.target === event.currentTarget && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
            event.preventDefault(); void pet.menu(false, () => { setQuickOpen(false); closeNotifications(false) })
          } else handleIslandKeyDown(event)
        } : undefined}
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
            <JanusCompanion key={pet.sequence} behavior={behavior} pose={pose} direction={reviewDirection}
              action={behavior ?? (janusGaze.pointerNear || faceFocused ? 'hover' : 'base')}
              outfit={outfit} backplateColor={backplateColor} label={expanded ? modeLabel : undefined} />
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
            onClear={clearNotices} onAction={runNotificationAction} />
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
          onReminder={rememberQuestion}
          requestedQuestion={requestedQuestion}
          mode={mode}
          janusRunning={janusRunning}
          workspaceLabel={workspaceLabel}
          modeLabel={modeLabel}
          modeColor={modeColor}
          statusText={statusText}
          onOpenPlugins={handleOpenPlugins}
          notificationCenter={{ entries: islandSpeak.snapshot.history, unreadCount: islandSpeak.snapshot.unreadCount,
            selectedKey: selectedNoticeKey, onSelect: selectNotice, onClose: closeNotifCenter,
            onClear: clearNotices, onAction: runNotificationAction }}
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
      {titleRequest && <JanusPetRequest pet={pet} onAsk={openQuick} />}
      <div ref={setActionRail} className="janus-island-actions" role="group" aria-label={t('janus:island.expanded.tools')} onPointerDown={event => event.stopPropagation()} />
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
    </div>
    </IslandActionRail.Provider>
  )
}
