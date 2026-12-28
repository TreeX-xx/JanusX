import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { CODEX_DEFAULT, CODEX_ENGINE } from '../../../../shared/superagent-engine'
import { ParallelActivities } from './ParallelActivities'
import { ConversationGroups, useWorkGroups } from './WorkGroups'
import { Button } from '@janusx/ui'
import { createPortal } from 'react-dom'
import { AtSign, ChevronLeft, ChevronUp, History, TerminalSquare, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useWorkspaceStore } from '@/stores/workspace'
import { useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useSessionLauncherRequest, useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useGlobalToolsStore } from '@/stores/global-tools'
import type { ProjectWorkflowSelection } from '../../../../shared/project-workflow'
import { capabilityPrompt, designPreviewIntent, scenarioShortcut, superAgentDesignViewRequest, type ConversationCapability } from '../../../../shared/conversation-capabilities'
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
import { JanusChat } from './JanusChat'
import { useJanusChatController, useJanusChatRegistry } from './JanusChatProvider'
import { SuperAgentBoard, type BoardTarget, useConversationBoard, WorkflowTabs } from './SuperAgentBoard'
import { WorkflowLibrary } from './WorkflowLibrary'
import { WorkflowDrafts } from './WorkflowDrafts'
import { canSupplement, workerRequest } from './workerBoard'
import { latestSuperAgentReply, replyPreview } from './SuperAgentReply'
import { SuperAgentTopics } from './SuperAgentTopics'
import { SuperAgentHistory } from './SuperAgentHistory'
import { SuperAgentStartup, SuperAgentStandby } from './SuperAgentStartup'
import { SuperAgentDecisions, SuperAgentWorkflowPlans, useWorkContext } from './SuperAgentWork'
import styles from './SuperAgentWorkspace.module.css'

// weave:agent-superagent-work-items
export function SuperAgentWorkspace({ visible, focused, toolbarHost }: { visible: boolean; focused: boolean; toolbarHost: HTMLDivElement | null }) {
  const { t } = useTranslation('janus')
  const chat = useJanusChatController()
  const registry = useJanusChatRegistry()
  const selected = chat.superAgentModel ?? chat.superAgentDefault
  const selectionError = !chat.superAgentModel && chat.superAgentDefaultError
  const native = selected?.providerId === CODEX_ENGINE
  const [models, setModels] = useState<string[]>([])
  const [catalogError, setCatalogError] = useState('')
  useEffect(() => {
    if (!visible || !native || !window.electron.superAgent?.codexModels) return
    let current = true
    setCatalogError('')
    window.electron.superAgent.codexModels().then(rows => {
      if (!current) return
      setModels(rows)
      if (!rows.length) setCatalogError(t('llm:configuration.codexStatus.unavailable'))
    }).catch(error => { if (current) setCatalogError(String(error)) })
    return () => { current = false }
  }, [native, visible, t])
  const modelOptions = useMemo(() => {
    const options = [...(chat.modelOptions ?? []), ...Array.from(new Set([
      CODEX_DEFAULT, ...models, ...(native ? [selected.modelId] : []),
    ]), modelId => ({ providerId: CODEX_ENGINE, providerName: CODEX_DEFAULT, modelId, label: modelId,
      isDefault: false, isProviderDefault: modelId === CODEX_DEFAULT }))]
    if (selected && !native && !options.some(m => m.providerId === selected.providerId && m.modelId === selected.modelId)) {
      const channel = options.find(m => m.providerId === selected.providerId)
      options.push({ ...selected, providerName: channel?.providerName ?? selected.providerId, label: selected.modelId,
        isDefault: false, isProviderDefault: false })
    }
    return options
  }, [chat.modelOptions, models, native, selected])
  const activeModel = selectionError ? null : selected ? modelOptions.find(item => item.providerId === selected.providerId
    && item.modelId === selected.modelId) ?? null : modelOptions.find(item => item.isDefault) ?? null
  const transcriptId = useId()
  const [startupComplete, setStartupComplete] = useState(false)
  const finishStartup = useCallback(() => setStartupComplete(true), [])
  const historyOpen = useSuperAgentUIStore(state => state.historyOpen)
  useEffect(() => () => useSuperAgentUIStore.setState({ historyOpen: false }), [])
  const [sendError, setSendError] = useState('')
  const [figmaNotice, setFigmaNotice] = useState(false)
  const [previewChoices, setPreviewChoices] = useState<PreviewChoice[]>([])
  const [directPreview, setDirectPreview] = useState<PreviewChoice>()
  const [workflowSelection, setWorkflowSelection] = useState<ProjectWorkflowSelection>()
  const insertDraft = useRef<((text: string) => void) | null>(null)
  const [workerTarget, setWorkerTarget] = useState<BoardTarget>()
  const [targetId,setTargetId]=useState<string|null>(null)
  const [pendingWorkspaceChecks, setPendingWorkspaceChecks] = useState(0)
  const focusedWorkspaceId = useWorkspaceStore(state => state.activeWorkspaceId)
  const multipleWorkspaces = useWorkspaceStore(state => state.workspaces.length > 1)
  const workspaces = useSuperAgentWorkspaces()
  const continuity = useWorkGroups()
  const focusedWorkspace = workspaces.find(row => row.id === focusedWorkspaceId)
  const workspaceId = focusedWorkspace?.id ?? null
  const workspacePath = focusedWorkspace?.path
  const hasBlueprint = usePluginSnapshot(state => !!workspaceId && ['official.blueprint', 'official.weave'].every(id =>
    state.plugins.some(plugin => plugin.manifest.id === id && plugin.source.kind === 'official' && plugin.enabled &&
      hasPluginProjectAccess(plugin, workspaceId) && (id === 'official.weave' || plugin.manifest.native?.methods?.includes('views.brief')))))
  const topics = registry.topicConversations.filter(row => row.topic?.rootId === chat.conversationId
    && (!row.topic.workspaceId || workspaces.some(item => item.id === row.topic!.workspaceId)))
  const board = useConversationBoard(chat.conversationId, topics)
  const targetWork = workerTarget && board.groups.flatMap(group => group.items).find(item =>
    item.view?.detail.work.id === workerTarget.workId && item.view.detail.work.workspaceId === workerTarget.workspaceId)
  const targetIssue = workerTarget && (targetWork && workerRequest(targetWork) ? t('board.handleRequest', { title: workerTarget.title })
    : !targetWork || !canSupplement(targetWork) ? t('board.workerUnavailable') : '')
  const previews = useWorkerPreviews(chat.conversationId, workspaceId, visible && !historyOpen, topics.map(topic => topic.id))
  const origin = useRef({ conversationId: chat.conversationId, workspaceId, visible: visible && !historyOpen })
  origin.current = { conversationId: chat.conversationId, workspaceId, visible: visible && !historyOpen }
  const target = topics.find(c => c.id === targetId)
  useEffect(() => { setTargetId(null); setWorkerTarget(undefined); setWorkflowSelection(undefined); setSendError('') }, [chat.conversationId])
  useEffect(() => { setFigmaNotice(false); setPreviewChoices([]); setDirectPreview(undefined) }, [chat.conversationId, workspaceId])
  const activeTopics = topics.filter(c => registry.streamingIds.has(c.id) || c.topic!.inputs.some(input => ['running', 'queued', 'steering', 'accepted'].includes(input.state)))
  const canStop = chat.isStreaming || activeTopics.length > 0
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
  const hasProjectPanes = useWorkspaceStore(state => state.paneTree !== null)
  const launcherRequest = useSessionLauncherRequest(workspaceId)
  const terminalLauncher = useSuperAgentUIStore(state => state.terminalLauncher) || !!launcherRequest
  const root = useRef<HTMLDivElement>(null)
  const focusComposer = () => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.janus-chat-input-wrapper:not([hidden]) .janus-chat-input')?.focus({ preventScroll: true }))
  const toggleChat = () => {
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
  const showingHistory = historyOpen && workspaces.length > 0
  const work = useWorkContext()
  const unread = useSuperAgentUIStore(state => state.inbox.some(item => item.readAt === undefined) || state.inboxErrors.length > 0)
  const chatVisible = visible && !showingHistory
  const { active: open, chatOpen } = board
  const inline = open && !board.panel && board.group ? new Set(board.group.items.map(item => item.id)) : undefined
  const libraryWorkspace = board.source ? workspaces.find(row => row.id === board.source?.workspaceId) : focusedWorkspace
  const tabs = <WorkflowTabs board={board} workspaceId={workspaceId} history={showingHistory} />
  const showPreview = (item: PreviewChoice) => {
    if (!openSuperAgentDesign(item.target, item.source)) setSendError(t('terminal:conversation.capabilities.designUnavailable'))
    else setDirectPreview(item)
  }
  const conversationPreviews: PreviewChoice[] = [...previews.previews]
  if (directPreview && !conversationPreviews.some(item => previewKey(item) === previewKey(directPreview))) {
    conversationPreviews.unshift(directPreview)
  }
  const empty = !board.group?.flow && !board.attention && !topics.length && !conversationPreviews.length
    && !chat.messages.length && !chat.pendingContent && !chat.isStreaming
  const briefText = () => {
    if (chatOpen) return t('board.collapseChat')
    if (board.attention) return t('board.attention')
    // Completion clears pendingContent. Use the same saved answer as the
    // transcript, scoped to this root and its visible projects.
    const streaming = activeTopics.filter(topic => registry.streamingIds.has(topic.id)).at(-1)
    const live = streaming ? registry.getController(streaming.id) : chat
    if (!live.isStreaming && board.panel === 'overview') {
      const { needsYou, running, queued } = board.sections
      const groups = [
        needsYou.length && t('orchestration.runList.needsYouCount', { count: needsYou.length }),
        running.length && t('orchestration.runList.runningCount', { count: running.length }),
        queued.length && t('orchestration.runList.queuedCount', { count: queued.length }),
      ].filter(Boolean).join(t('orchestration.runList.separator'))
      return groups ? t('orchestration.runList.brief', { groups }) : t('orchestration.runList.finished')
    }
    if (!live.isStreaming && !board.panel && board.group) {
      const { items, flow } = board.group
      const count = items.filter(workerRequest).length
      const working = (!flow || flow.state === 'running') && items.some(row => ['running','checking'].includes(row.state))
      if (count) return t(working ? 'board.awaitingWhileRunning' : 'board.awaiting', { count })
    }
    const text = live.isStreaming ? live.pendingContent : latestSuperAgentReply([chat, ...topics])?.content
    return replyPreview(text ?? '') || (canStop ? t('topics.running') : empty && !open ? t('board.greeting') : t('board.read'))
  }
  const brief = briefText()
  const choosePreview = () => {
    if (conversationPreviews.length === 1) showPreview(conversationPreviews[0])
    else setPreviewChoices(conversationPreviews)
  }
  return <WorkflowDrafts><section ref={root} className={styles.workspace} data-superagent-workspace="" data-session-canvas={visible && !showingHistory ? 'conversation' : undefined} aria-label={t('superagent.workspace')}>
    {startupComplete && visible && !toolbarHost && tabs}
    {startupComplete && visible && toolbarHost && createPortal(<div className={styles.toolbar} data-superagent-toolbar="">
      {tabs}
      {!hasProjectPanes && <button className={styles.toolbarButton} type="button" disabled={!workspaceId} aria-label={t(terminalLauncher ? 'superagent.hideTerminal' : 'superagent.showTerminal')}
        title={t(terminalLauncher ? 'superagent.hideTerminal' : 'superagent.showTerminal')} aria-expanded={terminalLauncher}
        onClick={() => {
          if (launcherRequest) useWorkbenchNavigation.getState().navigate('workspace')
          useSuperAgentUIStore.setState({ terminalLauncher: !terminalLauncher })
          useGlobalToolsStore.getState().setFocused(terminalLauncher)
          if (terminalLauncher) window.requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>('.janus-chat-input')?.focus({ preventScroll: true }))
        }}><TerminalSquare size={16} strokeWidth={1.6} aria-hidden="true" /></button>}
      {workspaces.length > 0 && <button className={styles.toolbarButton} type="button" aria-label={t('superagent.history')} title={t('superagent.history')}
        data-work-history="" aria-expanded={historyOpen} onClick={() => {
          useSuperAgentUIStore.setState({ historyOpen: !historyOpen, workFocus: null })
          if (historyOpen) focusComposer()
        }}>
          <History size={16} strokeWidth={1.6} aria-hidden="true" />
          {unread && <i className={styles.unread} aria-label={t('superagent.inbox')} />}
        </button>}
    </div>, toolbarHost)}
    {showingHistory && <SuperAgentHistory conversationId={chat.conversationId} workspaces={workspaces} groups={continuity.groups} groupError={continuity.error} onBack={() => {
      useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })
      focusComposer()
    }} />}
    {!startupComplete ? <SuperAgentStartup ready={registry.persistenceReady} active={visible} onComplete={finishStartup} /> : <div className={styles.body} hidden={showingHistory}
      data-refresh-content={visible && !showingHistory ? 'ready' : 'inactive'}>
      <div className={styles.chat} data-superagent-design="multi-input" data-superagent-view={open ? 'work' : chatOpen ? 'conversation' : 'waiting'}
        onKeyDown={event => {
          if ((!chatOpen && board.panel !== 'overview') || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
          const target = event.target as HTMLElement
          if (!event.currentTarget.contains(target) || target.closest('dialog,[role="dialog"],[role="menu"],[aria-expanded="true"][role="combobox"]')
            || event.currentTarget.querySelector('.janus-chat-input-wrapper:not([hidden]) [aria-haspopup][aria-expanded="true"]')) return
          event.preventDefault()
          event.stopPropagation()
          if (chatOpen) toggleChat()
          else board.show()
        }}>
        {chatOpen && <header className={styles.chatHeader}>
          <Button type="button" variant="plain" onClick={toggleChat} aria-label={t('board.restore')}>
            <ChevronLeft size={14} />{t('board.back')}
          </Button>
          <strong>{t('board.chat')}</strong>
        </header>}
        <JanusChat key={chat.conversationId} messagesHidden={!chatOpen} docked conversationStyle emptyState={false} showConversationNavigation={false} showWorkspaceScope={false} showContextIndicator={false}
          aboveComposer={<>
            {!open && !chatOpen && <SuperAgentStandby loading={!registry.persistenceReady || !!work?.loading} />}
            {!open && work?.error && <p className={styles.branchTarget} role="alert">{work.error}</p>}
            <SuperAgentBoard rootId={chat.conversationId} board={board}
              library={<WorkflowLibrary key={libraryWorkspace?.id + '/' + board.source?.id} workspaceId={libraryWorkspace?.id ?? ''} conversationId={chat.conversationId}
                current={board.group?.flow} groups={board.groups} source={board.source} project={libraryWorkspace?.name ?? ''}
                show={board.show} select={selectWorkflow}
                fill={value => { setWorkflowSelection(undefined); setTargetId(null); setWorkerTarget(undefined); insertDraft.current?.(value) }} />}
              supplement={worker => {
                setTargetId(null); setWorkflowSelection(undefined); setWorkerTarget(worker); setSendError(''); focusComposer()
              }} />
            <ConversationGroups conversationIds={[chat.conversationId, ...topics.map(topic => topic.id)]} groups={continuity.groups} />
            <ParallelActivities key={chat.conversationId} topics={topics} fill={(text, topicId) => {
              setTargetId(topicId); setWorkerTarget(undefined); setWorkflowSelection(undefined); insertDraft.current?.(text)
            }} />
            <Button className={styles.brief} variant="plain" type="button" data-superagent-brief=""
              aria-expanded={chatOpen} aria-controls={transcriptId} aria-label={t(chatOpen ? 'board.collapseChat' : 'board.read')}
              aria-describedby={chatOpen ? undefined : transcriptId + '-brief'} onClick={toggleChat} title={brief}>
              <span className={styles.eyes} aria-hidden="true" />
              <span id={transcriptId + '-brief'} aria-live="polite" aria-atomic="true" aria-busy={canStop && !chatOpen}>{brief}</span>
              <ChevronUp size={13} aria-hidden="true" />
            </Button>
            {(targetIssue || sendError) && <p role="alert" className={styles.branchTarget}>{targetIssue || sendError}</p>}
            {workerTarget && <div className={styles.branchTarget} data-worker-target={workerTarget.workId}>
              <AtSign size={13} aria-hidden /><span title={workerTarget.title}>{workerTarget.title}</span>
              <small>{t('board.once')}</small>
              <Button variant="plain" aria-label={t('topics.cancelTarget')} onClick={() => { setWorkerTarget(undefined); setSendError(''); focusComposer() }}><X size={13} /></Button>
            </div>}
            <span role="status" className={styles.announcement}>{pendingWorkspaceChecks > 0 && t('superagent.checkingWorkspace')}</span>
            {figmaNotice && <p role="status" className={styles.branchTarget}>{t('terminal:conversation.capabilities.figmaLookupIssue')}</p>}
            {workflowSelection && <div className={styles.branchTarget} data-project-workflow-selection={workflowSelection.action}>
            <span>{t(`projectWorkflow.action.${workflowSelection.action}`)} · {workflowSelection.name}{'version' in workflowSelection && ' · ' + t('projectWorkflow.version', { version: workflowSelection.version })}</span>
            <button type="button" aria-label={t('projectWorkflow.clear')} onClick={() => { setWorkflowSelection(undefined); setSendError(''); focusComposer() }}><X size={13} /></button>
          </div>}{previewChoices.length > 0 && <div className={styles.previewChoices}>
            {previewChoices.map(item => <PreviewAction key={previewKey(item)} item={item} detail open={() => { showPreview(item); setPreviewChoices([]) }} />)}
            <button className={styles.toolbarButton} type="button" aria-label={t('topics.cancelTarget')} onClick={() => { setPreviewChoices([]); focusComposer() }}><X size={13} /></button>
          </div>}{target&&<div className={styles.branchTarget} data-branch-target={target.id}>
            <span>{t('topics.target',{title:target.title})}</span><button type="button" aria-label={t('topics.cancelTarget')} onClick={()=>{setTargetId(null);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({preventScroll:true}))}}><X size={13}/></button>
          </div>}
          </>}
          contextComposer={{ id: 'superagent:' + chat.conversationId, workspacePath, insertDraft,
            extraMenu: workspaceId ? close => <>
              {conversationPreviews.length > 0 && <button type="button" onClick={() => { choosePreview(); close() }}>{t('terminal:conversation.capabilities.openPreview')}</button>}
              {extensionRegistry.getView('extension:official.figma/design') && <button type="button" onClick={() => { openBesideSuperAgent('extension:official.figma/design', workspaceId); close() }}>Figma</button>}
              <ProjectWorkflowMenu key={workspaceId} workspaceId={workspaceId} onSelect={selection => { selectWorkflow(selection); close() }} />
            </> : undefined }}
          dictationTarget={JSON.stringify([workspaceId, workerTarget?.workspaceId, workerTarget?.workId, targetId, workflowSelection])}
          workerShortcuts={workspaces}
          projectScenarios={hasBlueprint && !workerTarget && !workflowSelection && !targetId}
          modelOptions={modelOptions} activeModel={activeModel} modelContext={modelContext}
          modelNotice={selectionError || (native && catalogError) || chat.modelNotice}
          onResetModel={chat.superAgentModel ? chat.resetSuperAgentModel : undefined} onSelectModel={(provider, model) => chat.selectModel(provider, model, true)}
          inputPlaceholderOverride={workerTarget ? t('board.followUp', { title:workerTarget.title }) : workflowSelection ? t(`projectWorkflow.placeholder.${workflowSelection.action}`) : target?t('topics.targetPlaceholder',{title:target.title}): board.panel === 'library' ? t('orchestration.nextGoal') : canStop ? t('topics.placeholder') : t('board.message')}
          visible={chatVisible} focused={chatVisible && focused} modeColor="var(--interaction-accent)"
          messages={[]} pendingContent="" isStreaming={canStop} error={null}
          onSend={async (text, context) => {
            let previewRequest: string | undefined
            const needsWorkspaceCheck = multipleWorkspaces && !workerTarget && !targetId && !workflowSelection && context?.worker?.kind !== 'worker' && !context?.capabilities?.length
            if (needsWorkspaceCheck) setPendingWorkspaceChecks(count => count + 1)
            try {
              if (!registry.persistenceReady) throw new Error(t('topics.loading'))
              setSendError('')
              setFigmaNotice(false)
              const scenario = scenarioShortcut(text)
              if (scenario !== undefined || context?.capabilities?.includes('scenario')) {
                const question = scenario ?? text.trim()
                if (!question || context?.worker || workerTarget || targetId || workflowSelection ||
                    context?.capabilities?.some(id => id !== 'scenario') || text.includes('[[engine:')) {
                  throw new Error(t('terminal:conversation.capabilities.scenarioQuestion'))
                }
                if (!hasBlueprint || !workspaceId || !(await window.electron.superAgent?.workerPolicy())?.weave)
                  throw new Error(t('superagent.scenarioUnavailable'))
                if (origin.current.workspaceId !== workspaceId || origin.current.conversationId !== chat.conversationId)
                  throw new Error(t('topics.targetUnavailable'))
                await registry.topics.submit(chat.conversationId, workspaceId, capabilityPrompt(question, ['scenario']), true,
                  { ...context, text: question, references: context?.references ?? [], capabilities: ['scenario'] }, { resolveWorkspace: true })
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
              const implicitDesign = previewIntent === 'show' && !context?.capabilities?.length && !workflowSelection &&
                !multipleWorkspaces && workspaceId && extensionRegistry.getView(DESIGN_VIEW)
              const capabilities: ConversationCapability[] = implicitDesign ? ['design'] : context?.capabilities ?? []
              const useDesign = capabilities.includes('design')
              if (capabilities.length && [target?.topic?.workspaceId, workflowSelection?.workspaceId, context?.worker?.kind === 'worker' ? context.worker.workspaceId : undefined].some(id => id && id !== workspaceId)) throw new Error(t('topics.targetConflict'))
              const workId = context?.worker?.kind === 'worker' ? context.worker.workId : undefined
              if (useDesign && (!workspaceId || !extensionRegistry.getView(DESIGN_VIEW))) throw new Error(t('terminal:conversation.capabilities.designUnavailable'))
              const view = useDesign && capabilities.length === 1 && !context?.references.length && !workflowSelection ? superAgentDesignViewRequest(text) : undefined
              if (view) {
                if (!workspaceId || !workspacePath) throw new Error(t('topics.targetUnavailable'))
                const worktree = useWorktreeStore.getState().activePath(workspaceId, workspacePath) ?? workspacePath
                const previewTarget = { workspaceId, worktree, workId, conversationId: chat.conversationId, title: '' }
                const conversationIds = [chat.conversationId, ...registry.topicConversations.filter(row => row.topic?.rootId === chat.conversationId
                  && row.topic.workspaceId === workspaceId).map(row => row.id)]
                setPreviewChoices([])
                const choices = await resolvePreview(view, previewTarget, conversationPreviews, conversationIds, activeModel)
                if (origin.current.workspaceId !== workspaceId || origin.current.conversationId !== chat.conversationId || !origin.current.visible || !root.current) return
                if (!workId && useWorktreeStore.getState().activePath(workspaceId, workspacePath) !== worktree) throw new Error(t('topics.targetUnavailable'))
                if (!choices.length) throw new Error(t('terminal:conversation.capabilities.previewTargetNeeded'))
                if (choices.length === 1) showPreview(choices[0])
                else setPreviewChoices(choices)
                return
              }
              const figma = capabilities.includes('figma') ? await (workspaceId && window.electron.design?.figmaContext
                ? window.electron.design.figmaContext(workspaceId, undefined, text, true)
                : Promise.resolve({ url: findFigmaDesignLink(text), issue: 'unavailable' })) : undefined
              if (figma && !figma.url) throw new Error(t('terminal:conversation.capabilities.figmaLinkNeeded'))
              if ((capabilities.length && origin.current.workspaceId !== workspaceId) || origin.current.conversationId !== chat.conversationId) throw new Error(t('topics.targetUnavailable'))
              if (figma?.issue) setFigmaNotice(true)
              if (useDesign) previewRequest = previews.begin(workId, previewIntent !== 'manual')
              const prompt = capabilityPrompt(text, capabilities, { design: previewRequest ? workerDesignInstruction(previewRequest) : undefined, figma })
              const eventId = board.panel === 'library' || workflowSelection?.action === 'run' ? crypto.randomUUID() : undefined
              await registry.topics.submit(chat.conversationId, focusedWorkspaceId, prompt, !!workflowSelection, selectedContext,
                { resolveWorkspace: true, targetId: target?.id, eventId })
              if (eventId) board.follow(eventId)
              setTargetId(current => current === targetId ? null : current)
              setWorkerTarget(current => current === workerTarget ? undefined : current)
              setWorkflowSelection(current => current === workflowSelection ? undefined : current)
            } catch (error) {
              if (previewRequest) previews.cancel(previewRequest)
              if (!targetIssue) setSendError(error instanceof Error ? error.message : String(error))
              throw error
            }
            finally { if (needsWorkspaceCheck) setPendingWorkspaceChecks(count => count - 1) }
          }} onRewrite={chat.rewrite} onStop={stopConversation} stopLabel={activeTopics.length > 1 ? t('topics.stopAll') : undefined}
          onRetry={chat.retry} onClear={chat.clear} conversationController={chat} resourceController={chat.resourceController}
          toolTraces={chat.toolTraces}
          transcriptContent={<>
            {empty && <div className={styles.greeting}>
              <strong><span className={styles.eyes} aria-hidden="true" />SuperAgent</strong>
              <p>{t('board.greeting')}</p>
            </div>}
            <SuperAgentTopics id={transcriptId} rootId={chat.conversationId} topics={topics} onSupplement={id => {
              setWorkerTarget(undefined); setTargetId(id); focusComposer()
            }} />
            <SuperAgentWorkflowPlans onSelect={selectWorkflow} conversationId={chat.conversationId} relatedConversationIds={topics.map(c => c.id)} />
            {conversationPreviews.length > 0 && <div data-conversation-previews="" className={styles.conversationPreviews}>
              {conversationPreviews.map(item => <PreviewAction key={previewKey(item)} item={item} open={() => showPreview(item)} />)}
            </div>}
            <SuperAgentDecisions conversationId={chat.conversationId} inline={inline} />
          </>} />
      </div>
    </div>}
  </section></WorkflowDrafts>
}
