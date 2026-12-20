import { useLayoutEffect, useRef } from 'react'
import { Check, ChevronRight, Circle, CircleAlert, Clock3, FileText, Maximize2, MessageSquarePlus, Minimize2, Terminal } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { isUserFacingReportSummary } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { TerminalPresetIcon } from '../ui/TerminalPresetIcon'
import { WorkCard, useWorkContext } from './SuperAgentWork'
import { WorkerBranch, WorkerElapsed } from './WorkerMetadata'
import { WorkerReportCard } from './WorkerReportCard'
import { WorkerPreviewActions } from './WorkerPreviewActions'
import { useSuperAgentHighlight } from './SuperAgentPresentation'
import { workerStream } from './workerPresentation'
import { canSupplement, currentReport, needsDecision, type BoardItem } from './workerBoard'
import styles from './SuperAgentBoard.module.css'

interface TileProps {
  placement?: React.CSSProperties
  item: BoardItem
  items: BoardItem[]
  conversationId: string
  hidden: boolean
  expanded: boolean
  details: boolean
  selected: boolean
  trace(id?: string): void
  locate(id: string): void
  toggleZoom(): void
  toggleDetails(): void
  supplement(): void
}

function Handoff({ item, items, locate }: Pick<TileProps, 'item' | 'items' | 'locate'>) {
  const { t } = useTranslation('janus')
  const parents = items.filter(parent => item.dependencies.includes(parent.id))
  if (!parents.length) return null
  const received = parents.filter(parent => parent.state === 'done').length
  return <div className={styles.handoff} data-handoff-count={received}>
    <div><span>{t('board.handoff')}</span><span>{received}/{parents.length}</span></div>
    {parents.map(parent => {
      const report = parent.state === 'done' && parent.view ? currentReport(parent.view) : undefined
      const summary = report && isUserFacingReportSummary(report.summary) ? report.summary : undefined
      return <Button key={parent.id} type="button" variant="plain" onClick={() => locate(parent.id)} data-received={parent.state === 'done'}>
        {parent.state === 'done' ? <Check size={13} /> : <Clock3 size={12} />}
        <span>{parent.title}{summary && <small>{summary}</small>}</span><small>{t(`board.state.${parent.state}`)}</small>
        <ChevronRight size={12} />
      </Button>
    })}
  </div>
}

function TileOutput({ item, items, locate }: Pick<TileProps, 'item' | 'items' | 'locate'>) {
  const { t } = useTranslation('janus')
  const { view, node, state } = item
  const work = view?.detail.work, worker = view?.worker
  if (!view || !work) return <div className={styles.skeleton} aria-busy="true" aria-label={t('superagent.loadingContent')}><i /><i /><i /></div>
  const report = currentReport(view)
  const review = report && work.review?.reportId === report.id ? work.review : undefined
  const queue = view.schedule
  const handoff = <Handoff item={item} items={items} locate={locate} />
  if (state === 'waiting' || state === 'queued' || state === 'paused') return <>
    <p className={item.dependencies.length > 2 ? styles.manyParents : undefined}>{node?.goal || work.goal}</p>
    {handoff}
    {state === 'queued' && queue?.queuePosition && <small>{t('workflow.queuePosition', { position: queue.queuePosition })}</small>}
    {state === 'queued' && queue?.waitReason && <small>{t(`board.wait.${queue.waitReason}`)}</small>}
  </>
  if (state === 'blocked') return <>
    <p>{node?.diagnostic || view.workflow?.diagnostic || work.review?.summary || view.schedule?.diagnostic || worker?.diagnostic || report?.summary || t('board.state.blocked')}</p>
    {node && !node.reportId && work.latestReportId && <small>{t('board.invalid')}</small>}
  </>
  if (state === 'stopped') return <p>{t('board.state.stopped')}</p>
  const executionId = node?.executionId ?? work.latestExecutionId
  const current = worker && !worker.restored && (!executionId || executionId === worker.executionId) ? worker : undefined
  const turn = current?.conversation.turnId ?? (state === 'done' || state === 'checking' ? current?.conversation.items.at(-1)?.turnId : undefined)
  const entries = turn ? current?.conversation.items.filter(entry => entry.turnId === turn) ?? [] : []
  const recent = entries.filter(entry => entry.type === 'agentMessage' && entry.text.trim()).slice(-2)
  const stream = workerStream(state === 'done' ? undefined : current)
  const lastCommand = entries.filter(entry => entry.type === 'commandExecution' && entry.status === 'completed').at(-1)
  const command = stream.text.trimEnd()
  const changed = [...new Set(entries.flatMap(entry => entry.files?.map(file => file.path) ?? []))]
  const summary = report && isUserFacingReportSummary(report.summary) ? report.summary : undefined
  const plan = turn && current?.conversation.plans?.filter(row => row.turnId === turn).at(-1)
  return <>
    {state === 'done' ? <p>{summary || t('board.state.done')}</p> : recent.map((entry,index) => <p key={entry.id ?? index}>{entry.text}{entry.truncated && <small> {t('superagent.streamTruncated')}</small>}</p>)}
    {state !== 'done' && !recent.length && !plan && !stream.text && <p className={styles.goal}>{node?.goal || work.goal}</p>}
    {plan && plan.steps.length > 0 && <ol className={styles.checks}>
      {plan.steps.map((row, index) => <li key={index} data-status={row.status}>
        {row.status === 'completed' ? <Check size={13} /> : <Circle size={10} />}<span>{row.step}</span></li>)}
    </ol>}
    {command ? <div className={styles.command} data-board-command="" data-running={stream.running}>
      <Terminal size={13} /><code>{command.slice(0,500)}{(stream.truncated || command.length > 500) && '…'}</code>
    </div> : lastCommand?.text && <details key={lastCommand.id} className={styles.previousCommand} data-board-last-command="">
      <summary><Terminal size={13} />{t('board.lastCommand')}<ChevronRight size={12} /></summary>
      <code>{lastCommand.text.slice(0,500)}{(lastCommand.truncated || lastCommand.text.length > 500) && '…'}</code>
    </details>}
    {changed.length > 0 && <div className={styles.changes}>
      {changed.slice(0,3).map(path => <span key={path} title={path}><FileText size={12} />{path.split(/[\\/]/).at(-1)}</span>)}
      {changed.length > 3 && <small>+{changed.length - 3}</small>}
    </div>}
    {handoff}
    {state === 'checking' && <small>{t('board.verifying')}</small>}
    {review?.criteria?.map((row, index) => <details key={index} className={styles.criterion}>
      <summary>{row.status === 'verified' ? <Check size={12} /> : <CircleAlert size={12} />}<span>{row.criterion}</span>
        <small>{t(`superagent.reviewCriterion.${row.status}`)}</small></summary>
      {row.evidence.map((line, i) => <p key={i}>{line}</p>)}
    </details>)}
    {view.detail.deliveries.some(row => row.status === 'unknown') && <small>{t('superagent.pendingInput')}</small>}
  </>
}

// Native approvals, questions, reports and model settings retain the same IPC
// controls as the global monitor. Keep input fields mounted when zooming.
export function WorkerTile({ placement, item, items, conversationId, hidden, expanded, details, selected, trace, locate, toggleZoom, toggleDetails, supplement }: TileProps) {
  const { t } = useTranslation('janus')
  const { id, title, state, view, node } = item
  const context = useWorkContext()
  const work = view?.detail.work, worker = view?.worker
  const engine = worker?.conversation.engine ?? work?.workerBackend ?? node?.workerBackend
  const checkout = view?.environment?.checkout
  const report = view && currentReport(view)
  const decision = view && needsDecision(view) && state !== 'waiting' && state !== 'done' && state !== 'stopped'
  const highlight = useSuperAgentHighlight({ workIds:[id] })
  const panel = useRef<HTMLDivElement>(null), follow = useRef(true)
  const tail = worker?.conversation.items.at(-1)
  useLayoutEffect(() => {
    const body = panel.current
    if (body && (decision || details || state === 'done' || state === 'blocked')) body.scrollTop = 0
    follow.current = true
  }, [decision, details, worker?.executionId, state])
  useLayoutEffect(() => {
    const body = panel.current
    if (body && !hidden && !decision && !details && follow.current && state === 'running') body.scrollTop = body.scrollHeight
  }, [decision, details, hidden, worker?.executionId, state, tail?.id, tail?.text])
  const refresh = () => context!.refresh(work!.workspaceId)
  const label = t(`board.state.${state}`)
  const zoomLabel = t(expanded ? 'board.restore' : 'board.expand')
  const promptable = canSupplement(item)
  const project = view?.workspaceLabel ?? context?.workspaces.find(row => row.id === work?.workspaceId)?.label
  const questionContext = decision && state === 'decision' && worker?.conversation.turnId
    ? worker.conversation.items.filter(entry => entry.turnId === worker.conversation.turnId && entry.type === 'agentMessage' && entry.text.trim()).at(-1)?.text : undefined
  return <article className={styles.tile} style={placement} tabIndex={-1} hidden={hidden} data-board-key={id} data-board-work={work?.id}
    data-board-state={state} data-selected={selected || undefined} data-expanded={expanded || undefined} data-decision={decision || undefined}
    aria-label={title} aria-busy={state === 'starting'} {...highlight}
    onMouseEnter={() => trace(id)} onMouseLeave={() => trace(undefined)}>
    <header>
      {engine === 'codex' || engine === 'claude' ? <TerminalPresetIcon preset={engine} style={{width:17,height:17}} /> : <Terminal size={15} />}
      <strong title={title}>{title}</strong>
      <span className={styles.status} title={label}><i />{label}</span>
      <Button variant="plain" type="button" title={zoomLabel} aria-label={zoomLabel} aria-pressed={expanded} onClick={toggleZoom}>
        {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</Button>
    </header>
    <div className={styles.meta}>
      {checkout && <WorkerBranch path={checkout.path} branch={checkout.branch} />}
      {project && <span title={project}>{project}</span>}
      <small>{engine === 'claude' ? 'Claude Code' : engine === 'codex' ? 'Codex' : ''}</small>
    </div>
    <ScrollArea ref={panel} className={styles.output} data-tile-output="" tabIndex={0} role="region" aria-label={decision ? t('superagent.decisions') : t('superagent.latestOutput')}
      onScroll={event => { const el = event.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 22 }}>
      {questionContext && !details && <p className={styles.context}>{questionContext}</p>}
      {decision && view && <WorkCard key={worker?.executionId ?? id} embedded mode="decisions" conversationId={conversationId} view={view} worker={worker} refresh={refresh} />}
      {details && view ? <WorkCard embedded mode="status" conversationId={conversationId} view={view} worker={worker} refresh={refresh} />
        : (!decision || (state === 'blocked' && !view?.schedule?.diagnostic && !worker?.diagnostic)) &&
          <TileOutput item={item} items={items} locate={locate} />}
      {work && !details && <WorkerPreviewActions thumbnail workspaceId={work.workspaceId} workId={work.id} conversationId={conversationId} />}
    </ScrollArea>
    <footer>
      {worker ? <WorkerElapsed worker={worker} /> : <Clock3 size={11} aria-hidden="true" />}
      <span className={styles.spacer} />
      {work && report && <WorkerReportCard workId={work.id} workspaceId={work.workspaceId} title={title} summary={report.summary} resourceId={report.resourceId} buttonOnly="icon" />}
      {work && <Button variant="plain" type="button" aria-label={t('board.inspect')} title={t('board.inspect')} aria-pressed={details} onClick={toggleDetails}>
        <FileText size={13} /><span>{t('board.detail')}</span></Button>}
      {promptable && <Button variant="plain" type="button" aria-label={t('board.followUp', { title })} title={t('board.followUp', { title })} onClick={supplement}>
        <MessageSquarePlus size={13} /><span>{t('board.add')}</span></Button>}
    </footer>
  </article>
}
