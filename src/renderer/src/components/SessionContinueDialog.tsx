import { Button } from '@janusx/ui'
import { ModalCloseButton } from './ModalCloseButton'
import { useEffect, useRef, useState } from 'react'
import { useSessionStore, type AgentSessionSummary } from '@/stores/session'
import { useI18n } from '@/i18n/useI18n'
import { buildContinueResumeArgs, isNativeResumeEngine } from '../../../shared/ipc/session'
import styles from './SessionPanel.module.css'

export function SessionContinueDialog({ session, onClose, onOpenTerminal }: {
  session: AgentSessionSummary
  onClose: () => void
  onOpenTerminal?: (terminalId: string) => void
}) {
  const { t } = useI18n('terminal')
  const [continuing, setContinuing] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const resumeArgs = buildContinueResumeArgs(session)
  const bodyKey = resumeArgs ? 'terminal:agentSession.continueResumeBody'
    : isNativeResumeEngine(session.engine) ? 'terminal:agentSession.continueHandoffBody' : 'terminal:agentSession.continueBody'
  async function confirm() {
    if (continuing || session.identityConflict) return
    setContinuing(true)
    setError('')
    const result = await useSessionStore.getState().continueSession(session.id, undefined, 'continue')
    if (!mounted.current) return
    setContinuing(false)
    if ('error' in result) setError(result.error)
    else { onClose(); onOpenTerminal?.(result.terminalId) }
  }

  return (
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={{ background: 'var(--modal-backdrop)', zIndex: 1000 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('terminal:agentSession.continueTitle')}
        className="overflow-hidden"
        style={{
          width: 460,
          background: 'var(--shell-chrome)',
          border: '1px solid var(--shell-border)',
          borderRadius: 8,
          boxShadow: '0 24px 60px color-mix(in srgb, var(--shadow-color) 72%, transparent)',
        }}
      >
        <SessionDialogHeader
          heading={t('terminal:agentSession.continueTitle')}
          onClose={onClose}
        />
        <div style={{ padding: 16, fontSize: 12, color: 'var(--shell-muted)', lineHeight: 1.6 }}>
          {session.identityConflict
            ? <div role="alert">{t('terminal:agentSession.continueIdentityConflict')}</div>
            : t(bodyKey)}
          {!session.identityConflict && !resumeArgs && <div
            style={{
              marginTop: 10,
              padding: '8px 10px',
              background: 'color-mix(in srgb, var(--shell-chrome) 90%, var(--shell-text))',
              border: '1px solid var(--shell-border-soft)',
              borderRadius: 6,
              color: 'var(--shell-text)',
              whiteSpace: 'pre-wrap',
              maxHeight: '35vh',
              overflowY: 'auto',
              overflowWrap: 'anywhere',
            }}
          >
            &ldquo;{session.firstPrompt || session.engine}&rdquo;
          </div>}
          {error && <div role="alert" style={{ color: 'var(--shell-diff-del)' }}>{error}</div>}
        </div>
        <div
          className="flex justify-end"
          style={{ padding: '12px 16px', borderTop: '1px solid var(--shell-border-soft)', gap: 8 }}
        >
          <Button variant="plain"
            onClick={onClose}
            className="rounded cursor-pointer"
            style={{ height: 28, padding: '0 16px', fontSize: 11, border: '1px solid var(--shell-border-soft)', background: 'color-mix(in srgb, var(--shell-chrome) 90%, var(--shell-text))', color: 'var(--shell-muted)' }}
          >
            {t('common:action.cancel')}
          </Button>
          <Button variant="plain"
            onClick={() => void confirm()}
            disabled={continuing || session.identityConflict}
            className={`rounded cursor-pointer ${styles.cardAction}`}
            style={{ height: 28, padding: '0 16px', fontSize: 11, border: '1px solid var(--control-border)', background: 'transparent', color: 'var(--shell-text)' }}
          >
            {t(resumeArgs
              ? 'terminal:agentSession.continueResumeStart'
              : 'terminal:agentSession.continueStart')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** In-app dialogs expose only the close operation they support. */
function SessionDialogHeader({ heading, onClose }: { heading: string; onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-3 px-3 select-none" style={{
      height: 38, background: 'var(--shell-pane-chrome)', borderBottom: '1px solid var(--shell-border-soft)',
    }}>
      <div className="min-w-0 flex-1 truncate text-xs" style={{ color: 'var(--shell-muted)' }}>{heading}</div>
      <ModalCloseButton onClose={onClose} />
    </div>
  )
}
