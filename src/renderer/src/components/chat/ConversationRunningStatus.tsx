import { useTranslation } from 'react-i18next'
import { ConversationDuration } from '../ConversationDuration'
import styles from './ConversationRunningStatus.module.css'

export function ConversationRunningStatus({ activity, startedAt }: { activity?: string; startedAt?: number }) {
  const { t } = useTranslation('terminal')
  return <div className={styles.status} role="status" data-conversation-running>
    <span className={styles.dot} aria-hidden="true" />
    <span className={styles.activity} title={activity}>{activity
      ? t('conversation.runningActivity', { activity })
      : t('conversation.turnRunning')}</span>
    {startedAt !== undefined && <><span aria-hidden="true">·</span><ConversationDuration startedAt={startedAt} /></>}
  </div>
}
