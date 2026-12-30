// weave:terminal-cli-hooks
import { useState } from 'react'
import { Button } from '@janusx/ui'
import { ChevronRight } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { LegacyHookCleanupResult } from '../../../shared/ipc/workspace-storage'
import styles from './WorkspaceStoragePanel.module.css'

export function LegacyHooksCleanup() {
  const { t } = useI18n('storage')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<LegacyHookCleanupResult>()
  const [error, setError] = useState('')
  const cleanup = async () => {
    if (busy) return
    setBusy(true); setError(''); setResult(undefined)
    try { setResult(await window.electron.workspaceStorage!.retireHooks()); setConfirm(false) }
    catch (failure) { setError(String(failure)) }
    finally { setBusy(false) }
  }
  return <details className={styles.maintenanceSection}>
    <summary className={styles.sectionSummary}>
      <span>
        <strong>{t('storage:hooks.title')}</strong>
        <span className={styles.description}>{t('storage:hooks.description')}</span>
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </summary>
    <div className={styles.sectionBody}>
      <p className={styles.muted}>{t('storage:hooks.scope')}</p>
      {confirm ? (
        <div className={styles.confirm} role="group" aria-label={t('storage:hooks.confirmTitle')}>
          <strong>{t('storage:hooks.confirmTitle')}</strong>
          <p>{t('storage:hooks.closeTasks')}</p>
          <div className={styles.actions}>
            <Button disabled={busy} onClick={() => setConfirm(false)}>{t('storage:maintenance.cancel')}</Button>
            <Button variant="danger" disabled={busy} onClick={() => void cleanup()}>{busy ? t('storage:hooks.busy') : t('storage:maintenance.confirm')}</Button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          <Button onClick={() => setConfirm(true)}>{t('storage:hooks.action')}</Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {result && <div role="status">
        <p>{t('storage:hooks.result', { commands: result.commands, files: result.files.length })}</p>
        {!!result.files.length && <details className={styles.details}><summary>{t('storage:hooks.removed')}</summary>{result.files.map(path => <code key={path} className={styles.path}>{path}</code>)}</details>}
        {!!result.retained.length && <details open className={styles.details}><summary>{t('storage:hooks.retained')}</summary>{result.retained.map((item, index) => <div key={index}><code className={styles.path}>{item.path}</code><p>{item.reason}</p></div>)}</details>}
      </div>}
    </div>
  </details>
}
