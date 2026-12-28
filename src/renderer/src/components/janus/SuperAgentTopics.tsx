import { Button, ScrollArea } from '@janusx/ui'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MessageSquare, Square } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useJanusChatRegistry } from './JanusChatProvider'
import { JanusChat } from './JanusChat'
import type { UseJanusChatReturn } from './useJanusChat'
import styles from './SuperAgentTopics.module.css'
import { MessageContextChips } from './MessageContextChips'
import { ConversationPrompt } from '../ConversationPrompt'
import { SuperAgentParallel, type ParallelView } from './SuperAgentParallel'
import { latestSuperAgentReply } from './SuperAgentReply'
import { completedInspections } from './topicScheduler'
import type { PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'

const HISTORY_PAGE = 40

function needsAttention(c: PersistedJanusConversation) {
  const topic = c.topic!
  return topic.state !== 'ready' || topic.inputs.length > 0 || !!topic.diagnostic
    || !!c.pendingActions?.length || !!c.activeRunRefs?.length
    || (topic.direct && c.messages[0]?.context?.delivery !== 'sent')
}

export function TopicTranscript({ chat, retry, latestReplyId }: { chat: UseJanusChatReturn; retry?: () => void; latestReplyId?: string }) {
  return <div className={styles.transcript}><JanusChat transcriptOnly conversationStyle visible focused={false}
    showConversationNavigation={false} showWorkspaceScope={false} showContextIndicator={false} showModelSelector={false} emptyState={false} superAgentTranscript latestReplyId={latestReplyId}
    modeColor="var(--interaction-accent)" messages={chat.messages} pendingContent={chat.pendingContent}
    isStreaming={chat.isStreaming} error={retry ? null : chat.error} conversationController={chat} resourceController={chat.resourceController}
    toolTraces={chat.toolTraces} onSend={chat.send} onRewrite={chat.rewrite} onStop={chat.stop}
    onRetry={retry ?? chat.retry} onClear={chat.clear} /></div>
}

export function SuperAgentTopics({ id, rootId, topics, onSupplement }: { id: string; rootId: string; topics: PersistedJanusConversation[]; onSupplement?(id:string):void }) {
  const registry = useJanusChatRegistry(), { t } = useTranslation('janus')
  const registryRef=useRef(registry);registryRef.current=registry
  const mergedReplies=useRef(new Map<string,Set<string>>())
  const [toolbarHost,setToolbarHost]=useState<HTMLDivElement|null>(null)
  const [layout,setLayout]=useState<{id:string;view:ParallelView}|null>(null)
  const [locating,setLocating]=useState<{id:string;version:number;after:boolean}|null>(null)
  const element=useRef<HTMLElement>(null),historyTop=useRef(0),previousView=useRef<ParallelView>('conversation')
  const updateView=useCallback((id:string,view:ParallelView)=>{
    if(view==='conversation'&&!mergedReplies.current.has(id))mergedReplies.current.set(id,new Set(registryRef.current.topicConversations.filter(c=>c.topic?.fork?.id===id).flatMap(c=>c.messages.map(m=>m.id))))
    if(previousView.current==='history'&&view!=='history')historyTop.current=element.current?.closest('.janus-chat-messages')?.scrollTop??0
    setLayout(previous=>previous?.id===id&&previous.view===view?previous:{id,view})
  },[])
  const latestGroup=topics.filter(c=>c.topic?.fork).at(-1)?.topic?.fork?.id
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
      scroller.scrollTop=view==='history'?historyTop.current:0
      scroller.dispatchEvent(new CustomEvent('janus:transcript-view',{detail:{view}}))
    }
    previousView.current=view
  },[view])
  // Page only settled history. Keep whole fork groups together and preserve the
  // reader's expanded range as new deliveries arrive.
  const [oldestId, setOldestId] = useState<string>()
  const oldestIndex = oldestId ? topics.findIndex(c => c.id === oldestId) : -1
  const start = Math.max(0, Math.min(topics.length - HISTORY_PAGE, oldestIndex < 0 ? Infinity : oldestIndex))
  const pinned = (c: PersistedJanusConversation) => registry.streamingIds.has(c.id) || needsAttention(c)
  const visibleGroups = new Set<string>()
  topics.forEach((c, index) => {
    const id = c.topic!.fork?.id
    if (id && (index >= start || pinned(c) || (id === latestGroup && view !== 'conversation'))) visibleGroups.add(id)
  })
  const visible = topics.filter((c, index) => index >= start || pinned(c)
    || (c.topic!.fork && visibleGroups.has(c.topic!.fork.id)))
  const visibleIds = new Set(visible.map(c => c.id))
  const root = registry.getController(rootId)
  const streaming = root.isStreaming || visible.some(topic => registry.streamingIds.has(topic.id))
  const showEarlier = () => {
    const hidden = topics.slice(0, start).filter(c => !visibleIds.has(c.id))
    setOldestId(hidden[Math.max(0, hidden.length - HISTORY_PAGE)]?.id)
  }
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
  const renderTopic = (c: typeof topics[number]) => {
    const topic = c.topic!, controller = registry.getController(c.id)
    const questions = joined.get(c.id)
    const chat = topic.fork ? { ...controller, messages: controller.messages.slice(topic.fork.start) }
      : questions ? { ...controller,
        messages: [...controller.messages, ...questions.flatMap(row => row.messages)].sort((a, b) => a.timestamp - b.timestamp),
        toolTraces: [...controller.toolTraces, ...questions.flatMap(row => row.toolTraces)] } : controller
    const branchReply=chat.messages.filter(m=>m.role==='assistant'&&!m.id.startsWith('worker-report:')).at(-1)?.id??''
    const displayedReply=topic.fork?(view==='panes'||!mergedReplies.current.get(topic.fork.id)?.has(branchReply)?branchReply:''):latestReplyId
    const waiting = topic.inputs.filter(i => !c.messages.some(m => m.id === i.message.id))
    const paused = topic.inputs.some(i => i.state === 'paused' || i.state === 'failed')
    const state = topic.state !== 'ready' ? topic.state : chat.pendingQuestions.length ? 'question'
      : paused ? 'paused' : chat.isStreaming || topic.inputs[0]?.state === 'running' ? 'running' : topic.inputs.length ? 'queued' : 'done'
    const showState = (state !== 'done' || !!topic.fork) && (state !== 'running' || !!topic.afterGroup)
    const canStop = chat.isStreaming || topic.inputs.some(i => ['running', 'queued', 'steering', 'accepted'].includes(i.state))
    return <article key={c.id} id={'topic-' + c.id} aria-label={topic.fork?c.title:undefined} data-topic-id={c.id} data-topic-state={state} data-parallel={!!topic.fork} className={styles.card}>
      {(topic.inspect || topic.waitFor || topic.fork || showState || canStop) && <header className={styles.header}>
        {topic.inspect && <strong className={styles.branchTitle}>{t('topics.inspect', { title: topics.find(row => row.id === topic.inspect)?.title })}</strong>}
        {topic.waitFor && <span className={styles.branchTitle}>{topics.filter(row => topic.waitFor?.includes(row.id)).map(row => row.title).join(' + ')}</span>}
        {topic.fork && <strong className={styles.branchTitle} title={c.title}>{c.title}</strong>}
        {showState && <span role="status" className={styles.state}>{t(topic.afterGroup ? 'topics.waitParallel' : `topics.${state}`)}</span>}
        {canStop && <button type="button" className={styles.iconButton}
          aria-label={t('topics.stop')} title={t('topics.stop')} onClick={() => registry.topics.stop(c.id)}><Square size={12} /></button>}
      </header>}
      <ScrollArea axis="layout" className={styles.body} data-topic-body="" tabIndex={topic.fork?0:undefined}>
      {chat.messages.length + Number(chat.isStreaming) > 0 && <TopicTranscript chat={chat} latestReplyId={displayedReply} retry={() => void registry.topics.resume(c.id)} />}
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
    <div ref={setToolbarHost} className={styles.parallelToolbar}/>
    {(root.messages.length > 0 || root.isStreaming) && <div hidden={!!latestGroup&&layout?.id===latestGroup&&view==='panes'}><TopicTranscript chat={root} latestReplyId={latestReplyId} /></div>}
    {visible.length < topics.length && view !== 'panes' && <Button variant="plain" className={styles.earlier}
      onClick={showEarlier}>{t('topics.showEarlier')}</Button>}
    {topics.map((c,index) => {
      if (!visibleIds.has(c.id) || inline.has(c.id)) return null
      const fork = c.topic!.fork
      if (!fork) {
        const pending = needsAttention(c) || !!c.topic?.inspect || !!c.topic?.waitFor
        return <ScrollArea axis="layout" key={c.id} className={view==='panes'&&pending?styles.pending:undefined}
          hidden={!!latestGroup&&!!hiddenEntry(index)&&!(view==='panes'&&pending)}>{renderTopic(c)}</ScrollArea>
      }
      if (renderedGroups.has(fork.id)) return null
      renderedGroups.add(fork.id)
      const group = topics.filter(other => other.topic!.fork?.id === fork.id)
      const busy=group.some(other=>registry.getController(other.id).isStreaming||other.topic!.inputs.some(i=>['running','queued','steering','accepted'].includes(i.state)))
      const attention = group.some(other => registry.getController(other.id).pendingQuestions.length>0 || other.topic!.diagnostic || other.topic!.inputs.some(i => i.state === 'paused' || i.state === 'failed'))
      const lastBranch = Math.max(...group.map(other => topics.indexOf(other)))
      const continued = topics.slice(lastBranch + 1).some(other => other.messages.length > 0)
      return <div key={fork.id} data-parallel-entry={fork.id} hidden={fork.id!==latestGroup&&!!hiddenEntry(index)}>
        <div hidden={layout?.id===fork.id&&view==='panes'}>
        {fork.request&&<TopicTranscript latestReplyId={latestReplyId} chat={{...registry.getController(c.id),messages:[fork.request],pendingContent:'',isStreaming:false,pendingTimeline:undefined,pendingQuestions:[],error:null}}/>}
        {group.filter(other => other.topic!.fork!.start > 0).map(other => {
          const chat = registry.getController(other.id)
          return <TopicTranscript key={other.id} latestReplyId={latestReplyId} chat={{ ...chat, messages: chat.messages.slice(0, other.topic!.fork!.start),
            pendingContent: '', isStreaming: false, pendingTimeline: undefined, pendingQuestions: [], error: null,
            pendingReasoning: { ...chat.pendingReasoning, text: '' } }} />
        })}
        </div>
        <SuperAgentParallel id={fork.id} active={fork.id===latestGroup} busy={busy} attention={attention} continued={continued}
          branches={group.map(other=>({id:other.id,title:other.title}))} toolbarHost={toolbarHost} onViewChange={updateView} locating={locating}>{group.map(renderTopic)}</SuperAgentParallel>
      </div>
    })}
  </section>
}
