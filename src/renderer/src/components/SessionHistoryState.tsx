import type { ReactNode } from 'react'
import { Button } from '@janusx/ui'
import { Archive, MessagesSquare, Search } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import styles from './SessionPanel.module.css'

export function SessionListSkeleton({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n('terminal')
  return <div className={styles.skeleton} role="status" aria-label={t('agentSession.loading')} data-compact={compact || undefined}>
    {Array.from({ length: compact ? 1 : 3 }, (_, i) => <div key={i} aria-hidden="true" className={styles.skeletonRow}>
      <span /><span /><span />
    </div>)}
  </div>
}

export function SessionEmptyState({ search, archived, counts, onClear, onBrowse }: {
  search: boolean
  archived: boolean
  counts: { all: number; archived: number } | null
  onClear: () => void
  onBrowse: (archived: boolean) => void
}) {
  const { t } = useI18n('terminal')
  const Icon = search ? Search : archived ? Archive : MessagesSquare
  const elsewhere = counts && (counts.all > 0 || counts.archived > 0)
  return <div className={styles.emptyState}>
    <div role="status">
      <span className={styles.emptyIcon}><Icon size={23} strokeWidth={1.5} aria-hidden="true" /></span>
      <h3>{t(search ? 'agentSession.noMatches' : archived ? 'agentSession.emptyArchive' : 'agentSession.empty')}</h3>
      <p>{search ? t('agentSession.searchHint') : elsewhere ? t('agentSession.scopeEmptyCounts', counts) : t(archived ? 'agentSession.archiveHint' : 'agentSession.emptyHint')}</p>
    </div>
    {search ? <Button size="small" onClick={onClear}>{t('agentSession.clearSearch')}</Button>
      : elsewhere && <Button size="small" onClick={() => onBrowse(!counts.all)}>
        {t(counts.all ? 'agentSession.browseAll' : 'agentSession.browseArchive')}
      </Button>}
  </div>
}

export function SessionTurnsEmpty({ compact, children }: { compact?: boolean; children?: ReactNode }) {
  const { t } = useI18n('terminal')
  return <div className={styles.turnsEmpty} data-compact={compact || undefined}>
    <span className={styles.emptyThread} aria-hidden="true"><i /><i /></span>
    <p role="status">{t('agentSession.noTurns')}</p>
    {children}
  </div>
}
