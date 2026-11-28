import { FolderOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TerminalPreset } from '@/types'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { JanusIcon } from './ui/JanusIcon'
import styles from './ConversationWelcome.module.css'

/** Shared welcome geometry; each caller keeps its composer mounted through startup and history. */
export function ConversationWelcome({ brand, workspacePath, workspaceName, loading = false, active = true }: {
  brand: TerminalPreset | 'janusx'
  workspacePath?: string
  workspaceName?: string
  loading?: boolean
  active?: boolean
}) {
  const { t } = useTranslation(['common', 'terminal'])
  const engine = brand === 'janusx' ? 'JanusX' : getTerminalPresetMeta(brand).label
  const workspace = workspaceName || workspacePath?.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || workspacePath
  return <section className={styles.welcome} data-conversation-welcome data-brand={brand} data-loading={loading} data-animate={loading && active}>
    <div className={styles.layers}>
      <div data-active={loading} data-conversation-loading={loading ? '' : undefined} aria-hidden={!loading} role={loading ? 'status' : undefined} aria-live={loading ? 'polite' : undefined}>
        <h2>{t('terminal:conversation.starting')}</h2><p>{t('terminal:conversation.startingHint')}</p>
      </div>
      <div data-active={!loading} aria-hidden={loading}>
        <h2>{t('conversationWelcome.title')}</h2><p>{t('conversationWelcome.hint')}</p>
      </div>
    </div>
    <div className={styles.context}>
      <span className={styles.identity} role="img" aria-label={engine}>
        <span className={styles.icon} aria-hidden="true">{brand === 'janusx' ? <JanusIcon size={14} /> : <TerminalPresetIcon preset={brand} />}{loading && <i className={styles.ring} />}</span>
        {engine}
      </span>
      <span className={styles.workspace} title={workspacePath} data-welcome-workspace><FolderOpen size={13} aria-hidden="true" /><span>{workspace || t('conversationWelcome.noWorkspace')}</span></span>
    </div>
  </section>
}
