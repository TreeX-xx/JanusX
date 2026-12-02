import { useTranslation } from 'react-i18next'
import type { AgyNativeUsage } from '../../../shared/conversation-display'
import styles from './AgentSessionPane.module.css'

export function AgyUsageNotice({ usage }: { usage: AgyNativeUsage }) {
  const { t, i18n } = useTranslation('terminal')
  const time = (date: string | number) => new Date(date).toLocaleString(i18n.language)
  const usd = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })
  return <div className={styles.notice}>
    <p>{usage.plan && usage.plan + ' · '}{t('conversation.agyObserved', { time: time(usage.observedAt) })}</p>
    {usage.buckets.map(bucket => <p key={bucket.id}>{t('conversation.agyQuota', {
      bucket: bucket.id, remaining: bucket.fraction === undefined ? String(bucket.amount) : (bucket.fraction * 100).toFixed(0) + '%',
    })}{bucket.reset && ' · ' + time(bucket.reset)}</p>)}
    {usage.cost && <p>{t(usage.cost.estimated ? 'conversation.agyEstimatedCost' : 'conversation.agyCost', { amount: usd.format(usage.cost.totalUsd) })}
      {Boolean(usage.cost.subagentUsd) && ' · ' + t('conversation.agySubagentCost', { amount: usd.format(usage.cost.subagentUsd!) })}</p>}
  </div>
}
