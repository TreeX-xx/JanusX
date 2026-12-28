import { prefersReducedMotion, subscribeReducedMotion } from '@/lib/motion-preference'
import { openFileForReading } from '@/lib/file-utils'
import { appendPickedElement, useElementPickerTarget } from '../hooks/useElementPickerTarget'
import { Button, ScrollArea } from '@janusx/ui'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { useTranslation } from 'react-i18next'
import { Clock, LoaderCircle, CircleAlert, Undo2, Trash2, ArrowDown, ChevronRight, ChevronUp, Check, ShieldCheck, TerminalSquare, MessageSquare, SlidersHorizontal } from 'lucide-react'
import type { DesktopConversationCommand as ConversationCommand, ConversationItem, ConversationSnapshot } from '../../../shared/conversation-display'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { registerProjectSession, reviewInGit, turnPaths } from '@/stores/project-review'
import { useWorktreeStore } from '@/stores/worktree'
import { normalizeGitCwd } from '@/stores/git'
import { useConversationOutbox, bindConversationOutbox, conversationOutbox, enqueueConversationMessage, needsOutboxUpdates, observeConversationOutbox, removeOutgoingMessage } from '@/stores/conversation-outbox'
import { WorkDisclosure } from './chat/WorkDisclosure'
import { ConversationToolCall } from './chat/ConversationToolCall'
import { HistoryItemText } from './chat/HistoryItemText'
import { ConversationFileChanges, ConversationFileChangesPanel, useTurnFilesPanel } from './ConversationFileChanges'
import { ConversationImages } from './ConversationImages'
import { ConversationImagePreviewScope } from './ConversationImagePreview'
import { conversationImageText } from '../../../shared/conversation-images'
import { createConversationTurns, type ConversationTurn } from '../lib/conversation-turns'
import { VirtualHistory, type HistoryNavigation, type HistoryDisclosureStates } from './chat/VirtualHistory'
import { ConversationNavigation } from './ConversationNavigation'
import { MarkdownContent, pauseFollowOnOutputScroll } from './chat/ChatContent'
import { CodexUpdatePanel } from './CodexUpdatePanel'
import { ConversationStartupPanel } from './ConversationStartupPanel'
import { ConversationApprovalCard, ConversationReceipts, type RequestReceipt } from './ConversationRequest'
import { CLITerminal } from './CLITerminal'
import { ConversationWelcome } from './ConversationWelcome'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { TurnChangeIsland } from './TurnChangeIsland'
import { ConversationClips, type ClipHandle } from './ConversationClips'
import { ConversationForkProvider, ForkReviewButton } from './ConversationFork'
import { ConversationSideChat } from './ConversationSideChat'
import { discardSideChat, useSideChats } from '../stores/conversation-side-chat'
import { AgentComposer } from './AgentComposer'
import { ConversationQuestions } from './ConversationQuestions'
import { ConversationAnswer, useConversationAnswers } from './ConversationAnswers'
import { ConversationNotice } from './ConversationNotice'
import { petRequestKey } from '../../../shared/ipc/janus-pet'
import { hasBlockingQuestions, type ConversationQuestionAnswer, type ConversationQuestionRequest } from '../../../shared/conversation-questions'
import { ConversationPlanPanel } from './ConversationPlanPanel'
import { ConversationSubagents, useSubagents } from './ConversationSubagents'
import { ConversationDuration } from './ConversationDuration'
import { ConversationRunningStatus } from './chat/ConversationRunningStatus'
import { ConversationMessageActions } from './ConversationMessageActions'
import { ConversationMessageEditor } from './ConversationMessageEditor'
import { ConversationPrompt } from './ConversationPrompt'
import { ConversationHistoryBrowser, type ConversationHistoryBookmark } from './ConversationHistoryBrowser'
import { HistoryMessageText } from './ConversationHistoryRow'
import { codexBrowserCompletion, ConversationBrowserCompletion } from './chat/ConversationBrowserCompletion'
import styles from './AgentSessionPane.module.css'
import { useRemoteStatus } from '@/extensions/remote-status'
import { openExtensionView } from '@/extensions/workbench'
import { REMOTE_VIEW } from '@/lib/workspace-pane'
import { AgyUsageNotice } from './AgyUsageNotice'
import { boundedConversationPrompt, activeConversationReferences, CONVERSATION_NATIVE_IMAGE_BUDGET, supportsNativeConversationImage, type ConversationReference } from '../../../shared/conversation-context'
import { capabilityPrompt, scenarioShortcut, plainCapabilityText, selectedConversationCapabilities, terminalDesignInstruction } from '../../../shared/conversation-capabilities'
import type { FigmaCapabilityContext } from '../../../shared/codex-figma'
import type { ConversationInputHandle } from './ConversationInput'
import { useConversationContext, setConversationReferences } from '../stores/conversation-context'
import { inputHistoryScope, rememberConversationInput } from '../stores/conversation-input-history'

const turnKey = (turn: ConversationTurn) => turn.key

// The absence of a saved offset means follow the latest reply, even if it grew in the background.
function rememberReadingPosition(terminalId: string, top: number | undefined) {
  const store = useWorkspaceStore.getState()
  const row = findTerminalInState(store, terminalId)
  if (row && row.conversationScrollTop !== top) store.updateTerminal(terminalId, { conversationScrollTop: top })
}

// weave:workbench-long-session
export const AgentSessionPane = memo(function AgentSessionPane({ terminalId, visible, focused, workspaceVisible, compactHistory, toolbarHost }: {
  toolbarHost?: HTMLElement | null
  terminalId: string; visible: boolean; focused: boolean; workspaceVisible: boolean; compactHistory?: boolean
}) {
  const { t } = useTranslation('terminal')
  const remote = useRemoteStatus(state => state.get(terminalId))
  const references = useConversationContext(state => state.entries[terminalId]) ?? []
  const [snapshot, setSnapshot] = useState<ConversationSnapshot | null>(null)
  const [receipts, setReceipts] = useState<RequestReceipt[]>([])
  const [error, setError] = useState('')
  const [activeAction, setActiveAction] = useState<ConversationCommand['type'] | null>(null)
  const creatingConversation = activeAction === 'new'
  const busy = activeAction !== null
  const [pendingSend, setPendingSend] = useState<string | null>(null)
  const outgoing = useConversationOutbox(s => s.entries[terminalId]) ?? []
  const delivering = outgoing.some(item => item.status === 'sending' || item.status === 'accepted')
  const sending = outgoing.some(item => item.status === 'sending')
  const [editing, setEditing] = useState<{ item: ConversationItem; text: string; threadId: string | null; epoch: number } | null>(null)
  const [switching, setSwitching] = useState(false)
  const [readingSnapshot, setReadingSnapshot] = useState(true)
  const [idleHidden, setIdleHidden] = useState(false)
  const [parked, setParked] = useState(false)
  const [showLatest, setShowLatest] = useState(false)
  const [unread, setUnread] = useState(false)
  useEffect(() => { if (!showLatest) setUnread(false) }, [showLatest])
  const [readingContext, setReadingContext] = useState(false)
  const interactionId = useId()
  const [historyView, setHistoryView] = useState<(ConversationHistoryBookmark & { threadId: string; pid?: number | null }) | null>(null)
  const hasSideChat = useSideChats(state => !!state.chats[terminalId])
  const busyRef = useRef(false)
  const latest = useRef<ConversationSnapshot | null>(null)
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const scrollRef = useRef<HTMLDivElement>(null)
  const navigationRef = useRef<HistoryNavigation>(null)
  const inputRef = useRef<ConversationInputHandle>(null)
  const [sideChatHeader, setSideChatHeader] = useState<HTMLDivElement | null>(null)
  const terminalHost = useRef<HTMLDivElement>(null)
  const conversationHost = useRef<HTMLDivElement>(null)
  const composerOrigin = useRef<{ terminalId: string; top: number } | null>(null)
  const follow = useRef(true)
  const resumeAtEnd = useRef(false)
  const readingTop = useRef<number | undefined>(undefined)
  const switchRequest = useRef(0)
  const switchLocked = useRef(false)
  // Draft changes belong to AgentComposer; do not subscribe the history tree to them.
  // Contract: weave:workbench-conversation-native-chat
  const terminal = useWorkspaceStore(useShallow(s => {
    const row = findTerminalInState(s, terminalId)
    return row && { name: row.name, pid: row.pid, cwd: row.cwd, workspaceId: row.workspaceId, preset: row.preset,
      conversationInitialView: row.conversationInitialView, conversationScrollTop: row.conversationScrollTop }
  }))
  const welcomeWorkspace = useWorkspaceStore(state => state.workspaces.find(workspace => workspace.id === terminal?.workspaceId))
  const identityPreset = snapshot?.engine ?? terminal?.preset ?? 'shell'
  const historyScope = inputHistoryScope(terminal?.workspaceId ?? '', terminal?.cwd ?? '', snapshot?.engine ?? '')
  const selected = useWorkspaceStore(state => state.activeTerminalId === terminalId && state.activeWorkspaceId === terminal?.workspaceId)
  const worktree = useWorktreeStore(state => terminal?.workspaceId ? state.activePaths[terminal.workspaceId] : undefined)
  const projectPath = worktree ?? welcomeWorkspace?.path
  const canReviewProject = selected && !!projectPath && !!terminal && normalizeGitCwd(projectPath) === normalizeGitCwd(terminal.cwd)
  const setDraft = (text: string) => useWorkspaceStore.getState().updateTerminal(terminalId, { conversationDraft: text })
  const conversation = (snapshot?.mode ?? terminal?.conversationInitialView) === 'conversation'
  const subagents = useSubagents(terminalId, terminal?.pid, snapshot)
  const mainVisible = visible && conversation && !subagents.active
  const pickerTarget = workspaceVisible && terminal && conversation && !subagents.active && !editing && !switching && !snapshot?.needsTerminal
    ? JSON.stringify([terminal.workspaceId, terminalId, terminal.pid, snapshot?.threadId ?? null]) : undefined
  const selectPickerTarget = useElementPickerTarget(pickerTarget, terminal?.name || identityPreset, visible && focused, ref => {
    const row = findTerminalInState(useWorkspaceStore.getState(), terminalId)
    if (!row || row.pid !== terminal?.pid || latest.current?.threadId !== snapshot?.threadId || latest.current?.mode === 'terminal') return false
    return appendPickedElement(terminalId, row.conversationDraft ?? '', ref, setDraft)
  }, terminalId)
  const readingPending = parked || switching || (readingSnapshot && !snapshot)
  const targetView = conversation ? 'terminal' : 'conversation'
  const modeSwitchDisabled = parked || switching || (busy && !(conversation && creatingConversation)) || !!editing || sending ||
    !snapshot || ((snapshot.engine === 'codex' || snapshot.engine === 'claude' && !snapshot.needsTerminal) && snapshot.connection === 'starting')
  const switchLabel = t(conversation ? 'conversation.switchToTerminal' : 'conversation.switchToConversation')
  const ViewIcon = conversation ? TerminalSquare : MessageSquare
  const agyMode = conversation ? snapshot?.agyMode : undefined
  const startup = snapshot?.startup
  const startupActive = Boolean(startup && startup.status !== 'cancelled')
  const starting = !startup && (!snapshot || snapshot.connection === 'starting') && !error && !snapshot?.error
  const updatePrompt = conversation ? snapshot?.codexUpdatePrompt : undefined
  const agyAuth = conversation ? snapshot?.agyAuth : undefined
  const plans = useMemo(() => new Map(snapshot?.plans?.map(plan => [plan.turnId, plan])), [snapshot?.plans])
  const activePlanTurn = snapshot?.turnId && (plans.has(snapshot.turnId) || snapshot.subagents?.some(agent => agent.parentTurnId === snapshot.turnId))
    ? snapshot.turnId : undefined
  // Drop cached turn identities when the native session changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const projectTurns = useMemo(() => createConversationTurns(snapshot?.engine), [terminalId, snapshot?.threadId, snapshot?.engine])
  const turns = useMemo(() => projectTurns(snapshot?.items ?? [], snapshot?.turnId ?? null, activePlanTurn), [projectTurns, snapshot?.items, snapshot?.turnId, activePlanTurn])
  const lastTurn = turns.at(-1)
  const completed = lastTurn?.active ? undefined : lastTurn
  const canAttach = !!pickerTarget
  useLayoutEffect(() => {
    if (!visible || !canReviewProject || !projectPath || !conversation) return
    return registerProjectSession({
      id: terminalId, cwd: projectPath, canAttach, turn: completed?.key,
      paths: turnPaths(projectPath, completed?.changes?.files ?? []),
    })
  }, [visible, canReviewProject, projectPath, conversation, terminalId, canAttach, completed])
  // Keep a reader's open rows across a dormant transcript's unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const disclosures = useMemo<HistoryDisclosureStates>(() => new Map(), [terminalId, terminal?.pid, snapshot?.threadId])
  const clips = useRef<ClipHandle>(null)
  const filePanel = useTurnFilesPanel()
  const historyFiles = useTurnFilesPanel()
  const resetHistoryFiles = historyFiles.select
  useLayoutEffect(() => { resetHistoryFiles(null) }, [historyView, resetHistoryFiles])
  const suspend = !visible && idleHidden && !busy && !switching && !editing && !needsOutboxUpdates(outgoing) && !hasSideChat
    && !historyView && !subagents.active && !filePanel.selection && !showLatest && !snapshot?.questions?.length
  const selectedFilesTurn = filePanel.selection && turns.find(turn => turn.key === filePanel.selection?.turnId && !turn.active)
  const resetFilePanel = filePanel.select
  useLayoutEffect(() => { resetFilePanel(null) }, [terminalId, terminal?.pid, snapshot?.threadId, resetFilePanel])
  const activeTurn = turns.find(turn => turn.active)
  const runningActivity = activeTurn?.groups.slice().reverse().find(group => group.activity?.running)?.activity?.text
  const working = Boolean(pendingSend || delivering || snapshot?.turnId || snapshot?.submitting || snapshot?.backgroundTasks)
  const answers = useConversationAnswers(snapshot, terminalId, terminal?.pid, visible && !parked)
  const empty = !outgoing.length && !editing && !working && !receipts.length && !answers.count && !snapshot?.items.length && !snapshot?.approvals.length && !snapshot?.questions?.length && !snapshot?.plans?.length
  const noticeError = editing ? '' : error || snapshot?.error || ''
  const terminalRequest = Boolean(snapshot?.needsTerminal && !startup && !updatePrompt && !agyAuth && !creatingConversation)
  const showInteraction = Boolean(startup || updatePrompt || agyAuth || creatingConversation ||
    !terminalRequest && empty && snapshot?.connection === 'disconnected' && snapshot.error)
  const canReviewContext = showInteraction && Boolean(snapshot?.items.length) && !updatePrompt && !startupActive
  const interactionHidden = canReviewContext && readingContext
  const showWelcome = empty && !showInteraction && !terminalRequest && !noticeError
  useEffect(() => { setReadingContext(false) }, [terminalId, snapshot?.threadId, canReviewContext, conversation])
  const canReadHistory = (snapshot?.engine === 'codex' || snapshot?.engine === 'agy') && Boolean(window.electron.terminal.conversationHistory)
  const openHistory = (item?: ConversationItem) => {
    if (!canReadHistory || !snapshot?.threadId) return
    follow.current = false
    setHistoryView({
      threadId: snapshot.threadId, pid: terminal?.pid, disclosures: new Map(), positions: new Map(),
      ...(item?.archivedCount ? { anchorId: item.id, offset: 12 }
        : item ? { item: { id: item.id, turnId: item.turnId } } : { anchorId: snapshot.items.find(row => row.type !== 'turnError' && row.type !== 'error')?.id }),
    })
  }
  const closeHistory = useCallback(() => {
    setHistoryView(null); follow.current = true; setShowLatest(false)
    requestAnimationFrame(() => {
      if (!scrollRef.current) return
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
      scrollRef.current.focus({ preventScroll: true })
    })
  }, [])
  const fullContent = (item: ConversationItem) => item.truncated && canReadHistory && (snapshot?.engine !== 'agy' || (item.type === 'agentMessage' || item.type === 'userMessage') && item.status === 'completed')
    ? <button type="button" className={styles.historyReadMore} onClick={() => openHistory(item)}>{t('conversation.readFullContent')}</button> : null
  useEffect(() => { setHistoryView(null) }, [terminalId, terminal?.pid, snapshot?.threadId])
  useLayoutEffect(() => { setReceipts([]) }, [terminalId, terminal?.pid, snapshot?.threadId])

  const accept = useCallback((next: ConversationSnapshot) => {
    if (next.id !== terminalId || (latest.current && next.revision < latest.current.revision)) return
    const side = useSideChats.getState().chats[terminalId]
    if (side && (side.owner.threadId !== next.threadId || side.owner.pid !== terminal?.pid)) discardSideChat(terminalId)
    const previous = latest.current
    const tail = next.items.at(-1)
    const last = previous?.items.at(-1)
    if (!previous || previous.threadId !== next.threadId) setUnread(false)
    else if (!follow.current && tail?.type === 'agentMessage' && (tail.id !== last?.id || tail.text !== last.text)) setUnread(true)
    latest.current = next
    observeConversationOutbox(next)
    if (visibleRef.current) { setParked(false); setSnapshot(next) }
  }, [terminalId, terminal?.pid])
  useEffect(() => {
    bindConversationOutbox(terminalId, terminal?.pid ?? undefined)
    latest.current = null
    setReadingSnapshot(true)
    setSnapshot(null)
    setError('')
    setPendingSend(null)
    setEditing(null)
    setParked(false)
    resumeAtEnd.current = false
  }, [terminalId, terminal?.pid])
  useEffect(() => {
    setIdleHidden(false)
    if (visible) return
    const timer = setTimeout(() => setIdleHidden(true), 5000)
    return () => clearTimeout(timer)
  }, [terminalId, terminal?.pid, visible])
  useEffect(() => {
    if (suspend) {
      resumeAtEnd.current = follow.current
      setParked(true)
      const current = latest.current
      if (current) {
        const summary = { ...current, items: [], plans: [], turnDurations: undefined }
        latest.current = summary
        setSnapshot(summary)
      }
      return
    }
    let mounted = true, received = false
    const receive = (value: ConversationSnapshot) => {
      if (mounted && value.id === terminalId) { received = true; accept(value) }
    }
    const unavailable = () => {
      if (mounted && !received) { latest.current = null; setSnapshot(null); setParked(false) }
    }
    const off = window.electron.terminal.onConversation(receive, terminalId)
    void window.electron.terminal.conversation(terminalId)
      .then(value => { if (value) receive(value); else unavailable() })
      .catch(e => { unavailable(); if (mounted && !received) setError(String(e)) })
      .finally(() => { if (mounted) setReadingSnapshot(false) })
    return () => { mounted = false; off() }
  }, [terminalId, accept, suspend])
  useLayoutEffect(() => { if (visible && !parked && latest.current) setSnapshot(latest.current) }, [visible, parked])
  // A new pane can render its composer before the transcript arrives. Applying
  // a saved offset to the empty viewport would switch it back to tail-follow.
  // weave:workbench-overview
  const historyReady = visible && !parked && conversation && snapshot !== null
  const pausedParent = useRef<{ threadId: string; top: number }>()
  useLayoutEffect(() => {
    const host = scrollRef.current
    if (!host || !snapshot?.threadId) return
    if (subagents.active) {
      pausedParent.current = { threadId: snapshot.threadId, top: host.scrollTop }
      follow.current = false
    } else if (pausedParent.current) {
      if (pausedParent.current.threadId === snapshot.threadId) {
        host.scrollTop = pausedParent.current.top
        follow.current = host.scrollHeight - host.scrollTop - host.clientHeight < 4
        setShowLatest(!follow.current)
      }
      pausedParent.current = undefined
    }
  }, [subagents.active, snapshot?.threadId])
  useLayoutEffect(() => {
    if (historyReady && scrollRef.current) {
      const el = scrollRef.current
      el.scrollTop = resumeAtEnd.current ? el.scrollHeight : terminal?.conversationScrollTop ?? el.scrollHeight
      resumeAtEnd.current = false
      follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 4
      setShowLatest(!follow.current)
    }
  }, [historyReady, terminalId, terminal?.conversationScrollTop])
  useEffect(() => {
    if (!visible || !conversation) return
    return () => {
      if (readingTop.current !== undefined) rememberReadingPosition(terminalId, follow.current ? undefined : readingTop.current)
    }
  }, [terminalId, visible, conversation])
  useLayoutEffect(() => {
    if (visible && !parked && conversation && follow.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [visible, parked, conversation, snapshot?.revision, outgoing.length, answers.count])
  useEffect(() => {
    if (!visible || !focused || switching || subagents.active) return
    // Let the split toggle retain keyboard focus until a pane is chosen.
    if (document.activeElement?.matches('[data-quick-split][aria-pressed="true"]')) return
    if (conversation && !startupActive && !updatePrompt) { if (!editing) inputRef.current?.focus() }
    else if (!conversation) terminalHost.current?.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')?.focus()
  }, [visible, focused, conversation, startupActive, updatePrompt, switching, snapshot?.capabilities.submit, editing, subagents.active])
  useEffect(() => {
    if (editing && snapshot && (snapshot.threadId !== editing.threadId || snapshot.controlEpoch !== editing.epoch)) setEditing(null)
  }, [editing, snapshot])
  useEffect(() => {
    const request = switchRequest
    switchLocked.current = false
    setSwitching(false)
    return () => { request.current++ }
  }, [terminalId])


  useLayoutEffect(() => {
    const composer = inputRef.current?.form
    if (!visible || !conversation || switching || !composer) {
      composerOrigin.current = null
      return
    }
    // The pending /new notice can move the form before the new thread is ready.
    if (creatingConversation) return
    const origin = composerOrigin.current
    let animation: Animation | undefined
    const remember = () => {
      // Store layout coordinates, never an intermediate animated position.
      if (animation?.playState === 'running' || animation?.playState === 'paused') return
      composerOrigin.current = { terminalId, top: composer.getBoundingClientRect().top }
    }
    const destination = composer.getBoundingClientRect().top
    composerOrigin.current = { terminalId, top: destination }
    if (origin?.terminalId === terminalId && !prefersReducedMotion()) {
      const offset = origin.top - destination
      if (Math.abs(offset) >= 1) {
        // The same mounted form moves both into history and back to the empty state.
        animation = composer.animate([
          { transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' },
        ], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' })
        animation.onfinish = remember
      }
    }
    const observer = new ResizeObserver(remember)
    observer.observe(composer)
    if (conversationHost.current) observer.observe(conversationHost.current)
    if (scrollRef.current) observer.observe(scrollRef.current)
    const cancel = () => { animation?.cancel(); remember() }
    const unsubscribe = subscribeReducedMotion(cancel)
    return () => {
      observer.disconnect()
      animation?.cancel()
      unsubscribe()
    }
  }, [empty, showWelcome, creatingConversation, conversation, visible, switching, terminalId, snapshot?.capabilities.submit])

  const action = async (command: ConversationCommand): Promise<boolean> => {
    if (parked || busyRef.current || switchLocked.current || !visible) return false
    // Catalog reads have their own loading/error state. They must not lock the
    // composer or trap the user in this view while a provider is responding.
    if (command.type === 'commands' || command.type === 'models') {
      try { accept(await window.electron.terminal.conversationCommand(terminalId, command)); return true }
      catch (e) { if (latest.current?.controlEpoch === command.controlEpoch) setError(String(e)); return false }
    }
    if (command.type === 'new' && inputRef.current?.form) {
      composerOrigin.current = { terminalId, top: inputRef.current.form.getBoundingClientRect().top }
    }
    busyRef.current = true; setActiveAction(command.type); setError('')
    try { accept(await window.electron.terminal.conversationCommand(terminalId, command)); if (command.type === 'new') setConversationReferences(terminalId, () => []); return true }
    catch (e) { setError(String(e)); return false }
    finally { busyRef.current = false; setActiveAction(null) }
  }
  const approve = async (command: Extract<ConversationCommand, { type: 'approve' }>, receipt: RequestReceipt) => {
    if (!snapshot || latest.current?.threadId !== snapshot.threadId || latest.current.controlEpoch !== command.controlEpoch) return
    if (!await action(command)) return
    const next = latest.current
    if (!next || next.id !== terminalId || next.threadId !== snapshot.threadId) return
    const pending = next.approvals.some(a => a.id === command.requestId)
    if (!pending) setReceipts(rows => [...rows.filter(row => row.key !== receipt.key), receipt])
  }
  const respond = async (key: string, request: ConversationQuestionRequest, answer: ConversationQuestionAnswer) => {
    const current = latest.current
    if (!snapshot || !current || current.threadId !== snapshot.threadId || current.controlEpoch !== snapshot.controlEpoch ||
        busyRef.current || switchLocked.current || parked || !visible ||
        !current.questions?.some(q => q.id === request.id && q.version === request.version && (!q.status || q.status === 'pending'))) return
    const finish = answer.cancelled ? undefined : answers.begin(key, request, answer)
    if (focused && !editing && !historyView) inputRef.current?.focus()
    const ok = await action({ type: 'answer', requestId: request.id, version: request.version, answer, controlEpoch: current.controlEpoch })
    finish?.(ok)
  }
  const changeMode = async (mode: 'terminal' | 'conversation') => {
    if (switchLocked.current || editing || (busyRef.current && !(mode === 'terminal' && activeAction === 'new')) || conversationOutbox(terminalId).some(item => item.status === 'sending') || !visible || snapshot?.mode === mode) return
    const request = ++switchRequest.current
    switchLocked.current = true
    if (scrollRef.current && conversation) rememberReadingPosition(terminalId, follow.current ? undefined : scrollRef.current.scrollTop)
    setSwitching(true)
    setError('')
    try {
      const next = await window.electron.terminal.conversationCommand(terminalId, { type: 'mode', mode })
      if (request !== switchRequest.current) return
      accept(next)
    }
    catch (e) {
      if (request === switchRequest.current) setError(String(e))
    }
    finally {
      if (request === switchRequest.current) {
        switchLocked.current = false
        setSwitching(false)
      }
    }
  }
  const canSend = snapshot?.capabilities.submit && snapshot.connection === 'ready' && !snapshot.turnId && !snapshot.submitting && !snapshot.settingsUpdating && !snapshot.approvals.length && !hasBlockingQuestions(snapshot) && !snapshot.needsTerminal && !busy && !switching
  const canEnqueue = snapshot?.capabilities.submit && snapshot.connection === 'ready' && !snapshot.needsTerminal && !busy && !switching && outgoing.length < 100
  const send = async (delivery?: 'queue' | 'steer', figma?: FigmaCapabilityContext) => {
    if (editing || !canEnqueue || !snapshot || busyRef.current || switchLocked.current) return
    // Read synchronously: a second Enter before React renders must not send the old draft again.
    const text = findTerminalInState(useWorkspaceStore.getState(), terminalId)?.conversationDraft ?? ''
    const refs = activeConversationReferences(text, useConversationContext.getState().entries[terminalId] ?? [])
    const capabilities = selectedConversationCapabilities(text)
    const scenario = scenarioShortcut(text)
    if (scenario !== undefined && !capabilities.includes('scenario')) capabilities.push('scenario')
    const prompt = capabilityPrompt(boundedConversationPrompt(scenario ?? (capabilities.length ? plainCapabilityText(text) : text), refs),
      capabilities, { design: terminalDesignInstruction, figma })
    if (prompt.length > 32000) { setError(t('conversation.context.tooLong')); return }
    const images = (snapshot.engine === 'codex' || snapshot.engine === 'agy') ? refs.flatMap(ref => {
      const path = ref.kind === 'element' ? ref.screenshotPath : ref.kind === 'image' ? ref.path : undefined
      return path && supportsNativeConversationImage(path) && (ref.size === undefined || ref.size <= CONVERSATION_NATIVE_IMAGE_BUDGET) ? [path] : []
    }) : undefined
    const current = latest.current
    if (parked || !current || current.threadId !== snapshot.threadId || current.controlEpoch !== snapshot.controlEpoch) return
    if (!enqueueConversationMessage(current, prompt, delivery, images, refs, text)) return
    setError('')
    rememberConversationInput(historyScope, prompt)
    setConversationReferences(terminalId, () => [])
    setDraft('')
    setHistoryView(null)
    follow.current = true
    setShowLatest(false)
  }
  const addFeedback = (path: string, quote: string, turnId: string) => {
    if (quote.length > 8000) { setError(t('conversation.context.selectionLong')); return }
    const ref: ConversationReference = { id: crypto.randomUUID(), name: path.split(/[\\/]/).pop() ?? path, path, kind: 'diff', quote: `Turn ${turnId} (historical diff, not current file):\n${quote}` }
    setConversationReferences(terminalId, current => [...current, ref])
    inputRef.current?.focus()
  }
  const cancelEdit = () => {
    if (busyRef.current) return
    setEditing(null); setError('')
    requestAnimationFrame(() => {
      const trigger = editing && scrollRef.current?.querySelector<HTMLButtonElement>(`[data-user-message="${CSS.escape(editing.item.id)}"] [data-message-edit]`)
      if (trigger) trigger.focus({ preventScroll: true })
      else inputRef.current?.focus()
    })
  }
  const submitEdit = async (asNew = false) => {
    if (!editing || !canSend || outgoing.length || !editing.text.trim() || !snapshot || busyRef.current || switchLocked.current) return
    if (!asNew && !snapshot.capabilities.edit) return
    const commandId = crypto.randomUUID()
    setPendingSend(commandId)
    // Retain the editing position while the native history is replaced.
    follow.current = false
    try {
      const command: ConversationCommand = asNew
        ? { type: 'send', text: editing.text, commandId, controlEpoch: editing.epoch }
        : { type: 'edit', itemId: editing.item.id, text: editing.text, commandId, controlEpoch: editing.epoch }
      if (await action(command)) {
        setEditing(null); follow.current = true; setShowLatest(false)
        requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight })
      }
    } finally { setPendingSend(current => current === commandId ? null : current) }
  }
  const editor = editing && <ConversationMessageEditor text={editing.text} setText={text => setEditing(current => current && { ...current, text })}
    busy={Boolean(pendingSend)} disabled={!canSend} error={error || snapshot?.error || ''} cancel={cancelEdit} submit={() => submitEdit()}
    sendAsNew={snapshot?.engine === 'codex' && snapshot.capabilities.edit === false ? () => submitEdit(true) : undefined} />
  const fileWorkspacePath = terminal?.cwd
  const openFile = useCallback(async (filePath: string) => {
    if (!fileWorkspacePath) return
    const resolvedPath = /^(?:[a-z]:[\\/]|[\\/])/i.test(filePath) ? filePath : `${fileWorkspacePath.replace(/[\\/]+$/, '')}/${filePath}`
    try { await openFileForReading(resolvedPath, fileWorkspacePath) }
    catch (e) { setError(String(e)) }
  }, [fileWorkspacePath])
  const terminalNotice = terminalRequest && snapshot && <p className={styles.notice}>
    {!snapshot.questions?.some(request => request.status === 'unknown') && <span role="status">{t(
      snapshot.connection === 'starting' ? 'conversation.useTerminal' :
        snapshot.engine === 'codex' ? 'conversation.codexTerminalRequest' : 'conversation.terminalRequest')}{' '}</span>}
    <button type="button" disabled={modeSwitchDisabled} onClick={() => void changeMode('terminal')}>{t('conversation.openTerminalCommand')}</button>
  </p>
  // A bound Codex TUI displays its own disconnect. Keep local view-switch failures visible.
  const terminalError = error || (snapshot?.engine === 'codex' && snapshot.threadId && snapshot.connection === 'disconnected' ? undefined : snapshot?.error)

  const toolbar = <header className={styles.header}>
      {remote && focused && <ThemedTooltip placement="bottom" label={remote.label + ' · ' + (remote.environment || 'Windows')}>
        <Button variant="plain" className={styles.remote} data-pending={remote.pending || undefined}
          onClick={() => openExtensionView(REMOTE_VIEW)}>
          <span>{remote.label}</span>
          {remote.pending ? t('plugins:remotePending') : t('common:recentSessions.readOnly')}
        </Button>
      </ThemedTooltip>}
      {snapshot && agyMode && <ThemedTooltip placement="bottom"
        label={t('conversation.agyMode') + ' · ' + (agyMode.options.find(option => option.id === agyMode.value)?.name ?? agyMode.value)}>
        <label className={styles.executionMode}>
          <SlidersHorizontal aria-hidden="true" />
          <select aria-label={t('conversation.agyMode')} value={agyMode.value}
            disabled={busy || switching || !!snapshot.turnId || snapshot.settingsUpdating || snapshot.connection !== 'ready'}
            onChange={e => void action({ type: 'agyMode', value: e.target.value, controlEpoch: snapshot.controlEpoch })}>
            {agyMode.options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
      </ThemedTooltip>}
      <ForkReviewButton />
      <div className={styles.sideChatHost} ref={setSideChatHeader} />
      <ThemedTooltip label={switchLabel} placement="bottom" disabled={switching}>
        <button type="button" aria-label={switchLabel}
          disabled={modeSwitchDisabled}
          onClick={() => void changeMode(targetView)}>
          <ViewIcon aria-hidden="true" />
        </button>
      </ThemedTooltip>
    </header>

  return <ConversationImagePreviewScope scopeKey={`${terminalId}:${snapshot?.threadId ?? ''}`} active={visible && conversation}>
  <ConversationForkProvider terminalId={terminalId} snapshot={snapshot} selected={selected}
    active={(visible || selected) && conversation && !subagents.active && !switching && !remote}>
  <section className={styles.root} data-agent-session={terminalId} data-session-canvas={visible && conversation ? 'conversation' : undefined} data-switching={switching || undefined} aria-busy={switching || undefined}
    onFocusCapture={selectPickerTarget} onPointerDownCapture={selectPickerTarget}>
    {toolbarHost ? createPortal(toolbar, toolbarHost) : toolbar}
    {!conversation && terminalError && <ConversationNotice kind="error" message={terminalError} />}
    <div className={styles.body}>
      <div ref={terminalHost} className={styles.terminal} data-pty-viewport="" {...(conversation || !visible || switching ? { inert: '' } : {})}
        data-refresh-content={!visible || conversation ? 'inactive' : switching ? 'pending' : 'ready'} style={{ visibility: !conversation ? 'visible' : 'hidden', pointerEvents: conversation || switching ? 'none' : 'auto' }} aria-hidden={conversation}>
        <CLITerminal terminalId={terminalId} visible={visible && !conversation} focused={focused && !conversation && !switching} workspaceVisible={workspaceVisible} />
        <TurnChangeIsland terminalId={terminalId} focused={visible && focused && !conversation && !switching} />
      </div>
      <ScrollArea axis="layout" ref={conversationHost} className={styles.conversation} hidden={!conversation}
        {...(!mainVisible || switching ? { inert: '' } : {})} aria-hidden={subagents.active || undefined}
        style={subagents.active ? { visibility: 'hidden' } : undefined} data-empty={empty} data-welcome={showWelcome} data-interaction={showInteraction || undefined}>
        <div className={styles.readingArea}
          aria-busy={visible && conversation && readingPending || undefined}
          data-refresh-content={!mainVisible ? 'inactive' : readingPending ? 'pending' : 'ready'}>
        <ScrollArea className={styles.scroll} {...(historyView ? { inert: '', 'aria-hidden': true } : {})} ref={scrollRef} role="region" aria-label={t('conversation.history')} tabIndex={0}
          onScrollCapture={event => { if (pauseFollowOnOutputScroll(event, follow)) setShowLatest(true) }} onScroll={event => {
          const el = event.currentTarget
          if (!mainVisible || parked) return
          // The drop preview resizes the transcript before its ResizeObserver
          // can pin the live tail. That scroll is not a change of reading intent.
          if (el.closest('[data-pane-preview]')) return
          readingTop.current = el.scrollTop
          follow.current = !navigationRef.current?.isLocating() && el.scrollHeight - el.scrollTop - el.clientHeight < 4
          setShowLatest(!follow.current)
        }} onBlur={() => {
          if (visible && scrollRef.current) rememberReadingPosition(terminalId, follow.current ? undefined : scrollRef.current.scrollTop)
        }}>
          <div className={styles.content}>
            {showWelcome && <ConversationWelcome brand={identityPreset}
              workspacePath={terminal?.cwd || welcomeWorkspace?.path} workspaceName={welcomeWorkspace?.name}
              loading={starting} active={visible && conversation} />}
            {snapshot?.engine === 'agy' && snapshot.items.length > 0 && !snapshot.truncated && <button type="button" className={styles.historyReadMore} onClick={() => openHistory()}>{t('conversation.history')}</button>}
            {snapshot?.truncated && (canReadHistory ? <div className={styles.historyBoundary}>
              <button type="button" onClick={() => openHistory()}><ChevronUp size={14} aria-hidden="true" />{t('conversation.loadEarlier')}</button>
            </div> : <p className={styles.notice}>{t('conversation.truncated')}</p>)}
            <ConversationReceipts rows={receipts.filter(row => !row.turnId)} />
            {answers.renderAfter()}
            {snapshot && !parked && <VirtualHistory compact={compactHistory} disclosureStates={disclosures} key={terminalId + ':' + snapshot.threadId} navigationRef={navigationRef} items={turns} itemKey={turnKey} scrollRef={scrollRef} following={follow} active={mainVisible && !historyView} pinnedKey={editing?.item.turnId} renderItem={turn => {
              const plan = plans.get(turn.key)
              const agents = snapshot.subagents?.filter(agent => agent.parentTurnId === turn.key)
              const planDocument = turn.planDocument
              const changes = !turn.active ? turn.changes : undefined
              const timing = snapshot as ConversationSnapshot & { turnDurations?: Record<string, number> }
              const duration = !turn.active ? timing.turnDurations?.[turn.key] ?? turn.items.find(item => item.durationMs !== undefined)?.durationMs : undefined
              return <>{turn.groups.map((group, groupIndex) => {
                const renderNodes = () => group.items.map((item, index) => {
                  if (item.archivedCount) return <button key={item.id} type="button" className={styles.historyReadMore} onClick={() => openHistory(item)}>
                    {t('conversation.historyActivity')} · {t('conversation.work.count', { count: item.archivedCount })} <ChevronRight size={12} aria-hidden="true" />
                  </button>
                  const completion = codexBrowserCompletion(item, snapshot.engine)
                  if (completion) return completion.state === 'completed' ? <ConversationBrowserCompletion key={item.id} title={completion.title} /> : null
                  const previous = group.items[index - 1] ?? (turn.groups[groupIndex - 1]?.process ? undefined : turn.groups[groupIndex - 1]?.items.at(-1))
                  return item.type === 'userMessage' ? <div className={styles.userMessage} key={item.id} data-user-message={item.id}>{editing?.item.id === item.id ? editor : <><div className={styles.user} data-side-source="message" data-side-item={item.id} data-side-turn={item.turnId}>
                    {item.questionReplies?.length ? <ConversationAnswer replies={item.questionReplies} stateKey={item.id} /> : <ConversationPrompt text={item.text} workspacePath={terminal?.cwd} />}
                  </div><ConversationMessageActions item={item} editDisabled={!canSend || !!editing || working || !!outgoing.length}
                onEdit={snapshot.capabilities.edit && !item.truncated && item.editable !== false ? () => {
                  if (!canSend || working || outgoing.length || busyRef.current) return
                  follow.current = false; setError('')
                  setEditing({ item, text: item.text, threadId: snapshot.threadId, epoch: snapshot.controlEpoch })
                } : undefined} />{fullContent(item)}</>}</div>
                : item.type === 'error' ? <p className={styles.error} key={item.id} role="alert">{item.text}</p>
                : item.images?.length || item.type === 'imageGeneration' ? <article className={styles.answer} data-side-source="reply" data-side-item={item.id} data-side-turn={item.turnId} key={item.id}>
                  <div className={styles.answerIdentity}><TerminalPresetIcon preset={identityPreset} style={{ width: 14, height: 14, flexShrink: 0 }} /><span>{t('conversation.images.result')}</span>
                    <span>{t(`conversation.state.${item.status}`, { defaultValue: item.status })}</span></div>
                  {item.text && <MarkdownContent content={conversationImageText(item.text, (item.images ?? []).flatMap(image => image.source ? [image.source] : []))} variant="conversation" workspacePath={terminal?.cwd} />}
                    <ConversationImages terminalId={terminalId} itemId={item.id} images={item.images ?? []} canReference={Boolean(canSend && !busy && !switching)}
                    onReference={image => {
                      if (!image.path) return
                      const reference: ConversationReference = { id: crypto.randomUUID(), name: 'generated-image.' + (image.mimeType?.split('/')[1] ?? 'png'), path: image.path, kind: 'image', inline: true }
                      setConversationReferences(terminalId, current => [...current, reference])
                      inputRef.current?.insertReferences([reference])
                      inputRef.current?.focus()
                    }} />
                </article>
                : item.type === 'agentMessage' ? <article className={group.process ? styles.progress : styles.answer} data-side-source="reply" data-side-item={item.id} data-side-turn={item.turnId} key={item.id} hidden={!item.text}>
                  {!group.process && (previous?.type !== 'agentMessage' || codexBrowserCompletion(previous, snapshot.engine)) && <div className={styles.answerIdentity}><TerminalPresetIcon preset={identityPreset} style={{ width: 14, height: 14, flexShrink: 0 }} /><span>{t(`provider.${snapshot.engine}`)}</span></div>}
                  {(group.process || item.deferred) && canReadHistory && snapshot.threadId
                    ? <HistoryMessageText item={item} terminalId={terminalId} threadId={snapshot.threadId} workspacePath={terminal?.cwd} />
                    : <>
                      <MarkdownContent reply content={item.text} variant="conversation" workspacePath={terminal?.cwd} streaming={item.status === 'inProgress'} />
                      {item.truncated && <p>{t(canReadHistory ? 'conversation.contentPreview' : 'conversation.truncated')}</p>}
                      {fullContent(item)}
                    </>}
                  {item.text && item.status !== 'inProgress' && (!group.process || !canReadHistory || !snapshot.threadId) &&
                    <ConversationMessageActions item={item} forkable={!group.process && !turn.active && !snapshot.unsuccessfulTurns?.ids.includes(item.turnId)} />}
                </article>
                : item.type === 'turnError' ? <ConversationNotice key={item.id} kind="failure" message={item.text} />
                  : <ConversationToolCall key={item.id} item={item} openFile={path => void openFile(path)}
                    expandedText={(item.deferred || item.truncated) && (item.type !== 'reasoning' || item.status !== 'inProgress') && canReadHistory && snapshot.engine === 'codex' && snapshot.threadId
                      ? <HistoryItemText terminalId={terminalId} threadId={snapshot.threadId} item={item} /> : undefined} />
                })
                return <div key={group.key}>
                  {group.process ? <WorkDisclosure stateKey={group.key} activity={group.activity} summary={{ ...group.summary,
                    waiting: group.items.filter(item => snapshot.approvals.some(approval => approval.itemId === item.id) || snapshot.questions?.some(request => request.itemId === item.id)).length || group.summary.waiting,
                    }} settled={group.settled}>{renderNodes}</WorkDisclosure> : renderNodes()}
                  {answers.count > 0 && group.items.map(item => answers.renderAfter(item.id))}
                </div>
              })}
              <ConversationReceipts rows={receipts.filter(row => row.turnId === turn.key)} />
              {(plan || planDocument || !!agents?.length || changes) && <div className={styles.turnAttachments}>
                {(plan || planDocument || !!agents?.length) && <ConversationPlanPanel turnId={turn.key} plan={plan} document={planDocument?.text}
                  agents={agents} onAgent={subagents.open}
                  connection={snapshot.connection} historical={!turn.active} workspacePath={terminal?.cwd} readMore={planDocument && fullContent(planDocument)} />}
                {changes && <ConversationFileChanges turnId={turn.key} files={changes.files} incomplete={changes.incomplete || snapshot.truncated}
                  panel={filePanel} />}
              </div>}
              {duration !== undefined && <div className={styles.turnDuration} data-turn-duration={turn.key}><ConversationDuration durationMs={duration} turnTotal /></div>}
              </>
            }} />}
            {outgoing.map(item => <div className={styles.userMessage} key={item.id} data-outgoing-message={item.id} data-delivery={item.status}>
              <div className={styles.user} data-side-source="message" data-side-item={item.id}><ConversationPrompt text={item.text} workspacePath={terminal?.cwd} /></div>
              <div className={styles.delivery} role="status">
                <span title={t(`conversation.delivery.${item.status}`)} aria-label={t(`conversation.delivery.${item.status}`)} role="img">{item.status === 'queued' ? <Clock size={14} /> : item.status === 'sending' ? <LoaderCircle size={14} /> : item.status === 'accepted' ? <Check size={14} /> : <CircleAlert size={14} />}</span>
                {(item.status === 'queued' || item.status === 'failed' || item.status === 'unconfirmed') && <>
                  <button type="button" title={t('conversation.delivery.restore')} aria-label={t('conversation.delivery.restore')} onClick={() => {
                    const draft = findTerminalInState(useWorkspaceStore.getState(), terminalId)?.conversationDraft ?? ''
                    setDraft(draft ? `${draft}\n\n${item.draftText ?? item.text}` : item.draftText ?? item.text)
                    if (item.references?.length) setConversationReferences(terminalId, current => [...current, ...item.references!.filter(ref => !current.some(old => old.id === ref.id))])
                    removeOutgoingMessage(terminalId, item.id); inputRef.current?.focus()
                  }}><Undo2 size={14} aria-hidden="true" /></button>
                  <button type="button" title={t('conversation.delivery.remove')} aria-label={t('conversation.delivery.remove')} onClick={() => removeOutgoingMessage(terminalId, item.id)}><Trash2 size={14} aria-hidden="true" /></button>
                </>}
              </div>
              {item.error && <p className={styles.error} role="alert">{item.error}</p>}
              {item.status === 'unconfirmed' && <p className={styles.error} role="status">{t('conversation.delivery.unconfirmed')}</p>}
            </div>)}
            {editing && !snapshot?.items.some(item => item.id === editing.item.id) && <div className={styles.userMessage}>{editor}</div>}
            {snapshot?.retry && snapshot.retry.turnId === snapshot.turnId && <ConversationNotice kind="retry" message={snapshot.retry.message} />}
            {working && snapshot && snapshot.connection !== 'disconnected' && !snapshot.retry && !snapshot.approvals.length && !hasBlockingQuestions(snapshot) && !snapshot.needsTerminal &&
              <ConversationRunningStatus activity={runningActivity} startedAt={visible && snapshot?.turnId ? snapshot.turnStartedAt : undefined} />}
            {/* Pending turn requests scroll with the transcript. See weave:workbench-conversation-native-chat. */}
            {snapshot?.approvals.map(approval => {
              const key = petRequestKey(terminalId, snapshot.threadId, 'approval', approval.id)
              const item = snapshot.items.find(row => row.id === approval.itemId)
              return <ConversationApprovalCard key={JSON.stringify([key, approval])} petKey={key} approval={approval}
                engine={snapshot.engine} item={item} disabled={busy || switching || snapshot.connection !== 'ready' || !visible || !conversation}
                onDecide={(decision, label) => void approve({ type: 'approve', requestId: approval.id, decision, controlEpoch: snapshot.controlEpoch },
                  { key, turnId: item?.turnId ?? turns.at(-1)?.key, label, tool: approval.toolName })} />
            })}
            {snapshot?.questions?.map(request => {
              const petKey = petRequestKey(terminalId, snapshot.threadId, 'question', request.id)
              const key = petKey + ':' + request.version
              return <ConversationQuestions key={key} petKey={petKey} request={request} showingReply={answers.has(key)}
                disabled={busy || switching || snapshot.connection !== 'ready' || !visible || !conversation}
                answer={answer => void respond(key, request, answer)} />
            })}
            {snapshot?.agyStopping && <p className={styles.notice} role="status">{t('conversation.agyStopping')}</p>}
            {snapshot?.agyUsage && <AgyUsageNotice usage={snapshot.agyUsage} />}
            {!showInteraction && noticeError && <ConversationNotice kind={!error && snapshot?.connection === 'disconnected' ? 'connection' : 'error'} message={noticeError} />}
            {terminalNotice}
          </div>
        </ScrollArea>
        {showInteraction && snapshot && <div className={styles.interactionLayer} id={interactionId} hidden={interactionHidden}>
          <ScrollArea className={styles.interactionCards} data-conversation-interactions>
            {updatePrompt && <CodexUpdatePanel prompt={updatePrompt} busy={busy} focused={visible && focused}
              choose={choice => void action({ type: 'codexUpdate', choice, promptId: updatePrompt.id, controlEpoch: snapshot.controlEpoch })} />}
            {startupActive && startup && <ConversationStartupPanel key={startup.id} startup={startup} epoch={snapshot.controlEpoch} busy={busy} action={action} engine={snapshot.engine === 'claude' ? 'Claude' : 'Codex'} />}
            {agyAuth && <section className={`${styles.approval} ${styles.signIn}`} aria-label={t('conversation.agyAuth.title')}>
              <header className={styles.signInHeading}>
                <span className={styles.signInIcon} aria-hidden="true"><ShieldCheck size={18} /></span>
                <h2>{t('conversation.agyAuth.title')}</h2>
              </header>
              <p className={styles.signInHint} role="status">{t(agyAuth.status === 'signing-in' ? 'conversation.agyAuth.waiting'
                : agyAuth.methods.length ? 'conversation.agyAuth.browser' : 'conversation.agyAuth.native')}</p>
              {agyAuth.failed && <p className={styles.error} role="alert">{t('conversation.agyAuth.failed')}</p>}
              {agyAuth.status === 'signing-in'
                ? <div><button type="button" disabled={busy || switching} onClick={() => void action({ type: 'agyAuth', action: 'cancel', controlEpoch: snapshot.controlEpoch })}>{t('conversation.agyAuth.cancel')}</button></div>
                : <>
                  {agyAuth.methods.length > 0 && <div className={styles.signInMethods}>{agyAuth.methods.map(method => <button key={method} type="button" className={method === 'oauth-personal' ? styles.primary : undefined} disabled={busy || switching}
                    onClick={() => void action({ type: 'agyAuth', action: 'signIn', method, controlEpoch: snapshot.controlEpoch })}>
                    {t(method === 'oauth-personal' ? 'conversation.agyAuth.google' : 'conversation.agyAuth.enterprise')}
                  </button>)}</div>}
                  <div className={styles.signInAlternatives}>
                    <button type="button" disabled={busy || switching} onClick={() => void changeMode('terminal')}>{t('conversation.agyAuth.terminal')}</button>
                    <button type="button" disabled={busy || switching} onClick={() => void action({ type: 'agyAuth', action: 'retry', controlEpoch: snapshot.controlEpoch })}>{t('conversation.agyAuth.retry')}</button>
                  </div>
                </>}
            </section>}
            {startup?.status === 'cancelled' && <p className={styles.notice}>{t('conversation.startupPaused')} <button type="button" disabled={busy} onClick={() => void action({ type: 'startup', startupId: startup.id, action: 'resume', controlEpoch: snapshot.controlEpoch })}>{t('conversation.startupResume')}</button></p>}
            {activeAction === 'new' && <p className={styles.notice} role="status">{t('conversation.newPending')} <button type="button" disabled={switching} onClick={() => void changeMode('terminal')}>{t('conversation.openTerminalCommand')}</button></p>}
            {noticeError && <ConversationNotice kind={!error && snapshot?.connection === 'disconnected' ? 'connection' : 'error'} message={noticeError} />}
          </ScrollArea>
        </div>}
        {snapshot && mainVisible && !switching && !historyView && <ConversationNavigation key={terminalId + ':' + snapshot.threadId} items={snapshot.items} scrollRef={scrollRef} navigationRef={navigationRef} following={follow} onNavigate={() => { follow.current = false; setShowLatest(true) }} />}
        {snapshot && <ConversationClips ref={clips} key={JSON.stringify([terminalId, terminal?.workspaceId, terminal?.pid, snapshot.threadId])}
          terminalId={terminalId} provider={t(`provider.${snapshot.engine}`)} visible={mainVisible && !switching}
          header={sideChatHeader} main={conversationHost} scroll={scrollRef} navigation={navigationRef} following={follow}
          onNavigate={() => setShowLatest(true)} files={historyView ? historyFiles : filePanel}
          reviewing={historyView ? !!historyFiles.selection : !!selectedFilesTurn?.changes}
          renderReview={(review, clipPanel) => historyView
            ? historyView.threadId === snapshot.threadId && historyView.pid === terminal?.pid && visible && conversation && <ConversationHistoryBrowser
              key={`${terminalId}:${terminal?.pid}:${snapshot.threadId}:${snapshot.controlEpoch}`} terminalId={terminalId} threadId={snapshot.threadId} engine={snapshot.engine} workspacePath={terminal?.cwd}
              filePanel={historyFiles} review={review} bookmark={historyView} openFile={openFile} close={closeHistory} onAgent={subagents.open}>{clipPanel}</ConversationHistoryBrowser>
            : <>{selectedFilesTurn?.changes && <ConversationFileChangesPanel key={selectedFilesTurn.key}
              panel={filePanel} turnId={selectedFilesTurn.key} files={selectedFilesTurn.changes.files} {...review}
              incomplete={selectedFilesTurn.changes.incomplete || !!snapshot.truncated} openFile={openFile}
              onReview={canReviewProject && projectPath ? () => reviewInGit({ cwd: projectPath, terminalId, turn: selectedFilesTurn.key }) : undefined}
              onFeedback={snapshot.capabilities.submit ? (path, quote) => addFeedback(path, quote, selectedFilesTurn.key) : undefined} />}{clipPanel}</>} />}
        </div>
        <div className={styles.latestAnchor}>{showLatest && !historyView && <button type="button" className={styles.latest} data-unread={unread || undefined} aria-label={t('conversation.latest')} title={t('conversation.latest')} onClick={() => {
          navigationRef.current?.cancel()
          closeHistory()
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
        }}><ArrowDown size={16} aria-hidden="true" /></button>}</div>
        {canReviewContext && <button type="button" className={styles.reviewContext} aria-controls={interactionId} aria-expanded={!interactionHidden}
          onClick={() => setReadingContext(value => !value)}>{t(interactionHidden ? 'conversation.returnToInteraction' : 'conversation.reviewContext')}</button>}
        {updatePrompt ? null : (!snapshot || snapshot.capabilities.submit) ? <AgentComposer terminalId={terminalId}
          placeholder={toolbarHost && snapshot ? t('common:quickSplit.reply', { agent: t(`provider.${snapshot.engine}`) }) : undefined}
          historyScope={historyScope} workspacePath={terminal?.cwd} references={references} snapshot={snapshot} visible={mainVisible} setDraft={setDraft} inputRef={inputRef} canSend={Boolean(canEnqueue && !editing && !subagents.active)} hasOutgoing={!!outgoing.length} busy={busy || !!editing} switching={switching} send={send} action={action} changeMode={changeMode} />
          : <div className={styles.readOnly}><span>{t('conversation.readOnly')}</span><Button variant="plain" type="button" onClick={() => void changeMode('terminal')}>{t('conversation.openTerminalCommand')}</Button></div>}
      </ScrollArea>
      {snapshot && subagents.view && <ConversationSubagents key={subagents.view.agent.threadId} {...subagents.view}
        snapshot={snapshot} terminalId={terminalId} visible={visible && !switching} focused={focused} workspacePath={terminal?.cwd} openFile={openFile} />}
      {snapshot && terminal && sideChatHeader && <ConversationSideChat key={JSON.stringify([terminalId, terminal.workspaceId, terminal.pid, snapshot.threadId])}
        owner={{ terminalId, workspaceId: terminal.workspaceId, pid: terminal.pid, threadId: snapshot.threadId }}
        snapshot={snapshot} workspacePath={terminal.cwd} visible={mainVisible && !switching} focused={focused}
        header={sideChatHeader} main={conversationHost} pinSelection={() => clips.current?.pinSelection()} input={inputRef} canReturn={!!snapshot.capabilities.submit && !editing}
        returnToMain={text => {
          const row = findTerminalInState(useWorkspaceStore.getState(), terminalId)
          if (!row || row.pid !== terminal.pid || row.workspaceId !== terminal.workspaceId || latest.current?.threadId !== snapshot.threadId) return false
          const draft = row.conversationDraft
          const next = draft ? draft + '\n\n' + text : text
          if (next.length > 32000) return false
          setDraft(next)
          return true
        }} />}
      {switching && <div className={styles.modeLoading} role="status" aria-live="polite">{t('conversation.switching')}</div>}
    </div>

  </section>
  </ConversationForkProvider>
  </ConversationImagePreviewScope>
})
