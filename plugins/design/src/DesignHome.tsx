import { Button } from '@janusx/ui'
import { ArrowRight, Braces, ChevronRight, Folder, History, Library, MonitorPlay, Trash2 } from 'lucide-react'
import { useI18n } from './client'
import type { DesignEntry } from '../../../src/shared/ipc/design'
import { isStandalone } from '../../../src/shared/design/standalone'
import { designLabel, isProjectPage } from '../../../src/shared/design/targets'
import { DesignActionMark, type DesignAction } from './DesignActionMark'
import { IndependentLibrary } from './IndependentLibrary'
import styles from './DesignPanel.module.css'

export function DesignHome({ worktree, items, independentItems, source, recent, title, thumbnail, loading, busy, openPage, select, remove, registerFolder, forgetFolder }: {
  worktree: string
  independentItems: DesignEntry[]
  items: DesignEntry[]
  source: string
  recent: string[]
  title: string
  thumbnail?: string
  loading: boolean
  busy: boolean
  openPage: (page: DesignAction) => void
  select: (path: string) => void
  remove: (path: string) => void
  registerFolder: () => void
  forgetFolder: (path: string) => void
}) {
  const { t, currentLanguage } = useI18n()
  const earlier = recent.filter(path => path !== source && (!isStandalone(path) || independentItems.some(item => item.source === path)))
  const pathLabel = (source: string) => independentItems.find(item => item.source === source)?.folder ?? designLabel(source)
  return <div className={styles.content}>
    <header className={styles.heading}>
      <h1 aria-label={t('common:design.home')}>{t('common:design.title')}</h1>
      {worktree && <span className={styles.project} title={worktree}><Folder /><span>{worktree.split(/[\\/]/).filter(Boolean).pop()}</span></span>}
      <Button variant="plain" className={styles.create} onClick={() => openPage('create')} title={t('common:design.createSummary')}>
        <DesignActionMark kind="create" />{t('common:design.create')}
      </Button>
    </header>
    {source && <button className={styles.resume} onClick={() => select(source)}>
      <span className={styles.cover}>
        {thumbnail ? <img src={thumbnail} alt="" /> : <MonitorPlay aria-hidden="true" />}
      </span>
      <span className={styles.resumeCopy}>
        <span className={styles.recentLabel}><History />{t('common:design.recent')}</span>
        <span className={styles.fileText}><strong>{title}</strong><small title={pathLabel(source)}>{pathLabel(source)}</small></span>
        <span className={styles.resumeLink}>{t('common:design.resume')}<ArrowRight /></span>
      </span>
    </button>}
    {worktree && <div className={styles.actions}>
      {(['import', 'projectPage'] as const).map(kind =>
        <button key={kind} className={styles.action} title={t('common:design.' + kind + 'Summary')} onClick={() => openPage(kind)}>
          <DesignActionMark kind={kind} />{t('common:design.' + kind)}
        </button>)}
    </div>}
    {earlier.length > 0 && <section className={styles.section}>
      <h2><History />{t('common:design.recent')}</h2>
      <ul className={styles.entries} aria-label={t('common:design.recent')}>
        {earlier.map(path => <li key={path}>
          <button className={styles.item} onClick={() => select(path)}>
            <span className={styles.fileText}>
              <strong>{independentItems.find(item => item.source === path)?.name ?? items.find(item => item.source === path)?.name ?? (isProjectPage(path) ? designLabel(path) : path.split('/').pop()?.replace(/\.(jsx|tsx|vue|html?)$/i, ''))}</strong>
              <small title={pathLabel(path)}>{pathLabel(path)}</small>
            </span>
            <ChevronRight />
          </button>
        </li>)}
      </ul>
    </section>}
    <div className={styles.libraries}>
      {worktree && <section className={styles.section}>
        <h2><Library />{t('common:design.library')}</h2>
        {loading ? <p role="status" className={styles.hint}>{t('common:design.loadingLibrary')}</p>
          : !items.length ? <div className={styles.emptyLibrary}><Library aria-hidden="true" /><p>{t('common:design.empty')}</p><small>{t('common:design.hint')}</small></div>
          : <ul className={styles.entries} aria-label={t('common:design.library')}>{items.map(item => <li key={item.source}>
            <button className={styles.item} onClick={() => select(item.source)}>
              <span className={styles.fileMark} aria-hidden="true"><Braces /></span>
              <span className={styles.fileText}><strong>{item.name}</strong><small>{designLabel(item.source)}</small></span>
              <time dateTime={item.updated} title={new Date(item.updated).toLocaleString(currentLanguage)}>
                {new Date(item.updated).toLocaleDateString(currentLanguage, { month: 'short', day: 'numeric' })}</time>
            </button>
            <button className={styles.icon} aria-label={t('common:design.removeNamed', { name: item.name })}
              title={t('common:design.removeHint')} disabled={busy} onClick={() => remove(item.source)}><Trash2 /></button>
          </li>)}</ul>}
      </section>}
      <IndependentLibrary items={independentItems} busy={busy} select={select} register={registerFolder} remove={forgetFolder} />
    </div>
  </div>
}
