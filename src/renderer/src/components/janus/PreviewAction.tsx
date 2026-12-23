import { Button } from '@janusx/ui'
import { ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DesignIcon } from '@/design/DesignIcon'
import type { PreviewChoice } from '@/design/resolve-preview'
import styles from './PreviewAction.module.css'

export function PreviewAction({ item, open, detail, image }: {
  item: PreviewChoice; open(): void; detail?: boolean; image?: string
}) {
  const { t } = useTranslation('terminal')
  const path = detail && [item.target.branch || item.target.worktree, item.source].filter(Boolean).join(' · ')
  return <Button variant="plain" type="button" className={styles.action} onClick={open}
    title={path ? item.label + '\n' + path : item.label}
    aria-label={[t('conversation.capabilities.openPreview'), item.label, detail && item.source].filter(Boolean).join(' · ')}>
    {image && <img className={styles.capture} src={image} alt="" loading="lazy" />}
    <span className={styles.caption}>
      <DesignIcon size={17} aria-hidden="true" />
      <span className={styles.label}>
        <span>{item.label}</span>
        {path && <small>{path}</small>}
      </span>
      <ArrowUpRight size={15} aria-hidden="true" />
    </span>
  </Button>
}
