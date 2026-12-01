import { Button, SettingsRow, SettingsSection } from '@janusx/ui'
import { Check } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { JANUS_OUTFITS, type AppearancePreferences } from '../../../shared/ipc/theme'
import { useI18n } from '@/i18n/useI18n'
import { useThemeTokens } from '@/stores/theme'
import { JanusCompanion } from './janus/JanusCompanion'
import settings from './AppSettingsModal.module.css'
import cards from './ThemePreviewPicker.module.css'
import styles from './JanusAppearanceSettings.module.css'

interface Props {
  preferences: AppearancePreferences
  disabled: boolean
  error: boolean
  onChange: (patch: Partial<AppearancePreferences>) => void
}

// Note: .agents/notes/workbench/ideas/janus-functional-character.md
export function JanusAppearanceSettings({ preferences, disabled, error, onChange }: Props) {
  const { t } = useI18n('janus')
  const group = useId()
  const picker = useRef<HTMLInputElement>(null)
  const tokens = useThemeTokens()
  const { janusOutfit, janusBackplateColor } = preferences
  const color = janusBackplateColor ?? tokens['shell-accent']
  useEffect(() => {
    if (picker.current) picker.current.value = color
  }, [color, error])
  useEffect(() => {
    const input = picker.current
    if (!input) return
    // Commit the native pick once. Disabling the input during a drag would dismiss the chooser.
    const commit = () => onChange({ janusBackplateColor: input.value })
    input.addEventListener('change', commit)
    return () => input.removeEventListener('change', commit)
  }, [onChange])
  return <SettingsSection heading={t('wardrobe.heading')}>
    <fieldset className={styles.outfits} aria-label={t('wardrobe.outfit')} disabled={disabled}>
      {JANUS_OUTFITS.map(outfit => <label key={outfit} className={cards.card} data-janus-outfit-preview data-selected={outfit === janusOutfit}>
        <input className={cards.radio} type="radio" name={group} value={outfit} checked={outfit === janusOutfit}
          onChange={() => onChange({ janusOutfit: outfit })} />
        <span className={styles.stage} aria-hidden="true">
          <JanusCompanion pose="idle" direction={1} outfit={outfit} backplateColor={color} />
        </span>
        <span className={cards.caption}>{t('wardrobe.' + outfit)}<Check size={13} className={cards.check} aria-hidden="true" /></span>
      </label>)}
    </fieldset>
    <SettingsRow className={settings.generalRow}>
      <div className={settings.generalLabelCol}>
        <label className={settings.generalLabel} htmlFor={group + '-color'}>{t('wardrobe.backplate')}</label>
        <div className={settings.generalHelp} id={group + '-help'}>{t('wardrobe.colorHelp')}</div>
      </div>
      <div className={styles.colors}>
        <input ref={picker} id={group + '-color'} className={styles.swatch} type="color" defaultValue={color}
          aria-describedby={group + '-help'} disabled={disabled} />
        <span className={styles.value}>{color.toUpperCase()}</span>
        <Button variant="ghost" disabled={disabled || !janusBackplateColor} onClick={() => onChange({ janusBackplateColor: null })}>{t('wardrobe.reset')}</Button>
      </div>
    </SettingsRow>
    {error && <p className={settings.generalHelp} role="alert">{t('settings:general.preferenceSaveError')}</p>}
  </SettingsSection>
}
