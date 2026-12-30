import { useCallback, useLayoutEffect, useEffect, useId, useMemo, useRef, useState } from 'react'
import { CODEX_DEFAULT, CODEX_ENGINE, codexDefaultEffort, codexEfforts, codexSelection, type CodexStatus } from '../../../../shared/superagent-engine'
import { ParallelActivities, TopicPlans, useParallelActivities } from './ParallelActivities'
import { useWorkGroups } from './WorkGroups'
import { GroupDock, GroupResume, useGroupNotices } from './GroupNotices'
import { DockedWorkers } from './SuperAgentApproval'
import { Button, Select } from '@janusx/ui'
import { SuperAgentToolButton } from './SuperAgentToolButton'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import { createPortal } from 'react-dom'
import { AtSign, Check, ChevronUp, History, Square, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useWorkspaceStore } from '@/stores/workspace'
import { isSuperAgentEnabled, useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import type { ProjectWorkflowSelection } from '../../../../shared/project-workflow'
import { capabilityPrompt, designPreviewIntent, unspecifiedPreview, scenarioShortcut, superAgentDesignViewRequest, type ConversationCapability } from '../../../../shared/conversation-capabilities'
import { hasPluginProjectAccess } from '../../../../shared/plugin-project-access'
import { usePluginSnapshot } from '@/extensions/plugin-snapshot'
import { findFigmaDesignLink } from '../../../../shared/codex-figma'
import { DESIGN_VIEW } from '../../../../shared/design/plugin'
import { extensionRegistry } from '@/extensions/registry'
import { openBesideSuperAgent } from '@/lib/superagent-navigation'
import { openSuperAgentDesign } from '@/design/open-preview'
import { useWorkerPreviews, workerDesignInstruction } from '@/design/worker-previews'
import { previewKey, resolvePreview, type PreviewChoice } from '@/design/resolve-preview'
import { useWorktreeStore } from '@/stores/worktree'
import { PreviewAction } from './PreviewAction'
import { ProjectWorkflowMenu } from './ProjectWorkflowControls'
import { JanusCompanion } from './JanusCompanion'
import { JanusChat } from './JanusChat'
import { useJanusChatController, useJanusChatRegistry } from './JanusChatProvider'
import { SuperAgentBoard, type BoardTarget, useConversationBoard, WorkflowTabs } from './SuperAgentBoard'
import { RecordNavigation, type RecordKind } from './RecordPanel'
import { FoldedWorkers } from './FoldedWorkers'
import { WorkflowLibrary } from './WorkflowLibrary'
import { WorkflowDrafts } from './WorkflowDrafts'
import { scopedWorkKey } from './SuperAgentPresentation'
import { canSupplement, workerRequest, workerRequestKey } from './workerBoard'
import { latestSuperAgentReply, placeWorkflowPlans, replyPreview, SuperAgentAuthor } from './SuperAgentReply'
import { SuperAgentTopics, type TopicActivity } from './SuperAgentTopics'
import { SuperAgentHistory } from './SuperAgentHistory'
import { TaskManager } from './TaskManager'
import { SuperAgentStartup, SuperAgentStandby, useStartup } from './SuperAgentStartup'
import { SuperAgentDecisions, SuperAgentWorkflowPlans, useWorkContext } from './SuperAgentWork'
import styles from './SuperAgentWorkspace.module.css'

function blueprintAccess(plugins: ReturnType<typeof usePluginSnapshot.getState>['plugins'], projectId: string) {
  return ['official.blueprint', 'official.weave'].every(id => plugins.some(plugin =>
    plugin.manifest.id === id && plugin.source.kind === 'official' && plugin.enabled && hasPluginProjectAccess(plugin, projectId)
    && (id === 'official.weave' || plugin.manifest.native?.methods?.includes('views.brief'))))
}

// weave:agent-superagent-work-items
type WorkspaceProps = { visible: boolean; focused: boolean; toolbarHost: HTMLDivElement | null }

export function SuperAgentWorkspace(props: WorkspaceProps) {
  return <WorkflowDrafts><WorkspaceContent {...props} /></WorkflowDrafts>
}

function WorkspaceContent({ visible, focused, toolbarHost }: WorkspaceProps) {
  const { t } = useTranslation('janus')
  const chat = useJanusChatController()
  const registry = useJanusChatRegistry()
  const selected = chat.superAgentModel ?? chat.superAgentDefault
  const selectionError = !chat.superAgentModel && chat.superAgentDefaultError
  const native = selected?.providerId === CODEX_ENGINE
  const [status, setStatus] = useState<CodexStatus>()
  useEffect(() => {
    if (!visible || !native) return
    let request = 0
    const refresh = async () => {
      const current = ++request
      try {
        const next = await window.electron.llm.getCodexStatus()
        if (current === request) setStatus(next)
      } catch {
        if (current === request) setStatus({ state: 'unavailable' })
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('janus:llm-config-changed', refresh)
    return () => {
      request++
      window.removeEventListener('focus', refresh)
      window.removeEventListener('janus:llm-config-changed', refresh)
    }
  }, [native, visible])
  const catalog = status?.state === 'ready' ? status : undefined
  const catalogError = status && status.state !== 'ready' && t(`llm:configuration.codexStatus.${status.state}`)
  const levels = native ? codexEfforts(catalog, selected.modelId) : []
  const missingEffort = native && !!catalog && !!selected.reasoningEffort && !levels.includes(selected.reasoningEffort)
  const canSelectEffort = native && (levels.length > 0 || missingEffort)
  const cliEffort = native ? codexDefaultEffort(catalog, selected.modelId) : undefined
  const effortValue = native && !canSelectEffort ? selected.reasoningEffort ?? cliEffort : undefined
  const effort = effortValue && t(`terminal:conversation.efforts.${effortValue}`, { defaultValue: effortValue })
  const modelOptions = useMemo(() => {
    const modelLabel = (modelId: string) => {
      const cliDefault = modelId === CODEX_DEFAULT
      const current = native && selected.modelId === modelId
      if (!cliDefault && !current) return undefined
      const name = cliDefault ? catalog?.defaultModel : modelId
      return [name, name && current && effort, cliDefault && t('llm:configuration.cliDefault')].filter(Boolean).join(' · ')
    }
    const options = [...(chat.modelOptions ?? []), ...Array.from(new Set([
      CODEX_DEFAULT, ...(catalog?.models ?? []), ...(native ? [selected.modelId] : []),
    ]), modelId => ({ providerId: CODEX_ENGINE, providerName: CODEX_DEFAULT, modelId, label: modelId,
      modelLabel: modelLabel(modelId),
      isDefault: false, isProviderDefault: modelId === CODEX_DEFAULT }))]
    if (selected && !native && !options.some(m => m.providerId === selected.providerId && m.modelId === selected.modelId)) {
      const channel = options.find(m => m.providerId === selected.providerId)
      options.push({ ...selected, providerName: channel?.providerName ?? selected.providerId, label: selected.modelId,
        isDefault: false, isProviderDefault: false })
    }
    return options
  }, [chat.modelOptions, catalog, effort, native, selected, t])
  const activeModel = selectionError ? null : selected ? modelOptions.find(item => item.providerId === selected.providerId
    && item.modelId === selected.modelId) ?? null : modelOptions.find(item => item.isDefault) ?? null
  const transcriptId = useId()
  const [stopHost, setStopHost] = useState<HTMLSpanElement | null>(null)
  const [finderHost, setFinderHost] = useState<HTMLDivElement | null>(null)
  const historyId = useId()
  const shelfId = useId()
  const [searchConversation, setSearchConversation] = useState<string>()
  const [shelfConversation, setShelfConversation] = useState<string>()
  const historyButton = useRef<HTMLButtonElement>(null)
  const [taskView, setTaskView] = useState<{ fromHistory: boolean }>()
  const manageFromHistory = useCallback((manage: boolean) => {
    if (!manage) setTaskView(undefined)
    else setTaskView(current => current?.fromHistory ? current : { fromHistory: true })
  }, [])
  // Keep the editor mounted while the restored conversation replaces the temporary id.
  const [initialChat, setInitialChat] = useState<string>()
  useLayoutEffect(() => {
    if (registry.persistenceReady && !initialChat) setInitialChat(chat.conversationId)
  }, [registry.persistenceReady, chat.conversationId, initialChat])
  const historyOpen = useSuperAgentUIStore(state => state.historyOpen)
  useEffect(() => () => useSuperAgentUIStore.setState({ historyOpen: false }), [])
  const [sendError, setSendError] = useState('')
  const [figmaNotice, setFigmaNotice] = useState(false)
  const [previewChoices, setPreviewChoices] = useState<PreviewChoice[]>([])
  const [directPreview, setDirectPreview] = useState<PreviewChoice>()
  const [workflowSelection, setWorkflowSelection] = useState<ProjectWorkflowSelection>()
  const insertDraft = useRef<((text: string, options?: { requireEmpty: boolean }) => boolean) | null>(null)
  const [workerTarget, setWorkerTarget] = useState<BoardTarget>()
  const [targetId,setTargetId]=useState<string|null>(null)
  const [pendingWorkspaceChecks, setPendingWorkspaceChecks] = useState(0)
  const focusedWorkspaceId = useWorkspaceStore(state => state.activeWorkspaceId)
  const multipleWorkspaces = useWorkspaceStore(state => state.workspaces.length > 1)
  const workspaces = useSuperAgentWorkspaces()
  const showingHistory = historyOpen && workspaces.length > 0
  const locatingWork = useSuperAgentUIStore(state => !!state.workFocus && !state.workFocus.handled)
  const tasks = showingHistory && (!locatingWork || taskView?.fromHistory) ? taskView : undefined
  const historyOverlay = showingHistory && !tasks
  const directTasks = !!tasks && !tasks.fromHistory
  const backToHistory = tasks?.fromHistory ? () => manageFromHistory(false) : undefined
  useEffect(() => { if (!tasks) setTaskView(undefined) }, [tasks])
  const continuity = useWorkGroups()
  const focusedWorkspace = workspaces.find(row => row.id === focusedWorkspaceId)
  const workspaceId = focusedWorkspace?.id ?? null
  const workspacePath = focusedWorkspace?.path
  const hasBlueprint = usePluginSnapshot(state => workspaces.some(row => blueprintAccess(state.plugins, row.id)))
  const topics = registry.topicConversations.filter(row => row.topic?.rootId === chat.conversationId
    && (!row.topic.workspaceId || workspaces.some(item => item.id === row.topic!.workspaceId)))
  const activities = useParallelActivities(topics)
  const board = useConversationBoard(chat.conversationId, topics, continuity.groups, workerTarget, !!tasks)
  const { targetWork } = board
  const targetIssue = workerTarget && (targetWork && workerRequest(targetWork) ? t('board.handleRequest', { title: workerTarget.title })
    : !targetWork || !canSupplement(targetWork) ? t('board.workerUnavailable') : '')
  const previews = useWorkerPreviews(chat.conversationId, workspaceId, visible && !historyOverlay, topics.map(topic => topic.id))
  const origin = useRef({ conversationId: chat.conversationId, workspaceId, visible: visible && !historyOverlay, tasks })
  origin.current = { conversationId: chat.conversationId, workspaceId, visible: visible && !historyOverlay, tasks }
  const target = topics.find(c => c.id === targetId)
  useEffect(() => { setTargetId(null); setWorkerTarget(undefined); setWorkflowSelection(undefined); setSendError('') }, [chat.conversationId])
  useEffect(() => { setFigmaNotice(false); setPreviewChoices([]); setDirectPreview(undefined) }, [chat.conversationId])
  const activeTopics = topics.filter(c => registry.streamingIds.has(c.id) || c.topic!.inputs.some(input => ['running', 'queued', 'steering', 'accepted'].includes(input.state)))
  const analysisCount = activeTopics.length + Number(chat.isStreaming)
  const canStop = analysisCount > 0
  const destinations = topics.filter(row => row.topic?.state === 'ready' && !row.topic.direct && !row.topic.inspect && !row.topic.waitFor)
  const clearRecipient = () => {
    setTargetId(null)
    setWorkerTarget(undefined)
    setWorkflowSelection(undefined)
    setSendError('')
    focusComposer()
  }
  // Multiple parallel topics have distinct budgets. Never combine their windows.
  const contextTopic = target ?? (activeTopics.length === 1 ? activeTopics[0] : activeTopics.length ? undefined :
    topics.reduce<typeof topics[number] | undefined>((last, row) => !row.topic?.direct && !row.topic?.inspect &&
      (!last || row.updatedAt >= last.updatedAt) ? row : last, undefined))
  const modelContext = contextTopic && activeModel && contextTopic.providerId === activeModel.providerId &&
    contextTopic.modelId === activeModel.modelId ? registry.topicContext(contextTopic.id) : undefined
  const stopConversation = () => {
    for (const topic of activeTopics) registry.topics.stop(topic.id)
    if (chat.isStreaming) chat.stop()
  }
  const root = useRef<HTMLDivElement>(null)
  const focusComposer = () => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.janus-chat-input-wrapper:not([hidden]) .janus-chat-input')?.focus({ preventScroll: true }))
  const toggleChat = () => {
    if (tasks) showRecords()
    board.toggleChat()
    focusComposer()
  }
  const selectWorkflow = (selection: ProjectWorkflowSelection) => {
    if (!workspaces.some(item => item.id === selection.workspaceId)) return
    setWorkerTarget(undefined)
    setTargetId(null)
    setWorkflowSelection(selection)
    setSendError('')
    focusComposer()
  }
  const planActions = {
    activities,
    fill: (text: string, topicId: string) => {
      if (workerTarget || workflowSelection || targetId && targetId !== topicId || !insertDraft.current) return false
      if (!insertDraft.current(text, { requireEmpty: !targetId })) return false
      setTargetId(topicId)
      setWorkerTarget(undefined)
      setWorkflowSelection(undefined)
      return true
    },
    save: (workspaceId: string, id: string, name: string) => selectWorkflow({ workspaceId, id, name, action: 'save' }),
  }
  const showingShelf = visible && !showingHistory && shelfConversation === board.rootId && board.cards.archive.length > 0
  useEffect(() => {
    if (!showingShelf) setShelfConversation(undefined)
  }, [showingShelf])
  const search = visible && !showingHistory && !showingShelf && searchConversation === board.rootId
  useEffect(() => {
    if (!search) setSearchConversation(undefined)
  }, [search])
  const showRecords = (kind?: RecordKind) => {
    setTaskView(undefined)
    setSearchConversation(kind === 'search' ? board.rootId : undefined)
    setShelfConversation(kind === 'folded' ? board.rootId : undefined)
    useSuperAgentUIStore.setState({ historyOpen: kind === 'history', workFocus: null })
  }
  const work = useWorkContext()
  const plans = placeWorkflowPlans(work?.workflows ?? [], chat, topics)
  const unread = useSuperAgentUIStore(state => state.inbox.some(item => item.readAt === undefined) || state.inboxErrors.length > 0)
  const { active: open, chatOpen } = board
  const { scopedGroups } = board
  const notices = useGroupNotices(chat.conversationId, scopedGroups, board.allGroups, visible && !showingHistory && !board.panel)
  const standby = !open && !chatOpen && !activities.proposals.size && !notices.expanded
  const startup = useStartup(standby && !showingHistory && !showingShelf && !search && !work?.error)
  const docked = new Set(notices.expanded ? notices.requests.flatMap(row => row.worker?.id ?? []) : [])
  const inline = new Set(open && !board.panel && board.group ? board.group.items.map(item => item.id) : [])
  for (const id of docked) inline.add(id)
  const activity = new Map<string, TopicActivity>()
  const decisions = new Map<string, Set<string>>()
  for (const [id, request] of activities.proposals) activity.set(id, { state:'approval', request })
  // Use the original, workspace-scoped conversation, never a delivery, title
  // or the currently selected tab. The canvas owns its own decisions.
  if (chatOpen) for (const group of board.groups) for (const item of group.items) {
    if (!item.view || docked.has(item.id)) continue
    const { detail, worker, schedule } = item.view
    const { workspaceId, sourceInputId } = detail.work
    const owner = detail.inputs.find(row => row.id === sourceInputId)?.conversationId
      ?? worker?.conversationId ?? schedule?.conversationId ?? group.flow?.conversationId
    if (!owner || !topics.some(row => row.id === owner && row.topic?.fork && row.topic.workspaceId === workspaceId)) continue
    const request = workerRequest(item)
    if (request) {
      const key = scopedWorkKey(workspaceId, detail.work.id)
      inline.add(key)
      const keys = decisions.get(owner) ?? new Set<string>()
      keys.add(key)
      decisions.set(owner, keys)
      if (activity.get(owner)?.state !== 'approval') activity.set(owner, {
        state:request === 'waitingAnswer' ? 'question' : 'approval', request:workerRequestKey(item.view),
      })
    } else if (!activity.get(owner)?.request) {
      if (item.state === 'running' || item.state === 'starting') activity.set(owner, { state:'running' })
      else if (item.state === 'queued' && !activity.has(owner)) activity.set(owner, { state:'queued' })
    }
  }
  const libraryWorkspace = board.source ? workspaces.find(row => row.id === board.source?.workspaceId) : focusedWorkspace
  const stopLabel = t('topics.allAnalyses', { count: analysisCount })
  const stopGroup = analysisCount > 1 && <ThemedTooltip label={t('topics.stopAll') + ' · ' + analysisCount} placement="bottom">
    <Button variant="plain" type="button" className={styles.stopGroup} data-stop-analyses="" aria-label={stopLabel} onClick={stopConversation}>
      <Square size={11} fill="currentColor" />{stopHost && chatOpen && stopLabel}
    </Button>
  </ThemedTooltip>
  const toolbar = <div className={styles.toolbar} data-superagent-toolbar="" onKeyDown={event => {
    // The toolbar is portalled outside the chat and keeps focus when a workflow view opens.
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
    if (tasks && (event.target as Element).closest('[data-work-tasks]')) {
      event.preventDefault()
      event.stopPropagation()
      closeRecords()
      return
    }
    if (!board.panel || chatOpen || showingHistory || showingShelf || search ||
      !(event.target as Element).closest('[data-workflow-tab]')) return
    event.preventDefault()
    event.stopPropagation()
    board.show()
    focusComposer()
  }}>
    {stopHost && chatOpen ? createPortal(stopGroup, stopHost) : stopGroup}
    <div className={styles.finderHost} ref={setFinderHost} />
    <WorkflowTabs board={board} workspaceId={workspaceId} history={showingHistory}
      tasks={workspaces.length ? { panel: tasks ? historyId : undefined, unread, open() {
        if (tasks) { closeRecords(); return }
        setTaskView({ fromHistory: false })
        useSuperAgentUIStore.setState({ historyOpen: true, workFocus: null })
      } } : undefined}
      shelfId={showingShelf ? shelfId : undefined} toggleShelf={() => setShelfConversation(showingShelf ? undefined : board.rootId)} />
    {workspaces.length > 0 && <SuperAgentToolButton label={t('superagent.history')}
      ref={historyButton} data-work-history="" aria-controls={showingHistory && !directTasks ? historyId : undefined} aria-expanded={showingHistory && !directTasks}
      onClick={() => {
        showRecords(historyOpen && !directTasks ? undefined : 'history')
        if (historyOpen && !directTasks) focusComposer()
      }}>
      <History size={16} strokeWidth={1.7} aria-hidden="true" />
    </SuperAgentToolButton>}
  </div>
  const showPreview = (item: PreviewChoice) => {
    if (!openSuperAgentDesign(item.target, item.source)) setSendError(t('terminal:conversation.capabilities.designUnavailable'))
    else setDirectPreview(item)
  }
  const canView = (item: PreviewChoice) => workspaces.some(row => row.id === item.target.workspaceId)
  const conversationPreviews: PreviewChoice[] = previews.previews.filter(canView)
  if (directPreview && canView(directPreview) && !conversationPreviews.some(item => previewKey(item) === previewKey(directPreview))) {
    conversationPreviews.unshift(directPreview)
  }
  const empty = !board.group?.flow && !board.attention && !topics.length && !conversationPreviews.length
    && !chat.messages.length && !chat.pendingContent && !chat.isStreaming
  // A follow-up may restart an older topic. Prefer the most recently started
  // stream, regardless of where that topic appears in the transcript.
  const live = activeTopics.reduce((latest, topic) => {
    if (!registry.streamingIds.has(topic.id)) return latest
    const current = registry.getController(topic.id)
    return (current.turnStartedAt ?? 0) >= (latest.turnStartedAt ?? 0) ? current : latest
  }, chat)
  const waitingForReply = !board.attention && (live.isStreaming ? !live.pendingContent.trim() :
    activeTopics.some(row => row.topic!.state === 'routing' || row.topic!.inputs.some(input =>
      input.state === 'queued' || (input.state === 'running' && !row.messages.some(m => m.id === input.message.id)))))
  const briefText = () => {
    if (chatOpen) return t('board.collapseChat')
    if (waitingForReply) return t('topics.running')
    if (board.attention) return t('board.attention')
    // Completion clears pendingContent. Use the same saved answer as the
    // transcript, scoped to this root and its visible projects.
    if (!live.isStreaming && board.panel) return t('board.read')
    const last = latestSuperAgentReply([chat, ...topics])
    if (!live.isStreaming && !board.panel && notices.running && !board.group)
      return t('board.groupRunning', { title:notices.running.title })
    if (!live.isStreaming && last?.timeline?.weaveReceipt)
      return t('approvalUI.weaveSaved') + ' · ' + last.timeline.weaveReceipt.title
    const text = live.isStreaming ? live.pendingContent : last?.content
    return replyPreview(text ?? '') || (canStop ? t('topics.running') : empty && !open ? t('board.greeting') : t('board.read'))
  }
  const brief = briefText()
  const receipt = !chatOpen && !live.isStreaming && !waitingForReply ? notices.receipt : undefined
  const success = receipt && !receipt.leaving
  const working = t('topics.running')
  const stage = () => {
    if (activeTopics.some(row => row.topic?.resolvingWorkspace)) return t('topics.routingProject')
    if (activeTopics.some(row => row.topic?.state === 'routing')) return t('topics.routing')
    if (!live.isStreaming) return working
    const last = live.pendingTimeline?.blocks.at(-1)
    if (last?.kind === 'tool' && !last.endedAt && ['work_route', 'work_plan'].includes(last.entry.toolName))
      return t('topics.dispatching')
    if (live.pendingTimeline?.timingMs?.context !== undefined) return t('topics.awaitingModel')
    return activeTopics.some(row => row.id === live.conversationId && row.topic?.reportId)
      ? t('topics.readingReport') : t('topics.preparingContext')
  }
  const progressLabel = stage()
  const choosePreview = () => {
    if (conversationPreviews.length === 1) showPreview(conversationPreviews[0])
    else setPreviewChoices(conversationPreviews)
  }
  const closeRecords = () => {
    showRecords()
    focusComposer()
  }
  return <RecordNavigation.Provider value={{
    search, history: workspaces.length > 0, folded: board.cards.archive.length, show: showRecords,
    read: () => { if (!chatOpen) board.toggleChat() },
  }}>
  <section ref={root} className={styles.workspace} data-superagent-workspace="" data-session-canvas={visible ? 'conversation' : undefined} aria-label={t('superagent.workspace')}>
    {visible && (toolbarHost ? createPortal(toolbar, toolbarHost) : toolbar)}
    {showingShelf && <FoldedWorkers board={board} id={shelfId} dismiss={() => setShelfConversation(undefined)} />}
    {visible && showingHistory && !directTasks && <SuperAgentHistory id={historyId} trigger={historyButton} board={board} key={chat.conversationId}
      manage={!!tasks} setManage={manageFromHistory}
      plans={plans.history} selectWorkflow={selection => {
        useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })
        selectWorkflow(selection)
      }}
      conversationId={chat.conversationId} workspaces={workspaces} groups={continuity.groups} groupError={continuity.error} onBack={closeRecords} />}
    <div className={styles.body}
      data-refresh-content={visible ? 'ready' : 'inactive'}>
      <section className={styles.chat} aria-label={chatOpen ? t('board.chat') : undefined}
        data-superagent-design="multi-input" data-superagent-view={open ? 'work' : chatOpen ? 'conversation' : 'waiting'}
        onKeyDown={event => {
          if (event.key === 'Escape' && notices.expanded && !event.defaultPrevented && !event.nativeEvent.isComposing &&
            !(event.target as HTMLElement).closest('dialog,[role="dialog"],[role="menu"],[aria-expanded="true"][role="combobox"]')) {
            event.preventDefault(); event.stopPropagation()
            notices.close()
            focusComposer()
            return
          }
          if ((!chatOpen && !board.panel) || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
          const target = event.target as HTMLElement
          if (!event.currentTarget.contains(target) || target.closest('dialog,[role="dialog"],[role="menu"],[aria-expanded="true"][role="combobox"]')
            || event.currentTarget.querySelector('.janus-chat-input-wrapper:not([hidden]) [aria-haspopup][aria-expanded="true"]')) return
          event.preventDefault()
          event.stopPropagation()
          if (backToHistory) backToHistory()
          else if (tasks) closeRecords()
          else if (chatOpen) toggleChat()
          else board.show()
        }}>
        <JanusChat key={!initialChat || chat.conversationId === initialChat ? 'initial' : chat.conversationId}
          preparing={!registry.persistenceReady} externalStop={analysisCount > 1} onDraftStart={startup.dismiss}
          recipient={workerTarget || workflowSelection || targetId || destinations.length > 1 ?
            <div className={styles.recipient} data-worker-target={workerTarget?.workId} data-branch-target={targetId ?? undefined}
              data-project-workflow-selection={workflowSelection?.action}>
              <AtSign size={14} aria-hidden />
              {workerTarget ? <span title={workerTarget.title}>{t('topics.toTopic', { title: workerTarget.title })} · {t('board.once')}</span>
                : workflowSelection ? <span>{t(`projectWorkflow.action.${workflowSelection.action}`)} · {workflowSelection.name}{'version' in workflowSelection && ' · ' + t('projectWorkflow.version', { version: workflowSelection.version })}</span>
                : <Select ariaLabel={t('topics.delivery')} value={targetId ?? ''} appearance="unstyled" className={styles.destination}
                  options={[{ value: '', label: t('topics.autoRoute') },
                    ...(targetId && !destinations.some(row => row.id === targetId) ? [{ value: targetId, label: target?.title ?? t('topics.targetUnavailable') }] : []),
                    ...destinations.map(row => ({ value: row.id, label: t('topics.toTopic', { title: row.title }) }))]}
                  onChange={id => { setTargetId(id || null); setSendError(''); focusComposer() }} />}
              {(workerTarget || workflowSelection || targetId) && <Button variant="plain" aria-label={t(workflowSelection ? 'projectWorkflow.clear' : 'topics.cancelTarget')}
                onClick={clearRecipient}><X size={14} /></Button>}
            </div> : undefined} messagesHidden={!chatOpen} docked conversationStyle emptyState={false} showConversationNavigation={false} showWorkspaceScope={false} showContextIndicator={false}
          aboveComposer={submitting => <>
            {standby && (startup.playing
              ? <SuperAgentStartup ready={registry.persistenceReady} active={visible} onComplete={startup.finish} />
              : <SuperAgentStandby guides={startup.guides} loading={!registry.persistenceReady || !!work?.loading} />)}
            {!open && work?.error && <p className={styles.branchTarget} role="alert">{work.error}</p>}
            <DockedWorkers.Provider value={docked}><SuperAgentBoard rootId={chat.conversationId} board={board}
              tasks={visible && tasks && <TaskManager key={chat.conversationId} id={historyId} board={board}
                conversationId={chat.conversationId} close={closeRecords} back={backToHistory} />}
              library={<WorkflowLibrary key={libraryWorkspace?.id + '/' + board.source?.id} workspaceId={libraryWorkspace?.id ?? ''} conversationId={chat.conversationId}
                current={board.group?.flow} groups={board.groups} source={board.source} project={libraryWorkspace?.name ?? ''}
                show={board.show} select={selectWorkflow}
                fill={value => { setWorkflowSelection(undefined); setTargetId(null); setWorkerTarget(undefined); insertDraft.current?.(value) }} />}
              supplement={worker => {
                setTargetId(null); setWorkflowSelection(undefined); setWorkerTarget(worker); setSendError(''); focusComposer()
              }} /></DockedWorkers.Provider>
            <GroupDock notices={notices} groups={scopedGroups} returnToInput={focusComposer} />
            <ParallelActivities key={chat.conversationId} {...planActions} inlinePlans={chatOpen}
              dock={!notices.expanded && !open && !chatOpen && activities.proposals.size === 1 && activeTopics.length < 2 && !workerTarget && !workflowSelection && !targetId} />
            <div className={styles.briefRow} hidden={notices.editing}>
            {!board.panel && <GroupResume notices={notices} />}
            <Button className={styles.brief} variant="plain" type="button" data-superagent-brief="" data-success={!!success || undefined}
              onMouseEnter={() => notices.hover(true)} onMouseLeave={() => notices.hover(false)}
              onFocus={() => notices.focus(true)} onBlur={() => notices.focus(false)}
              aria-expanded={chatOpen} aria-controls={transcriptId} aria-label={t(chatOpen ? 'board.collapseChat' : 'board.read')}
              aria-describedby={chatOpen ? undefined : transcriptId + (success ? '-receipt' : '-brief')} onClick={() => { notices.clear(); toggleChat() }}
              title={!chatOpen && (submitting || waitingForReply) ? progressLabel : success ? receipt.text : brief}>
              <span className={styles.briefFace}><JanusCompanion pose="idle" direction={1} still />
                <Check size={12} aria-hidden /></span>
              <span id={transcriptId + '-receipt'} className={styles.success} role="status" aria-hidden={!success}>{receipt?.text}</span>
              <span id={transcriptId + '-brief'} aria-live="polite" aria-atomic="true"
                aria-label={!chatOpen && (submitting || waitingForReply) ? progressLabel : undefined}
                aria-busy={!submitting && !waitingForReply && live.isStreaming && !chatOpen}>{submitting && !chatOpen ? working : brief}</span>
              <ChevronUp size={13} aria-hidden="true" />
            </Button>
            </div>
            {(targetIssue || sendError) && <p role="alert" className={styles.branchTarget}>{targetIssue || sendError}</p>}
            <span role="status" className={styles.announcement}>{pendingWorkspaceChecks > 0 && t('superagent.checkingWorkspace')}</span>
            {figmaNotice && <p role="status" className={styles.branchTarget}>{t('terminal:conversation.capabilities.figmaLookupIssue')}</p>}
            {previewChoices.length > 0 && <div className={styles.previewChoices}>
            {previewChoices.filter(canView).map(item => <PreviewAction key={previewKey(item)} item={item} detail open={() => { showPreview(item); setPreviewChoices([]) }} />)}
            <Button variant="plain" className={styles.toolbarButton} type="button" aria-label={t('topics.cancelTarget')} onClick={() => { setPreviewChoices([]); focusComposer() }}><X size={13} /></Button>
          </div>}
          </>}
          contextComposer={{ id: 'superagent:' + chat.conversationId, workspacePath, insertDraft,
            extraMenu: workspaceId ? close => <>
              {conversationPreviews.length > 0 && <Button variant="plain" type="button" onClick={() => { choosePreview(); close() }}>{t('terminal:conversation.capabilities.openPreview')}</Button>}
              {extensionRegistry.getView('extension:official.figma/design') && <Button variant="plain" type="button" onClick={() => { openBesideSuperAgent('extension:official.figma/design', workspaceId); close() }}>Figma</Button>}
              <ProjectWorkflowMenu key={workspaceId} workspaceId={workspaceId} onSelect={selection => { selectWorkflow(selection); close() }} />
            </> : undefined }}
          dictationTarget={JSON.stringify([workspaceId, workerTarget?.workspaceId, workerTarget?.workId, targetId, workflowSelection])}
          workerShortcuts={workspaces}
          projectScenarios={hasBlueprint && !workerTarget && !workflowSelection && !targetId}
          modelOptions={modelOptions} activeModel={activeModel} modelContext={modelContext}
          modelNotice={selectionError || (native && catalogError) || (missingEffort && t('llm:configuration.effortUnavailable')) || chat.modelNotice}
          reasoning={canSelectEffort ? {
            levels, value: selected.reasoningEffort, cli: cliEffort,
            select: level => chat.selectModel(CODEX_ENGINE, selected.modelId, true, level),
          } : undefined}
          onResetModel={chat.superAgentModel ? chat.resetSuperAgentModel : undefined}
          onSelectModel={(provider, model) => chat.selectModel(provider, model, true, provider === CODEX_ENGINE
            ? codexSelection(catalog, model, selected?.reasoningEffort).reasoningEffort : undefined)}
          inputPlaceholderOverride={workflowSelection ? t(`projectWorkflow.placeholder.${workflowSelection.action}`) : target || workerTarget ? t('topics.additional')
            : board.panel === 'library' ? t('orchestration.nextGoal') : t('board.message')}
          visible={visible} focused={visible && focused && !historyOverlay && !showingShelf} modeColor="var(--interaction-accent)"
          messages={[]} pendingContent="" isStreaming={canStop} error={null}
          onSend={async (text, context) => {
            let previewRequest: string | undefined
            // A slow submit must not take the user away from a newly opened task or project.
            const revealSubmission = (eventId?: string) => {
              if (tasks && (origin.current.tasks !== tasks || origin.current.conversationId !== chat.conversationId ||
                origin.current.workspaceId !== workspaceId || !origin.current.visible)) return
              if (eventId) {
                if (tasks) showRecords()
                board.follow(eventId)
              } else if (tasks) toggleChat()
              else board.readSubmission()
            }
            const needsWorkspaceCheck = multipleWorkspaces && !workerTarget && !targetId && !workflowSelection && context?.worker?.kind !== 'worker'
            if (needsWorkspaceCheck) setPendingWorkspaceChecks(count => count + 1)
            try {
              if (!registry.persistenceReady) throw new Error(t('topics.loading'))
              if (missingEffort && !workerTarget && context?.worker?.kind !== 'worker') {
                throw new Error(t('llm:configuration.effortUnavailable'))
              }
              setSendError('')
              setFigmaNotice(false)
              const checkTarget = (id: string) => {
                const project = useWorkspaceStore.getState().workspaces.find(row => row.id === id)
                if (!project || !isSuperAgentEnabled(id) || origin.current.conversationId !== chat.conversationId ||
                  !workspaces.some(row => row.id === id && row.path === project.path)) throw new Error(t('topics.targetUnavailable'))
                return project
              }
              const scenario = scenarioShortcut(text)
              if (scenario !== undefined || context?.capabilities?.includes('scenario')) {
                const question = scenario ?? text.trim()
                if (!question || context?.worker || workerTarget || targetId || workflowSelection ||
                    context?.capabilities?.some(id => id !== 'scenario') || text.includes('[[engine:')) {
                  throw new Error(t('terminal:conversation.capabilities.scenarioQuestion'))
                }
                await registry.topics.submit(chat.conversationId, focusedWorkspaceId, question, true,
                  { ...context, text: question, references: context?.references ?? [], capabilities: ['scenario'] }, {
                    resolveWorkspace: true,
                    prepare: async id => {
                      if (!id) throw new Error(t('superagent.clarifyWorkspace'))
                      if (!(await window.electron.superAgent?.workerPolicy())?.weave || !blueprintAccess(usePluginSnapshot.getState().plugins, id))
                        throw new Error(t('superagent.scenarioUnavailable'))
                      checkTarget(id)
                      return capabilityPrompt(question, ['scenario'])
                    },
                  })
                revealSubmission()
                return
              }
              if (workerTarget) {
                if (context?.worker || targetId || workflowSelection) throw new Error(t('topics.targetConflict'))
                if (targetIssue) throw new Error(targetIssue)
                context = { ...context, text: context?.text ?? text, references: context?.references ?? [], worker:workerTarget }
              }
              if(targetId&&!target)throw new Error(t('topics.targetUnavailable'))
              if(target&&context?.worker?.kind==='worker')throw new Error(t('topics.targetConflict'))
              if (workflowSelection && context?.worker?.kind === 'worker') throw new Error(t('projectWorkflow.directConflict'))
              if (workflowSelection && workflowSelection.action !== 'save') {
                const latest = await window.electron.superAgent!.projectWorkflow(workflowSelection.workspaceId, workflowSelection.id).catch(() => undefined)
                if (!latest || latest.id !== workflowSelection.id || latest.version !== workflowSelection.version) throw new Error(t('orchestration.missing'))
              }
              const selectedContext = workflowSelection ? { ...context, text: context?.text ?? text, references: context?.references ?? [], projectWorkflow: workflowSelection } : context
              const previewIntent = designPreviewIntent(text)
              const previewFollowUp = unspecifiedPreview(text) && !context?.capabilities?.length && !workflowSelection
              const implicitDesign = (previewFollowUp || (previewIntent === 'show' && !multipleWorkspaces && workspaceId)) &&
                !context?.capabilities?.length && !workflowSelection && extensionRegistry.getView(DESIGN_VIEW)
              const capabilities: ConversationCapability[] = implicitDesign ? ['design'] : context?.capabilities ?? []
              const useDesign = capabilities.includes('design')
              const workId = context?.worker?.kind === 'worker' ? context.worker.workId : undefined
              const prepare = async (id: string | null) => {
                if (!id) throw new Error(t('superagent.clarifyWorkspace'))
                const project = checkTarget(id)
                if (useDesign && !extensionRegistry.getView(DESIGN_VIEW)) throw new Error(t('terminal:conversation.capabilities.designUnavailable'))
                const view = useDesign && !previewFollowUp && capabilities.length === 1 && !context?.references.length && !workflowSelection ? superAgentDesignViewRequest(text) : undefined
                if (view) {
                  const checkout = () => useWorktreeStore.getState().activePath(id, project.path) ?? project.path
                  const worktree = checkout()
                  const previewTarget = { workspaceId: id, worktree, workId, conversationId: chat.conversationId, title: '' }
                  const conversationIds = [chat.conversationId, ...registry.topicConversations.filter(row => row.topic?.rootId === chat.conversationId
                    && row.topic.workspaceId === id).map(row => row.id)]
                  setPreviewChoices([])
                  const choices = await resolvePreview(view, previewTarget, conversationPreviews, conversationIds, selected ?? activeModel)
                  checkTarget(id)
                  if (!origin.current.visible || !root.current) return
                  if (!workId && checkout() !== worktree) throw new Error(t('topics.targetUnavailable'))
                  if (!choices.length) throw new Error(t('terminal:conversation.capabilities.previewTargetNeeded'))
                  if (choices.length === 1) showPreview(choices[0])
                  else setPreviewChoices(choices)
                  return
                }
                const figma = capabilities.includes('figma') ? await (window.electron.design?.figmaContext
                  ? window.electron.design.figmaContext(id, undefined, text, true)
                  : Promise.resolve({ url: findFigmaDesignLink(text), issue: 'unavailable' })) : undefined
                checkTarget(id)
                if (figma && !figma.url) throw new Error(t('terminal:conversation.capabilities.figmaLinkNeeded'))
                if (figma?.issue) setFigmaNotice(true)
                if (useDesign) previewRequest = previews.begin(id, workId, !previewFollowUp && previewIntent !== 'manual' && origin.current.workspaceId === workspaceId)
                return capabilityPrompt(text, capabilities, { design: previewRequest ? workerDesignInstruction(previewRequest) : undefined, figma })
              }
              const eventId = board.panel === 'library' || workflowSelection?.action === 'run' ? crypto.randomUUID() : undefined
              await registry.topics.submit(chat.conversationId, focusedWorkspaceId, text, !!workflowSelection, selectedContext,
                { resolveWorkspace: true, targetId: target?.id, eventId, prepare: capabilities.length ? prepare : undefined })
              if (eventId || (!workerTarget && !context?.worker && (tasks || !board.group))) revealSubmission(eventId)
              setTargetId(current => current === targetId ? null : current)
              setWorkerTarget(current => current === workerTarget ? undefined : current)
              setWorkflowSelection(current => current === workflowSelection ? undefined : current)
            } catch (error) {
              if (previewRequest) previews.cancel(previewRequest)
              if (!targetIssue) setSendError(error instanceof Error ? error.message : String(error))
              throw error
            }
            finally { if (needsWorkspaceCheck) setPendingWorkspaceChecks(count => count - 1) }
          }} onRewrite={chat.rewrite} onStop={stopConversation}
          onRetry={chat.retry} onClear={chat.clear} conversationController={chat} resourceController={chat.resourceController}
          toolTraces={chat.toolTraces}
          transcriptContent={<>
            {empty && <div className={styles.greeting}>
              <SuperAgentAuthor />
              <p>{t('board.greeting')}</p>
            </div>}
            <SuperAgentTopics setStopHost={setStopHost} finderHost={finderHost} id={transcriptId} rootId={chat.conversationId} topics={topics} activity={activity}
              renderAfterMessage={message => {
                const attached = plans.byMessage.get(message)
                return attached && <SuperAgentWorkflowPlans plans={attached} compact onSelect={selectWorkflow} />
              }}
              renderActivity={id => chatOpen && <>
                {decisions.has(id) && <SuperAgentDecisions conversationId={id} only={decisions.get(id)} />}
                {activities.plans.some(plan => plan.conversationId === id) && <TopicPlans {...planActions} conversationId={id} />}
              </>}
              onSupplement={id => {
              setWorkerTarget(undefined); setWorkflowSelection(undefined); setTargetId(id); focusComposer()
            }} />
            <SuperAgentWorkflowPlans plans={plans.pending} onSelect={selectWorkflow} />
            {conversationPreviews.length > 0 && <div data-conversation-previews="" className={styles.conversationPreviews}>
              {conversationPreviews.map(item => <PreviewAction key={previewKey(item)} item={item} open={() => showPreview(item)} />)}
            </div>}
            <SuperAgentDecisions conversationId={chat.conversationId} inline={inline} />
          </>} />
      </section>
    </div>
  </section>
  </RecordNavigation.Provider>
}
