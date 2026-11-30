import { create } from 'zustand'
import type { ConversationReference } from '../../../shared/conversation-context'
import { parseConversationSlashCommand, type ConversationSnapshot } from '../../../shared/conversation-display'

export interface OutgoingMessage {
  id: string
  text: string
  references?: ConversationReference[]
  draftText?: string
  delivery?: 'queue' | 'steer'
  expectedTurnId?: string
  imagePaths?: string[]
  threadId: string | null
  controlEpoch: number
  status: 'queued' | 'sending' | 'accepted' | 'unconfirmed' | 'failed'
  dispatch?: { turnId: string | null; pastTurns: Set<string>; previousEchoes: Set<string> }
  error?: string
}
const empty: OutgoingMessage[] = []
export const useConversationOutbox = create<{ entries: Record<string, OutgoingMessage[]> }>(() => ({ entries: {} }))
export const conversationOutbox = (id: string) => useConversationOutbox.getState().entries[id] ?? empty
const snapshots = new Map<string, ConversationSnapshot>()
const inFlight = new Set<string>()
const runtimes = new Map<string, number | undefined>()
export function bindConversationOutbox(id: string, pid: number | undefined): void {
  if (runtimes.has(id) && runtimes.get(id) !== pid) {
    snapshots.delete(id)
    inFlight.delete(id)
    update(id, conversationOutbox(id).map(item => ({ ...item, status: 'failed', dispatch: undefined, error: 'Conversation restarted. Check the terminal before sending again.' })))
  }
  runtimes.set(id, pid)
}
function update(id: string, entries: OutgoingMessage[]) {
  useConversationOutbox.setState(state => ({ entries: { ...state.entries, [id]: entries } }))
}

// Delivery and reconnect behavior: .agents/notes/workbench/terminal-dialog-dual-mode.md
/** Runtime-only outbox survives pane remounts; never persist or retry uncertain deliveries. */
export function enqueueConversationMessage(snapshot: ConversationSnapshot, text: string, delivery?: 'queue' | 'steer', imagePaths?: string[], references?: ConversationReference[], draftText?: string): boolean {
  if (!text.trim() || text.length > 32000 || parseConversationSlashCommand(text, snapshot.commands) || conversationOutbox(snapshot.id).length >= 100) return false
  update(snapshot.id, [...conversationOutbox(snapshot.id), {
    id: crypto.randomUUID(), text, references, draftText, delivery, imagePaths, expectedTurnId: delivery === 'steer' ? snapshot.turnId ?? undefined : undefined, threadId: snapshot.threadId, controlEpoch: snapshot.controlEpoch, status: 'queued',
  }])
  const latest = snapshots.get(snapshot.id)
  observeConversationOutbox(latest && latest.revision > snapshot.revision ? latest : snapshot)
  return true
}

export function removeOutgoingMessage(id: string, messageId: string): void {
  update(id, conversationOutbox(id).filter(item => item.id !== messageId || item.status === 'sending' || item.status === 'accepted'))
  const snapshot = snapshots.get(id)
  if (snapshot) observeConversationOutbox(snapshot)
}

export function observeConversationOutbox(snapshot: ConversationSnapshot): void {
  const previous = snapshots.get(snapshot.id)
  if (previous && previous.revision > snapshot.revision) return
  snapshots.set(snapshot.id, snapshot)
  const entries = conversationOutbox(snapshot.id)
  if (!entries.length) return
  const unsuccessful = new Set(snapshot.unsuccessfulTurns?.threadId === snapshot.threadId ? snapshot.unsuccessfulTurns.ids : [])
  // Codex also restores turnError items when it replays native history.
  for (const native of snapshot.items) if (native.type === 'turnError' && native.status === 'failed') unsuccessful.add(native.turnId)
  if (snapshot.turnId) unsuccessful.delete(snapshot.turnId)
  const next = entries.flatMap(item => {
    const dispatch = item.dispatch
    if (dispatch && snapshot.threadId === item.threadId) {
      if (snapshot.items.some(native => native.type === 'userMessage' && native.text === item.text
        && !dispatch.previousEchoes.has(native.id) && !dispatch.pastTurns.has(native.turnId)
        && (item.status !== 'unconfirmed' || native.turnId === dispatch.turnId))) return []
      if ((item.status === 'sending' || item.status === 'accepted') && snapshot.connection === 'ready') {
        // A whole turn can fall between snapshots. Bind its history before looking at a later active turn.
        let turnId = dispatch.turnId
        if (!turnId) {
          const ended = snapshot.items.find(native => native.turnId && native.turnId !== snapshot.turnId && !dispatch.pastTurns.has(native.turnId))
          turnId = ended?.turnId ?? [...unsuccessful].find(id => !dispatch.pastTurns.has(id)) ?? snapshot.turnId
        }
        if (turnId && !dispatch.pastTurns.has(turnId)) {
          if (item.status === 'accepted' && unsuccessful.has(turnId)) return [{ ...item, dispatch: { ...dispatch, turnId }, status: 'unconfirmed' as const }]
          if (!dispatch.turnId) return [{ ...item, dispatch: { ...dispatch, turnId } }]
        }
      }
    }
    if (item.status === 'queued' && item.delivery === 'steer' && snapshot.turnId !== item.expectedTurnId) return [{ ...item, status: 'failed' as const, error: 'The target turn ended. Restore this message to send it again.' }]
    // A view switch revokes permission to dispatch queued commands. An in-flight
    // command still has its own IPC result and native echo in the same thread.
    const lostControlBeforeSend = !dispatch && snapshot.controlEpoch !== item.controlEpoch
    if (item.status !== 'failed' && item.status !== 'unconfirmed' && (snapshot.threadId !== item.threadId || lostControlBeforeSend || snapshot.connection === 'closed')) {
      return [{ ...item, status: 'failed' as const, error: 'Conversation changed or closed. Check the terminal before sending again.' }]
    }
    return [item]
  })
  if (next.length !== entries.length || next.some((item, index) => item !== entries[index])) update(snapshot.id, next)
  if (!next.length || inFlight.has(snapshot.id)) return
  const first = next.find(item => item.status === 'queued' && item.delivery === 'steer') ?? next.find(item => item.status === 'queued')
  if (!first) return
  // Different live inputs may be accepted before the native queue consumes them.
  // Identical text waits for its predecessor's echo to avoid ambiguous receipts.
  if (next.some(item => item.status === 'accepted' && (first.delivery === 'queue' || !snapshot.capabilities.liveInput || item.text === first.text))) return
  if (snapshot.mode !== 'conversation' || snapshot.connection !== 'ready' || !snapshot.capabilities.submit
    || (snapshot.turnId && (first.delivery === 'queue' || !snapshot.capabilities.liveInput)) || snapshot.submitting || snapshot.settingsUpdating || snapshot.approvals.length || snapshot.questions?.some(request => request.blocking !== false) || snapshot.needsTerminal) return
  const runtime = runtimes.get(snapshot.id)
  const pastTurns = new Set([...unsuccessful, ...snapshot.items.map(item => item.turnId)])
  if (snapshot.turnId) pastTurns.delete(snapshot.turnId)
  const previousEchoes = new Set(snapshot.items.filter(item => item.type === 'userMessage' && item.text === first.text).map(item => item.id))
  inFlight.add(snapshot.id)
  update(snapshot.id, next.map(item => item === first ? { ...item, status: 'sending', dispatch: { turnId: snapshot.turnId, pastTurns, previousEchoes } } : item))
  void (async () => {
    try {
      const result = await window.electron.terminal.conversationCommand(snapshot.id, {
        type: 'send', text: first.text, delivery: first.delivery, expectedTurnId: first.expectedTurnId, imagePaths: first.imagePaths, commandId: first.id, controlEpoch: first.controlEpoch,
      })
      if (runtimes.get(snapshot.id) !== runtime) return
      update(snapshot.id, conversationOutbox(snapshot.id).map(item => item.id === first.id && item.status === 'sending' ? { ...item, status: 'accepted' } : item))
      observeConversationOutbox(result)
    } catch (error) {
      if (runtimes.get(snapshot.id) !== runtime) return
      const entries = conversationOutbox(snapshot.id)
      if (!entries.some(item => item.id === first.id)) return
      update(snapshot.id, entries.map(item => {
        if (item.id === first.id) return { ...item, status: 'failed', error: String(error) }
        if (item.status === 'queued' && item.threadId === first.threadId && item.controlEpoch === first.controlEpoch) return { ...item, status: 'failed' }
        return item
      }))
    } finally {
      if (runtimes.get(snapshot.id) === runtime) {
        inFlight.delete(snapshot.id)
        const current = snapshots.get(snapshot.id)
        if (current) observeConversationOutbox(current)
      }
    }
  })()
}
