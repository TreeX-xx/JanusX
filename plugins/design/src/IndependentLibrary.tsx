import { Folder, FolderOpen, Trash2 } from 'lucide-react'
import { useI18n } from './client'
import type { DesignEntry } from '../../../src/shared/ipc/design'
import styles from './DesignPanel.module.css'

export function IndependentLibrary({ items, busy, select, register, remove }: {
  items: DesignEntry[]; busy: boolean; select: (source: string) => void; register: () => void; remove: (source: string) => void
}) {
  const { t } = useI18n()
  return <section className={styles.section} aria-label={t('common:design.independent')}>
    <h2><Folder />{t('common:design.independent')}</h2>
    {items.length > 0 && <ul className={styles.entries}>{items.map(item => <li key={item.source}>
      <button className={styles.item} onClick={() => select(item.source)}>
        <span className={styles.fileMark} aria-hidden="true"><Folder /></span>
        <span className={styles.fileText}><strong>{item.name}</strong><small title={item.folder}>{item.folder}</small></span>
      </button>
      <button className={styles.icon} disabled={busy} title={t('common:design.remove')} aria-label={t('common:design.forgetIndependent', { name: item.name })}
        onClick={() => remove(item.source)}><Trash2 /></button>
    </li>)}</ul>}
    <button type="button" className={styles.openFolder} disabled={busy} onClick={register}><FolderOpen />{t('common:design.openFolder')}</button>
  </section>
}
