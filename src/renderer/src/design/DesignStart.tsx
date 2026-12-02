import { useEffect, useState } from 'react'
import { ArrowRight, ChevronDown, Folder, FolderOpen } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { designDestination } from '../../../shared/design/standalone'
import { DesignFileIcon } from './DesignHome'
import styles from './DesignPanel.module.css'

export function DesignStart({ page, worktree, busy, onSubmit, onCancel, onError }: {
  page: 'create' | 'import'
  worktree: string
  busy: boolean
  onSubmit: (name: string, parent?: string) => void
  onError: (error: unknown) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const creating = page === 'create'
  const [independent, setIndependent] = useState(!worktree)
  const [parent, setParent] = useState('')
  useEffect(() => {
    if (!creating || !independent || parent) return
    let current = true
    window.electron.design!.independentParent(false).then(value => { if (current && value) setParent(value) }).catch(error => { if (current) onError(error) })
    return () => { current = false }
  }, [creating, independent, parent, onError])
  async function chooseParent() {
    try {
      const selected = await window.electron.design!.independentParent(true)
      if (selected) setParent(selected)
    } catch (error) { onError(error) }
  }
  return <div className={styles.content}>
    <header className={styles.heading}><h1>{t('common:design.' + page)}</h1></header>
    <form className={styles.startForm} onSubmit={e => { e.preventDefault(); onSubmit(name.trim(), creating && independent ? parent : undefined) }}>
      {creating && worktree && <label className={styles.field}>{t('common:design.place')}
        <select value={independent ? 'independent' : 'project'} onChange={e => setIndependent(e.target.value === 'independent')}>
          <option value="project">{t('common:design.worktree')}</option><option value="independent">{t('common:design.independentOption')}</option>
        </select></label>}
      <div className={styles.template}>
        <DesignFileIcon kind={page} />
        <div><strong>{t(creating ? 'common:design.blank' : 'common:design.component')}</strong>
          <p>{t(creating ? 'common:design.blankHelp' : 'common:design.componentHelp')}</p></div>
      </div>
      {creating && <label className={styles.field}>{t('common:design.name')}
        <input autoFocus placeholder={t('common:design.namePlaceholder')} maxLength={100}
          required value={name} onChange={event => setName(event.target.value)} />
      </label>}
      {creating && independent ? <div className={styles.location}>
        <span>{t('common:design.destination')}</span>
        <output>{parent && (name.trim() ? designDestination(parent, name) : parent)}</output>
        <button type="button" className={styles.secondary} disabled={busy} onClick={() => void chooseParent()}><FolderOpen />{t('common:design.changeFolder')}</button>
      </div> : <div className={styles.location}>
        <span>{t('common:design.worktree')}</span>
        <details><summary><Folder />{worktree.split(/[\\/]/).filter(Boolean).pop() ?? worktree}<ChevronDown /></summary>
          <code>{worktree}</code>
        </details>
      </div>}
      <p className={styles.hint}>{t(creating && independent ? 'common:design.independentHelp' : creating ? 'common:design.createHelp' : 'common:design.importHelp')}</p>
      <footer className={styles.footer}>
        <button type="button" className={styles.secondary} onClick={onCancel} disabled={busy}>{t('common:design.cancel')}</button>
        <button type="submit" className={styles.primary} disabled={busy || (creating && (!name.trim() || (independent && !parent)))}>
          {t(creating && independent ? 'common:design.createIndependent' : creating ? 'common:design.createFile' : 'common:design.pickFile')}
          {creating ? <ArrowRight /> : <FolderOpen />}
        </button>
      </footer>
    </form>
  </div>
}
