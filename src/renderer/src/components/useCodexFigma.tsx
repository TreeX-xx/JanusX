import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { findFigmaDesignLink, hasFigmaDesignLink, type CodexFigmaAction, type CodexFigmaStatus, type FigmaCapabilityContext } from '../../../shared/codex-figma'
import { selectedConversationCapabilities } from '../../../shared/conversation-capabilities'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import { findTerminalInState, useWorkspaceStore } from '../stores/workspace'
import styles from './AgentSessionPane.module.css'

type Phase = Exclude<CodexFigmaStatus, 'ready'> | 'checking' | 'connecting' | 'missing-link'

// The original Send is the intent to submit. A paste or an edited draft never starts a turn.
export function useCodexFigma(terminalId: string, snapshot: ConversationSnapshot | null, draft: string,
  visible: boolean, canSend: boolean, send: (context?: FigmaCapabilityContext) => Promise<void>, workspaceId?: string, worktree?: string) {
  const { t } = useTranslation('terminal')
  const [phase, setPhase] = useState<Phase>()
  const request = useRef({ generation: 0, active: false }).current
  const prepared = useRef<FigmaCapabilityContext>()
  const latest = useRef({ canSend, send })
  useLayoutEffect(() => { latest.current = { canSend, send } })
  useLayoutEffect(() => {
    setPhase(undefined)
    prepared.current = undefined
    request.active = false
    return () => { ++request.generation }
  }, [request, terminalId, snapshot?.threadId, snapshot?.controlEpoch, snapshot?.mode, snapshot?.connection, visible, draft, workspaceId, worktree])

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
        if (latest.current.canSend) await latest.current.send(prepared.current)
      } else setPhase(status)
    } catch {
      if (generation === request.generation) setPhase('unavailable')
    } finally {
      if (generation === request.generation) request.active = false
    }
  }

  async function submit() {
    const tagged = selectedConversationCapabilities(draft).includes('figma')
    if (!tagged) return snapshot?.engine === 'codex' && hasFigmaDesignLink(draft) ? run('check') : send()
    if (!canSend || !visible || request.active) return
    request.active = true
    const generation = ++request.generation
    setPhase('checking')
    const explicit = findFigmaDesignLink(draft)
    const native = snapshot?.engine === 'codex'
    try {
      const lookup = workspaceId && window.electron.design?.figmaContext
        ? await window.electron.design.figmaContext(workspaceId, worktree, draft, !native)
        : undefined
      if (request.generation !== generation || findTerminalInState(useWorkspaceStore.getState(), terminalId)?.conversationDraft !== draft) return
      const context = lookup ?? (explicit ? { url: explicit } : { issue: 'missing-link' })
      prepared.current = context
      if (!context.url) { setPhase('missing-link'); return }
      if (native) { request.active = false; return await run('check') }
      if (context.issue) { setPhase('unavailable'); return }
      setPhase(undefined)
      if (latest.current.canSend) await latest.current.send(context)
    } catch {
      if (generation === request.generation) setPhase('unavailable')
    } finally {
      if (generation === request.generation) request.active = false
    }
  }

  const notice = phase && <div className={styles.notice} role="status">
    {phase === 'missing-link' ? t('conversation.capabilities.figmaLinkNeeded') : phase === 'unavailable' && snapshot?.engine !== 'codex'
      ? t('conversation.capabilities.figmaUnavailable') : t(`figma.${phase}`)}{' '}
    {(phase === 'missing' || phase === 'login') && <button type="button" disabled={!canSend} onClick={() => void run('connect')}>{t('figma.connect')}</button>}
    {phase === 'unavailable' && <button type="button" disabled={!canSend} onClick={() => void (snapshot?.engine === 'codex' ? run('retry') : submit())}>{t('figma.retry')}</button>}
    {phase !== 'checking' && phase !== 'missing-link' && <button type="button" disabled={!canSend} onClick={() => {
      ++request.generation
      request.active = false
      setPhase(undefined)
      void send(prepared.current)
    }}>{t('figma.sendLink')}</button>}
  </div>
  return { submit, notice }
}
