import { DictationButton } from './DictationButton'
import { Button, ScrollArea } from '@janusx/ui'
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ArrowUp, ChevronDown, CornerDownLeft, LoaderCircle, MessageSquareText, MessagesSquare, PanelRightClose, PanelRightOpen, Quote, Square, X } from 'lucide-react'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import { askSideChat, editSideChat, openSideChat, sameSideChatOwner, sideChatContextId, stopSideChat, useSideChats, type SideChatOwner, type SideChatSource } from '../stores/conversation-side-chat'
import { ConversationInput, moveInputHistory, type ConversationInputHandle } from './ConversationInput'
import { ConversationContext } from './ConversationContext'
import { useConversationContext } from '../stores/conversation-context'
import { InputHistoryCursor } from '../stores/conversation-input-history'
import { SideChatControls, type SideChatPanel } from './SideChatControls'
import { useAnimatedOpen } from './shared/CardFrame'
import { MarkdownContent, pauseFollowOnOutputScroll } from './chat/ChatContent'
import { recentSideChatSource, selectedSideChatSource } from './side-chat-selection'
import { ForkSideButton } from './ConversationFork'
import styles from './ConversationSideChat.module.css'

function Source({ source }: { source: SideChatSource }) {
  const { t } = useTranslation('terminal')
  return <div className={styles.quote}><details className={styles.source}>
    <summary><Quote size={13} aria-hidden="true" /><span>{source.path || t(`sideChat.sources.${source.kind}`)}</span><ChevronDown size={11} aria-hidden="true" /></summary>
    <ScrollArea as="pre">{source.text}</ScrollArea>
  </details><p className={styles.excerpt}>{source.text}</p></div>
}

export function ConversationSideChat({ owner, snapshot, workspacePath, visible, focused, header, main, input, canReturn, returnToMain, pinSelection }: {
  pinSelection: () => void
  owner: SideChatOwner; snapshot: ConversationSnapshot; visible: boolean; focused: boolean; header: HTMLElement
  workspacePath?: string
  main: RefObject<HTMLDivElement>; input: RefObject<ConversationInputHandle>; canReturn: boolean; returnToMain: (text: string) => boolean
}) {
  const { t } = useTranslation('terminal')
  const id = useId()
  const chat = useSideChats(state => {
    const entry = state.chats[owner.terminalId]
    return entry && sameSideChatOwner(owner, entry.owner) ? entry : undefined
  })
  const allowChat = snapshot.engine !== 'agy'
  const open = allowChat && !!chat?.open && visible
  const panelMotion = useAnimatedOpen(open, 180)
  const [candidate, setCandidate] = useState<ReturnType<typeof selectedSideChatSource>>()
  const [returnError, setReturnError] = useState(false)
  const editor = useRef<ConversationInputHandle>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const historyCursor = useRef(new InputHistoryCursor())
  const contextId = sideChatContextId(owner.terminalId)
  const references = useConversationContext(state => state.entries[contextId]) ?? []
  const [importing, setImporting] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const [panel, setPanel] = useState<SideChatPanel>(null)
  const setDraft = (draft: string) => editSideChat(owner, { draft })
  const history = useRef<HTMLDivElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const caret = useRef<{ start: number; end: number; value: string }>()
  const follow = useRef(true)
  const busy = !!chat?.abort
  const last = chat?.turns.at(-1)
  const selection = chat?.settings ?? {
    model: last?.model ?? (snapshot.model || t(`provider.${snapshot.engine}`)),
    effort: last ? last.effort : snapshot.effort,
  }
  const canAsk = Boolean(owner.threadId && snapshot.connection === 'ready' && window.electron.terminal.sideChat && window.electron.terminal.onSideChat)

  useEffect(() => {
    const host = main.current
    if (!visible || !host) { setCandidate(undefined); return }
    const select = () => setCandidate(selectedSideChatSource(host))
    let frame = 0
    const reposition = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(select)
    }
    document.addEventListener('selectionchange', select)
    host.addEventListener('pointerup', select)
    host.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', reposition)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', select)
      host.removeEventListener('pointerup', select)
      host.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
    }
  }, [main, visible])
  useEffect(() => {
    if (!open || !focused) return
    const frame = requestAnimationFrame(() => editor.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open, focused])
  useLayoutEffect(() => {
    if (open && follow.current && history.current) history.current.scrollTop = history.current.scrollHeight
  }, [open, last?.answer, last?.status, last?.id])

  const show = (source?: SideChatSource) => {
    if (source?.kind === 'draft' && input.current) {
      caret.current = { start: input.current.selectionStart, end: input.current.selectionEnd, value: input.current.value }
    }
    openSideChat(owner, source ?? (!chat ? recentSideChatSource(snapshot.items, { user: t('conversation.historyUser'), agent: t('conversation.historyAgent') }) : undefined))
    setCandidate(undefined); setReturnError(false)
    requestAnimationFrame(() => editor.current?.focus())
  }
  const close = (returned = false) => {
    setPanel(null); setContextOpen(false)
    editSideChat(owner, { open: false }); setReturnError(false); setCandidate(undefined)
    const saved = caret.current
    caret.current = undefined
    requestAnimationFrame(() => {
      if (input.current && (saved || returned)) {
        input.current.focus()
        if (returned) input.current.setSelectionRange(input.current.value.length, input.current.value.length)
        else if (saved?.value === input.current.value) input.current.setSelectionRange(saved.start, saved.end)
      } else launcher.current?.focus({ preventScroll: true })
    })
  }
  const send = (retry = false) => {
    if (!canAsk || busy || importing || panel) return
    follow.current = true
    historyCursor.current.reset()
    askSideChat(owner, selection, snapshot.engine, retry)
    editor.current?.focus()
  }
  const bringBack = (button: HTMLButtonElement, answer: string) => {
    const selection = window.getSelection()
    const reply = button.closest('article')?.querySelector('[data-side-answer]')
    const selected = selection?.rangeCount && reply?.contains(selection.getRangeAt(0).commonAncestorContainer) ? selection.toString().trim() : ''
    if (returnToMain(selected || answer)) close(true)
    else setReturnError(true)
  }
  if (!visible) return null
  const canPin = candidate?.canPin
  return <>
    {allowChat && createPortal(<ThemedTooltip label={t(open ? 'sideChat.close' : 'sideChat.open')} placement="bottom">
      <button type="button" ref={launcher} aria-label={t('sideChat.title')} aria-expanded={open} aria-controls={open ? id : undefined}
        onMouseDown={e => e.preventDefault()} onClick={() => open ? close() : show(candidate?.source.text.trim() ? candidate.source : undefined)}>
        <MessagesSquare aria-hidden="true" />
      </button>
    </ThemedTooltip>, header)}
    {candidate && (allowChat || canPin) && <div className={styles.askSelection} role="group"
      style={{ left: candidate.left, top: candidate.top }} onMouseDown={e => e.preventDefault()}>
      {allowChat && candidate.source.text.trim() && <button type="button" onClick={() => show(candidate.source)}><MessageSquareText size={14} />{t('sideChat.askSelection')}</button>}
      {canPin && <Button variant="plain" title={t('clips.hint')} onClick={() => { pinSelection(); setCandidate(undefined) }}>
        <PanelRightOpen size={14} />{t('clips.pin')}
      </Button>}
    </div>}
    {panelMotion.rendered && chat && <aside id={id} className={styles.panel} data-side-chat-open={open ? '' : undefined}
      data-visible={open && panelMotion.visible} aria-hidden={!open} {...(!open ? { inert: '' } : {})} aria-label={t('sideChat.title')}
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); close() } }}>
      <header className={styles.heading}><div><MessageSquareText size={16} aria-hidden="true" /><h2>{t('sideChat.title')}</h2></div>
        {last?.status === 'done' && !busy && <ForkSideButton requestId={last.id} text={last.answer} disabled={!!chat.draft.trim() || !!chat.source || !!references.length || importing} />}
        <button type="button" className={styles.icon} title={t('sideChat.close')} aria-label={t('sideChat.close')} onClick={() => close()}><PanelRightClose size={16} /></button>
      </header>
      <ScrollArea ref={history} className={styles.history} onScrollCapture={event => pauseFollowOnOutputScroll(event, follow)}
        onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 54 }}>
        {!chat.turns.length && <div className={styles.empty}><MessageSquareText size={23} strokeWidth={1.5} aria-hidden="true" />
          <h3>{t('sideChat.empty')}</h3><p>{t('sideChat.hint')}</p></div>}
        {chat.turns.map(turn => <article key={turn.id} className={styles.turn}>
          <div className={styles.question}>{turn.source && <Source source={turn.source} />}<p>{turn.question}</p></div>
          <div className={styles.model}>{turn.status === 'streaming' ? <LoaderCircle className={styles.spin} size={12} aria-hidden="true" /> : <MessageSquareText size={12} aria-hidden="true" />}{turn.model}
            {turn.status === 'streaming' && !turn.answer && <span role="status">{t('sideChat.waitingReply')}</span>}</div>
          {turn.answer && <div data-side-answer=""><MarkdownContent reply content={turn.answer} variant="conversation" workspacePath={workspacePath} streaming={turn.status === 'streaming'} /></div>}
          {turn.status === 'stopped' && <p className={styles.status} role="status">{t('sideChat.stopped')}</p>}
          {turn.status === 'failed' && <div role="alert" className={styles.error}>{turn.error || t('sideChat.noAnswer')}
            {turn === last && <button type="button" disabled={!canAsk} onClick={() => send(true)}>{t('sideChat.retry')}</button>}</div>}
          {turn.answer && turn.status !== 'streaming' && <button type="button" className={styles.returnBtn} disabled={!canReturn}
            onMouseDown={e => e.preventDefault()} onClick={e => bringBack(e.currentTarget, turn.answer)}><CornerDownLeft size={13} />{t('sideChat.return')}</button>}
        </article>)}
      </ScrollArea>
      <footer className={styles.footer}>
        {returnError && <p className={styles.error} role="alert">{t('sideChat.returnError')}</p>}
        {!canAsk && <div className={styles.setup} role="status">{t('sideChat.unavailable')}</div>}
        <form className={styles.composer} data-dictation-composer onSubmit={e => { e.preventDefault(); send() }}>
          {chat.source && <div className={styles.pendingSource}><Source source={chat.source} />
            <button className={styles.icon} type="button" title={t('sideChat.removeSource')} aria-label={t('sideChat.removeSource')} onClick={() => editSideChat(owner, { source: undefined })}><X size={13} /></button></div>}
          <ConversationContext inputRef={editor} terminalId={contextId} workspacePath={workspacePath} references={references}
            draft={chat.draft} setDraft={setDraft} disabled={!open || busy} onImporting={setImporting}
            open={contextOpen} onOpenChange={setContextOpen} pickerActive={!!panel}>
            {(addControl, mentionMenu) => <>
              {mentionMenu}
              <ConversationInput ref={editor} role="textbox" label={t('sideChat.input')} placeholder={t('sideChat.input')} title={t('conversation.inputHint')}
                value={chat.draft} disabled={false} references={references} workspacePath={workspacePath}
                onChange={setDraft} onKeyDown={e => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (moveInputHistory(e, editor.current, historyCursor.current, chat.draft, setDraft, () => chat.turns.map(turn => turn.question))) return
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); send() }
                }} />
              <div className={styles.controls}>
                {addControl}
                <SideChatControls snapshot={snapshot} selection={selection} panel={panel} setPanel={setPanel} disabled={!canAsk || busy}
                  onSelect={settings => { editSideChat(owner, { settings }); editor.current?.focus() }} />
                <DictationButton editor={editor} scope={JSON.stringify([contextId, owner.threadId])} enabled={open}
                  sendButton={submitButton} sendDisabled={!canAsk || busy || importing || !!panel} />
                {busy ? <button type="button" className={styles.send} aria-label={t('sideChat.stop')} title={t('sideChat.stop')} onClick={() => stopSideChat(owner)}><Square size={12} fill="currentColor" /></button>
                  : <button ref={submitButton} type="submit" className={styles.send} aria-label={t('sideChat.send')} title={t('sideChat.send')} disabled={!canAsk || importing || !chat.draft.trim()}><ArrowUp size={16} /></button>}</div>
            </>}
          </ConversationContext>
        </form>
      </footer>
    </aside>}
  </>
}
