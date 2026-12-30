// weave:agent-superagent-continuity, weave:agent-superagent-work-items
import { useEffect, useRef, useState } from 'react'
import { Button, Input, ScrollArea } from '@janusx/ui'
import { Check, ChevronRight, CircleAlert, CircleDashed, CircleDotDashed, Clock3, Layers3, MessageCircleQuestion, Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { WorkerInboxItem } from '../../../../shared/ipc/superagent'
import type { SuperAgentWorkflow } from '../../../../shared/superagent-workflow'
import { inboxPhase, usePendingWorkFocus, useSuperAgentUIStore } from '../../stores/superagent-ui'
import { RecordPanel } from './RecordPanel'
import { SuperAgentToolButton } from './SuperAgentToolButton'
import type { useConversationBoard } from './SuperAgentBoard'
import { scopedWorkKey } from './SuperAgentPresentation'
import { SuperAgentWorkHeader, useWorkContext, WorkCard, workGroup, WorkflowCard } from './SuperAgentWork'
import type { WorkView } from './useSuperAgentWorkFeed'
import { WorkerInbox } from './WorkerInbox'
import { WorkerManagement } from './WorkerManagement'
import { workerTiming } from './workerPresentation'
import { WorkerElapsed } from './WorkerMetadata'
import { boardState, groupTitle, workerRequest, type OverviewRow } from './workerBoard'
import workStyles from './SuperAgentWork.module.css'
import panelState from './BoardState.module.css'
import styles from './TaskManager.module.css'

type Board = ReturnType<typeof useConversationBoard>
type Feed = NonNullable<ReturnType<typeof useWorkContext>>
const groups = ['attention', 'running', 'queued', 'completed'] as const
type Group = typeof groups[number]
interface Task {
  key: string
  title: string
  project: string
  engine?: string
  group: Group
  here: boolean
  view?: WorkView
  flow?: SuperAgentWorkflow
  gate?: OverviewRow
  notices: WorkerInboxItem[]
}

// The scheduler and the inbox are scoped to a project. Two projects may both have W-01.
function taskRows(feed: Feed, board: Board, inbox: WorkerInboxItem[]) {
  const labels = new Map(feed.workspaces.map(p => [p.id, p.label]))
  const local = new Set(board.allGroups.flatMap(group => group.items.map(item => item.id)))
  const rows = new Map<string, Task>()
  const plans = new Set<string>()
  for (const view of feed.views) {
    const { work } = view.detail
    const key = scopedWorkKey(work.workspaceId, work.id)
    const backend = view.worker?.conversation.engine ?? work.workerBackend
    const state = boardState(view)
    const group = state === 'running' ? 'running'
      : state === 'waiting' || state === 'paused' || state === 'queued' ? 'queued'
      : state === 'blocked' || state === 'decision' ? 'attention'
      : state === 'done' || state === 'stopped' ? 'completed' : workGroup(view, view.worker)
    if (view.workflow) plans.add(scopedWorkKey(view.workflow.workspaceId, view.workflow.id))
    rows.set(key, { key, title: work.title, project: labels.get(work.workspaceId) ?? '', group, view,
      flow: view.workflow, engine: backend === 'claude' ? 'Claude Code' : 'Codex', here: local.has(key), notices: [] })
  }
  // A choice between proposals belongs to the run, not to either completed worker.
  for (const gate of board.sections.needsYou) {
    const { flow } = gate.group
    if (!flow || gate.kind !== 'pending' || !gate.gate) continue
    const key = 'choice/' + gate.group.id
    rows.set(key, { key, title: groupTitle(gate.group, flow.title), project: labels.get(flow.workspaceId) ?? '',
      group: 'attention', flow, gate, here: true, notices: [] })
    plans.add(gate.group.id)
  }
  // A plan can be paused or awaiting a decision before its first worker starts.
  for (const flow of feed.workflows) {
    const id = scopedWorkKey(flow.workspaceId, flow.id)
    if (plans.has(id)) continue
    const key = 'plan/' + id
    const group = ['completed', 'stopped'].includes(flow.state) ? 'completed'
      : ['paused', 'blocked', 'interrupted'].includes(flow.state) ? 'attention' : 'running'
    rows.set(key, { key, title: flow.title, project: labels.get(flow.workspaceId) ?? '', group, flow,
      here: board.scope.has(flow.conversationId), notices: [] })
  }
  for (const item of inbox) {
    if (item.readAt !== undefined || !labels.has(item.workspaceId)) continue
    const key = scopedWorkKey(item.workspaceId, item.workId)
    const row: Task = rows.get(key) ?? { key, title: item.title, project: labels.get(item.workspaceId)!, group: 'completed',
      here: board.scope.has(item.conversationId), notices: [] }
    if (!row.view && item.kind !== 'ready') row.group = 'attention'
    row.notices.push(item)
    rows.set(key, row)
  }
  for (const row of rows.values()) row.notices.sort((a, b) => b.createdAt - a.createdAt)
  return [...rows.values()].sort((a, b) =>
    (a.view?.schedule?.queuePosition ?? Infinity) - (b.view?.schedule?.queuePosition ?? Infinity) ||
    (a.view?.schedule?.order ?? 0) - (b.view?.schedule?.order ?? 0))
}

function TaskActions({ view, conversationId }: { view: WorkView; conversationId: string }) {
  const feed = useWorkContext()!
  return <WorkerManagement title={view.detail.work.title} compact contained>
    <WorkCard mode="management" view={view} worker={view.worker} conversationId={conversationId}
      refresh={() => feed.refresh(view.detail.work.workspaceId)} />
  </WorkerManagement>
}

function TaskRow({ task, active, select, conversationId }: {
  task: Task; active: boolean; select(): void; conversationId: string
}) {
  const { t } = useTranslation('janus')
  const { title, project, engine, view, flow, group, notices, gate } = task
  const work = view?.detail.work, schedule = view?.schedule, worker = view?.worker
  const state = view && boardState(view)
  const request = state && workerRequest({ view, state })
  const Icon = request === 'waitingAnswer' ? MessageCircleQuestion : group === 'attention' ? CircleAlert
    : group === 'queued' ? Clock3 : group === 'completed' ? Check : CircleDotDashed
  const action = gate ? t('orchestration.runList.choose') : request === 'waitingAnswer' ? t('tasks.answer') : request === 'waitingApproval' ? t('tasks.review')
    : request || state === 'decision' ? t('tasks.handle') : t('tasks.inspect')
  const status = gate ? gate.gate?.question : !view ? flow ? t(`workflow.state.${flow.state}`) : t(`superagent.phase.${inboxPhase(notices[0])}`)
    : state === 'waiting' || state === 'paused' ? t(`board.state.${state}`)
    : schedule?.status === 'queued' && schedule.queuePosition ? t('workflow.queuePosition', { position: schedule.queuePosition })
    : state === 'stopped' ? t('board.state.stopped') : worker?.phase ? t(`superagent.phase.${worker.phase}`)
    : t(`superagent.queue.group.${group}`)
  const subtitle = [project, engine, flow && view && flow.title].filter(Boolean).join(' · ')
  return <div className={styles.row} data-selected={active} data-task-group={group} data-work-id={work?.id ?? notices[0]?.workId}
    data-workspace-id={work?.workspaceId ?? flow?.workspaceId ?? notices[0]?.workspaceId}>
    <Button variant="plain" className={styles.open} data-task-open="" onClick={select} aria-expanded={gate ? undefined : active} title={title}>
      <Icon className={styles.icon} size={17} strokeWidth={1.7} aria-hidden />
      <span className={styles.text}>
        <span className={styles.title}><span>{title}</span>
          {!!notices.length && <i role="img" aria-label={t('board.unread')} />}</span>
        <span className={styles.subtitle} title={subtitle}>{subtitle}</span>
      </span>
      <span className={styles.status} role="status" title={status}>
        {group === 'attention' ? action : group === 'running' && workerTiming(worker, Date.now())
          ? <WorkerElapsed worker={worker} /> : status}
      </span>
    </Button>
    {view && <TaskActions view={view} conversationId={conversationId} />}
  </div>
}

export function TaskManager({ id, conversationId, board, close, back }: {
  id: string; conversationId: string; board: Board; close(): void; back?: () => void
}) {
  const { t } = useTranslation('janus')
  const feed = useWorkContext()!
  const inbox = useSuperAgentUIStore(state => state.inbox)
  const failures = useSuperAgentUIStore(state => state.inboxErrors)
  const focus = usePendingWorkFocus()
  const [local, setLocal] = useState(false)
  const [filter, setFilter] = useState<Group | 'all'>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const [finished, setFinished] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const rows = taskRows(feed, board, inbox)
  const term = query.trim().normalize('NFKC').toLowerCase()
  const matches = rows.filter(row => (!local || row.here) && (!term ||
    [row.title, row.project, row.engine, row.flow?.title].join(' ').normalize('NFKC').toLowerCase().includes(term)))
  const current = rows.find(row => row.key === selected)
  const view = current?.view, flow = current?.flow
  const open = ({ key, gate }: Task) => {
    if (gate) {
      useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })
      board.show(gate.group.id, gate.focus)
    } else setSelected(selected === key ? undefined : key)
  }
  const reset = () => { setQuery(''); setFilter('all'); setSelected(undefined) }
  useEffect(() => {
    if (!focus || focus.target) return
    const key = scopedWorkKey(focus.workspaceId, focus.workId)
    setSelected(key); setLocal(false); setQuery(''); setFilter('all')
  }, [focus])
  const label = (group: Group | 'all') => group === 'all' ? t('tasks.all') : group === 'completed'
    ? t('tasks.finished') : t(`superagent.queue.group.${group}`)
  const sections = groups.map(group => ({ group, items: matches.filter(row => row.group === group) }))
  const visible = sections.filter(s => s.items.length && (filter === 'all' || filter === s.group))
  const { loading, workspaces, api, error } = feed
  const unavailable = !api || !workspaces.length
  const empty = !rows.length && !error && !feed.total && !workspaces.some(p => failures.includes(p.id))
  return <RecordPanel kind="tasks" id={id} title={t('records.manage')} selected={current?.key}
    back={current ? () => setSelected(undefined) : back} close={close}
    controls={<>
      {board.runs.length > 1 && <SuperAgentToolButton data-workflow-tab="overview" label={t('tasks.overview')} onClick={() => {
        useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })
        board.inspect('overview')
      }}><Layers3 size={16} strokeWidth={1.7} aria-hidden /></SuperAgentToolButton>}
      <SuperAgentWorkHeader />
    </>}>
    <section className={styles.manager} aria-label={t('superagent.heading')} data-history-manager="" data-detail={!!current}>
      <ScrollArea axis="layout" className={styles.index}>
        {!!rows.length && <>
          <div className={styles.tools}>
            <div className={styles.scopes}>
              {[true, false].map(value => <Button key={String(value)} variant="plain" aria-pressed={local === value}
                onClick={() => { setLocal(value); reset() }}>{t(value ? 'tasks.here' : 'tasks.projects')}</Button>)}
            </div>
            <div className={styles.search}>
              <Search size={15} aria-hidden />
              <Input ref={input} type="search" value={query} aria-label={t('tasks.search')} placeholder={t('tasks.search')}
                onChange={e => { setQuery(e.target.value); setSelected(undefined) }}
                onKeyDown={e => {
                  if (e.key === 'Escape' && query && !e.nativeEvent.isComposing) {
                    e.preventDefault(); e.stopPropagation(); setQuery('')
                  }
                }} />
              {query && <Button variant="plain" aria-label={t('archive.clearSearch')} onClick={() => {
                setQuery(''); input.current?.focus()
              }}><X size={14} /></Button>}
            </div>
          </div>
          <div className={styles.filters} role="group" aria-label={t('records.filters')}>
            {[{ group: 'all' as const, items: matches }, ...sections].map(({ group, items }) =>
              <Button key={group} variant="plain" aria-pressed={group === filter} data-task-filter={group}
                onClick={() => { setFilter(group); setSelected(undefined) }}>
                {label(group)}<span>{items.length}</span>
              </Button>)}
          </div>
        </>}
        <ScrollArea axis="y" className={empty ? panelState.empty : styles.list} data-task-list="">
          {error && <p role="alert">{error}</p>}
          {workspaces.filter(p => failures.includes(p.id)).map(p => <div key={p.id} className={styles.error} role="alert">
            {p.label} · {t('superagent.inboxError')}
            <Button variant="plain" onClick={() => useSuperAgentUIStore.getState().retryInbox(p.id)}>{t('superagent.retryContent')}</Button>
          </div>)}
          {loading ? <div role="status" className={panelState.center} data-worker-loading="">{t('superagent.loadingContent')}</div>
            : unavailable ? <p className={panelState.center}>{t(workspaces.length ? 'superagent.workersUnavailable' : 'superagent.chooseWorkspace')}</p>
            : empty ? <div data-worker-empty="" className={panelState.intro}>
              <CircleDashed size={34} strokeWidth={1.4} aria-hidden />
              <h2>{t('superagent.noWorkers')}</h2>
              <p>{t('superagent.startHint')}</p>
            </div>
            : !!rows.length && !visible.length && !error && <div data-worker-empty="" className={styles.empty}>
              <CircleDashed size={22} strokeWidth={1.6} />
              {term || filter !== 'all' ? <>{t('continuity.noResults')}<Button variant="plain" onClick={reset}>{t('continuity.reset')}</Button></>
                : <>{t('tasks.empty')}<Button variant="plain" onClick={() => setLocal(false)}>{t('tasks.projects')}</Button></>}
            </div>}
          {visible.map(({ group, items }) => {
            const collapsible = group === 'completed' && filter === 'all' && !term && items.some(row => !row.notices.length)
            const closed = collapsible && !finished
            const shown = closed ? items.filter(row => row.notices.length || row === current) : items
            return <section key={group} className={styles.section}>
              {filter === 'all' && <h3>{collapsible ? <Button variant="plain" aria-expanded={!closed}
                onClick={() => setFinished(!finished)}><ChevronRight size={14} />{label(group)} <span>{items.length}</span></Button>
                : <>{group === 'attention' ? t('records.waiting') : label(group)} <span>{items.length}</span></>}</h3>}
              {shown.map(task => <TaskRow key={task.key} task={task} active={task === current} conversationId={conversationId}
                select={() => open(task)} />)}
            </section>
          })}
          {feed.total > feed.views.length && <Button variant="plain" className={styles.more}
            onClick={() => feed.setLimit(n => n + 10)}>{t('superagent.more')}</Button>}
        </ScrollArea>
      </ScrollArea>
      {current && <ScrollArea className={styles.detail} axis="y" key={current.key} data-task-detail="">
        <div className={styles.detailHeading}>
          <h3>{current.title}</h3>
          {view && <TaskActions view={view} conversationId={conversationId} />}
        </div>
        <p>{[current.project, current.engine, view && t(`board.state.${boardState(view)}`)].filter(Boolean).join(' · ')}</p>
        {view && <div className={workStyles.work}>
          <WorkCard mode="status" reader view={view} worker={view.worker} conversationId={conversationId}
            refresh={() => feed.refresh(view.detail.work.workspaceId)} />
        </div>}
        {flow && <div className={workStyles.work}>
          <WorkflowCard flow={flow} refresh={() => feed.refresh(flow.workspaceId)} />
        </div>}
        <WorkerInbox items={current.notices} compact={!!view} />
      </ScrollArea>}
    </section>
  </RecordPanel>
}
