import { useState, type CSSProperties } from 'react'
import { Button } from '@janusx/ui'
import { ArrowRight, Check, ChevronDown, ChevronUp, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { workflowDecisionState, type SuperAgentWorkflow, type WorkflowDecision, type WorkflowSelection } from '../../../../shared/superagent-workflow'
import { usePreviewThumbnail, useReportPreviews } from './WorkerPreviewActions'
import { TerminalPresetIcon } from '../ui/TerminalPresetIcon'
import { currentReport, gateId, type BoardItem, type BoardGroup } from './workerBoard'
import { useWorkContext } from './SuperAgentWork'
import { useWorkflowDraft } from './WorkflowDrafts'
import styles from './WorkflowDecision.module.css'

export type GateDraft = { option?: string; folded?: boolean; review?: boolean }
export const letter = (index: number) => String.fromCharCode(65 + index)
export function gateKey(flow: SuperAgentWorkflow, gate: WorkflowDecision) {
  const { reportIds } = workflowDecisionState(flow, gate)
  return JSON.stringify([flow.workspaceId, flow.id, gate.key, reportIds])
}

export function usePreselectedHint({ id, flow }: BoardGroup, gate?: WorkflowDecision) {
  const { t } = useTranslation('janus')
  const [drafts] = useWorkflowDraft<Record<string, GateDraft>>(gate ? 'gates/' + id : undefined, {})
  if (!gate || flow?.state !== 'running') return
  const picked = drafts[gateKey(flow, gate)]?.option
  const index = gate.options.findIndex(row => row.key === picked)
  if (index >= 0) return t('orchestration.preselected', { letter: letter(index) })
}

export function ProposalThumbnail({ item, index, conversationId, className = styles.thumb }: {
  item?: BoardItem; index: number; conversationId: string; className?: string
}) {
  const view = item?.view, report = view && currentReport(view)
  const previews = useReportPreviews(view?.detail.work.workspaceId, item?.node?.workId, report?.resourceId, conversationId)
  const image = usePreviewThumbnail(previews[0])
  const backend = item?.node?.workerBackend
  if (image) return <img className={className} alt="" src={image} />
  return <i className={className}>{backend ? <TerminalPresetIcon preset={backend} style={{ width: 14, height: 14 }} /> : letter(index)}</i>
}

export function WorkflowDecisionCard({ flow, gate, items, draft, change, placement, locate, trace, cardSelection }: {
  cardSelection?: boolean
  flow: SuperAgentWorkflow; gate: WorkflowDecision; items: BoardItem[]; draft: GateDraft
  change(draft: GateDraft): void; placement?: CSSProperties; locate(id: string): void; trace(id?: string): void
}) {
  const { t } = useTranslation('janus')
  const context = useWorkContext()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const id = gateId(gate.key)
  const { ready, round, choice, reportIds } = workflowDecisionState(flow, gate)
  const active = flow.state === 'running' && ready && !choice
  const [receipt, setReceipt] = useWorkflowDraft<WorkflowSelection | undefined>('choice/' + gateKey(flow, gate), undefined)
  const selected = choice?.optionKey ?? draft.option
  const option = gate.options.find(row => row.key === selected)
  const collapsed = !ready || (choice ? !draft.review : draft.folded)
  const recipients = gate.targets.map(key => {
    const node = flow.nodes.find(row => row.key === key)
    const engine = node?.workerBackend === 'claude' ? 'Claude' : node?.workerBackend === 'codex' ? 'Codex' : ''
    return [engine, node?.label].filter(Boolean).join(' ')
  }).join(' · ')
  const submit = async () => {
    if (!active || busy || !option) return
    setBusy(true); setError('')
    const selection = receipt && receipt.optionKey === option.key && receipt.expectedRevision === flow.revision ? receipt
      : { eventId: crypto.randomUUID(), expectedRevision: flow.revision, workspaceId: flow.workspaceId, workflowId: flow.id,
          decisionKey: gate.key, optionKey: option.key, reportIds }
    setReceipt(selection)
    try {
      await window.electron.superAgent!.decideWorkflow(selection)
      change({})
    } catch (err) { setError(/changed|different options/i.test(String(err)) ? t('orchestration.conflict') : String(err)) }
    finally { await context?.refresh(flow.workspaceId); setBusy(false) }
  }
  return <section data-gate-key={id} data-workflow-gate={gate.key} data-collapsed={!!collapsed} data-selected-option={selected}
    className={styles.gate} style={placement} tabIndex={-1} aria-label={gate.question}
    onMouseEnter={() => trace(id)} onMouseLeave={() => trace(undefined)}>
    {collapsed ? <Button variant="plain" className={styles.fold} data-choice-made={choice ? '' : undefined}
      disabled={!ready} title={choice ? t('orchestration.decisionReview') : gate.question}
      onClick={() => change({ ...draft, folded: false, review: !!choice })}>
      <i>{choice ? <Check size={13} /> : <UserRound size={13} />}</i>
      <span>{choice && option ? t('orchestration.confirmed', { option: option.label }) : !ready ? t('orchestration.decisionPending') : gate.question}</span>
      {ready && <ChevronDown size={12} />}</Button> :
      <div className={styles.card}>
        <header><i><UserRound size={13} /></i><strong>{gate.question}</strong>
          {choice ? <Button variant="plain" aria-label={t('orchestration.decisionReview')} onClick={() => change({})}><ChevronUp size={14} /></Button>
            : <Button variant="plain" data-gate-later="" disabled={busy} onClick={() => change({ ...draft, folded: true })}>{t('orchestration.later')}</Button>}
        </header>
        <div className={styles.options} data-card-selection={cardSelection && active && !choice ? '' : undefined} role="group" aria-label={gate.question}>
          {gate.options.map((row, index) => {
            const source = items.find(item => item.node?.key === row.sourceKey)
            const picked = row.key === selected
            return <Button variant="plain" key={row.key} aria-pressed={picked} disabled={busy || !active && !choice}
              title={[row.label, source?.title, source?.view?.detail.reports.find(r => r.id === source.node?.reportId)?.summary].filter(Boolean).join(' · ')}
              data-gate-option={row.key} data-proposal-from={source?.id}
              onClick={() => choice ? source && locate(source.id) : change({ option: row.key })}>
              <ProposalThumbnail item={source} index={index} conversationId={flow.conversationId} />
              <b>{letter(index)}</b><span>{row.label}</span><i>{picked && <Check size={10} strokeWidth={3} />}</i></Button>
          })}
        </div>
        {cardSelection && active && !choice && <span className={styles.selection} role="status">
          {option ? t('orchestration.picked', { letter: letter(gate.options.indexOf(option)) }) + ' · ' + option.label : t('orchestration.pickCard')}
        </span>}
        {choice ? <div className={styles.review}><small>{t('orchestration.decisionRound', { round })} · {t('orchestration.recipient')}</small>
          {gate.targets.map(key => <Button variant="plain" key={key} onClick={() => {
            const target = items.find(row => row.node?.key === key)
            if (target) locate(target.id)
          }}>{flow.nodes.find(node => node.key === key)?.label}<ArrowRight size={12} /></Button>)}</div>
          : <Button variant="primary" className={styles.submit} data-gate-confirm="" disabled={!active || !option || busy} onClick={() => void submit()}>
            {t('orchestration.submit', { name: recipients })}<ArrowRight size={13} /></Button>}
        {!active && !choice && <small>{t('orchestration.decisionBlocked')}</small>}
        {error && <small role="alert">{error}</small>}
      </div>}
  </section>
}
