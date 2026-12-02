import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hasFigmaDesignLink, type CodexFigmaAction, type CodexFigmaStatus } from '../../../shared/codex-figma'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import { findTerminalInState, useWorkspaceStore } from '../stores/workspace'
import styles from './AgentSessionPane.module.css'

type Phase = Exclude<CodexFigmaStatus, 'ready'> | 'checking' | 'connecting'

// The original Send is the intent to submit. A paste or an edited draft never starts a turn.
export function useCodexFigma(terminalId: string, snapshot: ConversationSnapshot | null, draft: string,
  visible: boolean, canSend: boolean, send: () => Promise<void>) {
  const { t } = useTranslation('terminal')
  const [phase, setPhase] = useState<Phase>()
  const request = useRef({ generation: 0, active: false }).current
  const latest = useRef({ canSend, send })
  useLayoutEffect(() => { latest.current = { canSend, send } })
  useLayoutEffect(() => {
    setPhase(undefined)
    request.active = false
    return () => { ++request.generation }
  }, [request, terminalId, snapshot?.threadId, snapshot?.controlEpoch, snapshot?.mode, snapshot?.connection, visible, draft])

  async function run(action: CodexFigmaAction) {
    if (!canSend || request.active || !visible) return
    if (!snapshot?.threadId) { setPhase('unavailable'); return }
    request.active = true
    const generation = ++request.generation
    setPhase(action === 'connect' ? 'connecting' : 'checking')
    try {
      const status = await window.electron.terminal.codexFigma?.(terminalId, snapshot.threadId, snapshot.controlEpoch, action) ?? 'unavailable'
      if (generation !== request.generation || findTerminalInState(useWorkspaceStore.getState(), terminalId)?.conversationDraft !== draft) return
      if (status === 'ready') {
        setPhase(undefined)
        if (latest.current.canSend) await latest.current.send()
      } else setPhase(status)
    } catch {
      if (generation === request.generation) setPhase('unavailable')
    } finally {
      if (generation === request.generation) request.active = false
    }
  }

  function submit() {
    if (snapshot?.engine !== 'codex' || !hasFigmaDesignLink(draft)) return send()
    return run('check')
  }

  const notice = phase && <div className={styles.notice} role="status">
    {t(`figma.${phase}`)}{' '}
    {(phase === 'missing' || phase === 'login') && <button type="button" disabled={!canSend} onClick={() => void run('connect')}>{t('figma.connect')}</button>}
    {phase === 'unavailable' && <button type="button" disabled={!canSend} onClick={() => void run('retry')}>{t('figma.retry')}</button>}
    {phase !== 'checking' && <button type="button" disabled={!canSend} onClick={() => {
      ++request.generation
      request.active = false
      setPhase(undefined)
      void send()
    }}>{t('figma.sendLink')}</button>}
  </div>
  return { submit, notice }
}
