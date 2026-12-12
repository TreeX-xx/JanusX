import { useEffect, useState } from 'react'
import { ArrowRight, ChevronDown, Folder, FolderGit2, FolderOpen, PenTool } from 'lucide-react'
import { designApi, useI18n } from './client'
import { designDestination } from '../../../src/shared/design/standalone'
import { DesignFormHeading } from './DesignActionMark'
import { DesignSelect } from './DesignSelect'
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
    designApi.independentParent(false).then(value => { if (current && value) setParent(value) }).catch(error => { if (current) onError(error) })
    return () => { current = false }
  }, [creating, independent, parent, onError])
  async function chooseParent() {
    try {
      const selected = await designApi.independentParent(true)
      if (selected) setParent(selected)
    } catch (error) { onError(error) }
  }
  return <div className={styles.formPage}>
    <DesignFormHeading kind={page} />
    <form className={styles.startForm} onSubmit={e => { e.preventDefault(); onSubmit(name.trim(), creating && independent ? parent : undefined) }}>
      {creating && <label className={styles.field}>{t('common:design.name')}
        <input autoFocus placeholder={t('common:design.namePlaceholder')} maxLength={100}
          required value={name} onChange={event => setName(event.target.value)} />
      </label>}
      {creating && worktree && <DesignSelect label={t('common:design.place')} disabled={busy}
        value={independent ? 'independent' : 'project'} onChange={value => setIndependent(value === 'independent')}
        options={[
          { value: 'project', label: t('common:design.worktree'), icon: <FolderGit2 aria-hidden /> },
          { value: 'independent', label: t('common:design.independentOption'), icon: <PenTool aria-hidden /> },
        ]} />}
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
