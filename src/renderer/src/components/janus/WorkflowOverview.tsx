// weave:agent-superagent-entry
import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, CircleAlert, Clock3, CodeXml, Grid2X2, Images, List, MessageSquareText, Pause, RotateCcw, ScanLine, Search, ShieldCheck, Terminal, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Input, ScrollArea } from '@janusx/ui'
import { projectWorkflowOrigin } from '../../../../shared/project-workflow'
import { useSuperAgentUIStore } from '../../stores/superagent-ui'
import { useWorkContext } from './SuperAgentWork'
import { activeWorker, boardStateKey, groupTitle, runNumber, type BoardGroup, type OverviewRow } from './workerBoard'
import { workerHeadline } from './workerPresentation'
import { usePreselectedHint, ProposalThumbnail } from './WorkflowDecision'
import { WorkflowPreview } from './WorkflowPreview'
import { repeatStep } from './WorkflowTrace'
import styles from './WorkflowOverview.module.css'

const buckets = ['needsYou', 'running', 'queued'] as const
type Bucket = typeof buckets[number]
export type OverviewView = { filter: 'all' | Bucket; query: string; grid: boolean; top: number }

function useRunDescription(row: OverviewRow) {
  const { t } = useTranslation('janus')
  const { group: { flow }, kind, gate, question, current, position } = row
  const preselected = usePreselectedHint(row.group, gate)
  const view = current?.view, node = current?.node
  const worker = view && activeWorker(view)
  const label = t(`orchestration.${kind}`)
  if (kind === 'pending' && gate) return { Icon: Images, label: t('orchestration.runList.choose'), hint: preselected || gate.question }
  if (kind === 'waitingAnswer') {
    const native = worker?.conversation.questions?.[0]?.questions[0]
    const hint = question && question.summary || native && !native.secret && native.text || t('orchestration.runList.reply')
    return { Icon: MessageSquareText, label, hint }
  }
  if (kind === 'waitingApproval') return { Icon: ShieldCheck, label, hint: t('orchestration.runList.review') }
  if (kind === 'queued') {
    const reason = view?.schedule?.waitReason
    return { Icon: Clock3, label: position ? t('orchestration.runList.position', { position }) : t('board.state.queued'),
      hint: reason ? t(`board.wait.${reason}`) : t('orchestration.runList.waiting') }
  }
  const goal = node?.goal || view?.detail.work.goal || current?.title || t('orchestration.next')
  if (kind !== 'running') return { Icon: kind === 'paused' ? Pause : CircleAlert, label,
    hint: flow?.diagnostic || node?.diagnostic || view?.schedule?.diagnostic || worker?.diagnostic || goal }
  const repeat = repeatStep(current, flow)
  const test = node?.role === 'test'
  const phase = repeat ? test ? 'retesting' : 'repairing' : test ? 'testing' : node?.role === 'develop' ? 'developing' : undefined
  const Icon = test ? ScanLine : repeat ? RotateCcw : node?.role === 'develop' ? CodeXml : flow ? Workflow : Terminal
  const backend = view?.detail.work.workerBackend || node?.workerBackend
  const engine = backend === 'claude' ? 'Claude' : backend === 'codex' ? 'Codex' : ''
  const plan = workerHeadline('', worker)
  const hint = plan ? [engine, plan].filter(Boolean).join(' · ')
    : engine && goal === current?.title ? t('orchestration.stepDoing', { name: goal, engine }) : goal
  const status = current?.state === 'running' && phase ? t(`orchestration.runList.${phase}`) : current ? t(boardStateKey(current)) : label
  return { Icon, label: status, hint, repair: phase === 'repairing' }
}

function Run({ row, groups, show, grid, active, multiProject }: {
  row: OverviewRow; groups: BoardGroup[]; show(): void; grid: boolean; active: boolean; multiProject: boolean
}) {
  const { t } = useTranslation('janus')
  const { group, done, bucket, current } = row
  const { flow, items } = group
  const number = runNumber(group, groups)
  const origin = flow && projectWorkflowOrigin(flow.key)
  const { Icon, label, hint, repair } = useRunDescription(row)
  const title = groupTitle(group, t('board.independent'))
  const project = multiProject && current?.view?.workspaceLabel
  const description = project ? project + ' · ' + hint : hint
  return <Button variant="plain" className={styles.run} data-workflow-run={group.id} data-state={bucket} data-repair={repair || undefined}
    aria-current={active || undefined} title={flow?.goal || title} onClick={show}>
    <span className={styles.heading}>
      <Icon size={16} strokeWidth={1.65} aria-hidden="true" /><strong>{title}</strong>{number && <small>#{number}</small>}
      {origin && <small className={styles.version} title={flow?.title}>v{origin.version}</small>}
      {items.length > 1 && <small>{done}/{items.length}</small>}
      {active && <small className={styles.current}>{t('orchestration.currentGroup')}</small>}
    </span>
    <span className={styles.hint} title={description}>{description}</span>
    <span className={styles.meta} data-workflow-preview={!grid || undefined}>
      {!grid && flow && row.gate?.options.length === 2 && <span className={styles.proposals} data-proposals="">
        {row.gate.options.map((option, index) => <ProposalThumbnail key={option.key} index={index} className={styles.thumb}
          item={items.find(item => item.node?.key === option.sourceKey)} conversationId={flow.conversationId} />)}
      </span>}
      <span className={styles.state}>{label}<ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" /></span>
    </span>
    {grid && flow && <WorkflowPreview readOnly nodes={flow.nodes} decisions={flow.decisions} flow={flow} items={items} />}
    {grid && !flow && <span className={styles.independent} data-workflow-preview="">
      {items.map(item => <span key={item.id}><Terminal size={13} />{item.title}<small>{t(boardStateKey(item))}</small></span>)}
    </span>}
  </Button>
}

function Capacity() {
  const { t } = useTranslation('janus')
  const schedule = useWorkContext()?.schedule
  if (!schedule) return null
  const { occupied, maxConcurrentWorkers: capacity } = schedule
  return <span className={styles.capacity} data-board-capacity="" title={t('superagent.capacitySummary', { occupied, capacity })}>
    {capacity <= 8 && <span aria-hidden="true">{Array.from({ length: capacity }, (_, i) => <i key={i} data-used={i < occupied} />)}</span>}
    <span>Worker</span> {occupied} / {capacity}
  </span>
}

export function WorkflowOverview({ groups, sections, show, currentId, initial }: {
  groups: BoardGroup[]; sections: Record<Bucket, OverviewRow[]>; currentId?: string; initial?: OverviewView
  show(id: string, focus?: string, view?: OverviewView): void
}) {
  const { t } = useTranslation('janus')
  const [grid, setGrid] = useState(initial?.grid ?? false)
  const [filter, setFilter] = useState<OverviewView['filter']>(initial?.filter ?? 'all')
  const [query, setQuery] = useState(initial?.query ?? '')
  const host = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    // The toolbar can be outside the canvas. Keep keyboard navigation and Esc inside it.
    heading.current?.focus({ preventScroll: true })
    if (initial && host.current) host.current.scrollTop = initial.top
  }, [initial])
  const search = query.trim().toLowerCase()
  const runs = buckets.flatMap(key => sections[key])
  const flows = runs.length > 0 && runs.every(row => row.group.flow)
  const multiProject = new Set(runs.map(({ group }) => group.flow?.workspaceId ?? group.items[0]?.view?.detail.work.workspaceId)).size > 1
  const rows = buckets.filter(key => filter === 'all' || key === filter).map(key => ({
    key, matches: sections[key].filter(({ group }) => !search || [group.flow?.title, group.flow?.goal,
      ...group.items.flatMap(item => [item.title, item.view?.workspaceLabel])].some(value => value?.toLowerCase().includes(search))),
  })).filter(section => section.matches.length)
  const visible = rows.reduce((sum, section) => sum + section.matches.length, 0)
  const reset = () => host.current?.scrollTo(0, 0)
  return <div className={styles.overview} data-workflow-overview="" data-density={grid ? 'grid' : 'list'}>
    <header>
      <h2 ref={heading} tabIndex={-1}>{t(flows ? 'orchestration.runList.flows' : 'orchestration.runs')}<small>{visible === runs.length ? runs.length : visible + ' / ' + runs.length}</small></h2>
      {filter !== 'all' && <Button variant="plain" data-workflow-filter="all" onClick={() => { setFilter('all'); reset() }}>{t('orchestration.all')}</Button>}
      <Capacity />
      <label><Search size={13} /><Input type="search" value={query} placeholder={t('orchestration.findGroup')}
        aria-label={t('orchestration.findGroup')} onChange={event => { setQuery(event.target.value); reset() }}
        onKeyDown={event => {
          if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) {
            event.preventDefault(); event.stopPropagation(); setQuery(''); reset()
          }
        }} /></label>
      <Button variant="plain" aria-label={t(grid ? 'orchestration.list' : 'orchestration.grid')}
        title={t(grid ? 'orchestration.list' : 'orchestration.grid')} onClick={() => { setGrid(!grid); reset() }}>
        {grid ? <List size={15} /> : <Grid2X2 size={15} />}</Button>
    </header>
    {rows.length ? <ScrollArea ref={host} className={styles.view} data-overview-scroll="">
      {rows.map(({ key, matches }) => <section key={key}>
        <Button variant="plain" className={styles.filter} data-workflow-filter={key} aria-pressed={filter === key}
          onClick={() => { setFilter(filter === key ? 'all' : key); reset() }}>
          {t(`orchestration.runList.${key}`)}<small>{matches.length}</small></Button>
        <div className={styles.runs} data-grid={grid}>
          {matches.map(row => <Run key={row.group.id} active={row.group.id === currentId} row={row} groups={groups} grid={grid} multiProject={multiProject}
            show={() => show(row.group.id, key === 'needsYou' ? row.focus : undefined, { grid, query, filter, top: host.current?.scrollTop ?? 0 })} />)}
        </div>
      </section>)}
    </ScrollArea> : <div className={styles.empty} role="status">
      {runs.length ? <>
        {t('orchestration.unavailable')}
        <Button variant="plain" onClick={() => { setQuery(''); setFilter('all') }}>{t('orchestration.runList.clear')}</Button>
      </> : <>
        {t('orchestration.runList.finished')}
        <Button variant="plain" onClick={() => useSuperAgentUIStore.setState({ historyOpen: true, workFocus: null })}>{t('orchestration.records')}</Button>
      </>}
    </div>}
  </div>
}
