import { Button, ScrollArea } from '@janusx/ui'
import { Clock3, FolderOpen, GitBranch, RotateCcw } from 'lucide-react'
import { useWorkspaceStore } from '@/stores/workspace'
import { automationBatches, retryableRuns, type AutomationRun } from '../../../../shared/automations'
import { useI18n } from '@/i18n/useI18n'

export function AutomationTaskHistory({ runs, runId, setRunId, busy, cancel, retry, revision }: { revision: number; retry(batchId: string): void; runs: AutomationRun[]; runId: string | null; setRunId(id: string): void; busy: boolean; cancel(id: string): void }) {
  const { t } = useI18n('common'), current = runs.find(run => run.id === runId) ?? runs[0]
  const projects = useWorkspaceStore(state => state.workspaces)
  const label = ({ snapshot }: AutomationRun) => (projects.find(item => item.id === snapshot.workspaceId)?.name ?? snapshot.workspaceId) + ' / ' + (snapshot.source === 'folder' ? t('automations.folderTarget') : snapshot.branch)
  return <section className="automation-history"><h3>{t('automations.history')}</h3>
    {!runs.length && <p className="automation-history-empty">{t('automations.noRuns')}</p>}
    <ScrollArea className="automation-runs">{automationBatches(runs).map(batch => {
      const first = batch[0], time = new Date(first.startedAt).toLocaleString()
      const retryable = first.batchId ? retryableRuns(batch, runs, revision) : []
      const states = batch.map(run => run.state === 'succeeded' && run.report?.incomplete ? 'incomplete' : run.state)
      return <div className="automation-batch" key={first.batchId ?? first.id}>
        {first.batchId && <div className="automation-batch-summary">
          <strong><Clock3 size={12} />{first.retryOf && t('automations.retryBatch') + ' · '}{time}</strong>
          <div>{[...new Set(states)].map(state => <span key={state} className="automation-status" data-state={state}>{t(`automations.${state}`)} {states.filter(item => item === state).length}</span>)}</div>
        </div>}
        {batch.map((run, index) => <button className="automation-run" aria-pressed={current?.id === run.id} key={run.id} onClick={() => setRunId(run.id)}>
          {run.snapshot.source === 'folder' ? <FolderOpen size={13} /> : first.batchId ? <GitBranch size={13} /> : <Clock3 size={13} />}<span>{first.batchId ? label(run) : time}</span>
          <span className="automation-status" data-state={states[index]}>{t(`automations.${states[index]}`)}</span>
        </button>)}
        {retryable.length > 0 && <Button variant="ghost" className="automation-text-button" disabled={busy} onClick={() => retry(first.batchId!)}><RotateCcw size={12} />{t('automations.retryFailed', { count: retryable.length })}</Button>}
      </div>
    })}</ScrollArea>
    {current && <article className="automation-report"><div className="automation-report-heading"><strong>{(current.batchId || current.snapshot.source === 'folder') && label(current) + ' · '}{t(`automations.${current.state === 'succeeded' && current.report?.incomplete ? 'incomplete' : current.state}`)}</strong>{['running', 'queued'].includes(current.state) && <button className="automation-text-button" disabled={busy} onClick={() => cancel(current.id)}>{t('automations.cancel')}</button>}</div>
      {current.reason && <p>{current.reason.startsWith('branch_unavailable:') ? t('automations.branchUnavailable', { branch: current.snapshot.branch }) : ['no_changes', 'no_file_changes', 'folder_reset_required', 'overlapping', 'missed'].includes(current.reason) ? t(`automations.${current.reason}`) : current.reason}</p>}
      {current.message && <p>{current.message}</p>}
      {current.report?.folder && <>
        {current.report.folder.remaining > 0 && <p className="automation-status" data-state="incomplete">{t('automations.remainingCount', { count: current.report.folder.remaining })}</p>}
        <details className="automation-folder-files">
          <summary>{t('automations.folderCount', { count: current.report.folder.changes.length })}</summary>
          <ScrollArea as="pre" className="automation-file-list">{current.report.folder.changes.map(file => t('automations.change_' + file.kind) + ' · ' + file.path).join('\n')}</ScrollArea>
          <p>{t('automations.excludedCount', { count: current.report.folder.excluded })}</p>
        </details>
      </>}
      {current.snapshot.source !== 'folder' && current.cursor.commit && <code className="automation-commit">{current.cursor.commit.slice(0, 10)}{current.head && ` → ${current.head.slice(0, 10)}`}</code>}
      {current.tasks.map(step => { const kind = current.snapshot.tasks.find(item => item.id === step.id)?.kind ?? 'agent.internal'; return <div className="automation-task-result" key={step.id}><span>{t(kind === 'snapshot' || (kind === 'git' && current.snapshot.source === 'folder') ? 'automations.captureRange' : kind.startsWith('agent.') ? 'automations.reviewTask' : kind === 'command' ? 'automations.checkTask' : `automations.${kind}`)}</span><span className="automation-status" data-state={step.state}>{t(`automations.${step.state}`)}</span></div> })}
      {current.report && <><p>{current.report.summary}</p><div className="automation-coverage"><span>{t('automations.coverage')} · {current.report.coveredFiles.length}/{current.report.files.length}</span><strong>{t(`automations.${current.report.verdict}`)}</strong></div>
        {current.report.skipped.length > 0 && <ScrollArea as="pre">{current.report.skipped.join('\n')}</ScrollArea>}{current.report.checks.map(check => <ScrollArea as="pre" key={check.taskId}>{check.command}: {check.passed ? '✓' : '!'} {check.output}</ScrollArea>)}
        {current.report.findings.map((finding, index) => <div className="automation-finding" key={index} data-severity={finding.severity}><strong>{finding.severity} · {finding.path}:{finding.line}</strong><p>{finding.evidence}</p><p>{finding.suggestion}</p></div>)}
      </>}
    </article>}
  </section>
}
