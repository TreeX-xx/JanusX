import { ArrowRight, Braces, ChevronRight, FilePlus2, FileUp, Folder, Globe, Library, MonitorPlay } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { DesignEntry } from '../../../shared/ipc/design'
import { designLabel } from '../../../shared/design/targets'
import styles from './DesignPanel.module.css'

export function DesignFileIcon({ kind }: { kind: 'create' | 'import' | 'projectPage' }) {
  return <span aria-hidden="true" className={styles.actionIcon} data-design-mark={kind}>
    {kind === 'create' ? <FilePlus2 /> : kind === 'import' ? <FileUp /> : <Globe />}
  </span>
}

export function DesignHome({ worktree, items, independentItems, source, title, thumbnail, loading, openPage, select }: {
  worktree: string
  independentItems: DesignEntry[]
  items: DesignEntry[]
  source: string
  title: string
  thumbnail?: string
  loading: boolean
  openPage: (page: 'create' | 'import' | 'projectPage') => void
  select: (path: string) => void
}) {
  const { t, currentLanguage } = useI18n()
  const pathLabel = (source: string) => independentItems.find(item => item.source === source)?.folder ?? designLabel(source)
  return <div className={styles.content}>
    <header className={styles.heading}>
      <h1>{t('common:design.home')}</h1>
      {worktree && <span className={styles.project} title={worktree}><Folder />{worktree.split(/[\\/]/).filter(Boolean).pop()}</span>}
    </header>
    <div className={styles.actions}>
      {(['create', 'import', 'projectPage'] as const).filter(kind => worktree || kind === 'create').map(kind =>
        <button key={kind} className={styles.action} onClick={() => openPage(kind)}>
          <DesignFileIcon kind={kind} />
          <span className={styles.actionCopy}>
            <strong>{t('common:design.' + kind)}</strong>
            <small>{t('common:design.' + kind + 'Summary')}</small>
          </span>
        </button>)}
    </div>
    {source && <section className={styles.section}>
      <h2>{t('common:design.current')}</h2>
      <button className={styles.resume} onClick={() => select(source)}>
        {thumbnail ? <img className={styles.thumbnail} src={thumbnail} alt="" />
          : <span className={styles.monitor} aria-hidden="true"><MonitorPlay /></span>}
        <span className={styles.fileText}><strong>{title}</strong><small title={pathLabel(source)}>{pathLabel(source)}</small></span>
        <span className={styles.resumeLink}>{t('common:design.resume')}<ArrowRight /></span>
      </button>
    </section>}
    {worktree && <section className={styles.section}>
      <h2><Library />{t('common:design.library')}</h2>
      {loading ? <p role="status" className={styles.hint}>{t('common:design.loadingLibrary')}</p>
        : !items.length ? <div className={styles.emptyLibrary}><p>{t('common:design.empty')}</p><small>{t('common:design.hint')}</small></div>
        : <ul className={styles.entries}>{items.map(item => <li key={item.source}>
          <button className={styles.item} onClick={() => select(item.source)}>
            <span className={styles.fileMark} aria-hidden="true"><Braces /></span>
            <span className={styles.fileText}><strong>{item.name}</strong><small>{designLabel(item.source)}</small></span>
            <time dateTime={item.updated} title={new Date(item.updated).toLocaleString(currentLanguage)}>
              {new Date(item.updated).toLocaleDateString(currentLanguage, { month: 'short', day: 'numeric' })}</time>
            <ChevronRight />
          </button>
        </li>)}</ul>}
    </section>}
  </div>
}
