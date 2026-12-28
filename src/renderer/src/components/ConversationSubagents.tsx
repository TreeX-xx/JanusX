import { Button, ScrollArea, Select } from '@janusx/ui'
import { ArrowLeft, ArrowUp, LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import type { ConversationHistoryPage, ConversationHistoryRequest } from '../../../shared/conversation-history'
import type { ConversationSubagent, SubagentOwner, SubagentTarget } from '../../../shared/conversation-subagents'
import { hasBlockingQuestions } from '../../../shared/conversation-questions'
import { HistoryReader } from './chat/HistoryItemText'
import { ConversationHistoryBrowser, type ConversationHistoryBookmark } from './ConversationHistoryBrowser'
import { useTurnFilesPanel } from './ConversationFileChanges'
import { ConversationInput, type ConversationInputHandle } from './ConversationInput'
import type { OpenSubagent } from './ConversationPlanPanel'
import styles from './AgentSessionPane.module.css'

interface ChildView {
  bookmark: ConversationHistoryBookmark
  draft: string
  pending?: Promise<void>
  notice?: 'blocked' | 'unknown' | 'sent'
}

type Selection = {
  views: Map<string, ChildView>
  agent: ConversationSubagent
  siblings: ConversationSubagent[]
  trigger: HTMLElement
}

const review = { tabs: null, hidden: false }

// Keep the main transcript mounted. Drafts, disclosures and in-flight receipts
// belong to one native child of this terminal process and root thread.
export function useSubagents(terminalId: string, pid: number | null | undefined, snapshot: ConversationSnapshot | null) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const views = useMemo(() => new Map<string, ChildView>(), [terminalId, pid, snapshot?.engine, snapshot?.threadId])
  const [selection, select] = useState<Selection>()
  const enabled = snapshot?.mode === 'conversation' && !!snapshot.threadId && !!window.electron.terminal.subagent &&
    (snapshot.engine === 'codex' || !!snapshot.subagents?.length)
  const selected = enabled && selection?.views === views ? selection : undefined
  useLayoutEffect(() => { if (!selected && selection) select(undefined) }, [selection, selected])
  const open: OpenSubagent = useCallback((agent, trigger, siblings) => {
    if (!views.has(agent.threadId)) views.set(agent.threadId, { draft: '', bookmark: { disclosures: new Map(), positions: new Map() } })
    select({ views, agent, siblings, trigger })
  }, [views])
  const close = () => {
    select(undefined)
    requestAnimationFrame(() => selected?.trigger.isConnected && selected.trigger.focus({ preventScroll: true }))
  }
  // A paged card keeps its originating turn even as the live window advances.
  const sameTurn = snapshot?.subagents?.filter(row => row.parentTurnId === selected?.agent.parentTurnId)
  const siblings = Array.from(new Map([...(selected?.siblings ?? []), ...(sameTurn ?? [])].map(row => [row.threadId, row])).values())
  const agent = selected && (siblings.find(row => row.threadId === selected.agent.threadId) ?? selected.agent)
  return {
    active: !!selected, open: enabled ? open : undefined,
    view: selected && agent && snapshot?.threadId ? {
      agent, siblings, view: views.get(agent.threadId)!, close,
      switchAgent: (next: ConversationSubagent) => open(next, selected.trigger, siblings),
    } : undefined,
  }
}

export function ConversationSubagents({ terminalId, snapshot, workspacePath, visible, focused, openFile, agent, siblings, view, close, switchAgent }: {
  terminalId: string; snapshot: ConversationSnapshot; workspacePath?: string; visible: boolean; focused: boolean
  openFile(path: string): Promise<void>; agent: ConversationSubagent; siblings: ConversationSubagent[]; view: ChildView
  close(): void; switchAgent(agent: ConversationSubagent): void
}) {
  const { t } = useTranslation('terminal')
  const { threadId, parentTurnId } = agent
  const owner = useMemo<SubagentOwner>(() => ({
    threadId, parentTurnId, rootThreadId: snapshot.threadId!, controlEpoch: snapshot.controlEpoch,
  }), [threadId, parentTurnId, snapshot.threadId, snapshot.controlEpoch])
  const [latest, setLatest] = useState<{ page: ConversationHistoryPage; target: SubagentTarget | null; status: ConversationSubagent['status']; readOnly?: boolean }>()
  const [error, setError] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [following, setFollowing] = useState(!view.bookmark.anchorId)
  const [followKey, setFollowKey] = useState(0)
  const [draft, setDraft] = useState(view.draft)
  const [pending, setPending] = useState(view.pending)
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState(view.notice)
  const input = useRef<ConversationInputHandle>(null)
  const back = useRef<HTMLButtonElement>(null)
  const files = useTurnFilesPanel()
  const connected = visible && snapshot.connection === 'ready'
  const parentWaiting = !!snapshot.approvals.length || hasBlockingQuestions(snapshot) || snapshot.needsTerminal
  const parentBusy = snapshot.engine === 'agy' && !!(snapshot.turnId || snapshot.submitting || snapshot.settingsUpdating || parentWaiting)
  const read = useCallback(async (history: ConversationHistoryRequest) => {
    const result = await window.electron.terminal.subagent?.(terminalId, { ...owner, type: 'read', history })
    if (result?.type !== 'history' || result.history.threadId !== threadId) throw new Error(t('conversation.historyUnavailable'))
    return result
  }, [owner, terminalId, threadId, t])
  const reader = useCallback(async (request: ConversationHistoryRequest) => (await read(request)).history, [read])

  // Only the visible, active child needs live history. Never feed a child page
  // into the root snapshot or mutate the TUI's selected thread.
  useEffect(() => {
    if (!connected || pending) return
    let current = true, timer: ReturnType<typeof setTimeout>
    async function update() {
      try {
        const result = await read({ type: 'page', threadId })
        if (!current || result.history.type !== 'page') return
        const { status, target, readOnly } = result
        setLatest({ page: result.history, status, target, readOnly })
        setChecking(false)
        setError(false)
        // Preserve the older page's native cursors while reading away from the tail.
        if (following && (status === 'running' || status === 'waiting' || status === 'pending')) timer = setTimeout(update, 1200)
      } catch {
        if (current) { setChecking(false); setError(true) }
      }
    }
    void update()
    return () => { current = false; clearTimeout(timer) }
  }, [connected, read, threadId, pending, agent.status, refresh, snapshot.needsTerminal, parentBusy, following])

  useEffect(() => {
    if (!pending) return
    let current = true
    void pending.then(() => {
      if (!current) return
      setChecking(true)
      setPending(undefined); setDraft(view.draft); setNotice(view.notice)
      if (view.notice === 'sent') setFollowKey(key => key + 1)
    })
    return () => { current = false }
  }, [pending, view])
  const status = latest?.status ?? agent.status
  const waitsForIdle = parentBusy || snapshot.engine === 'agy' && (status === 'running' || status === 'pending')
  const target = !error && connected && !latest?.readOnly && !waitsForIdle && !snapshot.needsTerminal && snapshot.capabilities.submit ? latest?.target : null
  const writable = !!target && !pending && !checking
  const sendable = writable && !!draft.trim() && draft.length <= 32000
  const recipient = t('conversation.subagents.recipient', { name: agent.title })
  useLayoutEffect(() => {
    if (!visible || !focused) return
    if (writable) input.current?.focus()
    else if (!pending && !checking) back.current?.focus({ preventScroll: true })
  }, [visible, focused, writable, pending, checking])

  const send = () => {
    if (!target || !sendable || view.pending) return
    setNotice(undefined)
    view.pending = (async () => {
      try {
        const result = await window.electron.terminal.subagent?.(terminalId, { ...owner, type: 'send', target, text: draft })
        view.notice = result?.type === 'sent' ? 'sent' : result?.type === 'blocked' ? 'blocked' : 'unknown'
        if (view.notice === 'sent') view.draft = ''
      } catch { view.notice = 'unknown' }
    })().finally(() => { view.pending = undefined })
    setPending(view.pending)
  }
  return <ScrollArea axis="layout" className={`${styles.conversation} ${styles.childConversation}`} data-empty="false"
    data-subagent-thread={threadId} {...(!visible ? { inert: '' } : {})} onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || files.selection) return
      event.preventDefault(); event.stopPropagation(); close()
    }}>
    <header className={styles.childHeader}>
      <Button ref={back} variant="plain" type="button" onClick={close} aria-label={t('conversation.subagents.back')}>
        <ArrowLeft size={14} aria-hidden="true" />{t('conversation.subagents.main')}
      </Button>
      <span aria-hidden="true">/</span>
      {siblings.length > 1 ? <Select appearance="inline" className={styles.childSelect} showValueTitle
        ariaLabel={t('conversation.subagents.switch')} value={threadId}
        options={siblings.map(row => ({ value: row.threadId, label: row.title }))}
        onChange={id => { const next = siblings.find(row => row.threadId === id); if (next) switchAgent(next) }} />
        : <strong title={agent.title}>{agent.title}</strong>}
      <span className={styles.childStatus} role="status">
        {status === 'running' && connected && <LoaderCircle size={13} className={styles.planSpinner} aria-hidden="true" />}
        {t(`conversation.subagents.states.${status}`)}
      </span>
    </header>
    {parentWaiting && <Button variant="plain" type="button" className={styles.childNotice} onClick={close}>{t('conversation.subagents.parentWaiting')}</Button>}
    <div className={styles.readingArea} data-refresh-content={!visible ? 'inactive' : latest || error ? 'ready' : 'pending'}>
      {latest ? <HistoryReader.Provider value={reader}>
        <ConversationHistoryBrowser terminalId={terminalId} threadId={threadId} engine={snapshot.engine} workspacePath={workspacePath}
          bookmark={view.bookmark} livePage={latest.page} followKey={followKey} onFollowing={setFollowing}
          filePanel={files} review={review} openFile={openFile} close={close} />
      </HistoryReader.Provider> : !error && connected && <p role="status" className={styles.childNotice}>{t('conversation.historyLoading')}</p>}
    </div>
    {error || !connected ? <div className={styles.childNotice} role="alert">{t('conversation.subagents.unavailable')}
      {connected && <Button variant="plain" type="button" onClick={() => setRefresh(count => count + 1)}>{t('conversation.historyRetry')}</Button>}</div>
      : latest && !pending && !target && <div className={styles.childNotice} role="status">
        {t(latest.readOnly ? 'conversation.subagents.historyOnly' : status === 'waiting' ? 'conversation.subagents.waiting' :
          waitsForIdle ? 'conversation.subagents.whenIdle' : 'conversation.subagents.readOnly')}
        {!latest.readOnly && !waitsForIdle && <Button variant="plain" type="button" onClick={() => setRefresh(count => count + 1)}>{t('conversation.historyRetry')}</Button>}
      </div>}
    {((latest && !latest.readOnly) || draft) && <form className={styles.composer} onSubmit={event => { event.preventDefault(); send() }}>
      <ConversationInput ref={input} references={[]} value={draft} disabled={!writable} workspacePath={workspacePath}
        role="textbox" label={recipient} placeholder={t('conversation.subagents.prompt')} title={t('conversation.inputHint')}
        onChange={text => { setDraft(text); view.draft = text; view.notice = undefined; setNotice(undefined) }}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return
          event.preventDefault(); event.stopPropagation()
          if (!event.repeat) send()
        }} />
      <div className={styles.composerActions}>
        <div className={styles.childDestination}>
          <span className={styles.childRecipient} title={recipient}>{recipient}</span>
          {snapshot.engine !== 'codex' && !latest?.readOnly && <span>{t('conversation.subagents.resultNotice')}</span>}
        </div>
        <div className={styles.composerSubmit}>
          <Button type="submit" className={styles.submit} variant="plain" disabled={!sendable} title={recipient} aria-label={t('conversation.send')}>
            {pending ? <LoaderCircle className={styles.planSpinner} size={16} aria-hidden="true" /> : <ArrowUp size={18} aria-hidden="true" />}
          </Button>
        </div>
      </div>
      {notice && <div className={notice === 'sent' ? styles.notice : styles.error} role={notice === 'sent' ? 'status' : 'alert'}>{t(`conversation.subagents.${notice}`)}</div>}
      {draft.length > 32000 && <div className={styles.error} role="alert">{t('conversation.subagents.tooLong')}</div>}
    </form>}
  </ScrollArea>
}
