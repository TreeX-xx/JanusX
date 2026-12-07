import { profileViewApi } from '@/services/personal-profile-api'
import { SettingsLoading, SettingsSurface, SettingsSection, SettingsLabel } from '@janusx/ui'
import { SettingsCheckbox } from './ui/SettingsCheckbox'
import { Select } from './ui/Select'
import { useEffect, useState } from 'react'
import type { PersonalMemorySettings } from '../../../shared/personal-memory-settings'
import { useI18n } from '@/i18n/useI18n'
import { settingsStyles as styles } from '@janusx/ui'

export function PersonalMemorySettingsPanel() {
  const { t } = useI18n('knowledge')
  const [settings, setSettings] = useState<PersonalMemorySettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    profileViewApi().getPersonalSettings().then(value => { if (active) setSettings(value) })
      .catch(() => { if (active) setError(t('knowledge:error.loadFailed')) })
    return () => { active = false }
  }, [t])
  const update = async (partial: Partial<PersonalMemorySettings>) => {
    if (busy) return
    setBusy(true); setError('')
    try { setSettings(await profileViewApi().updatePersonalSettings(partial)) }
    catch { setError(t('knowledge:review.failed')) }
    finally { setBusy(false) }
  }
  if (!settings && !error) return <SettingsLoading label={t('knowledge:memorySettings.loading')} />
  return <SettingsSurface layout="form" className={styles.panel}>
    <p className={styles.hint}>{t('knowledge:memorySettings.description')}</p>
    {error && <p role="alert" className={styles.statusError}>{error}</p>}
    {settings && <>
      {[{ title: 'capture', keys: ['captureConversations', 'inferEngineeringHabits'] as const },
        { title: 'recall', keys: ['useInChat'] as const }].map(group => <SettingsSection key={group.title} heading={t(`knowledge:memorySettings.groups.${group.title}`)} aria-busy={busy}>
      {group.keys.map(key =>
        <SettingsLabel key={key} className={styles.row}>
          <span className={styles.label}><span className={styles.labelText}>{t(`knowledge:memorySettings.${key}`)}</span>
            <span className={styles.hint}>{t(`knowledge:memorySettings.${key}Hint`)}</span></span>
          <SettingsCheckbox checked={settings[key]} disabled={busy}
            onChange={event => void update({ [key]: event.target.checked })} />
        </SettingsLabel>)}
      </SettingsSection>)}
      <SettingsSection heading={t('knowledge:memorySettings.groups.retention')} aria-busy={busy}>
      <SettingsLabel className={styles.row}><span className={styles.label}>
        <span className={styles.labelText}>{t('knowledge:memorySettings.retention')}</span>
        <span className={styles.hint}>{t('knowledge:memorySettings.retentionHint')}</span></span>
        <Select ariaLabel={t('knowledge:memorySettings.retention')} value={String(settings.episodeTtlDays)} disabled={busy}
          onChange={value => void update({ episodeTtlDays: Number(value) })}
          options={[...new Set([30, 60, 90, settings.episodeTtlDays])].sort((a, b) => a - b).map(days => ({ value: String(days), label: t('knowledge:memorySettings.days', { count: days }) }))} />
      </SettingsLabel>
      </SettingsSection>
    </>}
    <p className={styles.hint}>{t('knowledge:memorySettings.savedImmediately')}</p>
  </SettingsSurface>
}
