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
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const resumeArgs = buildContinueResumeArgs(session)
  const bodyKey = resumeArgs ? 'terminal:agentSession.continueResumeBody'
    : isNativeResumeEngine(session.engine) ? 'terminal:agentSession.continueHandoffBody' : 'terminal:agentSession.continueBody'
  async function confirm() {
    if (continuing || session.identityConflict) return
    setContinuing(true)
    setError('')
    const result = await useSessionStore.getState().continueSession(session.id, undefined, 'continue')
    if (!dialog.current?.open) return
    setContinuing(false)
    if ('error' in result) setError(result.error)
    else { onClose(); onOpenTerminal?.(result.terminalId) }
  }

  return (
    <dialog ref={dialog} className={styles.continueDialog} aria-label={t('terminal:agentSession.continueTitle')}
      onCancel={event => { event.preventDefault(); onClose() }}>
      <div className={styles.dialogHeading}>
        <h2>{t('terminal:agentSession.continueTitle')}</h2>
        <ModalCloseButton onClose={onClose} />
      </div>
      <div className={styles.dialogBody}>
        {session.identityConflict
          ? <div role="alert">{t('terminal:agentSession.continueIdentityConflict')}</div>
          : t(bodyKey)}
        {!session.identityConflict && !resumeArgs && <blockquote>{session.firstPrompt || session.engine}</blockquote>}
        {error && <div role="alert">{error}</div>}
      </div>
      <footer>
        <Button size="small" onClick={onClose}>{t('common:action.cancel')}</Button>
        <Button variant="primary" size="small" onClick={() => void confirm()} disabled={continuing || session.identityConflict}>
          {t(resumeArgs ? 'terminal:agentSession.continueResumeStart' : 'terminal:agentSession.continueStart')}
        </Button>
      </footer>
    </dialog>
  )
}
