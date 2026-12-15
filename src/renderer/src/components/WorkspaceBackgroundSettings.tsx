import { Button, Input, InputGroup, SettingsRow } from '@janusx/ui'
import { Folder, ImagePlus, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { useAppStore } from '@/stores/app'
import { useConversationWallpaper } from '@/stores/conversation-wallpaper'
import settings from './AppSettingsModal.module.css'
import styles from './WorkspaceBackgroundSettings.module.css'

function TransparencyControl({ surface }: { surface: 'sidebar' | 'conversation' }) {
  const percent = useAppStore(state => surface === 'sidebar' ? state.sidebarTransparency : state.conversationTransparency)
  const setPercent = useAppStore(state => surface === 'sidebar' ? state.setSidebarTransparency : state.setConversationTransparency)
  const [draft, setDraft] = useState<string | null>(null)
  const id = surface + '-transparency'

  function finishInput(input: HTMLInputElement) {
    if (draft === null) return
    if (Number.isFinite(input.valueAsNumber)) setPercent(input.valueAsNumber)
    setDraft(null)
  }

  return <div className={styles.transparencyControl}>
    <input id={id} type="range" min={0} max={100} value={percent} aria-valuetext={`${percent}%`}
      aria-describedby={id + '-help'} onChange={event => {
        setDraft(null)
        setPercent(event.currentTarget.valueAsNumber)
      }} />
    <InputGroup as="label" className={styles.percentField}>
      <Input type="number" inputMode="numeric" min={0} max={100} step={1} value={draft ?? percent}
        aria-labelledby={id + '-label'} aria-describedby={id + '-help'}
        aria-valuetext={draft === null ? `${percent}%` : undefined}
        onFocus={event => event.currentTarget.select()}
        onChange={event => {
          const input = event.currentTarget
          if (input.validity.valid && Number.isFinite(input.valueAsNumber)) {
            setPercent(input.valueAsNumber)
            setDraft(null)
          } else {
            setDraft(input.value)
          }
        }}
        onBlur={event => finishInput(event.currentTarget)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            finishInput(event.currentTarget)
          }
        }} />
      <span aria-hidden="true">%</span>
    </InputGroup>
  </div>
}

function SidebarTransparencySetting({ frosted }: { frosted: boolean }) {
  const { t } = useI18n('settings')
  return <SettingsRow className={settings.generalRow}>
    <div className={settings.generalLabelCol}>
      <label className={settings.generalLabel} id="sidebar-transparency-label" htmlFor="sidebar-transparency">{t('settings:general.sidebarTransparency.label')}</label>
      <div className={settings.generalHelp} id="sidebar-transparency-help">
        <span className={styles.standardHelp}>{t(frosted ? 'settings:general.sidebarTransparency.help' : 'settings:general.sidebarTransparency.alphaHelp')}</span>
        <span className={styles.systemHelp}>{t('settings:general.sidebarTransparency.systemOverride')}</span>
      </div>
    </div>
    <div className={styles.sidebarControls}>
      <TransparencyControl surface="sidebar" />
      <div className={`${styles.preview} ${styles.sidebarPreview}`} data-transparency-preview="sidebar" aria-hidden="true">
        <Folder size={14} />{t('settings:general.transparencyPreview')}
      </div>
    </div>
  </SettingsRow>
}

// Note: .agents/notes/workbench/appearance/settings-layout.md
export function WorkspaceBackgroundSettings() {
  const { t } = useI18n('settings')
  const { url, fileName, ready, saving, load, save } = useConversationWallpaper()
  const input = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState(false)
  const material = document.documentElement.dataset.sidebarMaterial
  const sourceLabel = url ? fileName || t('settings:general.wallpaper.imported') : t('settings:general.wallpaper.themeColor')

  useEffect(() => { void load() }, [load])

  const update = async (file: File | null) => {
    setError(false)
    try {
      await save(file)
      if (!file) chooseButton.current?.focus()
    } catch { setError(true) }
  }

  return <>
    {material && <SidebarTransparencySetting frosted={material === 'native'} />}
    <SettingsRow className={styles.backgroundRow} role="group" aria-labelledby="conversation-background-heading">
      <div className={styles.controls}>
        <div className={settings.generalLabelCol}>
          <h4 className={settings.generalLabel} id="conversation-background-heading">{t('settings:general.wallpaper.label')}</h4>
          <p className={settings.generalHelp} id="conversation-wallpaper-help">{t('settings:general.wallpaper.help')}</p>
        </div>
        <div className={styles.source} aria-busy={saving}>
          <input ref={input} id="conversation-wallpaper-file" hidden type="file" accept="image/png,image/jpeg,image/webp"
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) void update(file)
            }} />
          <Button ref={chooseButton} disabled={!ready || saving} aria-describedby="conversation-wallpaper-help" onClick={() => input.current?.click()}>
            {url ? <img className={styles.thumbnail} src={url} alt="" /> : <ImagePlus size={15} aria-hidden="true" />}
            {t(url ? 'settings:general.wallpaper.replace' : 'settings:general.wallpaper.import')}
          </Button>
          <span className={styles.sourceLabel} dir="auto" title={sourceLabel} aria-live="polite">{sourceLabel}</span>
          {url && <Button variant="ghost" size="icon" disabled={saving} aria-label={t('settings:general.wallpaper.remove')}
            title={t('settings:general.wallpaper.remove')} onClick={() => void update(null)}><X size={15} aria-hidden="true" /></Button>}
        </div>
        {error && <p className={styles.error} role="alert">{t('settings:general.wallpaper.error')}</p>}
        {material && <div className={styles.transparencyField}>
          <label id="conversation-transparency-label" htmlFor="conversation-transparency">{t('settings:general.conversationTransparency.label')}</label>
          <TransparencyControl surface="conversation" />
        </div>}
        <div className={settings.generalHelp} id="conversation-transparency-help">
          {material && <span className={styles.standardHelp}>{t('settings:general.conversationTransparency.help')}</span>}
          <span className={styles.systemHelp}>{t('settings:general.conversationTransparency.systemOverride')}</span>
        </div>
      </div>
      <figure className={styles.figure}>
        <figcaption>{t('settings:general.transparencyPreview')}</figcaption>
        <div className={`${styles.preview} ${styles.conversationPreview}`} data-transparency-preview="conversation"
          data-conversation-wallpaper={url ? true : undefined} style={url ? { '--conversation-image': `url("${url}")` } as CSSProperties : undefined}
          aria-hidden="true">
          <span className={styles.userMessage}>{t('settings:general.wallpaper.sampleMessage')}</span>
          <p>{t('settings:general.wallpaper.sampleReply')}</p>
        </div>
      </figure>
    </SettingsRow>
  </>
}
