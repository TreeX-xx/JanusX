import { Braces, Globe, PenTool } from 'lucide-react'
import { useI18n } from './client'
import styles from './DesignPanel.module.css'

export type DesignAction = 'create' | 'import' | 'projectPage'

export function DesignActionMark({ kind }: { kind: DesignAction }) {
  const Icon = { create: PenTool, import: Braces, projectPage: Globe }[kind]
  return <span className={styles.actionMark} data-design-mark={kind} aria-hidden="true">
    <span className={styles.miniature}><Icon /></span>
  </span>
}

export function DesignFormHeading({ kind }: { kind: DesignAction }) {
  const { t } = useI18n()
  const description = { create: 'blankHelp', import: 'componentHelp', projectPage: 'projectPageSummary' }[kind]
  return <header className={styles.formHeading}>
    <DesignActionMark kind={kind} />
    <div><h1>{t('common:design.' + kind)}</h1><p>{t('common:design.' + description)}</p></div>
  </header>
}
