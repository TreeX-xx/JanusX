import type { CSSProperties } from 'react'
import { FolderOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TerminalPreset } from '@/types'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { JanusIcon } from './ui/JanusIcon'
import codex from '@/assets/wordmarks/codex.svg'
import claude from '@/assets/wordmarks/claude.svg'
import opencode from '@/assets/wordmarks/opencode.svg'
import pi from '@/assets/wordmarks/pi.svg'
import agy from '@/assets/wordmarks/agy.svg'
import dsh from '@/assets/wordmarks/dsh.svg'
import shell from '@/assets/wordmarks/shell.svg'
import janus from '@/assets/wordmarks/janus.svg'
import styles from './ConversationWelcome.module.css'

const terminalWordmarks = {
  codex: { src: codex, width: 346 },
  claude: { src: claude, width: 408 },
  opencode: { src: opencode, width: 556 },
  pi: { src: pi, width: 118 },
  agy: { src: agy, width: 742 },
  dsh: { src: dsh, width: 544 },
  shell: { src: shell, width: 338 },
  janus: { src: janus, width: 350 },
} satisfies Record<TerminalPreset, { src: string; width: number }>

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
  const wordmark = brand === 'janusx' ? null : terminalWordmarks[brand]
  const workspace = workspaceName || workspacePath?.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || workspacePath
  return <section className={styles.welcome} data-conversation-welcome data-brand={brand} data-conversation-loading={wordmark && loading ? '' : undefined} data-loading={loading} data-animate={loading && active}>
    {brand !== 'janusx' && wordmark && <h2 className={styles.terminalHeading}>
      <span className={styles.terminalIcon} aria-hidden="true"><TerminalPresetIcon preset={brand} />{loading && <i className={styles.ring} />}</span>
      <span className={styles.wordmark} role="img" aria-label={engine} style={{
        '--wordmark-image': `url(${JSON.stringify(wordmark.src)})`, '--wordmark-ratio': wordmark.width / 80,
      } as CSSProperties} />
    </h2>}
    <div className={styles.layers}>
      <div data-active={loading} data-conversation-loading={!wordmark && loading ? '' : undefined} aria-hidden={!loading} role={loading ? 'status' : undefined} aria-live={loading ? 'polite' : undefined}>
        {wordmark ? <p><strong>{t('terminal:conversation.starting')}</strong>{' '}{t('terminal:conversation.startingHint')}</p>
          : <><h2>{t('terminal:conversation.starting')}</h2><p>{t('terminal:conversation.startingHint')}</p></>}
      </div>
      <div data-active={!loading} aria-hidden={loading}>
        {!wordmark && <h2>{t('conversationWelcome.title')}</h2>}<p>{t('conversationWelcome.hint')}</p>
      </div>
    </div>
    <div className={styles.context}>
      {brand === 'janusx' && <span className={styles.identity} role="img" aria-label={engine}>
        <span className={styles.icon} aria-hidden="true"><JanusIcon size={14} />{loading && <i className={styles.ring} />}</span>
        {engine}
      </span>}
      <span className={styles.workspace} title={workspacePath} data-welcome-workspace><FolderOpen size={13} aria-hidden="true" /><span>{workspace || t('conversationWelcome.noWorkspace')}</span></span>
    </div>
  </section>
}
