import { Eye } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { type PreviewChoice } from '@/design/resolve-preview'
import styles from './PreviewAction.module.css'

export function PreviewAction({ item, open, detail }: { item: PreviewChoice; open(): void; detail?: boolean }) {
  const { t } = useTranslation('terminal')
  return <div className={styles.row}>
    <span className={styles.label}>{item.label}{detail && <small>{item.target.branch || item.target.worktree} · {item.source}</small>}</span>
    <button type="button" className={styles.action} onClick={open} aria-label={[t('conversation.capabilities.openPreview'), item.label, detail && item.source].filter(Boolean).join(' · ')}>
      <Eye size={14} aria-hidden="true" />{t('conversation.capabilities.openPreview')}
    </button>
  </div>
}
