import { SettingsSurface, SettingsSection, SettingsRow, Input as SettingsInput, Button as SettingsButton, SettingsFooter } from '@janusx/ui'
import { SettingsCheckbox } from './ui/SettingsCheckbox'
import { useEffect, useState } from 'react'
import type { DesktopNotificationSettings } from '../../../shared/ipc/settings'
import { DEFAULT_AGENT_NOTIFICATION_SETTINGS } from '../../../shared/notifications'
import { useI18n } from '@/i18n/useI18n'
import { settingsStyles as styles } from '@janusx/ui'

type StatusState = 'idle' | 'loading' | 'saving' | 'saved' | 'error'

export function NotificationSettingsPanel({ openRemotePlugin }: { openRemotePlugin?: () => void }) {
  const { t: pluginsText } = useI18n('plugins')
  const [hasRemoteConnection, setRemoteConnection] = useState(false)
  const { t } = useI18n('settings')
  const [settings, setSettings] = useState<DesktopNotificationSettings>(
    DEFAULT_AGENT_NOTIFICATION_SETTINGS,
  )
  const [draft, setDraft] = useState<DesktopNotificationSettings>(
    DEFAULT_AGENT_NOTIFICATION_SETTINGS,
  )
  const [status, setStatus] = useState<StatusState>('loading')
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false

    setStatus('loading')
    window.electron.notificationSettings.get()
      .then((next) => {
        if (cancelled) return
        const { hasRemoteConnection, ...desktop } = next
        setRemoteConnection(Boolean(hasRemoteConnection))
        setSettings(desktop)
        setDraft(desktop)
        setStatus('idle')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : t('settings:notification.error.load'))
        setStatus('error')
      })

    return () => {
      cancelled = true
    }
  }, [])

  const updateDraft = <K extends keyof DesktopNotificationSettings>(
    key: K,
    value: DesktopNotificationSettings[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }))
    if (status === 'saved' || status === 'error') {
      setStatus('idle')
      setError('')
    }
  }

  const handleNumberChange = (
    key: 'minDurationSeconds' | 'errorMessageMaxLength',
    value: string,
  ) => {
    updateDraft(key, Number(value))
  }

  const handleReset = () => {
    setDraft(settings)
    setStatus('idle')
    setError('')
  }

  const handleSave = async () => {
    setStatus('saving')
    setError('')
    try {
      const next = await window.electron.notificationSettings.update(draft)
      setSettings(next)
      setDraft(next)
      setStatus('saved')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('settings:notification.error.save'))
      setStatus('error')
    }
  }

  const isDirty = JSON.stringify(draft) !== JSON.stringify(settings)
  const isBusy = status === 'loading' || status === 'saving'
  const statusClass =
    status === 'error'
      ? `${styles.status} ${styles.statusError}`
      : status === 'saved'
        ? `${styles.status} ${styles.statusSuccess}`
        : styles.status

  return (
    <SettingsSurface layout="form" className={styles.panel}>
      <SettingsSection heading={t('settings:notification.section.desktop')}>
        <SettingSwitch
          label={t('settings:notification.toggle.desktop.label')}
          hint={t('settings:notification.toggle.desktop.hint')}
          checked={draft.desktopEnabled}
          disabled={isBusy}
          onChange={(checked) => updateDraft('desktopEnabled', checked)}
        />
        <SettingSwitch
          label={t('settings:notification.toggle.onComplete.label')}
          hint={t('settings:notification.toggle.onComplete.hint')}
          checked={draft.notifyOnSuccess}
          disabled={isBusy || !draft.desktopEnabled}
          onChange={(checked) => updateDraft('notifyOnSuccess', checked)}
        />
        <SettingSwitch
          label={t('settings:notification.toggle.onFailure.label')}
          hint={t('settings:notification.toggle.onFailure.hint')}
          checked={draft.notifyOnFailure}
          disabled={isBusy || !draft.desktopEnabled}
          onChange={(checked) => updateDraft('notifyOnFailure', checked)}
        />
      </SettingsSection>

      <SettingsSection heading={t('settings:notification.section.runtime')}>
        <SettingsRow className={styles.row}>
          <div className={styles.label}>
            <span className={styles.labelText}>{t('settings:notification.row.completeThreshold.label')}</span>
            <span className={styles.hint}>{t('settings:notification.row.completeThreshold.hint')}</span>
          </div>
          <div className={styles.numberControl}>
            <SettingsInput
              className={styles.input}
              type="number"
              min={0}
              max={86400}
              step={5}
              value={draft.minDurationSeconds}
              disabled={isBusy || !draft.desktopEnabled}
              onChange={(event) => handleNumberChange('minDurationSeconds', event.target.value)}
            />
            <span className={styles.unit}>{t('settings:notification.unit.sec')}</span>
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection heading={t('settings:notification.section.failure')}>
        <SettingSwitch
          label={t('settings:notification.toggle.includeErrorMessage.label')}
          hint={t('settings:notification.toggle.includeErrorMessage.hint')}
          checked={draft.includeErrorMessage}
          disabled={isBusy || !draft.desktopEnabled || !draft.notifyOnFailure}
          onChange={(checked) => updateDraft('includeErrorMessage', checked)}
        />
        <SettingsRow className={styles.row}>
          <div className={styles.label}>
            <span className={styles.labelText}>{t('settings:notification.row.errorMessageLength.label')}</span>
            <span className={styles.hint}>{t('settings:notification.row.errorMessageLength.hint')}</span>
          </div>
          <div className={styles.numberControl}>
            <SettingsInput
              className={styles.input}
              type="number"
              min={40}
              max={500}
              step={10}
              value={draft.errorMessageMaxLength}
              disabled={
                isBusy ||
                !draft.desktopEnabled ||
                !draft.notifyOnFailure ||
                !draft.includeErrorMessage
              }
              onChange={(event) => handleNumberChange('errorMessageMaxLength', event.target.value)}
            />
            <span className={styles.unit}>{t('settings:notification.unit.chars')}</span>
          </div>
        </SettingsRow>
      </SettingsSection>

      {hasRemoteConnection && openRemotePlugin && <SettingsButton variant="ghost" onClick={openRemotePlugin}>
        {pluginsText('plugins:manageFeishuConnection')}
      </SettingsButton>}
      <SettingsFooter className={styles.footer}>
        <div className={statusClass} role="status">
          {status === 'loading' && t('settings:footer.loading')}
          {status === 'saving' && t('settings:footer.saving')}
          {status === 'saved' && t('settings:footer.saved')}
          {status === 'idle' && isDirty && t('settings:footer.unsaved')}
          {status === 'error' && error}
        </div>
        <div className={styles.actions}>
          <SettingsButton variant="ghost"
            type="button"

            onClick={handleReset}
            disabled={isBusy || !isDirty}
          >
            {t('settings:footer.reset')}
          </SettingsButton>
          <SettingsButton variant="primary"
            type="button"

            onClick={handleSave}
            disabled={isBusy || !isDirty}
          >
            {t('settings:footer.save')}
          </SettingsButton>
        </div>
      </SettingsFooter>
    </SettingsSurface>
  )
}

function SettingSwitch({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <SettingsRow className={styles.row}>
      <div className={styles.label}>
        <span className={styles.labelText}>{label}</span>
        <span className={styles.hint}>{hint}</span>
      </div>
      <SettingsCheckbox
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
    </SettingsRow>
  )
}
