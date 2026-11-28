import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { History, TerminalSquare, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useWorkspaceStore } from '@/stores/workspace'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { ConversationWelcome } from '../ConversationWelcome'
import { JanusChat } from './JanusChat'
import { useJanusChatController, useJanusChatRegistry } from './JanusChatProvider'
import { SuperAgentTopics } from './SuperAgentTopics'
import { SuperAgentHistory } from './SuperAgentHistory'
import { SuperAgentStartup } from './SuperAgentStartup'
import { SuperAgentDecisions, SuperAgentWorkflowPlans, useSuperAgentWelcomeState } from './SuperAgentWork'
import { SuperAgentReportFallback } from './WorkerReportCard'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './SuperAgentWorkspace.module.css'

// Note: .agents/notes/agent/superagent-interface.md — Workers share the workbench right dock with Files and Git.
export function SuperAgentWorkspace({ visible, focused, toolbarHost }: { visible: boolean; focused: boolean; toolbarHost: HTMLDivElement | null }) {
  const { t } = useTranslation('janus')
  const chat = useJanusChatController()
  const registry = useJanusChatRegistry()
  const [startupComplete, setStartupComplete] = useState(false)
  const finishStartup = useCallback(() => setStartupComplete(true), [])
  const historyOpen = useSuperAgentUIStore(state => state.historyOpen)
  useEffect(() => () => useSuperAgentUIStore.setState({ historyOpen: false }), [])
  const [sendError, setSendError] = useState('')
  const [targetId,setTargetId]=useState<string|null>(null)
  const workspaceId = useWorkspaceStore(state => state.activeWorkspaceId)
  const target=registry.topicConversations.find(c=>c.id===targetId&&c.topic?.rootId===chat.conversationId&&c.topic.workspaceId===workspaceId)
  useEffect(()=>setTargetId(null),[chat.conversationId,workspaceId])
  const activeTopics = registry.topicConversations.filter(c => c.topic?.rootId === chat.conversationId && c.topic.workspaceId === workspaceId
    && (registry.getController(c.id).isStreaming || c.topic.inputs.some(input => ['running', 'queued', 'steering', 'accepted'].includes(input.state))))
  const canStop = chat.isStreaming || activeTopics.length > 0
  const stopConversation = () => {
    for (const topic of activeTopics) registry.topics.stop(topic.id)
    if (chat.isStreaming) chat.stop()
  }
  const workspacePath = useWorkspaceStore(state => state.workspaces.find(row => row.id === state.activeWorkspaceId)?.path)
  const hasProjectPanes = useWorkspaceStore(state => state.paneTree !== null)
  const terminalLauncher = useSuperAgentUIStore(state => state.terminalLauncher)
  const root = useRef<HTMLDivElement>(null)
  const showingHistory = historyOpen && !!workspaceId
  return <section ref={root} className={styles.workspace} data-superagent-workspace="" data-conversation-canvas={visible && !showingHistory ? '' : undefined} aria-label={t('superagent.workspace')}>
    {startupComplete && visible && toolbarHost && createPortal(<div className={styles.toolbar} data-superagent-toolbar="">
      {workspaceId && <button className={styles.terminalToggle} type="button" aria-label={t('superagent.history')} title={t('superagent.history')}
        aria-expanded={historyOpen} onClick={() => useSuperAgentUIStore.setState({ historyOpen: !historyOpen })}><History size={15} /></button>}
      {!hasProjectPanes && <button className={styles.terminalToggle} type="button" disabled={!workspaceId} aria-label={t(terminalLauncher ? 'superagent.hideTerminal' : 'superagent.showTerminal')}
        title={t(terminalLauncher ? 'superagent.hideTerminal' : 'superagent.showTerminal')} aria-expanded={terminalLauncher}
        onClick={() => {
          useSuperAgentUIStore.setState({ terminalLauncher: !terminalLauncher })
          useGlobalToolsStore.getState().setFocused(terminalLauncher)
          if (terminalLauncher) window.requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>('.janus-chat-input')?.focus({ preventScroll: true }))
        }}><TerminalSquare size={15} aria-hidden="true" /></button>}
    </div>, toolbarHost)}
    {historyOpen && workspaceId && <div className={styles.sidebarContent}><SuperAgentHistory key={workspaceId} workspaceId={workspaceId} /></div>}
    {!startupComplete ? <SuperAgentStartup ready={registry.persistenceReady} active={visible} onComplete={finishStartup} /> : <div className={styles.body} hidden={showingHistory}
      data-refresh-content={visible && !showingHistory ? 'ready' : 'inactive'}>
      <div className={styles.chat} data-superagent-design="multi-input">
        <JanusChat key={chat.conversationId + ':' + workspaceId} docked conversationStyle emptyState={false} showConversationNavigation={false} showWorkspaceScope={false} showContextIndicator={false}
          aboveComposer={<>{target&&<div className={styles.branchTarget} data-branch-target={target.id}>
            <span>{t('topics.target',{title:target.title})}</span><button type="button" aria-label={t('topics.cancelTarget')} onClick={()=>{setTargetId(null);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({preventScroll:true}))}}><X size={13}/></button>
          </div>}<SuperAgentWelcome rootId={chat.conversationId} workspaceId={workspaceId} error={sendError} active={visible} /></>}
          contextComposer={{ id: 'superagent:' + chat.conversationId + ':' + workspaceId, workspacePath }}
          workerShortcuts={{ workspaceId }}
          modelOptions={chat.modelOptions} activeModel={chat.activeModel} modelNotice={chat.modelNotice} onSelectModel={(provider, model) => chat.selectModel(provider, model, true)}
          inputPlaceholderOverride={target?t('topics.targetPlaceholder',{title:target.title}):t('topics.placeholder')}
          visible={visible} focused={focused} modeColor="var(--interaction-accent)"
          messages={[]} pendingContent="" isStreaming={canStop} error={sendError || null}
          onSend={async (text, context) => {
            try {
              if (!registry.persistenceReady) throw new Error(t('topics.loading'))
              setSendError('')
              if(targetId&&!target)throw new Error(t('topics.targetUnavailable'))
              if(target&&context?.worker?.kind==='worker')throw new Error(t('topics.targetConflict'))
              await registry.topics.submit(chat.conversationId, workspaceId, text, false, context, target ? { targetId: target.id } : undefined)
              setTargetId(null)
            } catch (error) { setSendError(String(error)); throw error }
          }} onRewrite={chat.rewrite} onStop={stopConversation}
          onRetry={chat.retry} onClear={chat.clear} conversationController={chat} resourceController={chat.resourceController}
          toolTraces={chat.toolTraces}
          transcriptContent={<><SuperAgentTopics rootId={chat.conversationId} workspaceId={workspaceId} onSupplement={id=>{setTargetId(id);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.janus-chat-input')?.focus({preventScroll:true}))}} /><SuperAgentWorkflowPlans conversationId={chat.conversationId}
            relatedConversationIds={registry.topicConversations.filter(c => c.topic?.rootId === chat.conversationId && c.topic.workspaceId === workspaceId).map(c => c.id)}
          /><SuperAgentReportFallback /><SuperAgentDecisions conversationId={chat.conversationId} />{sendError && <p role="alert">{sendError}</p>}</>} />
      </div>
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
