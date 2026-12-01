import { useState } from 'react'
import { ArrowRight, ChevronDown, Folder, FolderOpen } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { DesignFileIcon } from './DesignHome'
import styles from './DesignPanel.module.css'

export function DesignStart({ page, worktree, busy, onSubmit, onCancel }: {
  page: 'create' | 'import'
  worktree: string
  busy: boolean
  onSubmit: (name: string) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const creating = page === 'create'
  return <div className={styles.content}>
    <header className={styles.heading}><h1>{t('common:design.' + page)}</h1></header>
    <form className={styles.startForm} onSubmit={e => { e.preventDefault(); onSubmit(name.trim()) }}>
      <div className={styles.template}>
        <DesignFileIcon kind={page} />
        <div><strong>{t(creating ? 'common:design.blank' : 'common:design.component')}</strong>
          <p>{t(creating ? 'common:design.blankHelp' : 'common:design.componentHelp')}</p></div>
      </div>
      {creating && <label className={styles.field}>{t('common:design.name')}
        <input autoFocus placeholder={t('common:design.namePlaceholder')} maxLength={100}
          required value={name} onChange={event => setName(event.target.value)} />
      </label>}
      <div className={styles.location}>
        <span>{t('common:design.worktree')}</span>
        <details><summary><Folder />{worktree.split(/[\\/]/).filter(Boolean).pop() ?? worktree}<ChevronDown /></summary>
          <code>{worktree}</code>
        </details>
      </div>
      <p className={styles.hint}>{t(creating ? 'common:design.createHelp' : 'common:design.importHelp')}</p>
      <footer className={styles.footer}>
        <button type="button" className={styles.secondary} onClick={onCancel} disabled={busy}>{t('common:design.cancel')}</button>
        <button type="submit" className={styles.primary} disabled={busy || (creating && !name.trim())}>
          {creating ? t('common:design.createFile') : t('common:design.pickFile')}
          {creating ? <ArrowRight /> : <FolderOpen />}
        </button>
      </footer>
    </form>
  </div>
}
