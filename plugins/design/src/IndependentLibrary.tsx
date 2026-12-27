import { Folder, FolderOpen } from 'lucide-react'
import { useI18n } from './client'
import type { DesignEntry } from '../../../src/shared/ipc/design'
import { DesignGallery } from './DesignGallery'
import styles from './DesignPanel.module.css'

export function IndependentLibrary({ items, busy, select, register, remove }: {
  items: DesignEntry[]; busy: boolean; select: (source: string) => void; register: () => void; remove: (source: string) => void
}) {
  const { t } = useI18n()
  return <section className={styles.section} aria-label={t('common:design.independent')}>
    <div className={styles.sectionHeading}>
      <h2><Folder />{t('common:design.independent')}</h2>
      <button type="button" className={styles.openFolder} disabled={busy} onClick={register}><FolderOpen />{t('common:design.openFolder')}</button>
    </div>
    {items.length > 0 && <DesignGallery independent items={items} busy={busy} select={select} remove={remove} />}
  </section>
}
