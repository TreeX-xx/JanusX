// weave:agent-superagent-continuity
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Check, ChevronRight, CircleAlert, CircleMinus, Clock3, ListTodo, Maximize, PanelsTopLeft } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { finishWorkFocus, usePendingWorkFocus, useSuperAgentUIStore } from '@/stores/superagent-ui'
import { inHistoryList, matchesWorkGroup, type WorkGroup, type WorkHit, type WorkQuery } from '../../../../shared/work-continuity'
import type { ProjectWorkflowSelection } from '../../../../shared/project-workflow'
import type { SuperAgentWorkflow } from '../../../../shared/superagent-workflow'
import { SuperAgentWorkflowPlans, useWorkContext } from './SuperAgentWork'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import { scopedWorkKey } from './SuperAgentPresentation'
import type { useConversationBoard } from './SuperAgentBoard'
import { boardStateKey, currentReport, groupTitle, needsDecision, type BoardItem } from './workerBoard'
import { GroupCard } from './WorkGroups'
import { HistoryFilters, type Collection } from './WorkTimeline'
import { historyRow, recordKey, useHistoryRecords, type Project } from './historyRecords'
import { RecordLink, RecordName, RecordPanel } from './RecordPanel'
import { HistoryReply } from './HistoryReply'
import styles from './SuperAgentHistory.module.css'

function RecordRow({ row, item, unread, selected, choose, showProject, disambiguate }: {
  row: WorkHit; item?: BoardItem; unread: boolean; selected: boolean; choose(row: WorkHit): void
  showProject: boolean; disambiguate: boolean
}) {
  const { t, i18n } = useTranslation('janus')
  const time = new Date(row.updatedAt)
  const today = time.toDateString() === new Date().toDateString()
  const done = item ? item.state === 'done' : !row.closed && (row.state === 'ready' || (!row.state && row.result === 'ready'))
  const stopped = item ? item.state === 'stopped' : row.closed || ['cancelled','closed','stopped'].includes(row.state ?? '')
  const waiting = item ? ['decision','blocked'].includes(item.state) : needsAttention(row)
  const Icon = done ? Check : stopped ? CircleMinus : waiting ? CircleAlert : Clock3
  const label = item ? t(boardStateKey(item)) : row.closed ? t('superagent.phase.closed') : done ? t('board.state.done')
    : row.state ? t('superagent.phase.' + row.state) : waiting ? t('continuity.filter.attention') : ''
  const hint = [row.title, row.project, row.backend && (row.backend === 'claude' ? 'Claude' : 'Codex'),
    (row.rounds ?? 0) > 1 && t('records.roundCount', { count: row.rounds }), label,
    disambiguate && row.workId].filter(Boolean).join(' · ')
  const at = Number.isFinite(row.updatedAt) && time.toLocaleString(i18n.language, {
    ...(!today && { month:'numeric', day:'numeric' }),
    ...((today || disambiguate) && { hour:'2-digit', minute:'2-digit', hour12:false }),
  })
  const showPhase = label && !done && !stopped
  return <Button className={styles.row} variant="plain" data-saved-work={recordKey(row)} data-workspace-id={row.workspaceId}
    aria-expanded={selected} title={hint} onClick={() => choose(row)}>
    <RecordName title={row.title} unread={unread} project={showProject ? row.project : undefined} />
    {label && <span className={styles.status} data-tone={done ? 'done' : waiting ? 'attention' : undefined}>
      <Icon size={15} role="img" aria-label={label} aria-hidden={!!showPhase} />
    </span>}
    {showPhase
      ? <span className={styles.phase} data-waiting={waiting}>{label}</span>
      : at && <time title={time.toLocaleString(i18n.language)}>{at}</time>}
  </Button>
}

function needsAttention(row: WorkHit) {
  return !row.closed && ['failed','blocked','interrupted','waiting','awaiting-approval','question','failure'].includes(row.state ?? row.result ?? '')
}

type Board = ReturnType<typeof useConversationBoard>
export function SuperAgentHistory({ conversationId, workspaces, onBack, groups, groupError, board, trigger, id, plans: unplaced, selectWorkflow, manage, setManage }: {
  conversationId: string; workspaces: readonly Project[]; onBack(): void; groups: WorkGroup[]; groupError?: string
  plans: SuperAgentWorkflow[]; selectWorkflow(selection: ProjectWorkflowSelection): void
  board: Board; trigger: RefObject<HTMLButtonElement>; id: string
  manage: boolean; setManage(manage: boolean): void
}) {
  const { t } = useTranslation('janus')
  const feed = useWorkContext()
  const focus = usePendingWorkFocus()
  const index = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  const [selected, setSelected] = useState<WorkHit>()
  const [query, setQuery] = useState<WorkQuery>({})
  const [collection, choose] = useState<Collection>('all')
  const [groupLimit, setGroupLimit] = useState(5)
  const inbox = useSuperAgentUIStore(state => state.inbox)
  const archived = useSuperAgentUIStore(state => state.archivedWork)
  const archiveWork = useSuperAgentUIStore(state => state.archiveWork)
  const inboxError = useSuperAgentUIStore(state => state.inboxErrors.length > 0)
  const current = !!(feed?.views.length || feed?.workflows.length || feed?.error || inboxError || inbox.some(r => !r.readAt))
  const searching = !!(query.workspaceId || query.query || query.since || query.backend || query.status || collection !== 'all')
  const items = new Map(board.allGroups.flatMap(g => g.items.filter(i => i.view).map(i => [i.id, i] as const)))
  const unread = new Set(inbox.filter(item => item.readAt === undefined).map(item => scopedWorkKey(item.workspaceId, item.workId)))
  for (const item of items.values()) if (item.state === 'done' && !board.cards.read(item)) unread.add(item.id)
  const unreadIds = collection === 'unread' ? JSON.stringify([...unread].sort()) : undefined
  const request = useMemo<WorkQuery>(() => ({ ...query, list: { archived, archivedOnly: collection === 'archived',
    unread: unreadIds ? JSON.parse(unreadIds) : undefined } }), [query, archived, collection, unreadIds])
  const changePage = useCallback(({ list: _list, ...next }: WorkQuery) => setQuery(next), [])
  const data = useHistoryRecords(workspaces, request, changePage, focus?.workspaceId)
  const { records, page } = data
  const related = collection === 'all' ? groups.filter(g => matchesWorkGroup(g, query)) : []
  const term = query.query?.trim().normalize('NFKC').toLowerCase()
  const plans = collection !== 'all' ? [] : unplaced.filter(flow =>
    (!query.workspaceId || flow.workspaceId === query.workspaceId) &&
    (!query.status || query.status === 'closed' || (query.status === 'ready' && flow.state === 'completed')) &&
    (!query.since || flow.updatedAt >= query.since) && (!query.before || flow.updatedAt < query.before) &&
    (!query.backend || flow.nodes.some(node => node.workerBackend === query.backend)) &&
    (!term || [flow.title, flow.goal, ...flow.nodes.map(node => node.label)].join(' ').normalize('NFKC').toLowerCase().includes(term)))
  const errors = [groupError, data.error, !window.electron.superAgent && t('superagent.historyUnavailable'),
    page?.unavailable.length && t('continuity.missing')].filter(Boolean).join('\n')
  const key = selected && recordKey(selected)
  const item = key ? items.get(key) : undefined
  const view = item?.view ?? feed?.views.find(v => scopedWorkKey(v.detail.work.workspaceId, v.detail.work.id) === key)
  const active = selected && workspaces.some(p => p.id === selected.workspaceId)
    ? records.find(r => recordKey(r) === key) ?? selected : undefined
  const update = (value: WorkQuery) => {
    setQuery(value); setSelected(undefined); data.clear(); setGroupLimit(5)
    if (index.current) index.current.scrollTop = 0
  }
  const back = () => {
    if (active && (!full || !index.current?.offsetWidth)) setSelected(undefined)
    else if (full) setFull(false)
    else onBack()
  }

  useEffect(() => {
    if (!focus || focus.target || feed?.loading) return
    const id = scopedWorkKey(focus.workspaceId, focus.workId)
    const resident = feed?.views.find(v => scopedWorkKey(v.detail.work.workspaceId, v.detail.work.id) === id)
    if (resident && (!currentReport(resident) || needsDecision(resident))) {
      setManage(true) // The live card handles focus, including approval and queue controls.
      return
    }
    const target = data.fallback.find(r => recordKey(r) === id)
    if (!target) return
    setManage(false); setQuery({}); choose('all'); setSelected(target)
    finishWorkFocus(focus)
  }, [focus, feed?.loading, feed?.views, data.fallback, setManage])

  // Keep the query and page mounted while the board displays live tasks.
  if (manage) return null

  const changeArchive = (row: WorkHit, revision: number) => {
    const id = recordKey(row), restore = archived[id] === revision
    archiveWork(id, restore ? undefined : revision)
    choose(restore ? 'all' : 'archived')
    setQuery({}); data.clear()
  }
  const activate = (rows: BoardItem[]) => {
    const owner = board.allGroups.find(g => (g.flow || g.plan) && g.items.some(i => i.id === rows[0].id))
    const folded = rows.filter(r => board.cards.folded.has(r.id))
    if (folded.length) board.cards.restore(...folded)
    useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })
    board.show(owner?.id ?? board.cards.id, rows[0].id)
  }
  const quick = !full && !searching
  const earlier = records.filter(r => !items.has(recordKey(r)))
  const attention = earlier.filter(needsAttention)
  const recent = earlier.filter(r => !needsAttention(r)).slice(0, 5)
  // Keep the source visible in cross-project searches even if just one row matches.
  const projectIds = new Set([...attention, ...recent].map(r => r.workspaceId))
  for (const entry of items.values()) if (entry.view) projectIds.add(entry.view.detail.work.workspaceId)
  const showProject = quick ? projectIds.size > 1 : workspaces.length > 1
  const rowButton = (row: WorkHit) => {
    const id = recordKey(row)
    return <RecordRow key={id} row={row} item={items.get(id)} unread={unread.has(id)} selected={key === id} choose={setSelected}
      showProject={showProject}
      disambiguate={records.some(r => r.workspaceId === row.workspaceId && r.title === row.title && r.workId !== row.workId)} />
  }
  const groupCards = (rows: WorkGroup[]) => <>
    {rows.slice(0, groupLimit).map(g => <GroupCard key={g.id} group={g} parent={groups.find(p => p.id === g.parentId)?.title} />)}
    {rows.length > groupLimit && <Button size="small" variant="plain" onClick={() => setGroupLimit(n => n + 5)}>{t('superagent.more')}</Button>}
  </>
  const pending = related.filter(g => ['proposed','blocked','interrupted','stale'].includes(g.state))
  const live = [...items.values()].filter(i => i.state === 'decision' || i.state === 'blocked')
  const canvasRow = (i: BoardItem) => {
    const detail = i.view!.detail
    const project = workspaces.find(p => p.id === detail.work.workspaceId)
    return project && rowButton(historyRow(detail, project.label))
  }
  // A completed plan is also available under its individual replies. Keep
  // the default menu free of duplicate cards and their execution controls.
  const visible = new Set([...items.keys(), ...recent.map(recordKey), ...attention.map(recordKey)])
  const other = related.filter(g => {
    if (pending.includes(g)) return false
    if (!quick) return true
    if (board.allGroups.some(b => b.plan?.id === g.id)) return false
    return g.state !== 'completed' || g.steps.some(s => !s.workId || !visible.has(scopedWorkKey(s.workspaceId, s.workId)))
  })
  // A restored flow may have all its work cards even when the initiating
  // message has been removed. Offer its plan under the existing group once.
  const remainingPlans = new Map(plans.map(flow => [scopedWorkKey(flow.workspaceId, flow.id), flow]))
  const sections = board.allGroups.map(group => ({
    group,
    rows: group.items.filter(i => i.view && !live.includes(i) && inHistoryList({
      workspaceId: i.view.detail.work.workspaceId, workId: i.view.detail.work.id,
      revision: i.view.detail.work.revision, state: i.view.schedule?.status,
    }, request.list)),
  })).filter(section => section.rows.length).map(section => {
    const plan = quick && section.group.flow && remainingPlans.get(section.group.id)
    if (plan) remainingPlans.delete(section.group.id)
    return { ...section, plan }
  })
  const hasData = !!(recent.length || other.length || pending.length || live.length || sections.length || attention.length || plans.length)
  const heading = full ? t('records.all') : active?.title ?? t('superagent.history')

  return <RecordPanel kind="history" id={id} trigger={trigger} title={heading}
    selected={active && key} full={full} back={active || full ? back : undefined}
    close={onBack} dismiss={() => useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })}
    controls={<>
      {!active && current && <ThemedTooltip label={t('records.manage')} placement="bottom">
        <Button variant="plain" data-history-manage="" aria-label={t('records.manage')} onClick={() => setManage(true)}>
          <ListTodo size={17} aria-hidden="true" />
          {inboxError && <CircleAlert size={14} aria-label={t('superagent.inboxError')} />}
        </Button>
      </ThemedTooltip>}
      {active && !full && <Button variant="plain" aria-label={t('records.expand')} title={t('records.expand')} onClick={() => setFull(true)}><Maximize size={15} /></Button>}
    </>}>
      {data.searchable && <div className={styles.tools}><HistoryFilters query={query} change={update} collection={collection} choose={choose} /></div>}
      <div className={styles.body}>
        <ScrollArea axis="y" ref={index} className={styles.list} data-history-list="">
          {errors && <p role="alert">{errors}</p>}
          {quick && <>
            {!!(pending.length || live.length || attention.length) && <section>
              <h3>{t('records.waiting')}</h3>{groupCards(pending)}{live.map(canvasRow)}{attention.map(rowButton)}
            </section>}
            {!!sections.length && <section>
              <h3>{t('records.here')}</h3>
              {sections.map(({ group, rows, plan }) => {
                if (rows.length === 1 && !group.flow && !group.plan) return canvasRow(rows[0])
                const folded = rows.filter(i => board.cards.folded.has(i.id))
                return <details className={styles.group} key={group.id}>
                  <summary><ChevronRight size={15} /><span>{groupTitle(group, t('board.title'))}</span>
                    {rows.some(i => unread.has(i.id)) && <i className={styles.unread} role="img" aria-label={t('board.unread')} />}
                    <small>{rows.filter(i => i.state === 'done').length} / {rows.length}</small>
                  </summary>
                  {plan && <SuperAgentWorkflowPlans plans={[plan]} compact onSelect={selectWorkflow} />}
                  {rows.map(canvasRow)}
                  {folded.length > 1 && <Button variant="plain" onClick={() => activate(folded)}>{t('board.restoreGroup')}</Button>}
                </details>
              })}
            </section>}
            {!!recent.length && <section>
              <h3>{t('records.earlier')}</h3>{recent.map(rowButton)}
            </section>}
            {!hasData && !errors && <div className={styles.empty}>{data.complete ? <>
              <h3>{t('superagent.emptyHistory')}</h3><p>{t('superagent.historyHint')}</p>
            </> : <p role="status">{t('common:status.loading')}</p>}</div>}
          </>}
          {!quick && <>
            <div className={styles.results}>
              <h3 role="status">{t(collection === 'archived' ? 'records.archived' : searching ? 'records.matches' : 'records.all')}
                {data.complete && ' · ' + (page?.total ?? records.length)}</h3>
              {searching && <Button size="small" variant="plain" onClick={() => { choose('all'); update({}) }}>{t('continuity.reset')}</Button>}
            </div>
            {groupCards(pending)}
            {data.complete && !records.length && !related.length && !plans.length && <p role="status">{t('continuity.noResults')}</p>}
            {records.map(rowButton)}
            {page && (!!query.offset || page.nextOffset !== null) && <div className={styles.pages}>
              <Button variant="plain" disabled={!query.offset} onClick={() => update({ ...query, offset: Math.max(0,(query.offset ?? 0)-20) })}>{t('continuity.prev')}</Button>
              <span>{Math.floor((query.offset ?? 0)/20)+1} / {Math.ceil(page.total/20)}</span>
              <Button variant="plain" disabled={page.nextOffset === null} onClick={() => update({ ...query, offset: page.nextOffset ?? 0 })}>{t('continuity.next')}</Button>
            </div>}
          </>}
          {!!remainingPlans.size && <section>
            <h3>{t('workflow.plans')}</h3>
            <SuperAgentWorkflowPlans plans={[...remainingPlans.values()]} compact onSelect={selectWorkflow} />
          </section>}
          {!!other.length && <details className={styles.group}>
            <summary><ChevronRight size={15} /><span>{t('continuity.related')}</span>
              <small>{other.length}</small>
            </summary>
            {groupCards(other)}
          </details>}
        </ScrollArea>
        {(active || full) && <ScrollArea axis="y" className={styles.reader} key={key} data-history-reader="">
          {active ? <HistoryReply row={active} view={view} item={item} full={full} groups={groups} conversationId={conversationId} onBack={onBack}
            tools={detail => <>
              {item && <Button size="small" variant="secondary" data-history-locate="" onClick={() => activate([item])}>
                <PanelsTopLeft size={13} />{t(board.cards.folded.has(item.id) ? 'board.restoreCard' : 'board.showCard')}
              </Button>}
              {full && (item ? ['done','stopped'].includes(item.state) : active.closed || (active.state
                ? ['ready','stopped','cancelled'].includes(active.state) : active.result === 'ready')) &&
                <Button size="small" variant="plain" data-history-archive="" onClick={() => changeArchive(active, detail.work.revision)}>
                  {t(archived[recordKey(active)] === detail.work.revision ? 'records.restore' : 'records.archive')}
                </Button>}
            </>} /> : <p className={styles.empty}>{t('records.pick')}</p>}
        </ScrollArea>}
      </div>
      {!active && !full && <RecordLink onClick={() => setFull(true)}>{t('records.expand')}</RecordLink>}
  </RecordPanel>
}
