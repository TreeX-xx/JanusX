import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronUp, Columns2, Grid2X2, LayoutGrid, MessageSquare, Pause, Play, Square, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isUserFacingReportSummary } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { Button, ScrollArea, Select } from '@janusx/ui'
import type { PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'
import type { SuperAgentWorkflow } from '../../../../shared/superagent-workflow'
import type { WorkerShortcut } from '../../../../shared/worker-shortcuts'
import { useSuperAgentUIStore } from '../../stores/superagent-ui'
import { useJanusChatRegistry } from './JanusChatProvider'
import { useWorkContext, useWorkflowControl } from './SuperAgentWork'
import { scopedWorkKey, useSuperAgentPresentation } from './SuperAgentPresentation'
import { arrangeCards, currentReport, groupsForConversation, orderedItems, visibleItems, type BoardGroup, type BoardItem } from './workerBoard'
import { WorkerConnections } from './WorkerConnections'
import { WorkerTile } from './WorkerTile'
import styles from './SuperAgentBoard.module.css'

export type BoardTarget = Extract<WorkerShortcut, { kind:'worker' }>

// weave:agent-superagent-entry — this view never owns a task or dispatches a plan.
export function useConversationBoard(rootId: string, topics: PersistedJanusConversation[]) {
  const context = useWorkContext()
  const report = useSuperAgentPresentation()?.report
  const registry = useJanusChatRegistry()
  // A failed delivery, routing ambiguity or Janus question must be reachable
  // even if a Worker is streaming. Allow a deliberate return to the canvas.
  const attention = registry.attentionIds.has(rootId) ? rootId : topics.find(row => {
    const topic = row.topic!
    return registry.attentionIds.has(row.id) || topic.state === 'choice' || topic.diagnostic ||
      topic.inputs.some(input => input.state === 'failed' || input.state === 'paused') ||
      (topic.direct && row.messages[0]?.context?.delivery === 'failed')
  })?.id
  const [choice, setChoice] = useState<{ rootId: string; group?: string; chat?: boolean; acknowledged?: string }>()
  const ids = JSON.stringify([rootId, ...topics.map(topic => topic.id)])
  const groups = useMemo(() => groupsForConversation(new Set<string>(JSON.parse(ids)), context?.views ?? [], context?.workflows ?? []),
    [ids, context?.views, context?.workflows])
  const current = rootId === choice?.rootId ? choice : undefined
  const group = groups.find(row => row.id === current?.group) ?? groups[0]
  const show = (chat: boolean, next = group?.id) => setChoice({ rootId, group: next, chat, acknowledged: attention })
  const live = group?.items.some(item => !['done', 'stopped'].includes(item.state))
  const active = !!group && !report && (!attention || current?.acknowledged === attention) && !(current?.chat ?? !live)
  const focus = useSuperAgentUIStore(state => state.workFocus)
  useLayoutEffect(() => {
    if (!focus || focus.handled || focus.target !== 'decisions') return
    const id = scopedWorkKey(focus.workspaceId, focus.workId)
    const target = groups.find(row => row.items.some(item => item.id === id))
    if (target && (!active || target !== group) && !report) setChoice({ rootId, group: target.id, chat: false, acknowledged: attention })
    if (!target && active) setChoice({ rootId, group: group.id, chat: true })
  }, [active, focus, group, groups, rootId, report, attention])
  // Only retain a completed plan if it actually appeared in the workspace.
  const remember = () => { if (current?.chat === undefined) setChoice({ rootId, chat: false }) }
  return { groups, group, active, live, show, remember, error: context?.error }
}

type Board = ReturnType<typeof useConversationBoard>

function PlanControls({ flow }: { flow: SuperAgentWorkflow }) {
  const { t } = useTranslation('janus')
  const context = useWorkContext()
  const { busy, error, control, confirmStop, setConfirmStop } = useWorkflowControl(flow, () => context!.refresh(flow.workspaceId))
  const pause = flow.state === 'running'
  const action = t(pause ? 'workflow.pause' : 'workflow.resume')
  return <>
    {['running','paused','blocked','interrupted'].includes(flow.state) && <Button variant="plain" type="button" disabled={busy} title={action} aria-label={action}
      onClick={() => void control(pause ? 'pause' : 'resume')}>{pause ? <Pause size={13} /> : <Play size={13} />}</Button>}
    {!['completed','stopped','stopping'].includes(flow.state) && <Button variant="plain" type="button" title={t('workflow.stop')} aria-label={t('workflow.stop')}
      disabled={busy} onClick={() => setConfirmStop(true)}><Square size={12} /></Button>}
    {confirmStop && <div className={styles.confirm} role="group" aria-label={t('workflow.stop')} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); setConfirmStop(false) }
    }}>
      <p>{t('workflow.stopHint')}</p>
      <Button variant="plain" type="button" autoFocus disabled={busy} onClick={() => setConfirmStop(false)}>{t('topics.cancel')}</Button>
      <Button variant="plain" type="button" disabled={busy} onClick={() => void control('stop')}>{t('workflow.stop')}</Button>
    </div>}
    {error && <span className={styles.issue} role="alert">{error}</span>}
  </>
}

function BoardCanvas({ board, group, rootId, supplement }: {
  board: Board; group: BoardGroup; rootId: string; supplement(target: BoardTarget): void
}) {
  const { t } = useTranslation('janus')
  const { flow } = group
  const context = useWorkContext(), capacity = context?.schedule
  const grid = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState<number>()
  const [wired, setWired] = useState(true)
  const [focus, setFocus] = useState<string>()
  const [hover, setHover] = useState<string>()
  const [zoom, setZoom] = useState<string>()
  const [details, setDetails] = useState<string>()
  const items = orderedItems(group.items)
  const enlarged = items.find(item => item.id === zoom)
  const shown = enlarged ? [enlarged] : visibleItems(items, limit ?? 6, focus)
  const visible = new Set(shown.map(item => item.id))
  const topology = JSON.stringify(shown.map(item => [item.id,item.dependencies]))
  const slots = useMemo(() => {
    const links = JSON.parse(topology)
    const dual = arrangeCards(links, 2), wide = arrangeCards(links, 3)
    return new Map<string, React.CSSProperties>(links.map(([id]: [string],i:number) => [id, { '--dual':dual[i], '--wide':wide[i] }]))
  }, [topology])
  const hasLinks = items.some(item => item.dependencies.length)
  const merge = shown.length === 3 && shown[2].dependencies.includes(shown[0].id) && shown[2].dependencies.includes(shown[1].id)
  const done = items.filter(item => item.state === 'done').length
  const reveal = (id: string) => {
    setFocus(id); setZoom(undefined); setDetails(undefined)
    requestAnimationFrame(() => {
      const entry = [...grid.current?.querySelectorAll<HTMLElement>('[data-board-key]') ?? []].find(child => child.dataset.boardKey === id)
      entry?.focus({ preventScroll: true })
      entry?.scrollIntoView({ block:'nearest', inline:'nearest' })
    })
  }
  const workFocus = useSuperAgentUIStore(state => state.workFocus)
  useLayoutEffect(() => {
    if (!workFocus || workFocus.handled || workFocus.target !== 'decisions') return
    const id = scopedWorkKey(workFocus.workspaceId, workFocus.workId)
    if (group.items.some(item => item.id === id)) { setZoom(undefined); setFocus(id) }
  }, [workFocus, group.items])
  const title = (row: BoardGroup) => row.flow?.title ?? t('board.independent')
  const select = (n: number) => {
    setZoom(undefined); setDetails(undefined)
    setLimit(current => current === n ? undefined : n)
  }
  return <div className={styles.canvas} data-solo={items.length === 1 && !enlarged || undefined} onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !enlarged || (event.target as HTMLElement).closest('form,dialog,[role="dialog"]')) return
    event.stopPropagation()
    reveal(enlarged.id)
  }}>
    <header className={styles.toolbar}>
      {board.groups.length > 1 ? <Select appearance="unstyled" className={styles.groupSelect}
        ariaLabel={t('board.choose')} value={group.id} displayLabel={title(group)} onChange={id => board.show(false,id)}
        options={board.groups.map(row => ({ value:row.id, label:`${title(row)} · ${row.items.filter(item => item.state === 'done').length}/${row.items.length}` }))} />
        : <strong className={styles.title} title={flow?.goal ?? title(group)}>{title(group)}</strong>}
      <div className={styles.meter} role="group" aria-label={t('workflow.progress', { done, total:items.length })}>
        {items.map((item, i) => {
          const label = `${i+1}. ${item.title} · ${t(`board.state.${item.state}`)}`
          return <Button variant="plain" key={item.id} type="button" data-step={item.state} aria-label={label} title={label} aria-pressed={item.id === focus}
            onClick={() => reveal(item.id)}><i>{item.state === 'done' && <Check size={9} strokeWidth={3.5} />}</i></Button>
        })}
      </div>
      <span className={styles.count} data-board-count="" aria-live="polite">{done}/{items.length}</span>
      {capacity && <small className={styles.capacity} data-board-capacity="" title={t('superagent.capacitySummary', { occupied:capacity.occupied, capacity:capacity.maxConcurrentWorkers })}>
        {t('superagent.capacityOccupied', { occupied:capacity.occupied, capacity:capacity.maxConcurrentWorkers })}</small>}
      <span className={styles.spacer} />
      {flow && <PlanControls flow={flow} />}
      {items.length > 2 && <div className={styles.layouts}>
        {[2,4,6].map((n,i) => {
          const Icon = [Columns2, Grid2X2, LayoutGrid][i]
          const label = t('board.layout', { count:n })
          return <Button variant="plain" key={n} type="button" data-board-limit={n} title={label} aria-label={label} aria-pressed={limit === n && !enlarged}
            onClick={() => select(n)}><Icon size={13} /></Button>
        })}
      </div>}
      {hasLinks && <Button variant="plain" type="button" className={styles.wireToggle} aria-label={t('board.links')} title={t('board.links')} aria-pressed={wired}
        onClick={() => { setWired(!wired); setZoom(undefined); setDetails(undefined) }}>
        <Workflow size={14} /><span>{t('board.orchestrate')}</span></Button>}
    </header>
    {(flow?.diagnostic || board.error) && <p className={styles.warning} role="alert">{flow?.diagnostic || board.error}</p>}
    <ScrollArea className={styles.scene} data-board-scene="">
      <div ref={grid} className={styles.grid} data-count={Math.min(shown.length,6)} data-merge={merge || undefined}
        data-question={shown.some(row => row.state === 'decision') || undefined}
        data-wired={wired && hasLinks || undefined} style={{ '--count':shown.length } as React.CSSProperties}>
        {items.map(item => <WorkerTile key={item.id} placement={slots.get(item.id)} item={item} items={items} hidden={!visible.has(item.id)} conversationId={flow?.conversationId ?? rootId}
          selected={item.id === focus} trace={setHover} expanded={item.id === zoom} details={item.id === details} locate={reveal}
          toggleZoom={() => { setFocus(item.id); setDetails(undefined); setZoom(zoom === item.id ? undefined : item.id) }}
          toggleDetails={() => { setFocus(item.id); setZoom(item.id); setDetails(details === item.id ? undefined : item.id) }}
          supplement={() => {
            const work = item.view?.detail.work
            if (work) supplement({ kind:'worker', workspaceId:work.workspaceId, workId:work.id, title:work.title })
          }} />)}
        {wired && hasLinks && !enlarged && <WorkerConnections items={shown} selected={hover ?? focus} locate={reveal} />}
      </div>
    </ScrollArea>
  </div>
}

function StatusLine({ items, topics, rootId }: { items: BoardItem[]; topics: PersistedJanusConversation[]; rootId: string }) {
  const { t } = useTranslation('janus')
  const registry = useJanusChatRegistry()
  const busy = [...topics].reverse().find(topic => registry.streamingIds.has(topic.id))
  const chat = registry.getController(busy?.id ?? topics.at(-1)?.id ?? rootId)
  const last = chat.messages.at(-1)
  const latest = chat.pendingContent || (last?.role === 'assistant' && !last.id.startsWith('worker-report:') ? last.content : '')
  const decision = items.find(item => item.state === 'decision' || item.state === 'blocked')
  const working = items.find(item => ['running','checking','starting'].includes(item.state))
  const next = decision ?? working ?? items.find(item => item.state !== 'done') ?? orderedItems(items).at(-1)!
  const label = next.title + ' · ' + t(`board.state.${next.state}`)
  const complete = next.state === 'done'
  const report = complete && next.view ? currentReport(next.view) : undefined
  // Do not keep promising a future handoff after it has finished.
  const result = report && isUserFacingReportSummary(report.summary) ? report.summary : label
  const summary = chat.pendingContent || (complete ? result : decision || !working ? label : latest.trim() || label)
  return <>
    {complete && !chat.pendingContent ? <Check size={13} aria-hidden="true" /> : <span className={styles.pulse} aria-hidden="true" />}
    <span className={styles.line}>{summary.slice(0,240).replace(/\s+/g,' ')}</span>
  </>

}

export function SuperAgentBoard({ board, rootId, topics, open, suppressed, supplement }: {
  suppressed: boolean
  board: Board; rootId: string; topics: PersistedJanusConversation[]; open: boolean; supplement(target: BoardTarget): void
}) {
  const { t } = useTranslation('janus')
  const registry = useJanusChatRegistry()
  const element = useRef<HTMLElement>(null)
  const group = board.group
  useLayoutEffect(() => {
    if (open) board.remember()
    // A compact pane can hide a wide, manually opened monitor. Keep its
    // transcript in view when the monitored workflow has already finished.
    if (suppressed && board.active && !board.live) board.show(true)
  }, [open, suppressed, board])
  if (!group) return null
  const waiting = group.items.filter(row => row.state === 'decision' || row.state === 'blocked')
  const showTopic = (id: string) => {
    board.show(true)
    requestAnimationFrame(() => {
      const topic = document.getElementById('topic-' + id)
      if (topic && element.current?.closest('[data-superagent-workspace]')?.contains(topic)) topic.scrollIntoView({block:'start'})
    })
  }
  return <section ref={element} hidden={suppressed} className={styles.board} data-superagent-board="" data-board-open={open} aria-label={t('board.title')}>
    <div hidden={!open} className={styles.stage}>
      <BoardCanvas key={group.id} board={board} group={group} rootId={rootId} supplement={supplement} />
    </div>
    <nav className={styles.tabs} aria-label={t('board.tabs')}>
      <Button variant="plain" type="button" aria-pressed={!open} onClick={() => board.show(true)}><MessageSquare size={13} />{t('board.chat')}</Button>
      <Button variant="plain" type="button" aria-pressed={open} onClick={() => board.show(false)}><LayoutGrid size={13} />
        <span>{group.flow?.title || t('board.title')}</span>{waiting.length > 0 && <i className={styles.notice} aria-label={t('board.attention')} />}</Button>
      {topics.filter(topic => !topic.topic?.direct && (topic.topic?.fork || (topics.length > 1 && topic.id !== group.flow?.conversationId))).slice(-3)
        .map(topic => <Button variant="plain" type="button" key={topic.id} title={topic.title} onClick={() => showTopic(topic.id)}><span>{topic.title}</span>
          {registry.streamingIds.has(topic.id) && <i className={styles.live} />}</Button>)}
    </nav>
    {open && <Button variant="plain" type="button" className={styles.preview} aria-label={t('board.read')} onClick={() => board.show(true)}>
      <StatusLine items={group.items} topics={topics} rootId={rootId} /><ChevronUp size={12} />
    </Button>}
  </section>
}
