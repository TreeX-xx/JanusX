import { useEffect, useRef, useState } from 'react'
import { Button, Input } from '@janusx/ui'
import { useI18n } from '@/i18n/useI18n'
import { importOutfitImage } from '@/lib/janus-outfit-image'
import { OUTFIT_ACTIONS, gestureDuration, writeOutfit, type CustomOutfit, type OutfitAction } from '@/stores/janus-outfits'
import type { JanusOutfit } from '../../../shared/ipc/theme'
import { CustomJanusImage } from './janus/CustomJanusImage'
import { CustomDockMark } from './janus/JanusCompanion'
import { backplateStyle } from './janus/JanusOutfitArtwork'
import styles from './JanusAppearanceSettings.module.css'

type Slot = 'base' | OutfitAction

interface EditorProps {
  selected?: CustomOutfit
  disabled: boolean
  color: string | null
  onSelect: (outfit: JanusOutfit) => void | Promise<boolean | void>
}

export function CustomJanusEditor({ selected, disabled, color, onSelect }: EditorProps) {
  const { t } = useI18n('janus')
  const [draft, setDraft] = useState<CustomOutfit>()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [action, setAction] = useState<Slot>('base')
  const [sequence, setSequence] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const slot = useRef<Slot>('base')
  const timer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => clearTimeout(timer.current), [])
  const close = () => {
    clearTimeout(timer.current)
    setDraft(undefined)
    setAction('base')
    setExpanded(false)
    setConfirmDelete(false)
    setError('')
  }
  const choose = (target: Slot) => { slot.current = target; picker.current?.click() }
  const upload = async (file: File) => {
    const target = slot.current
    setBusy(true)
    setError('')
    try {
      const image = await importOutfitImage(file)
      if (!draft) {
        setEditing(false)
        setDraft({ id: `custom:${crypto.randomUUID()}`, name: file.name.replace(/\.[^.]+$/, '') || file.name, base: image, actions: {} })
      } else if (target === 'base') setDraft({ ...draft, base: image })
      else setDraft({ ...draft, actions: { ...draft.actions, [target]: image } })
    } catch { setError(t('wardrobe.invalidImage')) }
    finally { setBusy(false) }
  }
  const preview = (target: Slot) => {
    clearTimeout(timer.current)
    setAction(target)
    setSequence(n => n + 1)
    if (target === 'play' || target === 'land') {
      timer.current = setTimeout(() => setAction('base'), gestureDuration(draft, target))
    }
  }
  const save = async () => {
    if (!draft || !draft.name.trim()) return
    setBusy(true)
    setError('')
    try {
      await writeOutfit({ ...draft, name: draft.name.trim() })
      if (await onSelect(draft.id) === false) return
      close()
    } catch { setError(t('wardrobe.saveFailed')) }
    finally { setBusy(false) }
  }
  const remove = async () => {
    if (!draft) return
    setBusy(true)
    try {
      if (selected?.id === draft.id && await onSelect('original') === false) return
      await writeOutfit(draft.id)
      close()
    } catch { setError(t('wardrobe.saveFailed')) }
    finally { setBusy(false) }
  }

  return <fieldset className={styles.editor} disabled={disabled || busy}>
    <input type="file" hidden ref={picker} accept="image/png,image/webp" aria-label={t('wardrobe.image')}
      onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void upload(file)
      }} />
    {!draft ? <div className={styles.tools}>
      <Button onClick={() => choose('base')}>{t('wardrobe.add')}</Button>
      {selected && <Button variant="ghost" onClick={() => { setEditing(true); setDraft(selected); setError('') }}>{t('wardrobe.edit')}</Button>}
    </div> : <>
      <label className={styles.name}>{t('wardrobe.name')}
        <Input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} />
      </label>
      <div className={styles.previews}>
        <figure><div className={styles.previewArea}>
          <span className={styles.previewDock} style={backplateStyle(draft.id, color, draft.base.accent)}>
            {expanded ? <CustomDockMark /> : <CustomJanusImage key={sequence} outfit={draft} action={action} />}
          </span>
        </div><figcaption>{t('wardrobe.titlebarPreview')}</figcaption></figure>
        <figure><div className={styles.previewArea}><span className={styles.previewPet}>
          <CustomJanusImage key={sequence} outfit={draft} action={action} />
        </span></div><figcaption>{t('wardrobe.desktop')}</figcaption></figure>
        <figure><div className={styles.previewArea}><span className={styles.previewHost}>
          <CustomJanusImage key={sequence} outfit={draft} action={action === 'request' ? 'request' : 'base'} />
        </span></div><figcaption>{t('wardrobe.hostPreview')}</figcaption></figure>
      </div>
      <div className={styles.tools}>
        <Button variant="ghost" onClick={() => choose('base')}>{t('wardrobe.replace')}</Button>
        <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t(expanded ? 'wardrobe.collapsePreview' : 'wardrobe.expandPreview')}
        </Button>
      </div>
      <details><summary>{t('wardrobe.actions')}</summary>
        {OUTFIT_ACTIONS.map(key => {
          const canStop = action === key && (key === 'hover' || key === 'request')
          return <div className={styles.action} key={key} data-outfit-action={key}>
            <span>{t('wardrobe.action.' + key)}</span>
            <Button variant="ghost" onClick={() => choose(key)}>{t(draft.actions[key] ? 'wardrobe.replace' : 'wardrobe.upload')}</Button>
            {draft.actions[key] && <>
              <Button variant="ghost" onClick={() => preview(canStop ? 'base' : key)}>
                {t(canStop ? 'wardrobe.stop' : 'wardrobe.preview')}
              </Button>
              <Button variant="ghost" onClick={() => {
                const actions = { ...draft.actions }
                delete actions[key]
                setDraft({ ...draft, actions })
                preview('base')
              }}>{t('wardrobe.clear')}</Button>
            </>}
          </div>
        })}
      </details>
      <div className={styles.tools}>
        <Button disabled={!draft.name.trim()} onClick={() => void save()}>{t('wardrobe.use')}</Button>
        <Button variant="ghost" onClick={close}>{t('wardrobe.cancel')}</Button>
        {editing && <Button variant="ghost" onClick={() => confirmDelete ? void remove() : setConfirmDelete(true)}>
          {t(confirmDelete ? 'wardrobe.confirmDelete' : 'wardrobe.delete')}
        </Button>}
      </div>
    </>}
    {error && <span role="alert">{error}</span>}
  </fieldset>
}
