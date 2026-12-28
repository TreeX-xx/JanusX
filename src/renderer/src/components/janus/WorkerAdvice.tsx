// weave:agent-superagent-advice
import { useWorkflowDraft } from './WorkflowDrafts'
import { useTranslation } from 'react-i18next'
import { Button } from '@janusx/ui'
import { Lightbulb } from 'lucide-react'
import { adviceEvents, type WorkerAdvice } from '../../../../shared/worker-advice'
import type { WorkView } from './useSuperAgentWorkFeed'
import styles from './WorkerAdvice.module.css'

export function adviceFor(view: WorkView, target: 'question' | 'issue', requestId?: string | number) {
  if (!view.advice?.length || view.operation) return
  const { work, reports, deliveries } = view.detail
  const report = reports.find(row => row.id === work.latestReportId)
  const inputId = deliveries.filter(row => row.status !== 'cancelled').at(-1)?.inputId
  const events = adviceEvents({ work, report, inputId, worker: view.worker, schedule: view.schedule, workflow: view.workflow })
  return view.advice.find(row => row.requestId === requestId && (row.kind === 'question') === (target === 'question') &&
    events.some(event => event.key === row.key))
}

export function AdvicePanel({ advice, fill }: { advice?: WorkerAdvice; fill?(draft: string): void }) {
  const { t } = useTranslation('janus')
  const [hidden, setHidden] = useWorkflowDraft(advice && 'advice/' + advice.key, false)
  if (!advice || hidden) return null
  if (advice.status !== 'ready') return <div className={styles.notice} role="status" data-advice={advice.status}>
    {t(advice.status === 'thinking' ? 'superagent.advice.thinking' : 'superagent.advice.unavailable')}
  </div>
  const { reason, suggestion, draft, sources } = advice.result
  return <aside key={advice.key} className={styles.panel} aria-label={t('superagent.advice.title')} data-advice={advice.kind}>
    <div className={styles.heading}>
      <Lightbulb size={14} aria-hidden="true" /><strong>{t('superagent.advice.title')}</strong>
      <Button type="button" variant="plain" size="small" onClick={() => setHidden(true)}>{t('superagent.advice.dismiss')}</Button>
    </div>
    <p>{suggestion}</p>
    <p className={styles.reason}>{reason}</p>
    <details><summary>{t('superagent.advice.basis')}</summary>
      {sources.map((source, index) => <div className={styles.source} key={index}>
        <strong>{t(`superagent.advice.source.${source.kind}`)}</strong><p>{source.text}</p>
      </div>)}
    </details>
    {advice.kind === 'question' && draft && <div className={styles.draft}>
      <strong>{t('superagent.advice.draft')}</strong>
      <p>{draft}</p>
      {fill && <Button type="button" variant="plain" size="small" onClick={() => fill(draft)}>{t('superagent.advice.fill')}</Button>}
    </div>}
  </aside>
}
