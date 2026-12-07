import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { History, TerminalSquare, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useWorkspaceStore } from '@/stores/workspace'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useSessionLauncherRequest, useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useGlobalToolsStore } from '@/stores/global-tools'
import type { ProjectWorkflowSelection } from '../../../../shared/project-workflow'
import { capabilityPrompt, superAgentDesignViewRequest } from '../../../../shared/conversation-capabilities'
import { findFigmaDesignLink } from '../../../../shared/codex-figma'
import { DESIGN_VIEW } from '../../../../shared/design/plugin'
import { extensionRegistry } from '@/extensions/registry'
import { openBesideSuperAgent, openSuperAgentDesign } from '@/design/open-preview'
import { useWorkerPreviews, workerDesignInstruction } from '@/design/worker-previews'
import { previewKey, resolvePreview, type PreviewChoice } from '@/design/resolve-preview'
import { useWorktreeStore } from '@/stores/worktree'
import { PreviewAction } from './PreviewAction'
import { ProjectWorkflowMenu } from './ProjectWorkflowControls'
import { ConversationWelcome } from '../ConversationWelcome'
import { JanusChat } from './JanusChat'
import { useJanusChatController, useJanusChatRegistry } from './JanusChatProvider'
import { SuperAgentTopics } from './SuperAgentTopics'
import { SuperAgentHistory } from './SuperAgentHistory'
import { SuperAgentStartup } from './SuperAgentStartup'
import { SuperAgentWorkerLayout } from './SuperAgentWorkersTool'
import { SuperAgentDecisions, SuperAgentWorkflowPlans, useSuperAgentWelcomeState } from './SuperAgentWork'
import { SuperAgentReportFallback } from './WorkerReportCard'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './SuperAgentWorkspace.module.css'

// Note: .agents/notes/agent/superagent-interface.md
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
  const [targetId,setTargetId]=useState<string|null>(null)
  const workspaceId = useWorkspaceStore(state => state.activeWorkspaceId)
  const previews = useWorkerPreviews(chat.conversationId, workspaceId, visible && !historyOpen)
  const origin = useRef({ conversationId: chat.conversationId, workspaceId, visible: visible && !historyOpen })
  origin.current = { conversationId: chat.conversationId, workspaceId, visible: visible && !historyOpen }
  const target=registry.topicConversations.find(c=>c.id===targetId&&c.topic?.rootId===chat.conversationId&&c.topic.workspaceId===workspaceId)
  useEffect(() => { setTargetId(null); setWorkflowSelection(undefined); setSendError(''); setFigmaNotice(false); setPreviewChoices([]); setDirectPreview(undefined) }, [chat.conversationId, workspaceId])
  const activeTopics = registry.topicConversations.filter(c => c.topic?.rootId === chat.conversationId && c.topic.workspaceId === workspaceId
    && (registry.getController(c.id).isStreaming || c.topic.inputs.some(input => ['running', 'queued', 'steering', 'accepted'].includes(input.state))))
  const canStop = chat.isStreaming || activeTopics.length > 0
  const stopConversation = () => {
    for (const topic of activeTopics) registry.topics.stop(topic.id)
    if (chat.isStreaming) chat.stop()
  }
  const workspacePath = useWorkspaceStore(state => state.workspaces.find(row => row.id === state.activeWorkspaceId)?.path)
  const hasProjectPanes = useWorkspaceStore(state => state.paneTree !== null)
  const launcherRequest = useSessionLauncherRequest(workspaceId)
  const terminalLauncher = useSuperAgentUIStore(state => state.terminalLauncher) || !!launcherRequest
  const root = useRef<HTMLDivElement>(null)
  const [workerToolbarHost, setWorkerToolbarHost] = useState<HTMLDivElement | null>(null)
  const focusComposer = () => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({ preventScroll: true }))
  const selectWorkflow = (selection: ProjectWorkflowSelection) => {
    if (selection.workspaceId !== workspaceId) return
    setWorkflowSelection(selection)
    setSendError('')
    focusComposer()
  }
  const showingHistory = historyOpen && !!workspaceId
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
      {workspaceId && <button className={styles.toolbarButton} type="button" aria-label={t('superagent.history')} title={t('superagent.history')}
        aria-expanded={historyOpen} onClick={() => useSuperAgentUIStore.setState({ historyOpen: !historyOpen })}><History size={16} strokeWidth={1.6} aria-hidden="true" /></button>}
      <div ref={setWorkerToolbarHost} className={styles.workerToolbarSlot} />
    </div>, toolbarHost)}
    {historyOpen && workspaceId && <SuperAgentHistory key={workspaceId} workspaceId={workspaceId} onBack={() => {
      useSuperAgentUIStore.setState({ historyOpen: false, compactWorkersOpen: false })
      focusComposer()
    }} />}
    {!startupComplete ? <SuperAgentStartup ready={registry.persistenceReady} active={visible} onComplete={finishStartup} /> : <div className={styles.body} hidden={showingHistory}
      data-refresh-content={visible && !showingHistory ? 'ready' : 'inactive'}>
      <SuperAgentWorkerLayout active={visible && !showingHistory} workspaceRef={root} toolbarHost={workerToolbarHost}>{chatVisible => (
        <JanusChat key={chat.conversationId + ':' + workspaceId} docked conversationStyle emptyState={false} showConversationNavigation={false} showWorkspaceScope={false} showContextIndicator={false}
          aboveComposer={<>{figmaNotice && <p role="status" className={styles.branchTarget}>{t('terminal:conversation.capabilities.figmaLookupIssue')}</p>}{workflowSelection && <div className={styles.branchTarget} data-project-workflow-selection={workflowSelection.action}>
            <span>{t(`projectWorkflow.action.${workflowSelection.action}`)} · {workflowSelection.name}{'version' in workflowSelection && ' · ' + t('projectWorkflow.version', { version: workflowSelection.version })}</span>
            <button type="button" aria-label={t('projectWorkflow.clear')} onClick={() => { setWorkflowSelection(undefined); setSendError(''); focusComposer() }}><X size={13} /></button>
          </div>}{previewChoices.length > 0 && <div className={styles.previewChoices}>
            {previewChoices.map(item => <PreviewAction key={previewKey(item)} item={item} detail open={() => { showPreview(item); setPreviewChoices([]) }} />)}
            <button className={styles.toolbarButton} type="button" aria-label={t('topics.cancelTarget')} onClick={() => { setPreviewChoices([]); focusComposer() }}><X size={13} /></button>
          </div>}{target&&<div className={styles.branchTarget} data-branch-target={target.id}>
            <span>{t('topics.target',{title:target.title})}</span><button type="button" aria-label={t('topics.cancelTarget')} onClick={()=>{setTargetId(null);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({preventScroll:true}))}}><X size={13}/></button>
          </div>}{!conversationPreviews.length && !previewChoices.length && <SuperAgentWelcome rootId={chat.conversationId} workspaceId={workspaceId} error={sendError} active={visible} />}</>}
          contextComposer={{ id: 'superagent:' + chat.conversationId + ':' + workspaceId, workspacePath,
            extraMenu: workspaceId ? close => <>
              {conversationPreviews.length > 0 && <button type="button" onClick={() => { choosePreview(); close() }}>{t('terminal:conversation.capabilities.openPreview')}</button>}
              {extensionRegistry.getView('extension:official.figma/design') && <button type="button" onClick={() => { openBesideSuperAgent('extension:official.figma/design', workspaceId); close() }}>Figma</button>}
              <ProjectWorkflowMenu key={workspaceId} workspaceId={workspaceId} onSelect={selection => { selectWorkflow(selection); close() }} />
            </> : undefined }}
          workerShortcuts={{ workspaceId }}
          modelOptions={chat.modelOptions} activeModel={chat.activeModel} modelNotice={chat.modelNotice} onSelectModel={(provider, model) => chat.selectModel(provider, model, true)}
          inputPlaceholderOverride={workflowSelection ? t(`projectWorkflow.placeholder.${workflowSelection.action}`) : target?t('topics.targetPlaceholder',{title:target.title}):t('topics.placeholder')}
          visible={chatVisible} focused={chatVisible && focused} modeColor="var(--interaction-accent)"
          messages={[]} pendingContent="" isStreaming={canStop} error={sendError || null}
          onSend={async (text, context) => {
            let previewRequest: string | undefined
            try {
              if (!registry.persistenceReady) throw new Error(t('topics.loading'))
              setSendError('')
              setFigmaNotice(false)
              if(targetId&&!target)throw new Error(t('topics.targetUnavailable'))
              if(target&&context?.worker?.kind==='worker')throw new Error(t('topics.targetConflict'))
              if (workflowSelection && context?.worker?.kind === 'worker') throw new Error(t('projectWorkflow.directConflict'))
              const selectedContext = workflowSelection ? { ...context, text: context?.text ?? text, references: context?.references ?? [], projectWorkflow: workflowSelection } : context
              const capabilities = context?.capabilities ?? []
              const useDesign = capabilities.includes('design')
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
              if (origin.current.workspaceId !== workspaceId || origin.current.conversationId !== chat.conversationId) throw new Error(t('topics.targetUnavailable'))
              if (figma?.issue) setFigmaNotice(true)
              if (useDesign) previewRequest = previews.begin(workId)
              const prompt = capabilityPrompt(text, capabilities, { design: previewRequest ? workerDesignInstruction(previewRequest) : undefined, figma })
              await registry.topics.submit(chat.conversationId, workspaceId, prompt, !!workflowSelection, selectedContext, target ? { targetId: target.id } : undefined)
              setTargetId(null)
              setWorkflowSelection(current => current === workflowSelection ? undefined : current)
            } catch (error) { if (previewRequest) previews.cancel(previewRequest); setSendError(String(error)); throw error }
          }} onRewrite={chat.rewrite} onStop={stopConversation}
          onRetry={chat.retry} onClear={chat.clear} conversationController={chat} resourceController={chat.resourceController}
          toolTraces={chat.toolTraces}
          transcriptContent={<><SuperAgentTopics rootId={chat.conversationId} workspaceId={workspaceId} onSupplement={id=>{setTargetId(id);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({preventScroll:true}))}} /><SuperAgentWorkflowPlans onSelect={selectWorkflow} conversationId={chat.conversationId}
            relatedConversationIds={registry.topicConversations.filter(c => c.topic?.rootId === chat.conversationId && c.topic.workspaceId === workspaceId).map(c => c.id)}
          />{conversationPreviews.length > 0 && <div data-conversation-previews="" className={styles.conversationPreviews}>{conversationPreviews.map(item =>
            <PreviewAction key={previewKey(item)} item={item} open={() => showPreview(item)} />)}</div>}<SuperAgentReportFallback /><SuperAgentDecisions conversationId={chat.conversationId} />{sendError && <p role="alert">{sendError}</p>}</>} />
      )}</SuperAgentWorkerLayout>
    </div>}
  </section>
}

function SuperAgentWelcome({ rootId, workspaceId, error, active }: { rootId: string; workspaceId: string | null; error: string; active: boolean }) {
  const registry = useJanusChatRegistry()
  const presentation = useSuperAgentPresentation()
  const root = registry.getController(rootId)
  const workspace = useWorkspaceStore(state => state.workspaces.find(row => row.id === workspaceId))
  const work = useSuperAgentWelcomeState(rootId)
  if (presentation?.report || error || root.error || root.messages.length || root.pendingContent || root.isStreaming || root.pendingQuestions.length
    || registry.topicConversations.some(row => row.topic?.rootId === rootId && row.topic.workspaceId === workspaceId) || work.hasContent) return null
  return <div className={styles.welcome}><ConversationWelcome brand="janusx" workspacePath={workspace?.path} workspaceName={workspace?.name}
    loading={!registry.persistenceReady || work.loading} active={active} /></div>
}
