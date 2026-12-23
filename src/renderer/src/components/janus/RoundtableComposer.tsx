import { DictationButton } from '../DictationButton'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp } from 'lucide-react'
import { save, saved } from './roundtableSession'

export function RoundtableComposer({ draftKey, seed, label, action, enabled, allowEmpty, focusInput, choice, receipt, onSubmit }: {
  draftKey: string; seed?: string; label: string; action: string; enabled: boolean; allowEmpty?: boolean
  focusInput: boolean; choice?: ReactNode; receipt: { id: string; key: string; text: string } | null; onSubmit(text: string): void
}) {
  const [value, setValue] = useState(() => saved(draftKey) ?? seed ?? '')
  const field = useRef<HTMLTextAreaElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const composing = useRef(false)
  const handled = useRef(receipt?.id)
  const focusOnMount = useRef(focusInput)
  useLayoutEffect(() => { if (focusOnMount.current) field.current?.focus({ preventScroll: true }) }, [])
  // The editor remounts for each target. Seed once so an acknowledged draft stays cleared.
  const initial = useRef(value)
  useEffect(() => {
    if (saved(draftKey) === null && initial.current) save(draftKey, initial.current)
  }, [draftKey])
  useEffect(() => {
    if (receipt && receipt.key === draftKey && handled.current !== receipt.id) {
      handled.current = receipt.id
      setValue(current => current === receipt.text ? '' : current)
    }
  }, [draftKey, receipt])
  const canSend = enabled && (allowEmpty || !!value.trim())
  return <form className="rt-composer janus-chat-input-wrapper" data-dictation-composer data-roundtable-composer={draftKey}
    onSubmit={event => { event.preventDefault(); if (canSend && !composing.current) onSubmit(value) }}>
    <div className="janus-chat-composer-row">
      <textarea ref={field} className="janus-chat-input" aria-label={label} placeholder={label} rows={2} value={value}
        onChange={event => { setValue(event.target.value); save(draftKey, event.target.value) }}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.shiftKey || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
          event.preventDefault()
          if (canSend) onSubmit(value)
        }} />
    </div>
    <div className="rt-composer-bar"><span>{label}</span>{choice}
      <DictationButton editor={field} scope={draftKey} enabled={enabled}
        sendButton={submitButton} />
      <button ref={submitButton} className="rt-send" type="submit" disabled={!canSend} aria-label={action} title={action}>
      <span>{action}</span><i><ArrowUp size={15} /></i>
    </button></div>
  </form>
}
