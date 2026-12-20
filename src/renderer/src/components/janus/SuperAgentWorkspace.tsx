import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@janusx/ui'
import { createPortal } from 'react-dom'
import { History, TerminalSquare, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useWorkspaceStore } from '@/stores/workspace'
import { useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useSessionLauncherRequest, useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useGlobalToolsStore } from '@/stores/global-tools'
import type { ProjectWorkflowSelection } from '../../../../shared/project-workflow'
import { capabilityPrompt, superAgentDesignViewRequest } from '../../../../shared/conversation-capabilities'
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
import { ConversationWelcome } from '../ConversationWelcome'
import { JanusChat } from './JanusChat'
import { useJanusChatController, useJanusChatRegistry } from './JanusChatProvider'
import { SuperAgentBoard, type BoardTarget, useConversationBoard } from './SuperAgentBoard'
import { canSupplement } from './workerBoard'
import { SuperAgentTopics } from './SuperAgentTopics'
import { SuperAgentHistory } from './SuperAgentHistory'
import { SuperAgentStartup } from './SuperAgentStartup'
import { SuperAgentWorkerLayout } from './SuperAgentWorkersTool'
import { SuperAgentDecisions, SuperAgentWorkflowPlans, useSuperAgentWelcomeState } from './SuperAgentWork'
import { SuperAgentReportFallback } from './WorkerReportCard'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './SuperAgentWorkspace.module.css'

// weave:agent-superagent-work-items
export function SuperAgentWorkspace({ visible, focused, toolbarHost }: { visible: boolean; focused: boolean; toolbarHost: HTMLDivElement | null }) {
  const { t } = useTranslation('janus')
  const chat = useJanusChatController()
  const registry = useJanusChatRegistry()
  const [startupComplete, setStartupComplete] = useState(false)
  const finishStartup = useCallback(() => setStartupComplete(true), [])
  const historyOpen = useSuperAgentUIStore(state => state.historyOpen)
  useEffect(() => () => useSuperAgentUIStore.setState({ historyOpen: false }), [])
  const [sendError, setSendError] = useState('')
  const [figmaNotice, setFigmaNotice] = useState(false)
  const [previewChoices, setPreviewChoices] = useState<PreviewChoice[]>([])
  const [directPreview, setDirectPreview] = useState<PreviewChoice>()
  const [workflowSelection, setWorkflowSelection] = useState<ProjectWorkflowSelection>()
  const [workerTarget, setWorkerTarget] = useState<BoardTarget>()
  const [targetId,setTargetId]=useState<string|null>(null)
  const [pendingWorkspaceChecks, setPendingWorkspaceChecks] = useState(0)
  const focusedWorkspaceId = useWorkspaceStore(state => state.activeWorkspaceId)
  const multipleWorkspaces = useWorkspaceStore(state => state.workspaces.length > 1)
  const workspaces = useSuperAgentWorkspaces()
  const focusedWorkspace = workspaces.find(row => row.id === focusedWorkspaceId)
  const workspaceId = focusedWorkspace?.id ?? null
  const workspacePath = focusedWorkspace?.path
  const topics = registry.topicConversations.filter(row => row.topic?.rootId === chat.conversationId
    && (!row.topic.workspaceId || workspaces.some(item => item.id === row.topic!.workspaceId)))
  const board = useConversationBoard(chat.conversationId, topics)
  const previews = useWorkerPreviews(chat.conversationId, workspaceId, visible && !historyOpen)
  const origin = useRef({ conversationId: chat.conversationId, workspaceId, visible: visible && !historyOpen })
  origin.current = { conversationId: chat.conversationId, workspaceId, visible: visible && !historyOpen }
  const target = topics.find(c => c.id === targetId)
  useEffect(() => { setTargetId(null); setWorkerTarget(undefined); setWorkflowSelection(undefined); setSendError('') }, [chat.conversationId])
  useEffect(() => { setFigmaNotice(false); setPreviewChoices([]); setDirectPreview(undefined) }, [chat.conversationId, workspaceId])
  const activeTopics = topics.filter(c => registry.streamingIds.has(c.id) || c.topic!.inputs.some(input => ['running', 'queued', 'steering', 'accepted'].includes(input.state)))
  const canStop = chat.isStreaming || activeTopics.length > 0
  const stopConversation = () => {
    for (const topic of activeTopics) registry.topics.stop(topic.id)
    if (chat.isStreaming) chat.stop()
  }
  const hasProjectPanes = useWorkspaceStore(state => state.paneTree !== null)
  const launcherRequest = useSessionLauncherRequest(workspaceId)
  const terminalLauncher = useSuperAgentUIStore(state => state.terminalLauncher) || !!launcherRequest
  const root = useRef<HTMLDivElement>(null)
  const [workerToolbarHost, setWorkerToolbarHost] = useState<HTMLDivElement | null>(null)
  const focusComposer = () => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({ preventScroll: true }))
  const selectWorkflow = (selection: ProjectWorkflowSelection) => {
    if (!workspaces.some(item => item.id === selection.workspaceId)) return
    setWorkerTarget(undefined)
    setWorkflowSelection(selection)
    setSendError('')
    focusComposer()
  }
  const showingHistory = historyOpen && workspaces.length > 0
  const showPreview = (item: PreviewChoice) => {
    if (!openSuperAgentDesign(item.target, item.source)) setSendError(t('terminal:conversation.capabilities.designUnavailable'))
    else setDirectPreview(item)
  }
  const conversationPreviews: PreviewChoice[] = [...previews.previews]
  if (directPreview && !conversationPreviews.some(item => previewKey(item) === previewKey(directPreview))) {
    conversationPreviews.unshift(directPreview)
  }
  const choosePreview = () => {
    if (conversationPreviews.length === 1) showPreview(conversationPreviews[0])
    else setPreviewChoices(conversationPreviews)
  }
  return <section ref={root} className={styles.workspace} data-superagent-workspace="" data-session-canvas={visible && !showingHistory ? 'conversation' : undefined} aria-label={t('superagent.workspace')}>
    {startupComplete && visible && toolbarHost && createPortal(<div className={styles.toolbar} data-superagent-toolbar="">
      {!hasProjectPanes && <button className={styles.toolbarButton} type="button" disabled={!workspaceId} aria-label={t(terminalLauncher ? 'superagent.hideTerminal' : 'superagent.showTerminal')}
        title={t(terminalLauncher ? 'superagent.hideTerminal' : 'superagent.showTerminal')} aria-expanded={terminalLauncher}
        onClick={() => {
          if (launcherRequest) useWorkbenchNavigation.getState().navigate('workspace')
          useSuperAgentUIStore.setState({ terminalLauncher: !terminalLauncher })
          useGlobalToolsStore.getState().setFocused(terminalLauncher)
          if (terminalLauncher) window.requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>('.janus-chat-input')?.focus({ preventScroll: true }))
        }}><TerminalSquare size={16} strokeWidth={1.6} aria-hidden="true" /></button>}
      {workspaces.length > 0 && <button className={styles.toolbarButton} type="button" aria-label={t('superagent.history')} title={t('superagent.history')}
        aria-expanded={historyOpen} onClick={() => useSuperAgentUIStore.setState({ historyOpen: !historyOpen })}><History size={16} strokeWidth={1.6} aria-hidden="true" /></button>}
      <div ref={setWorkerToolbarHost} className={styles.workerToolbarSlot} />
    </div>, toolbarHost)}
    {showingHistory && <SuperAgentHistory workspaces={workspaces} onBack={() => {
      useSuperAgentUIStore.setState({ historyOpen: false, compactWorkersOpen: false })
      focusComposer()
    }} />}
    {!startupComplete ? <SuperAgentStartup ready={registry.persistenceReady} active={visible} onComplete={finishStartup} /> : <div className={styles.body} hidden={showingHistory}
      data-refresh-content={visible && !showingHistory ? 'ready' : 'inactive'}>
      <SuperAgentWorkerLayout active={visible && !showingHistory} workspaceRef={root} toolbarHost={workerToolbarHost}>{(chatVisible, monitorOpen) => {
        const open = board.active && !monitorOpen
        const inline = board.group && !monitorOpen ? new Set(board.group.items.map(item => item.id)) : undefined
        return (
        <JanusChat key={chat.conversationId} messagesHidden={open} docked conversationStyle emptyState={false} showConversationNavigation={false} showWorkspaceScope={false} showContextIndicator={false}
          aboveComposer={<>
            <SuperAgentBoard suppressed={monitorOpen} rootId={chat.conversationId} board={board} topics={topics} open={open} supplement={worker => {
              setTargetId(null); setWorkflowSelection(undefined); setWorkerTarget(worker); setSendError(''); focusComposer()
            }} />
            {open && sendError && <p role="alert" className={styles.branchTarget}>{sendError}</p>}
            {workerTarget && <div className={styles.branchTarget} data-worker-target={workerTarget.workId}>
              <span>{t('board.followUp', { title:workerTarget.title })}</span>
              <Button variant="plain" aria-label={t('topics.cancelTarget')} onClick={() => { setWorkerTarget(undefined); focusComposer() }}><X size={13} /></Button>
            </div>}
            {pendingWorkspaceChecks > 0 && <p role="status" className={styles.branchTarget}>{t('superagent.checkingWorkspace')}</p>}{figmaNotice && <p role="status" className={styles.branchTarget}>{t('terminal:conversation.capabilities.figmaLookupIssue')}</p>}{workflowSelection && <div className={styles.branchTarget} data-project-workflow-selection={workflowSelection.action}>
            <span>{t(`projectWorkflow.action.${workflowSelection.action}`)} · {workflowSelection.name}{'version' in workflowSelection && ' · ' + t('projectWorkflow.version', { version: workflowSelection.version })}</span>
            <button type="button" aria-label={t('projectWorkflow.clear')} onClick={() => { setWorkflowSelection(undefined); setSendError(''); focusComposer() }}><X size={13} /></button>
          </div>}{previewChoices.length > 0 && <div className={styles.previewChoices}>
            {previewChoices.map(item => <PreviewAction key={previewKey(item)} item={item} detail open={() => { showPreview(item); setPreviewChoices([]) }} />)}
            <button className={styles.toolbarButton} type="button" aria-label={t('topics.cancelTarget')} onClick={() => { setPreviewChoices([]); focusComposer() }}><X size={13} /></button>
          </div>}{target&&<div className={styles.branchTarget} data-branch-target={target.id}>
            <span>{t('topics.target',{title:target.title})}</span><button type="button" aria-label={t('topics.cancelTarget')} onClick={()=>{setTargetId(null);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({preventScroll:true}))}}><X size={13}/></button>
          </div>}{!board.group && !conversationPreviews.length && !previewChoices.length && !topics.length && <SuperAgentWelcome rootId={chat.conversationId}
            workspaceName={workspaces.length > 1 ? t('superagent.allWorkspaces') : workspaces[0]?.name ?? t('superagent.noWorkspace')}
            workspacePath={workspaces.length === 1 ? workspaces[0].path : undefined} error={sendError} active={visible} />}</>}
          contextComposer={{ id: 'superagent:' + chat.conversationId, workspacePath,
            extraMenu: workspaceId ? close => <>
              {conversationPreviews.length > 0 && <button type="button" onClick={() => { choosePreview(); close() }}>{t('terminal:conversation.capabilities.openPreview')}</button>}
              {extensionRegistry.getView('extension:official.figma/design') && <button type="button" onClick={() => { openBesideSuperAgent('extension:official.figma/design', workspaceId); close() }}>Figma</button>}
              <ProjectWorkflowMenu key={workspaceId} workspaceId={workspaceId} onSelect={selection => { selectWorkflow(selection); close() }} />
            </> : undefined }}
          dictationTarget={JSON.stringify([workspaceId, workerTarget?.workspaceId, workerTarget?.workId, targetId, workflowSelection])}
          workerShortcuts={workspaces}
          modelOptions={chat.modelOptions} activeModel={chat.activeModel} modelNotice={chat.modelNotice} onSelectModel={(provider, model) => chat.selectModel(provider, model, true)}
          inputPlaceholderOverride={workerTarget ? t('board.followUp', { title:workerTarget.title }) : workflowSelection ? t(`projectWorkflow.placeholder.${workflowSelection.action}`) : target?t('topics.targetPlaceholder',{title:target.title}):t('topics.placeholder')}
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
              if (workerTarget) {
                if (context?.worker || targetId || workflowSelection) throw new Error(t('topics.targetConflict'))
                const row = board.groups.flatMap(group => group.items).find(item => item.view?.detail.work.id === workerTarget.workId &&
                  item.view.detail.work.workspaceId === workerTarget.workspaceId)
                if (!row || !canSupplement(row)) throw new Error(t('topics.targetUnavailable'))
                context = { ...context, text: context?.text ?? text, references: context?.references ?? [], worker:workerTarget }
              }
              if(targetId&&!target)throw new Error(t('topics.targetUnavailable'))
              if(target&&context?.worker?.kind==='worker')throw new Error(t('topics.targetConflict'))
              if (workflowSelection && context?.worker?.kind === 'worker') throw new Error(t('projectWorkflow.directConflict'))
              const selectedContext = workflowSelection ? { ...context, text: context?.text ?? text, references: context?.references ?? [], projectWorkflow: workflowSelection } : context
              const capabilities = context?.capabilities ?? []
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
                const choices = await resolvePreview(view, previewTarget, conversationPreviews, conversationIds, chat.activeModel)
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
              if (useDesign) previewRequest = previews.begin(workId)
              const prompt = capabilityPrompt(text, capabilities, { design: previewRequest ? workerDesignInstruction(previewRequest) : undefined, figma })
              await registry.topics.submit(chat.conversationId, focusedWorkspaceId, prompt, !!workflowSelection, selectedContext, { resolveWorkspace: true, targetId: target?.id })
              setTargetId(null)
              setWorkerTarget(current => current === workerTarget ? undefined : current)
              setWorkflowSelection(current => current === workflowSelection ? undefined : current)
            } catch (error) { if (previewRequest) previews.cancel(previewRequest); setSendError(error instanceof Error ? error.message : String(error)); throw error }
            finally { if (needsWorkspaceCheck) setPendingWorkspaceChecks(count => count - 1) }
          }} onRewrite={chat.rewrite} onStop={stopConversation}
          onRetry={chat.retry} onClear={chat.clear} conversationController={chat} resourceController={chat.resourceController}
          toolTraces={chat.toolTraces}
          transcriptContent={<><SuperAgentTopics rootId={chat.conversationId} topics={topics} onSupplement={id=>{setWorkerTarget(undefined);setTargetId(id);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({preventScroll:true}))}} /><SuperAgentWorkflowPlans onSelect={selectWorkflow} conversationId={chat.conversationId}
            relatedConversationIds={topics.map(c => c.id)}
          />{conversationPreviews.length > 0 && <div data-conversation-previews="" className={styles.conversationPreviews}>{conversationPreviews.map(item =>
            <PreviewAction key={previewKey(item)} item={item} open={() => showPreview(item)} />)}</div>}<SuperAgentReportFallback /><SuperAgentDecisions conversationId={chat.conversationId} inline={inline} />{!open && sendError && <p role="alert">{sendError}</p>}</>} />
      )}}</SuperAgentWorkerLayout>
    </div>}
  </section>
}

function SuperAgentWelcome({ rootId, workspaceName, workspacePath, error, active }: { rootId: string; workspaceName?: string; workspacePath?: string; error: string; active: boolean }) {
  const registry = useJanusChatRegistry()
  const presentation = useSuperAgentPresentation()
  const root = registry.getController(rootId)
  const work = useSuperAgentWelcomeState(rootId)
  if (presentation?.report || error || root.error || root.messages.length || root.pendingContent || root.isStreaming || root.pendingQuestions.length
    || work.hasContent) return null
  return <div className={styles.welcome}><ConversationWelcome brand="janusx" workspacePath={workspacePath} workspaceName={workspaceName}
    loading={!registry.persistenceReady || work.loading} active={active} /></div>
}
