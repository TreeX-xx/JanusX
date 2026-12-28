import { SettingsSurface, SettingsSection, SettingsRow } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { SUPPORTED_LANGUAGES, LANGUAGE_LABELS } from '@/i18n/config'
import { Select } from './ui/Select'
import { SettingsCheckbox } from './ui/SettingsCheckbox'
import { AppearanceSettings } from './AppearanceSettings'
import { changeLanguage } from '@/i18n'
import { useLanguagePreference } from '@/i18n/LanguageDetector'
import type { LanguagePreference } from '@/i18n/config'
import styles from './AppSettingsModal.module.css'
import { useConversationPreferences } from '@/stores/conversation-preferences'
import { useExperimentalStore } from '@/stores/experimental'
import { updateExperimentalFeatures } from '@/services/experimental-features'
import { MobileRemoteControl } from './MobileRemoteControl'
import { WindowsDictationSettings } from './WindowsDictation'

// weave:workspace-storage
export function GeneralSettingsPanel({ view = 'general' }: { view?: 'general' | 'appearance' }) {
  const { t } = useI18n('settings')
  const languagePreference = useLanguagePreference()
  const [languageSaving, setLanguageSaving] = useState(false)
  const [languageError, setLanguageError] = useState(false)
  const initialView = useConversationPreferences(s => s.initialView)
  const setInitialView = useConversationPreferences(s => s.setInitialView)
  const outputSpeed = useConversationPreferences(s => s.showOutputSpeed)
  const setOutputSpeed = useConversationPreferences(s => s.setShowOutputSpeed)
  const predictions = useConversationPreferences(s => s.codexPredictions)
  const setPredictions = useConversationPreferences(s => s.setCodexPredictions)
  // Opt-in exposes both entry points; pairing starts from the panel.
  const remoteEnabled = useExperimentalStore(s => s.remoteControl)
  const featuresLoaded = useExperimentalStore(s => s.loaded)
  const loadFeatures = useExperimentalStore(s => s.load)
  const [remoteSaving, setRemoteSaving] = useState(false)
  const [remoteError, setRemoteError] = useState(false)
  const remoteSavingRef = useRef(false)

  useEffect(() => { if (view === 'general') void loadFeatures() }, [loadFeatures, view])

  const setRemoteEnabled = async () => {
    if (remoteSavingRef.current || !featuresLoaded) return
    remoteSavingRef.current = true
    setRemoteSaving(true)
    setRemoteError(false)
    try {
      const features = await updateExperimentalFeatures({ remoteControl: !remoteEnabled })
      useExperimentalStore.getState().apply(features)
    } catch { setRemoteError(true) }
    finally { remoteSavingRef.current = false; setRemoteSaving(false) }
  }

  const languageOptions = [
    { value: 'system', label: t('settings:general.language.followSystem') },
    ...SUPPORTED_LANGUAGES.map(value => ({ value, label: LANGUAGE_LABELS[value] })),
  ]
  async function selectLanguage(value: string) {
    setLanguageSaving(true)
    setLanguageError(false)
    try { await changeLanguage(value as LanguagePreference) }
    catch { setLanguageError(true) }
    finally { setLanguageSaving(false) }
  }

  if (view === 'appearance') return (
    <SettingsSurface layout="form" className={styles.generalPanel}>
      <AppearanceSettings />
      <p className={styles.generalHelp}>{t('settings:general.autoSave')}</p>
    </SettingsSurface>
  )

  return (
    <SettingsSurface layout="form" className={styles.generalPanel}>
      <SettingsSection heading={t('settings:general.section.preferences')}>
        <SettingsRow className={styles.generalRow}>
          <div className={styles.generalLabelCol}>
            <div className={styles.generalLabel}>{t('settings:general.language.label')}</div>
            <div className={styles.generalHelp}>{t('settings:general.language.help')}</div>
            {languageError && <div className={styles.generalHelp} role="alert">{t('settings:general.preferenceSaveError')}</div>}
          </div>
          <div className={styles.generalControlCol}>
            <Select
              value={languagePreference}
              disabled={languageSaving}
              onChange={value => void selectLanguage(value)}
              options={languageOptions}
              className={styles.generalSelect}
              ariaLabel={t('settings:general.language.label')}
            />
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection heading={t('settings:general.session.section')}>
        <SettingsRow className={styles.generalRow}>
          <div className={styles.generalLabelCol}>
            <div className={styles.generalLabel}>{t('settings:general.session.label')}</div>
            <div className={styles.generalHelp}>{t('settings:general.session.help')}</div>
          </div>
          <div className={styles.generalControlCol}>
            <Select value={initialView} onChange={value => setInitialView(value === 'conversation' ? 'conversation' : 'terminal')}
              options={['terminal', 'conversation'].map(value => ({ value, label: t(`settings:general.session.${value}`) }))}
              className={styles.generalSelect} ariaLabel={t('settings:general.session.label')} />
          </div>
        </SettingsRow>
        <SettingsRow className={`${styles.generalRow} ${styles.generalToggleRow}`}>
          <div className={styles.generalLabelCol}>
            <div className={styles.generalLabel}>{t('settings:general.session.predictions')}</div>
            <div id="codex-predictions-help" className={styles.generalHelp}>{t('settings:general.session.predictionsHelp')}</div>
          </div>
          <SettingsCheckbox role="switch" aria-label={t('settings:general.session.predictions')} aria-describedby="codex-predictions-help"
            checked={predictions} onChange={() => setPredictions(!predictions)} />
        </SettingsRow>
        <SettingsRow className={`${styles.generalRow} ${styles.generalToggleRow}`}>
          <div className={styles.generalLabelCol}>
            <div className={styles.generalLabel}>{t('settings:general.session.outputSpeed')}</div>
            <div id="output-speed-help" className={styles.generalHelp}>{t('settings:general.session.outputSpeedHelp')}</div>
          </div>
          <SettingsCheckbox role="switch" aria-label={t('settings:general.session.outputSpeed')} aria-describedby="output-speed-help"
            checked={outputSpeed} onChange={() => setOutputSpeed(!outputSpeed)} />
        </SettingsRow>
        {window.electron?.dictation?.component && <WindowsDictationSettings component={window.electron.dictation.component} />}
      </SettingsSection>

      <SettingsSection heading={t('settings:general.remote.label')}>
        <SettingsRow className={`${styles.generalRow} ${styles.generalToggleRow}`}>
          <div className={styles.generalLabelCol}>
            <div className={styles.generalLabel}>{t('settings:general.remote.enable')}</div>
            <div id="remote-control-help" className={styles.generalHelp}>{t('settings:general.remote.help')}</div>
            {remoteError && <div className={styles.generalHelp} role="alert">{t('settings:general.remote.saveError')}</div>}
          </div>
          <div className={styles.remoteActions}>
            {featuresLoaded && remoteEnabled && <MobileRemoteControl fromSettings />}
            <SettingsCheckbox role="switch" aria-label={t('settings:general.remote.enable')} aria-describedby="remote-control-help"
              checked={remoteEnabled} disabled={!featuresLoaded || remoteSaving} onChange={() => void setRemoteEnabled()} />
          </div>
        </SettingsRow>
      </SettingsSection>

      <p className={styles.generalHelp}>{t('settings:general.autoSave')}</p>
    </SettingsSurface>
  )
}
