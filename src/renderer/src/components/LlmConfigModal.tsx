import { ScrollArea } from '@janusx/ui'
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import styles from './LlmConfigModal.module.css'
import { ModalCloseButton } from './ModalCloseButton'
import { CliSyncSection } from './CliSyncSection'
import { getLlmRuntimeStatus } from '@/services/llm'
import { useI18n } from '@/i18n/useI18n'

interface LlmConfigModalProps {
  isOpen?: boolean
  onClose?: () => void
  embedded?: boolean
}

export function LlmConfigModal({ isOpen = false, onClose, embedded = false }: LlmConfigModalProps) {
  const { t } = useI18n('llm')
  const [syncFailed, setSyncFailed] = useState(false)
  useEffect(() => {
    if (!isOpen && !embedded) return
    let active = true
    void getLlmRuntimeStatus().then(({ profileSync }) => {
      if (active) setSyncFailed(profileSync.state === 'failed')
    }).catch(() => {}) // The settings form handles configuration read failures.
    return () => { active = false }
  }, [isOpen, embedded])

  if (!isOpen && !embedded) return null

  const panel = (
    <div className={`${styles.llmConfigPanel} ${embedded ? styles.embeddedPanel : ''}`}>
      {!embedded && (
        <div className={styles.configHeader}>
          <div className={styles.configTitle}>
            <i className={styles.statusDot}></i>
            {t('llm:title.label')} <span className={styles.titleMeta}>{t('llm:title.meta')}</span>
          </div>
          {onClose && <ModalCloseButton onClose={() => { onClose() }} />}
        </div>
      )}

      <ScrollArea className={styles.configBody}>
        {syncFailed && <p role="alert">{t('llm:runtime.failed')}</p>}
        <CliSyncSection />
      </ScrollArea>
    </div>
  )

  if (embedded) {
    return (
      <div className={styles.embeddedRoot} data-jx-settings-layout="wide">
        {panel}
      </div>
    )
  }

  return createPortal(
    <div className={`${styles.modalBackdrop} ${isOpen ? styles.show : ''}`}>
      {panel}
    </div>,
    document.body,
  )
}
