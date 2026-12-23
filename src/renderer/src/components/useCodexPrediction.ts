import { useLayoutEffect, useRef, useState } from 'react'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import { useConversationPreferences } from '../stores/conversation-preferences'

// weave:workbench-conversation-native-chat
export function useCodexPrediction(terminalId: string, snapshot: ConversationSnapshot | null, available: boolean) {
  const enabled = useConversationPreferences(state => state.codexPredictions)
  const threadId = snapshot?.threadId
  const turnId = snapshot?.codexPredictionTurnId
  const epoch = snapshot?.controlEpoch
  const ready = enabled && available && snapshot?.engine === 'codex' && snapshot.mode === 'conversation' &&
    snapshot.connection === 'ready' && !snapshot.turnId && !snapshot.submitting && !snapshot.settingsUpdating &&
    !snapshot.approvals.length && !snapshot.questions?.length && !snapshot.needsTerminal && !snapshot.error

  const [text, setText] = useState<string | null>(null)
  const stop = useRef<() => void>()
  const session = useRef<string>()
  const seen = useRef<string>()
  useLayoutEffect(() => {
    setText(null)
    const predict = window.electron.terminal.codexPrediction
    const scope = JSON.stringify([terminalId, threadId, epoch])
    const attached = session.current === scope
    session.current = scope
    if (!threadId || !turnId || epoch === undefined || !predict) return
    // A dismissed suggestion must not return after deleting a draft or reopening a menu.
    const key = JSON.stringify([terminalId, threadId, turnId])
    if (seen.current === key) return
    seen.current = key
    // Never sample an old completion on mount, reattach or a change of control.
    if (!attached || !ready) return
    const owner = { threadId, turnId, controlEpoch: epoch }
    let cancelled = false
    let pending = false
    const timer = setTimeout(async () => {
      pending = true
      try {
        const result = await predict(terminalId, { ...owner, action: 'predict' })
        if (!cancelled) setText(result)
      } catch { /* Older connections may not support sampling. */ }
      finally { pending = false }
    }, 350)
    const cancel = () => {
      clearTimeout(timer)
      cancelled = true
      if (pending) void predict(terminalId, { ...owner, action: 'cancel' }).catch(() => {})
      stop.current = undefined
    }
    stop.current = cancel
    return () => { if (!cancelled) cancel() }
  }, [terminalId, threadId, turnId, epoch, ready])

  return { text: ready ? text : null, dismiss: () => { stop.current?.(); setText(null) } }
}
