import { DictationButton } from '../DictationButton'
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Bell, FileDiff, Maximize2, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { ReviewSource } from '@/stores/janus-git-review'

interface Props {
  open: boolean
  source: ReviewSource | null
  busy: boolean
  unread: number
  onAsk: (question: string) => void
  onClose: () => void
  onChat: () => void
  onNotifications: () => void
}

export function JanusQuickAsk({ open, source, busy, unread, onAsk, onClose, onChat, onNotifications }: Props) {
  const { t } = useI18n('git')
  const [draft, setDraft] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (open) input.current?.focus({ preventScroll: true }) }, [open])
  const send = (question: string) => {
    if (busy || !question.trim()) return
    setDraft('')
    onAsk(question.trim())
  }
  return <form id="janus-quick-ask" className="janus-quick-ask" data-open={open} aria-hidden={!open}
    {...(!open ? { inert: '' } : {})} aria-label={t('review.ask')} onSubmit={event => {
      event.preventDefault()
      send(draft)
    }}>
    {source && <div className="janus-quick-head">
      <span title={source.path}><FileDiff size={13} />{t('review.atLine', { path: source.path.split('/').pop(), line: source.line })}</span>
      <button type="button" onClick={onClose} aria-label={t('review.close')}><kbd>Esc</kbd></button>
    </div>}
    <div className="janus-quick-input" data-dictation-composer>
      <input ref={input} aria-label={t('review.ask')} autoComplete="off" value={draft}
        placeholder={t(source ? 'review.scopedPlaceholder' : 'review.placeholder')} onChange={event => setDraft(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault() }} />
      <DictationButton editor={input} scope={source?.path ?? 'quick'} enabled={open}
        sendButton={submitButton} sendDisabled={busy} />
      <button ref={submitButton} type="submit" aria-label={t('review.send')} disabled={!draft.trim() || busy}><ArrowUp size={15} /></button>
      {!source && <button type="button" title={t('review.notifications')} aria-label={t('review.notifications')} onClick={onNotifications}><Bell size={14} /></button>}
      {!source && <button type="button" onClick={onClose} aria-label={t('review.close')}><X size={14} /></button>}
    </div>
    {source && <div className="janus-quick-actions">
      {(['explain', 'commit'] as const).map(action => <button key={action} type="button" disabled={busy}
        onClick={() => send(t(`review.${action}`))}>{t(`review.${action}`)}</button>)}
      <button type="button" className="janus-quick-chat" title={t('review.chat')} aria-label={t('review.chat')} onClick={onChat}><Maximize2 size={13} /></button>
      <button type="button" title={t('review.notifications')} aria-label={t('review.notifications')} onClick={onNotifications}><Bell size={14} />{unread > 0 && <span>{unread}</span>}</button>
    </div>}
  </form>
}
