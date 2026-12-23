import { Check, CircleAlert, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { WorkerReportDocument } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { readWorkerPreview } from '../../../../shared/conversation-capabilities'
import { MarkdownContent } from '../chat/ChatContent'
import styles from './WorkerReportCard.module.css'

export function WorkerReportContent({ document }: { document: WorkerReportDocument }) {
  const { t } = useTranslation('janus')
  const { report, summary } = document
  const question = document.kind === 'question'
  const checkLabel = { passed: t('superagent.checkPassed'), failed: t('superagent.checkFailed'), not_run: t('superagent.checkNotRun'), not_applicable: t('superagent.checkNotApplicable') }
  const questions = report.questions.length > 0 && <section>
    <h3>{t('superagent.reportQuestions')}</h3>
    <ol>{report.questions.map((item, i) => <li key={i}><MarkdownContent content={item} variant="conversation" /></li>)}</ol>
  </section>
  const limitations = <section><h3>{t('superagent.reportLimitations')}</h3>{report.limitations.length
    ? <ul>{report.limitations.map((item, i) => <li key={i}><MarkdownContent content={item} variant="conversation" /></li>)}</ul>
    : <p className={styles.caption}>{t('superagent.reportNoLimitations')}</p>}</section>
  // A report may repeat its one-line conclusion in both completed work and notes.
  // Only remove exact repetitions in the reading view. The original stays intact.
  const completed = report.completed.filter(item => item.trim() !== summary.trim())
  const showNotes = report.details && ![summary, ...report.completed].some(item => item.trim() === report.details.trim())
  const notes = showNotes && <details className={styles.details}>
    <summary>{t('superagent.reportExplanation')}</summary>
    <MarkdownContent content={report.details} variant="conversation" />
  </details>
  const evidence = <>
    {(completed.length > 0 || !report.completed.length) && <section>
      <h3>{t('superagent.reportCompleted')}</h3>
      {completed.length ? <ul>{completed.map((item, i) => <li key={i}><MarkdownContent content={item} variant="conversation" /></li>)}</ul>
        : <p className={styles.caption}>{t('superagent.reportNoCompleted')}</p>}
    </section>}
    <section>
      <h3>{t('superagent.reportChecks')}</h3>
      <ul className={styles.checks}>{report.checks.map((check, i) => {
        const Icon = check.status === 'passed' ? Check : check.status === 'failed' ? CircleAlert : Minus
        return <li key={i}>
          <div className={styles.checkHeading}>
            <span className={styles.badge} data-status={check.status}><Icon size={13} aria-hidden="true" />{checkLabel[check.status]}</span>
            <code>{check.method}</code>
          </div>
          <MarkdownContent content={check.result} variant="conversation" />
          {check.evidence.length > 0 && <ul className={styles.references} aria-label={t('superagent.reportEvidence')}>
            {check.evidence.map((ref, j) => <li key={j}><code>{ref}</code></li>)}
          </ul>}
        </li>
      })}</ul>
      <p className={styles.caption}>{t('superagent.reportEvidenceNotice')}</p>
    </section>
    <section><h3>{t('superagent.reportArtifacts')}</h3>{report.artifacts.length
      ? <ul className={styles.artifacts}>{report.artifacts.map((item, i) => <li key={i}>
        <span>{item.label}</span><code>{readWorkerPreview(item.reference)?.source ?? item.reference}</code>
      </li>)}</ul>
      : <p className={styles.caption}>{t('superagent.reportNoArtifacts')}</p>}</section>
  </>
  return <div className={styles.result}>
    <section className={styles.summary} aria-label={t('superagent.reportConclusion')}>
      <MarkdownContent content={summary} variant="conversation" />
    </section>
    {question ? <>
      {questions}
      {report.limitations.length > 0 && limitations}
      <details className={styles.details}>
        <summary>{t('superagent.reportDetails')}</summary>
        <div className={styles.result}>{evidence}{notes}</div>
      </details>
    </> : <>{evidence}{limitations}{questions}{notes}</>}
  </div>
}
