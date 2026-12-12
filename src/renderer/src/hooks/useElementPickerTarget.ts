// Note: .agents/notes/workbench/browser/requirements/element-picker-ai-edit.md
import { useCallback, useLayoutEffect, useRef } from 'react'
import {
  referenceToken,
  CONVERSATION_PROMPT_LIMIT,
  type ConversationReference,
} from '../../../shared/conversation-context'
import type { PickerTarget } from '../../../shared/element-picker'
import { useWorkspaceStore } from '../stores/workspace'
import { setConversationReferences } from '../stores/conversation-context'

interface Destination extends PickerTarget {
  terminalId?: string
  receive(reference: ConversationReference): boolean
}
const destinations = new Map<string, Destination>()
let current: string | null = null

function publish() {
  const items = Array.from(destinations.values(), ({ id, label }) => ({ id, label }))
  const counts = new Map<string, number>(),
    seen = new Map<string, number>()
  for (const { label } of items) counts.set(label, (counts.get(label) ?? 0) + 1)
  for (const item of items) {
    if (counts.get(item.label)! < 2) continue
    const index = (seen.get(item.label) ?? 0) + 1
    seen.set(item.label, index)
    item.label += ' · ' + index
  }
  window.electron?.elementPicker?.publish({ current: current && destinations.has(current) ? current : null, items })
}

export function subscribeElementDelivery() {
  const api = window.electron?.elementPicker
  if (!api) return
  const unsubscribe = api.onDelivery(({ id, target, reference }) => {
    let accepted = false
    try {
      accepted = destinations.get(target)?.receive(reference) ?? false
    } finally {
      api.acknowledge(id, accepted)
    }
  })
  const unfollow = useWorkspaceStore.subscribe((next, prev) => {
    if (
      next.activeWorkspaceId === prev.activeWorkspaceId &&
      (!next.activeTerminalId || next.activeTerminalId === prev.activeTerminalId)
    )
      return
    current =
      [...destinations.values()].find((item) => item.terminalId && item.terminalId === next.activeTerminalId)?.id ??
      null
    publish()
  })
  publish()
  return () => {
    unsubscribe()
    unfollow()
  }
}

/** Only the workbench owns drafts. Never move the caret or submit the draft on a pick. */
export function useElementPickerTarget(
  id: string | undefined,
  label: string,
  focused: boolean,
  receive: (reference: ConversationReference) => boolean,
  terminalId?: string,
) {
  const latest = useRef(receive)
  latest.current = receive
  useLayoutEffect(() => {
    if (!id) return
    destinations.set(id, { id, label, terminalId, receive: (ref) => latest.current(ref) })
    publish()
    return () => {
      destinations.delete(id)
      publish()
    }
  }, [id, label, terminalId])
  const selectTarget = useCallback(() => {
    if (id && current !== id && destinations.has(id)) {
      current = id
      publish()
    }
  }, [id])
  useLayoutEffect(() => {
    if (focused) selectTarget()
  }, [focused, selectTarget])
  return selectTarget
}

export function appendPickedElement(
  draftId: string,
  draft: string,
  ref: ConversationReference,
  setDraft: (next: string) => void,
): boolean {
  const next = draft + (draft && !/\s$/.test(draft) ? ' ' : '') + referenceToken(ref) + ' '
  if (next.length > CONVERSATION_PROMPT_LIMIT) return false
  setConversationReferences(draftId, (refs) => [...refs, { ...ref, inline: true }])
  setDraft(next)
  return true
}
