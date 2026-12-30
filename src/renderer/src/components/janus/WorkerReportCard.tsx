// weave:agent-superagent-worker-results
import { Button } from '@janusx/ui'
import { ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './SuperAgentBoard.module.css'

/** The persisted message remains available to the coordinator. Render only
 * its work identity and status, even for legacy or malformed payloads. */
export function WorkerReportMessage({ content, reportId, workspaceId }: { content: string; reportId?: string; workspaceId?: string }) {
  const { t } = useTranslation('janus')
  const presentation = useSuperAgentPresentation()
  const source = reportId ? presentation?.reportSource(reportId, workspaceId) : undefined
  const heading = content.split('\n', 1)[0]
  const prefix = ['Worker 报告', 'Worker report', t('superagent.report')].find(label => heading.startsWith(label + ' · '))
  const title = source?.title ?? (prefix ? heading.slice(prefix.length + 3) : '')
  const status = source?.kind === 'question' ? t('superagent.reportQuestion') : source?.kind === 'failure'
    ? t('superagent.reportFailure') : source?.kind === 'ready' ? t('board.delivered') : t('board.updated')
  return <div className={styles.receipt} data-worker-receipt="">
    <span>{title && title + ' · '}{status}</span>
    {source && <Button variant="plain" onClick={() => presentation?.focusWork(source.workspaceId, source.workId)}>
      {t('board.showCard')}<ArrowUpRight size={13} /></Button>}
  </div>
}
