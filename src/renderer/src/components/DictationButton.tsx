import { Button } from '@janusx/ui'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { ArrowUp, CircleAlert, LoaderCircle, Mic, Square, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ConversationInputHandle } from './ConversationInput'
import { WindowsDictationSetup } from './WindowsDictation'
import styles from './DictationButton.module.css'

type Editor = ConversationInputHandle | HTMLTextAreaElement | HTMLInputElement
type Status = 'starting' | 'recording' | 'finishing' | 'error'
type Props = {
  editor: RefObject<Editor>
  scope: string
  enabled: boolean
  sendButton: RefObject<HTMLButtonElement>
  sendDisabled?: boolean
}
const element = (editor: Editor) => 'element' in editor ? editor.element : editor

// weave:workbench-conversation-dictation
export function DictationButton({ editor, scope, enabled, sendButton, sendDisabled }: Props) {
  const { t, i18n } = useTranslation('terminal')
  const api = globalThis.window?.electron?.dictation
  const button = useRef<HTMLButtonElement>(null)
  const session = useRef<{ cancel(): void; stop(action?: 'draft' | 'send'): void }>()
  const [status, setStatus] = useState<Status>()
  const [setup, setSetup] = useState<'missing' | 'corrupt'>()
  const [message, setMessage] = useState('')
  const [seconds, setSeconds] = useState(0)
  const [draft, setDraft] = useState<{ host: HTMLElement; before: string; after: string }>()
  const caret = useRef<HTMLSpanElement>(null)
  const preview = useRef<HTMLDivElement>(null)

  function toggle() {
    // A second click during permission/model startup must not leave a pending recording.
    if (status === 'starting') { session.current?.cancel(); return }
    if (session.current) { session.current.stop(); return }
    const input = editor.current
    if (!api || !input || !enabled || setup) return
    const target = element(input)
    const host = target?.closest<HTMLElement>('[data-dictation-composer]')
    if (!host || !target) return
    const id = crypto.randomUUID()
    const value = input.value
    const start = input.selectionStart ?? value.length
    const end = input.selectionEnd ?? start
    // Render the selection separately. Keep native undo and the stored draft untouched until final.
    const labels = new Map(Array.from(target.querySelectorAll<HTMLElement>('[data-reference-token]'),
      chip => [chip.dataset.referenceToken, chip.textContent] as const))
    const display = (text: string) => text.replace(/\[\[[^\]]+\]\]/g, token => labels.get(token) || token)
    setDraft({ host, before: display(value.slice(0, start)), after: display(value.slice(end)) })
    let recording = false
    let sendOnFinal = false
    let ticker: ReturnType<typeof setInterval> | undefined
    setSeconds(0)
    setMessage('')
    setStatus('starting')
    const close = () => {
      target.removeEventListener('beforeinput', cancelOnEdit)
      unsubscribe()
      clearInterval(ticker)
      session.current = undefined
      setStatus(undefined)
    }
    const fail = (reason: string) => {
      setMessage(t('dictation.' + reason, { defaultValue: t('dictation.recognition') }))
      setStatus('error')
    }
    const active = {
      cancel() { close(); api.command({ action: 'cancel', id }) },
      stop(action: 'draft' | 'send' = 'draft') {
        if (!recording) return
        recording = false
        sendOnFinal = action === 'send'
        clearInterval(ticker)
        setStatus('finishing')
        api.command({ action: 'stop', id })
      },
    }
    const unsubscribe = api.onUpdate(update => {
      if (update.id !== id || session.current !== active) return
      if (update.state === 'recording') {
        recording = true
        setStatus('recording')
        ticker = setInterval(() => setSeconds(n => n + 1), 1000)
      } else if (update.state === 'preview') setMessage(update.text)
      else {
        close()
        if (update.state === 'error' && api.component && (update.text === 'missing' || update.text === 'corrupt')) {
          setSetup(update.text)
          return
        }
        if (update.state === 'error') return fail(update.text)
        if (!update.text.trim()) return fail('empty')
        const current = editor.current
        if (!current || !target?.isConnected || element(current) !== target) return
        if (current.value !== value || value.length - (end - start) + update.text.length > 32000) return fail('changed')
        current.focus()
        current.setSelectionRange(start, end)
        // A single native edit preserves undo and existing reference chips.
        const insert = () => document.activeElement === target && document.execCommand('insertText', false, update.text)
        // Commit the controlled draft before using the composer's normal send/queue action.
        const inserted = sendOnFinal ? flushSync(insert) : insert()
        if (!inserted) return fail('changed')
        if (sendOnFinal && current.value === value.slice(0, start) + update.text + value.slice(end)) {
          sendButton.current?.click()
        }
      }
    })
    const cancelOnEdit = () => active.cancel()
    target.addEventListener('beforeinput', cancelOnEdit)
    session.current = active
    api.command({ action: 'start', id, locale: i18n.language.startsWith('zh') ? 'zh-CN' : 'en-US' })
  }

  useLayoutEffect(() => {
    setStatus(undefined)
    setSetup(undefined)
    return () => session.current?.cancel()
  }, [scope, enabled, editor])

  useLayoutEffect(() => {
    if (!api || !enabled) return
    const keys = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      const shortcut = api.component ? event.ctrlKey && !event.metaKey : event.metaKey && !event.ctrlKey
      if (status && event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        session.current?.cancel()
        setStatus(undefined)
      } else if (shortcut && event.shiftKey && !event.altKey && event.code === 'KeyD' &&
        editor.current && event.target === element(editor.current)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!event.repeat) button.current?.click()
      } else if (session.current && event.key === 'Enter' && editor.current && event.target === element(editor.current)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!event.repeat) session.current.stop()
      }
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  }, [api, editor, enabled, status])

  useLayoutEffect(() => {
    if (!status) { setDraft(undefined); return }
    const dismiss = () => session.current?.cancel()
    window.addEventListener('pagehide', dismiss)
    return () => window.removeEventListener('pagehide', dismiss)
  }, [status])
  // Mark only the owner of the portal. A :has() rule targeting every non-panel
  // child forced Chromium to restyle unrelated panes on each text mutation.
  const panelHost = api && status && !setup ? draft?.host : undefined
  useLayoutEffect(() => {
    if (!panelHost) return
    panelHost.setAttribute('data-dictation-active', '')
    return () => panelHost.removeAttribute('data-dictation-active')
  }, [panelHost])
  useLayoutEffect(() => {
    const box = preview.current
    const mark = caret.current
    if (!box || !mark) return
    const bottom = mark.offsetTop + mark.offsetHeight + 6
    if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight
    else if (mark.offsetTop < box.scrollTop) box.scrollTop = mark.offsetTop
  }, [message, status])

  if (!api) return null
  const listening = status === 'recording'
  const waiting = status === 'starting' || status === 'finishing'
  const title = t(listening ? 'dictation.stop' : status === 'starting' ? 'dictation.cancel'
    : status === 'finishing' ? 'dictation.finishing' : api.component ? 'dictation.windowsStart' : 'dictation.start')
  const trigger = <Button variant="plain" size="icon" ref={button} className={styles.mic} type="button" title={title} aria-label={title}
      aria-pressed={listening} aria-busy={waiting} disabled={!enabled || status === 'finishing'}
      onMouseDown={event => event.preventDefault()} onClick={toggle}>
      {waiting ? <LoaderCircle className={styles.spinner} size={16} /> : listening
        ? <Square size={12} fill="currentColor" /> : <Mic size={16} />}
    </Button>
  if (setup && api.component) return <>{trigger}<WindowsDictationSetup component={api.component} initial={setup}
    onClose={() => flushSync(() => setSetup(undefined))} onReady={() => button.current?.click()} /></>
  if (!status || !draft) return trigger

  const listeningHint = !message && !draft.before && !draft.after
  return createPortal(
    <div className={styles.panel} data-state={status} onMouseDown={event => event.preventDefault()}>
      {status === 'error' ? <div role="alert" className={styles.preview}>{message}</div> :
        <div ref={preview} className={styles.preview} data-dictation-preview>
          {draft.before}<span className={styles.transcript}>{message}</span><span ref={caret} className={styles.caret} aria-hidden="true" />{draft.after}
          {listeningHint && <span className={styles.hint}>{t(listening ? 'dictation.speak' : 'dictation.' + status)}</span>}
        </div>}
      <div className={styles.bar}>
        {listening ? <span className={styles.wave} aria-hidden="true"><i /><i /><i /><i /><i /></span>
          : status === 'error' ? <CircleAlert size={16} /> : <Mic size={16} />}
        {listening && <time>{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</time>}
        <span role="status">{t(!listening && listeningHint ? 'dictation.local' : 'dictation.' + status)}</span>
        <Button variant="plain" size="icon" type="button" className={styles.mic} title={t('dictation.cancel')} aria-label={t('dictation.cancel')}
          onClick={() => { session.current?.cancel(); setStatus(undefined) }}><X size={15} /></Button>
        {trigger}
        {status !== 'error' && <Button variant="plain" size="icon" type="button" className={styles.send}
          title={t('dictation.send')} aria-label={t('dictation.send')} disabled={!listening || sendDisabled}
          onClick={() => session.current?.stop('send')}><ArrowUp size={18} /></Button>}
      </div>
    </div>, draft.host)
}
