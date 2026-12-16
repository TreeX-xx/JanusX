// Note: config edits flow through launch-config.* + config_change; action-dispatch props retired (run/test/stop live on the window toolbar) — see .agents/notes/workspace/projects/run-config-assistant-edit-tools.md
import { ScrollArea } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, LoaderCircle, MessageSquareText, Square } from 'lucide-react'
import type { LaunchConfig } from '@/types/project'
import type { ChatToolTraceEntry, ChatWorkspaceResource } from '../../../shared/ipc/llm'
import type { LaunchConfigChange } from '../../../shared/launch-config-chat'
import type { RunningProjectSummary } from '../../../shared/ipc/project'
import {
  streamWorkspaceLaunchAssistant,
  type WorkspaceLaunchAnalysis,
} from '@/services/workspace-launch-assistant'
import { useStreamingPrinter } from '@/hooks/useStreamingPrinter'
import { MarkdownContent, pauseFollowOnOutputScroll } from './chat/ChatContent'
import { ConversationImagePreviewScope } from './ConversationImagePreview'
import { ChatTimeline } from './janus/ChatTimeline'
import { WorkDisclosureScope } from './chat/WorkDisclosure'
import { emptyChatTimeline, settleChatTimeline } from '../../../shared/chat-timeline'
import { normalizeLaunchAssistantHistory, serializeLaunchAssistantHistory, type LaunchAssistantMessage as Message } from '../../../shared/launch-assistant-history'
import { formatThinkingDuration } from './janus/janusReasoning'
import { useI18n } from '@/i18n/useI18n'
import styles from './ProjectSettings.module.css'
import chat from './ConversationSideChat.module.css'

interface ProjectLaunchAssistantProps {
  analysis: WorkspaceLaunchAnalysis | null
  config: LaunchConfig | null
  projectPath: string
  workspaceResources: ChatWorkspaceResource[]
  busy: boolean
  runningProjects: RunningProjectSummary[]
  onAnalyze: () => Promise<WorkspaceLaunchAnalysis | null>
  onConfig: (config: LaunchConfig, applied?: boolean) => void
}

export function ProjectLaunchAssistant(props: ProjectLaunchAssistantProps) {
  const historyKey = `janus-launch-history:${JSON.stringify([props.workspaceResources.map(resource => resource.workspacePath).sort(), props.projectPath])}`
  return <ProjectLaunchAssistantSession key={historyKey} {...props} historyKey={historyKey} />
}

function ProjectLaunchAssistantSession({
  analysis, config, projectPath, workspaceResources, busy, runningProjects, onAnalyze, onConfig,
  historyKey,
}: ProjectLaunchAssistantProps & { historyKey: string }) {
  const { t } = useI18n('editor')
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const restored = normalizeLaunchAssistantHistory(JSON.parse(localStorage.getItem(historyKey) ?? 'null'))
      if (restored.length) return restored
    } catch { /* Unavailable storage or old data starts a fresh dialog. */ }
    return [{
      role: 'assistant',
      content: t('editor:launcher.greeting'),
    }]
  })
  const abortRef = useRef<(() => void) | null>(null)
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const streamIdRef = useRef(0)
  const toolTracesRef = useRef<ChatToolTraceEntry[]>([])
  const latestToolsRef = useRef<ChatToolTraceEntry[]>([])
  const [timeline, setTimeline] = useState(emptyChatTimeline)
  const timelineRef = useRef(timeline)
  const turnStartRef = useRef<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const atBottomRef = useRef(true)
  const { output: pendingContent, append, complete, flush, reset } = useStreamingPrinter()

  useEffect(() => {
    try { localStorage.setItem(historyKey, serializeLaunchAssistantHistory(messages)) } catch { /* Storage quotas do not interrupt a turn. */ }
  }, [historyKey, messages])

  // 加载计时：流式期间每 250ms 刷新 elapsed。
  useEffect(() => {
    if (!streaming) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [streaming])

  useEffect(() => {
    if (atBottomRef.current) messagesEndRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, pendingContent, timeline])

  useEffect(() => () => {
    streamIdRef.current += 1
    if (abortRef.current) {
      const snapshot = settleChatTimeline(timelineRef.current, Date.now(), true)
      const content = snapshot.blocks.flatMap(block => block.kind === 'text' ? [block.text] : []).join('')
      try { localStorage.setItem(historyKey, serializeLaunchAssistantHistory([
        ...messagesRef.current, { role: 'assistant', content, timeline: snapshot },
      ])) } catch { /* Closing a dialog must still abort when storage is unavailable. */ }
    }
    abortRef.current?.()
  }, [historyKey])

  const stop = () => {
    streamIdRef.current += 1
    abortRef.current?.()
    abortRef.current = null
    const partial = flush().trim()
    const snapshot = settleChatTimeline(timelineRef.current, Date.now(), true)
    reset()
    if (partial || snapshot.blocks.length) setMessages((current) => [...current, { role: 'assistant', content: partial, timeline: snapshot }])
    toolTracesRef.current = [...toolTracesRef.current, ...latestToolsRef.current].slice(-40)
    setStreaming(false)
    setSending(false)
  }

  const updateFollowing = () => {
    const viewport = messagesEndRef.current?.parentElement
    if (viewport) atBottomRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80
  }

  const send = async () => {
    const request = input.trim()
    if (!request || sending || busy || !config) return
    updateFollowing()
    setInput('')
    setMessages((current) => [...current, { role: 'user', content: request }])
    setSending(true)
    const streamId = streamIdRef.current + 1
    streamIdRef.current = streamId
    try {
      const workspaceAnalysis = analysis ?? await onAnalyze()
      if (streamIdRef.current !== streamId) return
      if (!workspaceAnalysis) throw new Error(t('editor:project.analysisIncomplete'))
      reset()
      setStreaming(true)
      timelineRef.current = emptyChatTimeline()
      setTimeline(timelineRef.current)
      latestToolsRef.current = []
      turnStartRef.current = Date.now()
      setNow(Date.now())
      const replayTraces = toolTracesRef.current
      const { abort } = streamWorkspaceLaunchAssistant({
        request,
        analysis: workspaceAnalysis,
        config,
        projectPath,
        workspaceResources,
        toolTraces: replayTraces.length ? replayTraces : undefined,
        runningProjects,
        history: messages,
        onDelta: (delta) => {
          if (streamIdRef.current === streamId) append(delta)
        },
        onTimeline: (snapshot) => {
          if (streamIdRef.current !== streamId) return
          timelineRef.current = snapshot
          setTimeline(snapshot)
        },
        onConfigChange: (change: LaunchConfigChange) => {
          if (streamIdRef.current !== streamId) return
          onConfig(change.config, change.applied)
        },
        onToolTraces: (entries) => {
          if (streamIdRef.current !== streamId) return
          latestToolsRef.current = entries
        },
        onDone: (message) => {
          if (streamIdRef.current !== streamId) return
          abortRef.current = null
          void complete().then(() => {
            if (streamIdRef.current !== streamId) return
            toolTracesRef.current = [...toolTracesRef.current, ...latestToolsRef.current].slice(-40)
            const snapshot = settleChatTimeline(timelineRef.current, Date.now())
            setMessages((current) => [...current, { role: 'assistant', content: message, timeline: snapshot }])
            reset()
            setStreaming(false)
            setSending(false)
          })
        },
        onError: (error) => {
          if (streamIdRef.current !== streamId) return
          abortRef.current = null
          const partial = flush().trim()
          const snapshot = settleChatTimeline(timelineRef.current, Date.now())
          toolTracesRef.current = [...toolTracesRef.current, ...latestToolsRef.current].slice(-40)
          reset()
          setMessages((current) => [
            ...current,
            ...(partial || snapshot.blocks.length ? [{ role: 'assistant' as const, content: partial, timeline: snapshot }] : []),
            { role: 'assistant', content: error },
          ])
          setStreaming(false)
          setSending(false)
        },
      })
      abortRef.current = abort
    } catch (error) {
      if (streamIdRef.current !== streamId) return
      setMessages((current) => [...current, {
        role: 'assistant',
        content: error instanceof Error ? error.message : t('editor:launcher.requestFailed'),
      }])
      setSending(false)
    }
  }

  const elapsed = streaming && typeof turnStartRef.current === 'number'
    ? formatThinkingDuration(Math.max(0, now - turnStartRef.current))
    : null
  const workspaceNames = new Map(workspaceResources.map((resource) => [resource.workspaceId, resource.workspaceName]))
  const workspacePath = workspaceResources.find(resource => resource.workspaceId === analysis?.workspaceId)?.workspacePath
    ?? (workspaceResources.length === 1 ? workspaceResources[0].workspacePath : undefined)

  return (
    <WorkDisclosureScope scopeKey={historyKey}>
    <ConversationImagePreviewScope scopeKey={historyKey}>
    <aside className={styles.assistant} aria-label={t('editor:launcher.assistant')}>
      <header className={chat.heading}>
        <div>
          <MessageSquareText size={16} aria-hidden="true" />
          <h2>{t('editor:launcher.assistant')}</h2>
        </div>
        <span className={styles.assistantStatus}>{analysis ? t('editor:launcher.workspaceRead') : t('editor:launcher.waitingAnalysis')}</span>
      </header>
      <ScrollArea className={`${chat.history} ${styles.messages}`} onScrollCapture={event => pauseFollowOnOutputScroll(event, atBottomRef)} onScroll={updateFollowing}>
        {messages.map((message, index) => (
          <div key={index} className={message.role === 'user' ? chat.question : styles.assistantMessage}>
            {message.role === 'assistant' ? message.timeline?.blocks.length
              ? <ChatTimeline snapshot={message.timeline} workspaceNames={workspaceNames} workspacePath={workspacePath} />
              : <MarkdownContent reply variant="conversation" content={message.content} workspacePath={workspacePath} /> : <p>{message.content}</p>}
          </div>
        ))}
        {(streaming || pendingContent) && (
          <div className={styles.assistantMessage}>
            <div className={styles.turnStatus}>
              {!pendingContent && <LoaderCircle size={11} className={styles.spinIcon} />}
              {elapsed && <span data-turn-elapsed>{elapsed}</span>}
            </div>
            <ChatTimeline snapshot={timeline} streaming={streaming} workspaceNames={workspaceNames} workspacePath={workspacePath} />
          </div>
        )}
        <div ref={messagesEndRef} />
      </ScrollArea>
      <footer className={chat.footer}>
        <div className={chat.composer}>
          <textarea
            aria-label={t('editor:launcher.inputPlaceholder')}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault()
                void send()
              }
            }}
            placeholder={t('editor:launcher.inputPlaceholder')}
            rows={1}
            disabled={sending || busy}
          />
          <div className={styles.sendRow}><button
            className={chat.send}
            data-mode={streaming ? 'stop' : 'send'}
            onClick={() => streaming ? stop() : void send()}
            disabled={!streaming && (!input.trim() || sending || busy)}
            title={streaming ? t('editor:launcher.stopGeneration') : t('editor:launcher.send')}
          >
            {streaming
              ? <Square size={11} fill="currentColor" />
              : sending
                ? <LoaderCircle size={14} className={styles.spinIcon} />
                : <ArrowUp size={14} />}
          </button></div>
        </div>
      </footer>
    </aside>
    </ConversationImagePreviewScope>
    </WorkDisclosureScope>
  )
}

export default ProjectLaunchAssistant
