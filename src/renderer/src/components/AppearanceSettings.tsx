import { localExecutionPlatform } from '@/lib/execution-capabilities'
import { SettingsRow, SettingsSection } from '@janusx/ui'
import { useEffect, useState } from 'react'
import { UI_ZOOM_LEVELS, type AppearancePreferences } from '../../../shared/ipc/theme'
import { useI18n } from '@/i18n/useI18n'
import { CONVERSATION_FONT_SIZES, DEFAULT_CONVERSATION_FONT_SIZE, useConversationPreferences } from '@/stores/conversation-preferences'
import { useThemeStore } from '@/stores/theme'
import { AnswerEmphasisSettings } from './AnswerEmphasisSettings'
import { SidebarToolsSettings } from './SidebarToolsSettings'
import { ThemePreviewPicker } from './ThemePreviewPicker'
import { WorkspaceBackgroundSettings } from './WorkspaceBackgroundSettings'
import { Select } from './ui/Select'
import { SettingsCheckbox } from './ui/SettingsCheckbox'
import { JanusAppearanceSettings } from './JanusAppearanceSettings'
import styles from './AppSettingsModal.module.css'

export function AppearanceSettings() {
  const { t } = useI18n('settings')
  const { preferences, loaded, load, savePreferences } = useThemeStore()
  const fontSize = useConversationPreferences(state => state.fontSize)
  const setFontSize = useConversationPreferences(state => state.setFontSize)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<'display' | 'janus' | null>(null)
  const disabled = !loaded || saving
  useEffect(() => { void load() }, [load])

  const save = async (patch: Partial<AppearancePreferences>, section: 'display' | 'janus' = 'display') => {
    setError(null)
    setSaving(true)
    try { await savePreferences(patch); return true }
    catch { setError(section); return false }
    finally { setSaving(false) }
  }
  const bases = preferences.followSystemTheme ? ['light', 'dark'] as const : [undefined]
  return <>
    <SettingsSection heading={t('general.section.display')}>
      <SettingsRow className={styles.generalRow}>
        <div className={styles.generalLabelCol}>
          <h4 className={styles.generalLabel}>{t('general.uiZoom.label')}</h4>
          <div className={styles.generalHelp}>{t('general.uiZoom.help', { modifier: localExecutionPlatform() === 'darwin' ? '⌘' : 'Ctrl' })}</div>
        </div>
        <div className={styles.generalControlCol}>
          <Select value={String(preferences.uiZoom)} ariaLabel={t('general.uiZoom.label')} className={styles.generalSelect} disabled={disabled}
            options={UI_ZOOM_LEVELS.map(value => ({ value: String(value), label: value === 100 ? t('general.uiZoom.default') : `${value}%` }))}
            onChange={value => void save({ uiZoom: Number(value) as AppearancePreferences['uiZoom'] })} />
        </div>
      </SettingsRow>
      <SettingsRow className={`${styles.generalRow} ${styles.generalToggleRow}`}>
        <div className={styles.generalLabelCol}>
          <label className={styles.generalLabel} htmlFor="memory-saver">{t('general.memorySaver.label')}</label>
          <div className={styles.generalHelp} id="memory-saver-help">{t('general.memorySaver.help')}</div>
        </div>
        <SettingsCheckbox id="memory-saver" role="switch" aria-describedby="memory-saver-help" disabled={disabled}
          checked={preferences.memorySaver} onChange={() => void save({ memorySaver: !preferences.memorySaver })} />
      </SettingsRow>
      <SettingsRow className={`${styles.generalRow} ${styles.generalToggleRow}`}>
        <div className={styles.generalLabelCol}>
          <label className={styles.generalLabel} htmlFor="follow-system-theme">{t('general.theme.followSystem')}</label>
          <div className={styles.generalHelp} id="follow-system-theme-help">{t('general.theme.followHelp')}</div>
        </div>
        <SettingsCheckbox id="follow-system-theme" role="switch" aria-describedby="follow-system-theme-help" disabled={disabled}
          checked={preferences.followSystemTheme} onChange={() => void save({ followSystemTheme: !preferences.followSystemTheme })} />
      </SettingsRow>
      {bases.map(base => {
        const key = base === 'light' ? 'lightTheme' : base === 'dark' ? 'darkTheme' : 'theme'
        const label = t(base ? `general.theme.${key}` : 'general.theme.label')
        return <div key={key} className={`${styles.generalRow} ${styles.themeRow}`}>
          <div className={styles.generalLabelCol}>
            <h4 className={styles.generalLabel}>{label}</h4>
            {!base && <div className={styles.generalHelp}>{t('general.theme.help')}</div>}
          </div>
          <div className={styles.generalControlCol}>
            <ThemePreviewPicker value={preferences[key]} base={base} label={label} disabled={disabled}
              onChange={id => void save({ [key]: id })}
              getLabel={(id, fallback) => t(`general.theme.${id}`, { defaultValue: fallback })} />
          </div>
        </div>
      })}
      {error === 'display' && <div className={styles.generalHelp} role="alert">{t('general.preferenceSaveError')}</div>}
    </SettingsSection>
    <JanusAppearanceSettings preferences={preferences} disabled={disabled} error={error === 'janus'} onChange={patch => save(patch, 'janus')} />
    <SidebarToolsSettings />
    <SettingsSection heading={t('general.section.workspaceAppearance')}>
      <WorkspaceBackgroundSettings />
      <SettingsRow className={styles.generalRow}>
        <div className={styles.generalLabelCol}>
          <h4 className={styles.generalLabel}>{t('general.conversationFont.label')}</h4>
          <div className={styles.generalHelp}>{t('general.conversationFont.help')}</div>
        </div>
        <div className={styles.generalControlCol}>
          <Select value={String(fontSize)} ariaLabel={t('general.conversationFont.label')} className={styles.generalSelect} disabled={disabled}
            options={CONVERSATION_FONT_SIZES.map(size => ({ value: String(size), label: size === DEFAULT_CONVERSATION_FONT_SIZE
              ? t('general.conversationFont.default', { size }) : size + ' px' }))}
            onChange={value => setFontSize(Number(value))} />
        </div>
      </SettingsRow>
      <AnswerEmphasisSettings disabled={disabled} />
    </SettingsSection>
  </>
}
