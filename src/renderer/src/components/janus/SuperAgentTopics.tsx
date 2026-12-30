import { Button, ScrollArea } from '@janusx/ui'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MessageSquare, Square } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useJanusChatRegistry } from './JanusChatProvider'
import { JanusChat } from './JanusChat'
import type { UseJanusChatReturn } from './useJanusChat'
import styles from './SuperAgentTopics.module.css'
import { MessageContextChips } from './MessageContextChips'
import { ConversationPrompt } from '../ConversationPrompt'
import { SuperAgentParallel, type BranchState, type ParallelView } from './SuperAgentParallel'
import { latestSuperAgentReply, replyPreview } from './SuperAgentReply'
import { completedInspections } from './topicScheduler'
import type { JanusChatMessage, PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'

import {createPortal} from 'react-dom'
import {HistoryFinder, useTranscriptWindow} from './TranscriptWindow'

function needsAttention(c: PersistedJanusConversation) {
  const topic = c.topic!
  return topic.state !== 'ready' || topic.inputs.length > 0 || !!topic.diagnostic
    || !!c.pendingActions?.length || !!c.activeRunRefs?.length
    || (topic.direct && c.messages[0]?.context?.delivery !== 'sent')
}

type AfterMessage = (message: JanusChatMessage) => ReactNode

export function TopicTranscript({ chat, retry, latestReplyId, renderAfterMessage }: {
  chat: UseJanusChatReturn; retry?: () => void; latestReplyId?: string; renderAfterMessage?: AfterMessage
}) {
  return <div className={styles.transcript}><JanusChat transcriptOnly conversationStyle visible focused={false}
    showConversationNavigation={false} showWorkspaceScope={false} showContextIndicator={false} showModelSelector={false} emptyState={false} superAgentTranscript latestReplyId={latestReplyId}
    modeColor="var(--interaction-accent)" messages={chat.messages} pendingContent={chat.pendingContent} renderAfterMessage={renderAfterMessage}
    isStreaming={chat.isStreaming} error={retry ? null : chat.error} conversationController={chat} resourceController={chat.resourceController}
    toolTraces={chat.toolTraces} onSend={chat.send} onRewrite={chat.rewrite} onStop={chat.stop}
    onRetry={retry ?? chat.retry} onClear={chat.clear} /></div>
}

export type TopicActivity = { state:'approval' | 'question'; request:string } | { state:'running' | 'queued'; request?:never }

// A request is still pending even after the model stops streaming. Only the
// owning session can clear it. Paused work always requires a deliberate retry.
function branchState(c: PersistedJanusConversation, chat: UseJanusChatReturn, activity?: TopicActivity): BranchState {
  const topic = c.topic!
  if (chat.resourceController.pendingApprovals.length || chat.pendingQuestions.some(q => q.weaveApproval) || activity?.state === 'approval') return 'approval'
  if (chat.pendingQuestions.length || activity?.state === 'question') return 'question'
  if (topic.state !== 'ready') return topic.state
  if (topic.diagnostic || topic.inputs.some(i => i.state === 'paused' || i.state === 'failed')) return 'paused'
  if (activity?.state === 'running' || chat.isStreaming || topic.inputs.some(i => ['running', 'steering', 'accepted'].includes(i.state))) return 'running'
  return activity?.state === 'queued' || topic.inputs.length ? 'queued' : 'done'
}

export function SuperAgentTopics({ id, rootId, topics, onSupplement, activity, renderActivity, renderAfterMessage: afterMessage, finderHost, setStopHost }: {
  setStopHost?(host: HTMLSpanElement | null): void
  finderHost?:HTMLDivElement|null
  id: string; rootId: string; topics: PersistedJanusConversation[]
  onSupplement?(id:string):void
  activity: ReadonlyMap<string, TopicActivity>
  renderActivity(id:string): ReactNode
  renderAfterMessage: AfterMessage
}) {
  const registry = useJanusChatRegistry(), { t } = useTranslation('janus')
  const [toolbarHost,setToolbarHost]=useState<HTMLDivElement|null>(null)
  const [layout,setLayout]=useState<{id:string;view:ParallelView;follow:boolean}|null>(null)
  const [locating,setLocating]=useState<{id:string;version:number;after:boolean}|null>(null)
  const element=useRef<HTMLElement>(null),historyTop=useRef(0),previousView=useRef<ParallelView>('conversation')
  const updateView=useCallback((id:string,view:ParallelView,follow:boolean)=>{
    if(previousView.current==='history'&&view!=='history')historyTop.current=element.current?.closest('.janus-chat-messages')?.scrollTop??0
    setLayout(previous=>previous?.id===id&&previous.view===view?previous:{id,view,follow})
  },[])
  const pinned = (c: PersistedJanusConversation) => registry.streamingIds.has(c.id) || registry.attentionIds.has(c.id) || activity.has(c.id) || !!needsAttention(c)
  const forks = topics.filter(c => c.topic?.fork)
  const latestGroup = (forks.filter(c => registry.attentionIds.has(c.id) || activity.get(c.id)?.request).at(-1)
    ?? forks.filter(c => registry.streamingIds.has(c.id)).at(-1) ?? forks.filter(pinned).at(-1) ?? forks.at(-1))?.topic?.fork?.id
  const groupStart=topics.findIndex(c=>c.topic?.fork?.id===latestGroup)
  const view=layout&&layout.id===latestGroup?layout.view:'conversation'
  useEffect(()=>{
    const host=element.current
    if(!host)return
    const reveal=(event:Event)=>{
      const id=(event as CustomEvent<{id:string}>).detail.id,target=event.target as Element
      const entry=[...host.querySelectorAll('[data-parallel-entry]')].at(-1)
      const after=!!entry&&!entry.contains(target)&&!!(entry.compareDocumentPosition(target)&Node.DOCUMENT_POSITION_FOLLOWING)
      setLocating(previous=>({id,version:(previous?.version??0)+1,after}))
    }
    host.addEventListener('janus:reveal-input',reveal)
    return()=>host.removeEventListener('janus:reveal-input',reveal)
  },[])
  useLayoutEffect(()=>{
    const scroller=element.current?.closest('.janus-chat-messages')
    if (scroller && previousView.current!==view) {
      const follow = view === 'conversation' && layout?.id === latestGroup && layout?.follow
      scroller.scrollTop = view === 'history' ? historyTop.current : follow ? scroller.scrollHeight : 0
      scroller.dispatchEvent(new CustomEvent('janus:transcript-view', { detail:{view, follow} }))
    }
    previousView.current=view
  },[view,layout,latestGroup])
  const original=registry.getController(rootId)
  const timeline=useTranscriptWindow(element,rootId,original.messages,topics,view==='panes',pinned)
  const root={...original,messages:timeline.shown(original.messages)}
  const included=(c:PersistedJanusConversation)=>pinned(c)||c.messages.some(timeline.active)||
    (!!c.topic?.fork && c.topic.fork.id===latestGroup && view!=='conversation')
  const groups=new Set(topics.filter(included).map(c=>c.topic?.fork?.id).filter(Boolean))
  const visible=topics.filter(c=>included(c)||!!c.topic?.fork && groups.has(c.topic.fork.id))
  const visibleIds=new Set(visible.map(c=>c.id))
  const renderAfterMessage:AfterMessage=m=><>{timeline.after(m)}{afterMessage(m.archived ? timeline.archived.get(m.archived)??m : m)}</>
  const streaming = root.isStreaming || visible.some(topic => registry.streamingIds.has(topic.id))
  const latestReplyId = streaming ? '' : latestSuperAgentReply([root, ...visible])?.id
  // A resumed parent appears earlier in storage than its inspection. Weave
  // completed questions into the displayed timeline only, keeping both IDs
  // and the inspection's read-only session in the saved conversation.
  const joined = new Map<string, PersistedJanusConversation[]>()
  const inline = new Set<string>()
  for (const inspection of visible) {
    if (!inspection.topic?.inspect || pinned(inspection)) continue
    const parent = visible.find(c => c.id === inspection.topic!.inspect)
    const end = inspection.messages.at(-1)?.timestamp
    if (!parent || parent.topic?.fork || !end || !completedInspections(parent, [inspection]).length ||
      !parent.messages.some(m => m.role === 'user' && m.timestamp >= end)) continue
    joined.set(parent.id, [...joined.get(parent.id) ?? [], inspection])
    inline.add(inspection.id)
  }
  const renderTopic = (c: typeof topics[number], inPanes = false) => {
    const topic = c.topic!, controller = registry.getController(c.id)
    const questions = joined.get(c.id)
    const branch = topic.fork ? { ...controller, messages: controller.messages.slice(topic.fork.start) }
      : questions ? { ...controller,
        messages: [...controller.messages, ...questions.flatMap(row => row.messages)].sort((a, b) => a.timestamp - b.timestamp),
        toolTraces: [...controller.toolTraces, ...questions.flatMap(row => row.toolTraces)] } : controller
    const chat={...branch,messages:timeline.shown(branch.messages,pinned(c)||inPanes)}
    // The current group returns to full question/answer rounds, without
    // reopening every historical group in a long conversation.
    const displayedReply = topic.fork && (inPanes || topic.fork.id === latestGroup)
      ? latestSuperAgentReply([chat])?.id ?? '' : latestReplyId
    const waiting = topic.inputs.filter(i => !c.messages.some(m => m.id === i.message.id))
    const paused = topic.inputs.some(i => i.state === 'paused' || i.state === 'failed')
    const state = branchState(c, chat, activity.get(c.id))
    const showState = inPanes || (state !== 'done' && (state !== 'running' || !!topic.afterGroup))
    const canStop = chat.isStreaming || topic.inputs.some(i => ['running', 'queued', 'steering', 'accepted'].includes(i.state))
    return <article key={c.id} id={'topic-' + c.id} aria-label={topic.fork?c.title:undefined} data-topic-id={c.id} data-topic-state={state} data-parallel={inPanes} className={styles.card}>
      {(topic.inspect || topic.waitFor || inPanes || showState || canStop) && <header className={styles.header}>
        {topic.inspect && <strong className={styles.branchTitle}>{t('topics.inspect', { title: topics.find(row => row.id === topic.inspect)?.title })}</strong>}
        {topic.waitFor && <span className={styles.branchTitle}>{topics.filter(row => topic.waitFor?.includes(row.id)).map(row => row.title).join(' + ')}</span>}
        {inPanes && <strong className={styles.branchTitle} title={c.title}>{c.title}</strong>}
        {showState && <span role="status" className={styles.state}>{t(topic.afterGroup ? 'topics.waitParallel' : `topics.${state}`)}</span>}
        {canStop && <button type="button" className={styles.iconButton}
          aria-label={t('topics.stop')} title={t('topics.stop')} onClick={() => registry.topics.stop(c.id)}><Square size={10} fill="currentColor" />{t('topics.stopOne')}</button>}
      </header>}
      <ScrollArea axis="layout" className={styles.body} data-topic-body="" tabIndex={inPanes?0:undefined}>
      {!!(chat.messages.length || chat.isStreaming || chat.pendingQuestions.length || chat.resourceController.pendingApprovals.length) && <TopicTranscript chat={chat} latestReplyId={displayedReply} renderAfterMessage={renderAfterMessage} retry={() => void registry.topics.resume(c.id)} />}
      {renderActivity(c.id)}
      {waiting.map(i => <div key={i.message.id} className={styles.input} data-input-id={i.message.id} data-user-message={i.message.id} data-navigation-text={i.message.context?.text ?? i.message.content}><p><ConversationPrompt text={i.message.content} /></p><MessageContextChips context={i.message.context} hideReferences />
        {topic.state === 'ready' && <small>{topic.afterGroup ? t('topics.waitParallel') : i.state === 'queued' ? t('topics.queuePosition', { position: topic.inputs.filter(input => input.state === 'queued').findIndex(input => input.message.id === i.message.id) + 1 })
          : t(['steering', 'accepted'].includes(i.state) ? 'topics.steering' : i.state === 'running' ? 'topics.running' : 'topics.paused')}</small>}
        {i.error && <small role="alert">{i.error}</small>}</div>)}
      {topic.diagnostic && <div className={styles.error} role="alert">{topic.diagnostic}</div>}
      {topic.direct && (c.messages[0]?.context?.delivery !== 'sent' || topic.diagnostic) && <div className={styles.resume}>
        <button type="button" onClick={() => void registry.topics.retryDirect(c.id)}>{t('shortcuts.retryDirect')}</button>
      </div>}
      {topic.state === 'choice' && topic.resolvingWorkspace && <Button variant="plain" onClick={() => void registry.topics.retryWorkspace(c.id)}>{t('topics.retryScope')}</Button>}
      {topic.state === 'choice' && !topic.resolvingWorkspace && <div className={styles.choice}>
        {!topic.diagnostic && <p>{t('topics.chooseHint')}</p>}
        <button onClick={() => void registry.topics.resolve(c.id, { kind: 'new' })}>{t('topics.new')}</button>
        {topics.filter(other => other.id !== c.id && other.topic?.rootId === topic.rootId && other.topic?.workspaceId === topic.workspaceId
          && other.topic?.state === 'ready' && !other.topic.direct && !other.topic.inspect &&
          (topic.choiceIds ? topic.choiceIds.includes(other.id) : other.topic.inputs.length > 0)).map(other => <button key={other.id}
          onClick={() => void registry.topics.resolve(c.id, { kind: 'continue', targetId: other.id })}>{t('topics.join', { title: other.title })}</button>)}
      </div>}
      {topic.state === 'ready' && paused && <div className={styles.resume}><span>{t('topics.resumeHint')}</span><button onClick={() => void registry.topics.resume(c.id)}>{t('topics.resume')}</button></div>}
      </ScrollArea>
      {topic.fork&&onSupplement&&<footer className={styles.footer}><button type="button" data-branch-supplement={c.id} onClick={()=>onSupplement(c.id)}><MessageSquare size={13}/>{t('topics.supplement')}</button></footer>}
    </article>
  }
  const renderedGroups = new Set<string>()
  const hiddenEntry=(index:number)=>layout?.id===latestGroup && view!=='conversation' && (index>=groupStart||view!=='history')
  return <section ref={element} id={id} className={styles.topics} data-superagent-topics="" data-topics-view={view} data-single="true" aria-label={t('topics.heading')}>
    {finderHost && createPortal(<HistoryFinder timeline={timeline}/>,finderHost)}
    {timeline.retry}
    {timeline.hasEarlier && view!=='panes' && <Button variant="plain" className={styles.earlier}
      onClick={timeline.earlier}>{t('topics.showEarlier')}</Button>}
    <div ref={setToolbarHost} className={styles.parallelToolbar}/>
    {(root.messages.length > 0 || root.isStreaming || root.resourceController.pendingApprovals.length > 0 || root.pendingQuestions.length > 0) && <div hidden={!!latestGroup&&layout?.id===latestGroup&&view==='panes'}><TopicTranscript chat={root} latestReplyId={latestReplyId} renderAfterMessage={renderAfterMessage} /></div>}
    {topics.map((c,index) => {
      if (!visibleIds.has(c.id) || inline.has(c.id)) return null
      const fork = c.topic!.fork
      if (!fork) {
        const pending = registry.attentionIds.has(c.id) || activity.has(c.id) || needsAttention(c) || !!c.topic?.inspect || !!c.topic?.waitFor
        return <ScrollArea axis="layout" key={c.id} className={view==='panes'&&pending?styles.pending:undefined}
          hidden={!!latestGroup&&!!hiddenEntry(index)&&!(view==='panes'&&pending)}>{renderTopic(c)}</ScrollArea>
      }
      if (renderedGroups.has(fork.id)) return null
      renderedGroups.add(fork.id)
      const group = topics.filter(other => other.topic!.fork?.id === fork.id)
      const branches = group.map(row => {
        const chat = registry.getController(row.id)
        const state = branchState(row, chat, activity.get(row.id))
        const request = chat.resourceController.pendingApprovals[0]?.id ?? chat.pendingQuestions[0]?.callId
        const latest = latestSuperAgentReply([{ messages: chat.messages.slice(row.topic!.fork!.start) }])
        const preview = replyPreview(chat.pendingContent || latest?.content || chat.resourceController.pendingApprovals[0]?.preview?.summary || '')
        return { id: row.id, title: row.title, state, preview, request: request ?? activity.get(row.id)?.request }
      })
      const inPanes = layout?.id === fork.id && view === 'panes'
      return <div key={fork.id} data-parallel-entry={fork.id} hidden={fork.id!==latestGroup&&!!hiddenEntry(index)}>
        <div hidden={layout?.id===fork.id&&view==='panes'}>
        {fork.request&&<TopicTranscript latestReplyId={latestReplyId} chat={{...registry.getController(c.id),messages:[fork.request],pendingContent:'',isStreaming:false,pendingTimeline:undefined,pendingQuestions:[],resourceController:{...registry.getController(c.id).resourceController,pendingApprovals:[]},error:null}}/>}
        {group.filter(other => other.topic!.fork!.start > 0).map(other => {
          const chat = registry.getController(other.id)
          return <TopicTranscript key={other.id} latestReplyId={latestReplyId} renderAfterMessage={renderAfterMessage} chat={{ ...chat, messages: timeline.shown(chat.messages.slice(0, other.topic!.fork!.start)),
            pendingContent: '', isStreaming: false, pendingTimeline: undefined, pendingQuestions: [], resourceController: { ...chat.resourceController, pendingApprovals: [] }, error: null,
            pendingReasoning: { ...chat.pendingReasoning, text: '' } }} />
        })}
        </div>
        <SuperAgentParallel setStopHost={setStopHost} id={fork.id} active={fork.id===latestGroup} branches={branches} toolbarHost={toolbarHost} onViewChange={updateView} locating={locating}>{group.map(row => renderTopic(row, inPanes))}</SuperAgentParallel>
      </div>
    })}
    {timeline.hasNewer && view!=='panes' && <Button variant="plain" className={styles.earlier} onClick={timeline.newer}>{t('archive.newer')}</Button>}
  </section>
}
