import { Button, SettingsRow, SettingsSection } from '@janusx/ui'
import { Check } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { DESKTOP_PET_SIZES, JANUS_OUTFITS, isCustomJanusId, type AppearancePreferences, type JanusOutfit } from '../../../shared/ipc/theme'
import { useI18n } from '@/i18n/useI18n'
import { CustomJanusEditor } from './CustomJanusEditor'
import { loadOutfitLibrary, useOutfitLibrary } from '@/stores/janus-outfits'
import { useThemeTokens } from '@/stores/theme'
import { JanusCompanion } from './janus/JanusCompanion'
import { outfitBackplates } from './janus/JanusOutfitArtwork'
import settings from './AppSettingsModal.module.css'
import cards from './ThemePreviewPicker.module.css'
import styles from './JanusAppearanceSettings.module.css'

interface Props {
  preferences: AppearancePreferences
  disabled: boolean
  error: boolean
  onChange: (patch: Partial<AppearancePreferences>) => void | Promise<boolean | void>
}

// Note: .agents/notes/workbench/island/ideas/janus-functional-character.md
export function JanusAppearanceSettings({ preferences, disabled, error, onChange }: Props) {
  const { t } = useI18n('janus')
  const group = useId()
  const [hovered, setHovered] = useState<JanusOutfit | null>(null)
  const [focused, setFocused] = useState<JanusOutfit | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const tokens = useThemeTokens()
  const { janusOutfit, janusBackplateColor } = preferences
  const library = useOutfitLibrary()
  useEffect(() => { void loadOutfitLibrary() }, [])
  const selected = library.outfits[janusOutfit]
  const checkedOutfit = isCustomJanusId(janusOutfit) && library.ready && !selected ? 'original' : janusOutfit
  const accent = isCustomJanusId(janusOutfit) ? selected?.base.accent : janusOutfit === 'original' ? undefined : outfitBackplates[janusOutfit]
  const color = janusBackplateColor ?? accent ?? tokens['shell-accent']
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
      {[...JANUS_OUTFITS, ...Object.values(library.outfits).map(item => item.id)].map(outfit => {
        const awake = hovered === outfit || focused === outfit
        return <label key={outfit} className={cards.card} data-janus-outfit-preview={outfit} data-selected={outfit === checkedOutfit}
          onPointerEnter={() => setHovered(outfit)} onPointerLeave={() => setHovered(null)}
          onFocus={() => setFocused(outfit)} onBlur={() => setFocused(null)}>
          <input className={cards.radio} type="radio" name={group} value={outfit} checked={outfit === checkedOutfit}
            onChange={() => onChange({ janusOutfit: outfit })} />
          <span className={styles.stage} data-presence={awake ? 'active' : 'quiet'} aria-hidden="true">
            <JanusCompanion action={awake ? 'hover' : 'base'} behavior={awake ? 'play' : undefined} pose={awake ? 'listen' : 'idle'} direction={1} outfit={outfit} backplateColor={janusBackplateColor} />
          </span>
          <span className={cards.caption}>
            {isCustomJanusId(outfit) ? <span className={styles.customName} title={library.outfits[outfit].name}>{library.outfits[outfit].name}</span> : t('wardrobe.' + outfit)}
            <Check size={13} className={cards.check} aria-hidden="true" />
          </span>
        </label>
      })}
    </fieldset>
    <CustomJanusEditor selected={selected} color={janusBackplateColor} disabled={disabled} onSelect={janusOutfit => onChange({ janusOutfit })} />
    {library.error && <p role="alert">{t('wardrobe.libraryError')}</p>}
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
    <SettingsRow className={settings.generalRow}>
      <span className={settings.generalLabel}>{t('wardrobe.desktop')}</span>
      <Button disabled={disabled} onClick={() => onChange({ janusDesktop: !preferences.janusDesktop })}>
        {t(preferences.janusDesktop ? 'wardrobe.recall' : 'wardrobe.detach')}
      </Button>
    </SettingsRow>
    <SettingsRow className={settings.generalRow}>
      <label className={settings.generalLabel} htmlFor={group + '-size'}>{t('wardrobe.size')}</label>
      <select className={styles.size} id={group + '-size'} value={preferences.janusDesktopSize} disabled={disabled}
        onChange={event => onChange({ janusDesktopSize: DESKTOP_PET_SIZES.find(size => String(size) === event.target.value) ?? 96 })}>
        {DESKTOP_PET_SIZES.map(size => <option key={size} value={size}>{size} px</option>)}
      </select>
    </SettingsRow>
    {error && <p className={settings.generalHelp} role="alert">{t('settings:general.preferenceSaveError')}</p>}
  </SettingsSection>
}
