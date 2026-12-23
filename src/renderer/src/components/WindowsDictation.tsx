import { Button, SettingsRow } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { DictationComponent, DictationComponentState } from '../../../shared/ipc/dictation'
import { PromptDialog } from './common/PromptDialog'
import styles from './AppSettingsModal.module.css'

type SetupProps = {
  component: DictationComponent
  initial: 'missing' | 'corrupt' | 'ready'
  onClose: () => void
  onReady?: () => void
}

// weave:workbench-conversation-windows-dictation
export function WindowsDictationSetup({ component, initial, onClose, onReady }: SetupProps) {
  const { t } = useTranslation('terminal')
  const [state, setState] = useState<DictationComponentState>(initial)
  const [progress, setProgress] = useState<number>()
  const [removing, setRemoving] = useState(false)
  const active = useRef<() => void>()
  const remove = initial === 'ready'
  const ready = !remove && state === 'ready'
  const installing = progress !== undefined
  const error = state !== 'missing' && state !== 'ready' && state !== 'cancelled'

  useEffect(() => () => {
    if (!active.current) return
    active.current()
    active.current = undefined
    void component.manage('cancel').catch(() => {})
  }, [component])

  async function confirm() {
    if (ready) { onClose(); onReady?.(); return }
    if (remove) {
      setRemoving(true)
      const result = await component.manage('remove').catch(() => 'failed' as const)
      setRemoving(false)
      if (result === 'missing') onClose()
      else setState(result)
      return
    }
    if (active.current) return
    setProgress(0)
    active.current = component.onProgress(setProgress)
    const result = await component.manage('install').catch(() => 'failed' as const)
    if (!active.current) return
    active.current()
    active.current = undefined
    setProgress(undefined)
    if (result === 'cancelled') onClose()
    else setState(result)
  }

  const cancel = () => {
    if (active.current) void component.manage('cancel').catch(() => setState('failed'))
    else onClose()
  }
  const title = remove ? t('dictation.removeTitle') : ready ? t('dictation.ready')
    : installing ? t('dictation.installing') : t('dictation.enable')
  return createPortal(<PromptDialog open confirmOnly requireExplicitConfirm title={title}
    busy={removing} tone={remove ? 'danger' : 'primary'} hideCancel={installing || (ready && !onReady)}
    description={installing ? <div role="status">
      <p>{progress === 100 ? t('dictation.verifying') : t('dictation.progress', { percent: progress })}</p>
      <progress value={progress} max={100} aria-label={title} />
    </div> : <>
      <p>{remove ? t('dictation.removeHelp') : ready ? t('dictation.readyHelp') : t('dictation.installHelp')}</p>
      {error && <p role="alert">{state === 'busy' ? t('dictation.componentBusy') : t('dictation.' + state, { defaultValue: t('dictation.failed') })}</p>}
    </>}
    confirmText={installing ? t('dictation.cancelDownload') : remove ? t('dictation.remove') :
      ready ? onReady ? t('dictation.listen') : t('dictation.done') : t('dictation.install')}
    onCancel={cancel} onConfirm={installing ? cancel : () => void confirm()} />, document.body)
}

export function WindowsDictationSettings({ component }: { component: DictationComponent }) {
  const { t } = useTranslation('terminal')
  const [status, setStatus] = useState<DictationComponentState>()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open) return
    let mounted = true
    void component.manage('status').then(result => { if (mounted) setStatus(result) })
      .catch(() => { if (mounted) setStatus('failed') })
    return () => { mounted = false }
  }, [component, open])
  const installed = status === 'ready' || status === 'corrupt'
  return <SettingsRow className={styles.generalRow}>
    <div className={styles.generalLabelCol}>
      <div className={styles.generalLabel}>{t('dictation.local')}</div>
      <div className={styles.generalHelp}>{status === 'corrupt' ? t('dictation.corrupt')
        : installed ? t('dictation.readyHelp') : t('dictation.installHelp')}</div>
    </div>
    <div className={styles.generalControlCol}>
      <Button variant="plain" disabled={!status} onClick={() => setOpen(true)}>
        {installed ? t('dictation.remove') : t('dictation.install')}
      </Button>
    </div>
    {open && <WindowsDictationSetup component={component}
      initial={installed ? 'ready' : 'missing'} onClose={() => setOpen(false)} />}
  </SettingsRow>
}
