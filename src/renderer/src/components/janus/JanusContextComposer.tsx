import { useEffect, useState, type ReactNode, type MutableRefObject, type RefObject } from 'react'
import { ConversationContext } from '../ConversationContext'
import type { ConversationInputHandle } from '../ConversationInput'
import type { ConversationReference } from '../../../../shared/conversation-context'

/** Same importer, file picker and inline-reference editor as the native conversation mode. */
export interface JanusComposerContext {
  id: string
  workspacePath?: string
  extraMenu?: (close: () => void) => ReactNode
  insertDraft?: MutableRefObject<((text: string) => void) | null>
}

export function JanusContextComposer({ context, inputRef, references, draft, setDraft, onImporting, pickerActive, children }: {
  context?: JanusComposerContext
  inputRef: RefObject<ConversationInputHandle>
  references: ConversationReference[]; draft: string; setDraft(value: string): void
  onImporting(value: boolean): void; pickerActive: boolean
  children(control?: ReactNode, mentionMenu?: ReactNode): ReactNode
}) {
  const [open, setOpen] = useState(false)
  const insert = context?.insertDraft
  useEffect(() => {
    if (!insert) return
    insert.current = text => {
      const value = draft ? draft + '\n' + text : text
      setDraft(value)
      requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(value.length, value.length) })
    }
    return () => { insert.current = null }
  }, [insert, draft, inputRef, setDraft])
  useEffect(() => { if (pickerActive) setOpen(false) }, [pickerActive])
  if (!context) return children()
  return <ConversationContext inputRef={inputRef} terminalId={context.id} workspacePath={context.workspacePath} references={references}
    draft={draft} setDraft={setDraft} disabled={false} onImporting={onImporting} open={open && !pickerActive} onOpenChange={setOpen} extraMenu={context.extraMenu} pickerActive={pickerActive}>
    {children}
  </ConversationContext>
}
