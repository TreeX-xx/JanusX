// weave:agent-superagent-continuity
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApprovalOptions } from './SuperAgentApproval'
import { useTranslation } from 'react-i18next'
import { Button } from '@janusx/ui'
import { AlertCircle, ArrowRight, Check, ChevronDown, ChevronRight, Folder, GitBranch, History, Info, ListChecks, Pencil, RefreshCw, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import { canRestrictGroup, type WorkGroup, type WorkGroupControl, type WorkStep, type WorkVersion, type WorkMaterial } from '../../../../shared/work-continuity'
import { useSuperAgentWorkspaceIds, useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './WorkContinuity.module.css'
import card from './PlanCard.module.css'

export function useWorkGroups() {
  const projects = useSuperAgentWorkspaceIds(useSuperAgentWorkspaces())
  const [rows, setRows] = useState<WorkGroup[]>([])
  const [error, setError] = useState('')
  const api = window.electron.superAgent
  useEffect(() => {
    if (!api?.workGroups || !projects.length) return
    let disposed = false, version = 0, active = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = async () => {
      const pending = ++version
      try {
        const next = await api.workGroups()
        if (!disposed && pending === version) {
          active = next.some(group => group.state === 'running')
          setRows(next)
          setError('')
        }
      } catch (reason) {
        if (!disposed && pending === version) { setRows([]); setError(String(reason)) }
      }
    }
    const refresh = () => {
      if (!timer) timer = setTimeout(() => { timer = undefined; void update() }, 80)
    }
    const stop = api.onWorkGroupsChanged?.(refresh)
    const off = api.onScheduleChanged?.(() => { if (active) refresh() })
    void update()
    return () => { disposed = true; clearTimeout(timer); stop?.(); off?.() }
  }, [api, projects])
  const groups = useMemo(() => rows.filter(g => g.steps.every(n => projects.includes(n.workspaceId)
    && (!n.source || projects.includes(n.source.workspaceId)))), [rows, projects])
  return { groups, error }
}

export function Version({ value }: { value: WorkVersion }) {
  const { t } = useTranslation('janus')
  return <span className={styles.version} title={value.path + ' · ' + value.head}>
    <GitBranch size={13} aria-hidden="true" />{value.branch} <code>{value.head.slice(0, 8)}</code>
    {value.dirty && <span>{t('continuity.uncommitted')}</span>}
  </span>
}

function Environment({ node, project }: { node: WorkStep; project: string }) {
  const { t } = useTranslation('janus')
  const version = node.result?.version ?? node.target
  return <details className={styles.environment}>
    <summary title={t('continuity.checkout')}>
      <span className={card.leading}><Folder size={15} aria-hidden="true" /></span><b>{project}</b>
      <GitBranch size={13} aria-hidden="true" /><span>{version.branch}</span>
      {version.dirty && <span className={styles.dirty}>{t('continuity.uncommitted')}</span>}
      <ChevronDown size={13} aria-hidden="true" />
    </summary>
    <div className={styles.path}>{version.path} · <code>{version.head.slice(0, 8)}</code></div>
  </details>
}

function engine(node: WorkStep) {
  return node.workerBackend === 'claude' ? 'Claude' : 'Codex'
}

function Step({ node, project, index, after, linked, proposal, shared, commonMode, commonEngine, commonReference, sequential }: {
  node: WorkStep; project: string; index: number; after: number[]; linked: boolean
  proposal: boolean; shared: boolean; commonMode: boolean; commonEngine: boolean; commonReference: boolean; sequential: boolean
}) {
  const { t } = useTranslation('janus')
  const ui = useSuperAgentPresentation()
  const result = node.result
  const warning = ['unknown', 'blocked', 'stale'].includes(node.state)
  const locate = ui && (node.workId || node.source) && <Button variant="plain" className={styles.locate} onClick={() =>
    node.workId ? ui.focusWork(node.workspaceId, node.workId) : ui.focusWork(node.source!.workspaceId, node.source!.workId)}>
    {t('continuity.locate')}<ArrowRight size={13} aria-hidden="true" />
  </Button>
  const historical = node.action === 'reference'
  const title = <>
    <span className={styles.number}>{node.state === 'done' ? <Check size={14} /> : <span>{index + 1}</span>}</span>
    <span className={styles.stepName}>{node.title}</span>
    {!proposal && <span className={styles.status} data-warning={warning}>
      {warning && <TriangleAlert size={13} aria-hidden="true" />}
      {node.stopReason === 'closed' ? t('superagent.phase.closed')
        : node.queuePosition ? t('superagent.queue.position', { position: node.queuePosition })
        : node.schedule ? t('superagent.phase.' + node.schedule) : t('continuity.state.' + node.state)}
    </span>}
  </>
  return <li className={styles.step} data-step-state={node.state} data-linked={linked}>
    {node.goal !== node.title || node.source || node.background
      ? <details className={styles.stepDetails}>
        <summary className={styles.stepTitle} title={t('continuity.stepDetails')}>{title}<ChevronRight size={15} /></summary>
        <div className={styles.detailPanel}>
          {node.goal !== node.title && <p>{node.goal}</p>}
          {node.source && <div className={styles.source}>
            <span>{t(historical ? 'continuity.action.reference' : 'continuity.basedOn')} · {node.source.title}</span>
            {proposal && locate}
          </div>}
          {node.background && <SharedHistory value={node.background} />}
        </div>
      </details>
      : <div className={styles.stepTitle}>{title}</div>}
    <div className={styles.stepInfo}>
      {(!proposal || (!commonReference && node.action !== 'new')) && <span>{t('continuity.action.' + node.action)}</span>}
      {!commonEngine && <span>{engine(node)}</span>}
      {!commonMode && <span>{t(node.accessMode === 'read-only' ? 'continuity.readOnly' : 'continuity.writable')}</span>}
      {!sequential && after.length > 0 && <span>{t('continuity.afterSteps', { steps: after.join(', ') })}</span>}
      {!after.length && index > 0 && <span>{t('continuity.independent')}</span>}
      {!proposal && locate}
    </div>
    <div className={styles.stepBody}>
      {!shared && <Environment node={node} project={project} />}
      {node.outputs.length > 0 && !result && <div>{t('continuity.outputs')} · {node.outputs.join(', ')}</div>}
      {node.diagnostic && <p className={styles.issue}>{node.diagnostic}</p>}
      {result && <>
        <p>{result.summary}</p>
        {result.checks.map((check, i) => <div key={i} className={styles.meta}>{check}</div>)}
        {result.limitations.map((item, i) => <div key={i} className={styles.issue}>{item}</div>)}
        {result.artifacts.map(file => <div key={file.path} className={styles.meta}>
          <b>{file.path}</b> · {file.bytes} B<div>SHA-256 <code>{file.sha256}</code></div>
        </div>)}
      </>}
    </div>
  </li>
}

function Review({ group }: { group: WorkGroup }) {
  const { t } = useTranslation('janus')
  const review = group.review
  if (!review) return null
  const replaced = review.changes.some(change => change.reason === 'identity')
  return <div className={styles.notice} data-changed={review.required} role={review.required ? 'alert' : 'status'}>
    {review.required ? <TriangleAlert size={17} /> : <Check size={17} />}
    <div>
      <strong>{t(replaced ? 'continuity.change.identity' : !review.required ? 'continuity.refreshed'
        : review.changes.length === 1 ? 'continuity.change.' + review.changes[0].reason : 'continuity.multipleChanges')}</strong>
      <p>{t(replaced ? 'continuity.replacedHint' : review.required ? 'continuity.changeHint' : 'continuity.refreshedHint')}</p>
      {review.changes.map(({ key, before, after, files, reason }) => <details key={key} className={styles.changeDetails}>
        <summary>{review.changes.length > 1 && before.path + ' · '}{t('continuity.compare')}</summary>
        <div className={styles.path}>{before.path}</div>
        {reason !== 'identity' && <>
          {reason !== 'files' && <div>{before.branch} <code>{before.head.slice(0, 8)}</code> → {after.branch} <code>{after.head.slice(0, 8)}</code></div>}
          {!!files.length && <>
            <div>{t('continuity.fileBasis', { head: before.head.slice(0, 8) })}</div>
            {files.map(file => <div className={styles.path} key={file}>{file}</div>)}
          </>}
        </>}
      </details>)}
    </div>
  </div>
}

function SharedHistory({ value }: { value: WorkMaterial }) {
  const { t } = useTranslation('janus')
  const rows = [
    ['goal', value.goal && value.goal !== value.instruction?.text ? [value.goal] : []],
    ['instruction', value.instruction ? [value.instruction.text] : []],
    ['supplements', value.recent?.map(r => r.text)],
    ['constraints', value.constraints],
    ['lastReport', value.lastReport ? [value.lastReport] : []],
    ['completed', value.completed],
    ['checks', value.checks?.map(([method, status]) => method + ' · ' + status)],
    ['limitations', value.limitations],
    ['changes', value.currentChanges],
  ] as const
  return <details className={styles.evidence}>
    <summary>{t('continuity.context')}</summary>
    <div className={styles.material}>
      <b>{value.title}</b> {value.version && <code>{value.version.slice(0, 8)}</code>}
      {(value.earlierInputsOmitted || value.instruction?.excerpt || value.recent?.some(row => row.excerpt)) &&
        <p className={styles.meta}>{t('continuity.excerpts')}</p>}
      <dl>{rows.map(([label, content]) => content?.length ? <div key={label}>
        <dt>{t('continuity.material.' + label)}</dt>
        {content.map((item, index) => <dd key={index}>{item}</dd>)}
      </div> : null)}</dl>
      <details>
        <summary>{t('continuity.raw')}</summary>
        <pre>{JSON.stringify(value, null, 2)}</pre>
      </details>
    </div>
  </details>
}

// Keep the complete diagnostic in the step details. The compact notice
// already names the affected step and its state.
function FailureSummary({ group }: { group: WorkGroup }) {
  const { t } = useTranslation('janus')
  const failed = group.steps.find(node => node.state !== 'cancelled' && node.diagnostic)
  const text = failed?.diagnostic?.trim().replace(/^Error:\s*/, '') ?? ''
  const schedule = text.match(/^.+ · (failed|blocked|stopped|cancelled|interrupted)(?:\s+([\s\S]*))?$/)
  const summary = text.replace(/^.+ · failure · v\d+ · /, '')
  const reason = text === 'Required work did not produce a current result.' ? t('board.groupDependencyBlocked')
    : schedule ? schedule[2]?.replace(/^Error:\s*/, '') || t('superagent.phase.' + schedule[1])
    : summary || t(group.state === 'interrupted' ? 'continuity.restartHint' : 'board.groupNoReason')
  return <div role="alert" className={styles.failureSummary}>
    <AlertCircle size={16} aria-hidden="true" />
    <strong>{t(group.state === 'blocked' ? 'board.groupFailed' : 'continuity.state.' + group.state)}</strong>
    <span className={styles.failureTitle}>{failed?.title || group.title}</span>
    <span className={styles.failureReason}>{reason}</span>
  </div>
}

export function GroupCard({ group, parent, initialOpen = false, dock }: {
  group: WorkGroup; parent?: string; initialOpen?: boolean
  dock?: { back: ReactNode; close(): void }
}) {
  const { t, i18n } = useTranslation('janus')
  const workspaces = useSuperAgentWorkspaces()
  const [busy, setBusy] = useState(false)
  const [verified, setVerified] = useState<number>()
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(initialOpen)
  const [details, showDetails] = useState(false)
  const proposal = group.state === 'proposed'
  const canResume = group.state === 'interrupted'
  const canCancel = proposal || canResume || group.state === 'running' || group.state === 'blocked'
  const done = group.steps.filter(step => step.state === 'done').length
  const needsReview = proposal && group.review?.required
  const replaced = needsReview && group.review?.changes.some(change => change.reason === 'identity')
  const alert = needsReview || ['blocked', 'stale', 'interrupted'].includes(group.state)
  const first = group.steps[0]
  const shared = proposal && group.steps.every(n => n.workspaceId === first.workspaceId && n.target.path === first.target.path
    && n.target.branch === first.target.branch && n.target.head === first.target.head && n.target.fingerprint === first.target.fingerprint)
  const readOnly = group.steps.every(n => n.accessMode === 'read-only')
  const commonMode = readOnly || group.steps.every(n => n.accessMode !== 'read-only')
  const commonEngine = proposal && group.steps.every(n => engine(n) === engine(first))
  const commonReference = proposal && group.steps.every(n => n.action === 'reference')
  const sequential = proposal && group.steps.length > 1 && group.steps.every((n, i) =>
    !i || (n.dependencies.length === 1 && n.dependencies[0] === group.steps[i - 1].key))
  const created = new Date(group.createdAt).toLocaleString(i18n.language)
  const project = (node: WorkStep) => workspaces.find(p => p.id === node.workspaceId)?.label ?? node.workspaceId
  const next = needsReview ? 'refresh' : proposal ? 'approve' : group.retryable ? 'retry' : 'resume'
  useEffect(() => { setError('') }, [group.revision])
  useEffect(() => { if (group.state === 'running') setExpanded(false) }, [group.state])
  const act = async (action: WorkGroupControl['action']) => {
    setBusy(true)
    setError('')
    setVerified(undefined)
    try {
      await window.electron.superAgent!.controlWorkGroup({ action, id: group.id, revision: group.revision })
      if (action === 'verify') setVerified(group.revision)
    } catch (e) {
      console.error('[superagent] Work group control failed', e)
      setError(t(action === 'retry' ? 'board.groupRetryFailed' : action === 'verify' ? 'continuity.verifyFailed' : action === 'refresh' ? 'continuity.refreshFailed' : 'continuity.controlFailed'))
    } finally { setBusy(false) }
  }
  const confirm = t(next === 'retry' ? 'board.groupRetry' : next === 'approve' && readOnly ? 'continuity.startAnalysis' : 'continuity.' + next)
  if (dock && !proposal) {
    return <section className={styles.requestBox + ' ' + styles.failure} data-work-group={group.state}>
      <div className={styles.failureRow}>
        <FailureSummary group={group} />
        <div className={styles.failureActions}>
          {dock.back}
          <Button variant="plain" aria-expanded={details} onClick={() => showDetails(!details)}>
            {t(details ? 'board.groupHideDetail' : 'board.groupDetail')}<ChevronDown size={13} aria-hidden="true" /></Button>
          {(canResume || group.retryable) && <Button size="small" variant="primary" disabled={busy} onClick={() => void act(next)}>
            {busy ? t('continuity.checking') : confirm}</Button>}
          <ThemedTooltip label={t('board.groupDismiss') + ' · Esc'}>
            <Button variant="plain" disabled={busy} aria-label={t('board.groupDismiss')} aria-keyshortcuts="Escape" onClick={dock.close}>
              <X size={15} aria-hidden="true" /></Button>
          </ThemedTooltip>
        </div>
      </div>
      {error && <p className={styles.issue} role="alert">{error}</p>}
      {details && <ol className={styles.steps}>{group.steps.map((node, index) =>
        <Step key={node.key} node={node} index={index} project={project(node)} shared={false} proposal={false} commonMode={false}
          commonEngine={false} commonReference={false} sequential={false} linked={!!group.steps[index+1]?.dependencies.includes(node.key)}
          after={node.dependencies.map(dep => group.steps.findIndex(item => item.key === dep) + 1)} />)}</ol>}
    </section>
  }
  const Icon = dock ? ShieldCheck : ListChecks
  return <article className={card.frame + ' ' + styles.group} data-work-group={group.state}>
    <Button variant="plain" className={card.heading + ' ' + styles.summary} aria-expanded={expanded} title={created}
      onClick={() => dock && expanded ? dock.close() : setExpanded(value => !value)}>
      <span className={card.leading}><Icon size={17} aria-hidden="true" /></span>
      <span className={card.title}>{group.title}</span>
      {(!dock || needsReview) && <span className={card.state} data-warning={!!alert}>
        {group.state === 'cancelled' && group.steps.some(step => step.stopReason === 'closed') ? t('superagent.phase.closed')
          : t(needsReview ? 'continuity.reviewRequired' : 'continuity.state.' + group.state)}</span>}
      {!proposal && <span className={styles.counter}>{done}/{group.steps.length}</span>}
      <ChevronDown size={15} aria-hidden="true" />
    </Button>
    {expanded && <>
      <div className={styles.body}>
        <div className={styles.overview} data-shared={shared}>
          {shared && <Environment node={first} project={project(first)} />}
          {commonEngine && <span>{engine(first)}</span>}
          {commonReference && <span className={styles.reference}><History size={13} aria-hidden="true" />{t('continuity.action.reference')}</span>}
          <span>{t(sequential ? 'continuity.inOrder' : group.steps.length === 1 ? 'continuity.singleStep' : 'continuity.planSteps',
            { count: group.steps.length })}</span>
          {!proposal && commonMode && <span>{t(readOnly ? 'continuity.readOnly' : 'continuity.writable')}</span>}
          {!proposal && <span>{created}</span>}
        </div>
        {parent && <p className={styles.meta}>{t('continuity.basedOn')} {parent}</p>}
        <ol className={styles.steps}>{group.steps.map((node, index) => <Step key={node.key} node={node} index={index}
          project={project(node)} shared={shared} proposal={proposal} commonMode={commonMode}
          commonEngine={commonEngine} commonReference={commonReference} sequential={sequential}
          linked={group.steps[index + 1]?.dependencies.includes(node.key) ?? false}
          after={node.dependencies.map(dep => group.steps.findIndex(item => item.key === dep) + 1)} />)}</ol>
        {proposal && <Review group={group} />}
        {group.state === 'completed' && <>
          <p className={styles.meta}>{t('continuity.deliveredHint')}</p>
          <div className={styles.actions}>
            <Button size="small" disabled={busy} onClick={() => void act('verify')}>{t('continuity.verify')}</Button>
            {verified === group.revision && <span role="status">{t('continuity.verified')}</span>}
          </div>
        </>}
        {group.state === 'running' && <p className={styles.meta}>{t('continuity.cancelHint')}</p>}
        {canResume && <p className={styles.meta}>{t('continuity.restartHint')}</p>}
        {error && <p className={styles.issue} role="alert">{error}</p>}
      </div>
      {(canCancel || dock) && <footer className={styles.footer}>
        {proposal && <details className={styles.terms}>
          <summary title={t('continuity.terms')}>
            <span className={card.leading}>{commonMode ? readOnly ? <ShieldCheck size={15} /> : <Pencil size={14} /> : <Info size={14} />}</span>
            <span>{t(commonMode ? readOnly ? 'continuity.readOnly' : 'continuity.writable' : 'continuity.terms')}</span>
            <ChevronDown size={13} />
          </summary>
          <div className={styles.meta}>{created}</div>
          <p>{t(group.steps.some(n => n.dependencies.length) ? 'continuity.reviewHint' : 'continuity.singleHint')}</p>
          {group.steps.some(n => n.accessMode === 'read-only') && <p>{t('continuity.liveFiles')}</p>}
        </details>}
        {dock?.back}
        {dock && !needsReview ? <ApprovalOptions title={group.title} disabled={busy} initial="approve"
          draftKey={JSON.stringify(['group',group.id,group.revision])} status={t('board.groupApproval')}
          options={[
            { id:'approve', label:t(readOnly ? 'board.groupReadOnce' : 'board.groupRunOnce'), confirm },
            ...canRestrictGroup(group) ? [{ id:'restrict', label:t('continuity.restrict'), confirm:t('continuity.restrict') }] : [],
            { id:'cancel', label:t('board.groupDeny'), confirm:t('continuity.dismiss') },
          ]} onConfirm={id => void act(id === 'approve' ? 'approve' : id === 'restrict' ? 'restrict' : 'cancel')} /> : <>
        {canRestrictGroup(group) && !replaced && <Button variant="plain" className={styles.restrict} disabled={busy}
          onClick={() => void act('restrict')}>{t('continuity.restrict')}</Button>}
        <div className={styles.controls}>
          {dock && <Button variant="plain" disabled={busy} onClick={dock.close}>{t('approvalUI.later')}<kbd>Esc</kbd></Button>}
          {canCancel && <Button size="small" variant="ghost" disabled={busy} onClick={() => void act('cancel')}>{t(proposal ? 'continuity.dismiss' : 'continuity.cancel')}</Button>}
          {(proposal || canResume || group.retryable) && !replaced && <Button size="small" variant="primary" disabled={busy} onClick={() => void act(next)}>
            {needsReview && <RefreshCw size={14} aria-hidden="true" />}
            {busy ? t('continuity.checking') : confirm}
          </Button>}
        </div></>
        }
      </footer>}
    </>}
  </article>
}
