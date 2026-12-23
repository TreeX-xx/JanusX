import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Bookmark, BookOpen, Check, ChevronUp, Columns2, Grid2X2, History, Layers3, LayoutGrid, Pause, Play, Square, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, ScrollArea, Select } from '@janusx/ui'
import type { JanusChatMessage, PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'
import { workflowDecisionState, type SuperAgentWorkflow, type WorkflowDecision } from '../../../../shared/superagent-workflow'
import type { WorkerShortcut } from '../../../../shared/worker-shortcuts'
import { finishWorkFocus, usePendingWorkFocus, useSuperAgentUIStore } from '../../stores/superagent-ui'
import { useJanusChatRegistry } from './JanusChatProvider'
import { useWorkContext, useWorkflowControl } from './SuperAgentWork'
import { scopedWorkKey } from './SuperAgentPresentation'
import { arrangeCards, boardOverview, boardStateKey, gateId, groupsForConversation, groupTitle, needsDecision, orderedItems, parallelCanvas, runNumber, runStatus, visibleItems, type BoardGroup } from './workerBoard'
import { projectWorkflowOrigin } from '../../../../shared/project-workflow'
import { WorkflowOverview, type OverviewView } from './WorkflowOverview'
import { useWorkflowDraft, useWorkflowScroll } from './WorkflowDrafts'
import { WorkerConnections, type WireItem } from './WorkerConnections'
import { WorkflowDecisionCard, gateKey, letter, usePreselectedHint, type GateDraft } from './WorkflowDecision'
import { decisionPositions, workflowGraph } from './workflowLayout'
import { WorkerTile } from './WorkerTile'
import { useFeaturedWorkers } from './WorkerPreviewActions'
import styles from './SuperAgentBoard.module.css'

export type BoardTarget = Extract<WorkerShortcut, { kind:'worker' }>

// weave:agent-superagent-entry — this view never owns a task or dispatches a plan.
export function useConversationBoard(rootId: string, topics: PersistedJanusConversation[]) {
  const context = useWorkContext()
  const registry = useJanusChatRegistry()
  // A failed delivery, routing ambiguity or Janus question must be reachable
  // even if a Worker is streaming. Allow a deliberate return to the canvas.
  const topicAttention = registry.attentionIds.has(rootId) ? rootId : topics.find(row => {
    const topic = row.topic!
    return registry.attentionIds.has(row.id) || topic.state === 'choice' || topic.diagnostic ||
      topic.inputs.some(input => input.state === 'failed' || input.state === 'paused') ||
      (topic.direct && row.messages[0]?.context?.delivery === 'failed')
  })?.id
  const [choice, setChoice] = useState<{ rootId: string; group?: string; chat?: boolean; acknowledged?: string
    panel?: 'overview' | 'library'; overview?: OverviewView; source?: SuperAgentWorkflow; locate?: { id: string }; follow?: string }>()
  const ids = JSON.stringify([rootId, ...topics.map(topic => topic.id)])
  const groups = useMemo(() => groupsForConversation(new Set<string>(JSON.parse(ids)), context?.views ?? [], context?.workflows ?? []),
    [ids, context?.views, context?.workflows])
  const followUps = new Map<string, JanusChatMessage>()
  for (const topic of topics) {
    const message = topic.messages[0], target = message?.context?.worker
    if (!topic.topic?.direct || target?.kind !== 'worker' || target.workspaceId !== topic.topic.workspaceId) continue
    const key = scopedWorkKey(target.workspaceId, target.workId)
    const previous = followUps.get(key)
    if (!previous || message.timestamp >= previous.timestamp) followUps.set(key, message)
  }
  const current = rootId === choice?.rootId ? choice : undefined
  const [batch, setBatch] = useState<{ rootId: string; ids: string[] }>()
  const parallel = useMemo(() => parallelCanvas(groups, batch?.rootId === rootId ? batch.ids : [], rootId), [groups, batch, rootId])
  useLayoutEffect(() => {
    if (batch?.rootId !== rootId || batch.ids.length !== parallel.ids.length ||
      batch.ids.some((id, i) => id !== parallel.ids[i])) setBatch({ rootId, ids: parallel.ids })
  }, [rootId, batch, parallel.ids])
  const combined = parallel.ids.length > 1 ? parallel.canvas : undefined
  const choices = combined ? [combined, ...groups] : groups
  const selected = choices.find(row => row.id === current?.group)
  const group = selected ?? (groups[0]?.flow ? groups[0] : parallel.active ? parallel.canvas : combined) ?? groups[0]
  // Some restored plans and requests have no card to display them on yet.
  const attention = topicAttention ?? (!group && (
    context?.views.some(view => needsDecision(view)) || context?.workflows.some(flow => flow.conversationId === rootId)
  ) ? rootId : undefined)
  const chatOpen = !!current?.chat || (!!attention && !current?.panel && current?.acknowledged !== attention)
  const active = !chatOpen && !!(group || current?.panel)
  const toggleChat = () => setChoice({ ...current, rootId, chat: !chatOpen, acknowledged: attention, follow: undefined })
  const show = (next = current?.group, locate?: string, overview?: OverviewView) =>
    setChoice({ rootId, group: next, overview, acknowledged: attention, locate: locate ? { id: locate } : undefined })
  const inspect = (panel: 'overview' | 'library', source?: SuperAgentWorkflow) =>
    setChoice({ rootId, panel, source, group: current?.group, chat: false, acknowledged: attention,
      overview: panel === 'overview' ? current?.overview : undefined })
  // Follow only the exact submission from the library. Any subsequent manual
  // navigation cancels this request, even when two runs share a name and goal.
  const follow = (eventId: string) => setChoice(old => old !== choice ? old :
    { rootId, group: group?.id, follow: eventId })
  useLayoutEffect(() => {
    if (!current?.follow || attention) return
    const next = groups.find(row => row.flow && row.items.some(item => item.view?.detail.inputs.some(input =>
      input.id === row.flow!.sourceInputId && input.eventId === current.follow)))
    if (next) setChoice({ rootId, group: next.id, chat: false })
  }, [rootId, groups, current?.follow, attention])
  useLayoutEffect(() => {
    if (!attention && current?.acknowledged) setChoice({ ...current, acknowledged: undefined })
  }, [attention, current])
  const focus = usePendingWorkFocus()
  useLayoutEffect(() => {
    if (!focus || context?.loading) return
    const id = scopedWorkKey(focus.workspaceId, focus.workId)
    const target = group?.items.some(item => item.id === id) ? group : groups.find(row => row.items.some(item => item.id === id))
    // An approval may already be resolved by the time its notification is opened.
    // Its status is still useful, and a stale request must not keep reopening the board.
    if (focus.target === 'decisions') {
      const view = context?.views.find(row => scopedWorkKey(row.detail.work.workspaceId, row.detail.work.id) === id)
      if (!view || !needsDecision(view)) {
        useSuperAgentUIStore.setState({ workFocus: { workspaceId: focus.workspaceId, workId: focus.workId } })
        return
      }
    }
    // Notifications and report links use the same canvas as the composer. Never
    // attach a different conversation's work to this one just to reveal it.
    const history = !target && focus.target !== 'decisions'
    if (useSuperAgentUIStore.getState().historyOpen !== history) useSuperAgentUIStore.setState({ historyOpen: history })
    if (target && (!active || current?.panel || target !== group)) setChoice({ rootId, group: target.id, chat: false, acknowledged: attention })
    if (!target && !history && !chatOpen) setChoice({ rootId, group: group?.id, chat: true })
  }, [active, chatOpen, focus, group, groups, rootId, attention, context?.loading, context?.views, current?.panel])
  // Only retain a completed plan if it actually appeared in the workspace.
  const remember = () => {
    if (!current?.panel && !current?.follow && group?.flow && current?.group !== group.id) setChoice({ rootId, chat: false, group: group.id, acknowledged: attention })
  }
  const { runs, sections } = useMemo(() => boardOverview(groups), [groups])
  return { groups, group, choices, combined, followUps, active, chatOpen, toggleChat, attention, show, follow, remember, runs, inspect, panel: current?.panel, source: current?.source, locate: current?.locate,
    pending: sections.needsYou.length, sections, overview: current?.overview, error: context?.error }
}

type Board = ReturnType<typeof useConversationBoard>

export function WorkflowTabs({ board, workspaceId, history }: { board: Board; workspaceId: string | null; history: boolean }) {
  const { t } = useTranslation('janus')
  const closeHistory = () => useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })
  return <div className={styles.sections} data-workflow-tabs="">
    {board.panel && <Button variant="plain" data-workflow-tab="board" aria-label={t('board.restore')} title={t('board.restore')}
      onClick={() => { closeHistory(); board.show() }}>
      <ArrowLeft size={15} />
    </Button>}
    {board.runs.length > 1 && <Button variant="plain" data-workflow-tab="overview" aria-label={t('orchestration.overview')} title={t('orchestration.overview')}
      aria-pressed={!history && board.panel === 'overview'} onClick={() => { closeHistory(); board.panel === 'overview' ? board.show() : board.inspect('overview') }}>
      <Layers3 size={14} /><span>{t('orchestration.overview')}</span><small data-attention={board.pending || undefined}>{board.runs.length}</small>
    </Button>}
    <Button variant="plain" data-workflow-tab="library" disabled={!workspaceId} aria-label={t('orchestration.library')} title={t(workspaceId ? 'orchestration.library' : 'orchestration.pickProject')}
      aria-pressed={!history && board.panel === 'library'} onClick={() => { closeHistory(); board.inspect('library') }}>
      <BookOpen size={15} />
    </Button>
  </div>
}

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
  const scene = useRef<HTMLDivElement>(null)
  useWorkflowScroll('scene/' + group.id, scene)
  const [limit, setLimit] = useWorkflowDraft<number | undefined>('limit/' + group.id, undefined)
  const [wired, setWired] = useWorkflowDraft('wired/' + group.id, true)
  const [focus, setFocus] = useWorkflowDraft<string | undefined>('focus/' + group.id, undefined)
  const [hover, setHover] = useState<string>()
  const [zoom, setZoom] = useWorkflowDraft<string | undefined>('zoom/' + group.id, undefined)
  const items = orderedItems(group.items)
  const enlarged = items.find(item => item.id === zoom)
  const [drafts, setDrafts] = useWorkflowDraft<Record<string, GateDraft>>('gates/' + group.id, {})
  const gates = flow?.decisions ?? []
  const gated = !!gates.length && !enlarged
  const graph = gated ? workflowGraph(flow!.nodes, gates) : []
  const { proposal, areas } = decisionPositions(graph)
  const shown = enlarged ? [enlarged] : gated ? items : visibleItems(items, limit ?? 6, focus)
  const byStep = new Map(items.map(row => [row.node?.key, row]))
  const draft = (gate: WorkflowDecision) => drafts[gateKey(flow!, gate)] ?? {}
  const change = (gate: WorkflowDecision, value: GateDraft) =>
    setDrafts(old => ({ ...old, [gateKey(flow!, gate)]: value }))
  const wires = gated ? graph.map<WireItem>(row => {
    const dependencies = row.dependencies.map(key => byStep.get(key)?.id ?? gateId(key))
    if (!row.gate) return { ...byStep.get(row.key)!, dependencies }
    const state = workflowDecisionState(flow!, row.gate)
    const { option, folded, review } = draft(row.gate)
    const picked = row.gate.options.find(item => item.key === (state.choice?.optionKey ?? option))
    const ports = JSON.stringify([state.reportIds, state.choice ? !!review : !folded])
    return { id: gateId(row.key), title: row.gate.question, dependencies, gate: true, ports,
      selectedSource: picked && byStep.get(picked.sourceKey)?.id, state: state.choice ? 'done' : state.ready ? 'decision' : 'waiting' }
  }) : shown
  const visible = new Set(shown.map(item => item.id))
  const topology = JSON.stringify(shown.map(item => [item.id,item.dependencies]))
  const slots = useMemo(() => {
    const links = JSON.parse(topology)
    const dual = arrangeCards(links, 2), wide = arrangeCards(links, 3)
    return new Map<string, React.CSSProperties>(links.map(([id]: [string],i:number) => [id, { '--dual':dual[i], '--wide':wide[i] }]))
  }, [topology])
  const hasLinks = items.some(item => item.dependencies.length)
  const previews = useFeaturedWorkers(gates.length || enlarged ? [] : shown, rootId)
  const featured = previews.length === 1 ? previews[0] : undefined
  const solo = !gated && !enlarged && items.length === 1
  const pair = !gated && !enlarged && shown.length === 2
  const merge = !featured && !gated && shown.length === 3 && shown[2].dependencies.includes(shown[0].id) && shown[2].dependencies.includes(shown[1].id)
  const awaiting = merge && ['waiting', 'queued', 'paused'].includes(shown[2].state)
  const done = items.filter(item => item.state === 'done').length
  const reveal = (id: string) => {
    setFocus(id); setZoom(undefined)
    const gate = gates.find(row => gateId(row.key) === id)
    if (gate) change(gate, { ...draft(gate), folded: false, review: !!workflowDecisionState(flow!, gate).choice })
    requestAnimationFrame(() => {
      const entry = [...grid.current?.querySelectorAll<HTMLElement>('[data-board-key],[data-gate-key]') ?? []].find(child => (child.dataset.boardKey ?? child.dataset.gateKey) === id)
      const target = entry?.querySelector<HTMLElement>('[data-worker-question] textarea:enabled,[data-pet-request],[data-gate-option]:not(:disabled)')
      ;(target ?? entry)?.focus({ preventScroll: true })
      entry?.scrollIntoView({ block:'nearest', inline:'nearest' })
    })
  }
  const workFocus = usePendingWorkFocus()
  useLayoutEffect(() => {
    if (!workFocus || !board.active) return
    const id = scopedWorkKey(workFocus.workspaceId, workFocus.workId)
    const item = group.items.find(row => row.id === id)
    if (!item) return
    setZoom(undefined)
    setFocus(id)
    // A workflow may supply a node before a Worker is attached, or after it retired.
    if (workFocus.target === 'decisions' && item.view && !['waiting','done','stopped'].includes(item.state)) return
    const frame = requestAnimationFrame(() => {
      const tile = grid.current?.querySelector<HTMLElement>(`[data-board-key="${CSS.escape(id)}"]`)
      tile?.focus({ preventScroll: true })
      tile?.scrollIntoView({ block: 'nearest' })
      finishWorkFocus(workFocus)
    })
    return () => cancelAnimationFrame(frame)
  }, [workFocus, board.active, group.items, setFocus, setZoom])
  const title = (row: BoardGroup) => {
    if (row === board.combined) return t('board.independent')
    const number = runNumber(row, board.groups)
    return groupTitle(row, t('board.independent')) + (number ? ' #' + number : '')
  }
  const origin = flow && projectWorkflowOrigin(flow.key)
  const pending = runStatus(group).gate
  const pick = (key?: string) => {
    if (!flow || !key || flow.state !== 'running') return
    const gate = gates.find(row => {
      const state = workflowDecisionState(flow, row)
      return state.ready && !state.choice && row.options.filter(option => option.sourceKey === key).length === 1
    })
    if (!gate) return
    const index = gate.options.findIndex(option => option.sourceKey === key)
    const option = gate.options[index]
    return { letter: letter(index), selected: draft(gate).option === option.key, pick: () => {
      change(gate, { option: option.key })
      setZoom(undefined); setFocus(undefined)
      requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-workflow-gate="${CSS.escape(gate.key)}"]`)?.scrollIntoView({ block: 'nearest' }))
    } }
  }
  const locate = board.locate
  const revealed = useRef<typeof locate>()
  useLayoutEffect(() => {
    if (locate && locate !== revealed.current) reveal(locate.id)
    revealed.current = locate
  })
  const select = (n: number) => {
    setZoom(undefined)
    setLimit(current => current === n ? undefined : n)
  }
  const singleView = solo && !flow ? items[0].view : undefined
  const heading = singleView
    ? singleView.workspaceLabel ?? context?.workspaces.find(row => row.id === singleView.detail.work.workspaceId)?.label ?? t('board.independent')
    : title(group)
  return <div className={styles.canvas} data-solo={solo || undefined} data-pair={pair || undefined} onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !enlarged || (event.target as HTMLElement).closest('form,dialog,[role="dialog"]')) return
    event.stopPropagation()
    reveal(enlarged.id)
  }}>
    <header className={styles.toolbar}>
      {board.groups.length > 1 ? <Select appearance="unstyled" className={styles.groupSelect}
        ariaLabel={t('board.choose')} value={group.id} displayLabel={title(group)} onChange={id => board.show(id)}
        options={board.choices.map(row => ({ value:row.id, label:`${title(row)} · ${row.items.filter(item => item.state === 'done').length}/${row.items.length}` }))} />
        : <strong className={styles.title} title={flow?.goal ?? title(group)}>{heading}</strong>}
      {origin && <span className={styles.origin} title={flow?.title}><BookOpen size={13} /><span>{flow?.title}</span> v{origin.version}</span>}
      {items.length > 1 && <div className={styles.meter} role="group" aria-label={t('workflow.progress', { done, total:items.length })}>
        {items.map((item, i) => {
          const label = `${i+1}. ${item.title} · ${t(boardStateKey(item))}`
          return <Button variant="plain" key={item.id} type="button" data-step={item.state} aria-label={label} title={label} aria-pressed={item.id === focus}
            onClick={() => reveal(item.id)}><i>{item.state === 'done' && <Check size={9} strokeWidth={3.5} />}</i></Button>
        })}
      </div>}
      <span className={styles.count} data-board-count="" aria-live="polite">{done}/{items.length}</span>
      <span className={styles.spacer} />
      {capacity && <small className={styles.capacity} data-board-capacity="" title={t('superagent.capacitySummary', { occupied:capacity.occupied, capacity:capacity.maxConcurrentWorkers })}>
        {t('superagent.capacityOccupied', { occupied:capacity.occupied, capacity:capacity.maxConcurrentWorkers })}</small>}
      {flow && !flow.unsupportedDecision && <PlanControls flow={flow} />}
      {pending && <Button variant="plain" className={styles.locateDecision} onClick={() => reveal(gateId(pending.key))}>
        <i className={styles.notice} />{t('orchestration.pending')}</Button>}
      {flow && !flow.unsupportedDecision && <Button variant="plain" data-board-save="" aria-label={t('orchestration.saveFrom')} title={t('orchestration.saveFrom')}
        onClick={() => board.inspect('library', flow)}><Bookmark size={14} /><span>{t('orchestration.saveFrom')}</span></Button>}
      {items.length > 2 && !gates.length && <div className={styles.layouts}>
        {[2,4,6].map((n,i) => {
          const Icon = [Columns2, Grid2X2, LayoutGrid][i]
          const label = t('board.layout', { count:n })
          return <Button variant="plain" key={n} type="button" data-board-limit={n} title={label} aria-label={label} aria-pressed={limit === n && !enlarged}
            onClick={() => select(n)}><Icon size={13} /></Button>
        })}
      </div>}
      {hasLinks && <Button variant="plain" type="button" className={styles.wireToggle} aria-label={t('board.links')} title={t('board.links')} aria-pressed={wired}
        onClick={() => { setWired(!wired); setZoom(undefined) }}>
        <Workflow size={14} /><span>{t('board.orchestrate')}</span></Button>}
    </header>
    {(flow?.diagnostic || board.error) && <p className={styles.warning} role="alert">{flow?.unsupportedDecision ? t('orchestration.upgrade') : flow?.diagnostic || board.error}</p>}
    <ScrollArea ref={scene} className={styles.scene} data-board-scene="">
      <div ref={grid} className={styles.grid} data-count={Math.min(shown.length,6)} data-merge={merge && !awaiting || undefined}
        data-awaiting={awaiting || undefined} data-featured={featured}
        data-proposals={proposal?.targets.length} data-gates={gated || undefined}
        data-question={shown.some(row => row.state === 'decision') || undefined}
        data-wired={wired && hasLinks || undefined} style={{ '--count':shown.length } as React.CSSProperties}>
        {items.map(item => <WorkerTile key={item.id} placement={gated ? areas.get(item.node!.key) : slots.get(item.id)}
          proposal={pick(item.node?.key)} item={item} items={items} hidden={!visible.has(item.id)} rootId={rootId}
          followUp={board.followUps.get(item.id)}
          selected={item.id === focus} trace={setHover} expanded={item.id === zoom} featured={previews.includes(item.id)} locate={reveal}
          toggleZoom={() => { setFocus(item.id); setZoom(zoom === item.id ? undefined : item.id) }}
          supplement={() => {
            const work = item.view?.detail.work
            if (work) supplement({ kind:'worker', workspaceId:work.workspaceId, workId:work.id, title:work.title })
          }} />)}
        {flow && gated && gates.map(gate => <WorkflowDecisionCard key={gateKey(flow, gate)} flow={flow} gate={gate} items={items}
          draft={draft(gate)} change={value => change(gate, value)} trace={setHover} locate={reveal} placement={areas.get(gate.key)} />)}
        {(wired || gated) && hasLinks && !enlarged && <WorkerConnections items={wires} selected={hover ?? focus} locate={reveal} essential={!wired} />}
      </div>
    </ScrollArea>
  </div>
}

function PendingChoice({ group }: { group: BoardGroup }) {
  const { t } = useTranslation('janus')
  const { flow } = group, { gate } = runStatus(group)
  const hint = usePreselectedHint(group, gate)
  if (!flow || !gate || flow.state !== 'running') return null
  return hint || t('orchestration.waitHint')
}

export function SuperAgentBoard({ board, rootId, supplement, library }: {
  board: Board; rootId: string; supplement(target: BoardTarget): void
  library?: ReactNode
}) {
  const { t } = useTranslation('janus')
  const { group, active: open } = board
  useLayoutEffect(() => {
    if (open) board.remember()
  }, [open, board])
  const container = useRef<HTMLElement>(null)
  const [max, setMax] = useState(4)
  const all = group && group === board.combined ? [group, ...board.runs.filter(row => row.flow || !row.items.some(item => group.items.includes(item)))]
    : group && !board.runs.includes(group) ? [group, ...board.runs] : board.runs
  const multi = open && !board.panel && all.length > 1
  useLayoutEffect(() => {
    if (!container.current) return
    const observer = new ResizeObserver(([entry]) => setMax(Math.max(1, Math.min(4, Math.floor((entry.contentRect.width - 120) / 120)))))
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [multi])
  if (!group && !board.panel) return null
  const rows = all.slice(0, max)
  if (group && !rows.includes(group)) rows[rows.length - 1] = group
  const attention = board.sections.needsYou.filter(row => board.panel || !group || !row.group.items.some(item => group.items.includes(item))).length
  return <section className={styles.board} data-superagent-board="" data-board-open={open} aria-label={t('board.title')}>
    <div hidden={!open} className={styles.stage}>
      {board.panel === 'library' ? library : board.panel === 'overview'
        ? <WorkflowOverview key={rootId} groups={board.groups} sections={board.sections} currentId={group?.id} initial={board.overview} show={board.show} />
        : group && <BoardCanvas key={group.id} board={board} group={group} rootId={rootId} supplement={supplement} />}
    </div>
    {multi && <div className={styles.navigation} data-multi="">
      <nav ref={container} className={styles.tabs} aria-label={t('board.tabs')}>
        {rows.map(row => {
            const state = runStatus(row), number = runNumber(row, board.groups)
            const title = groupTitle(row, t('board.title')) + (number ? ' #' + number : '')
            return <Button key={row.id} variant="plain" data-workflow-switch={row.id} title={title} aria-label={title}
              aria-pressed={row === group && !board.panel} onClick={() => board.show(row.id)}>
              <i data-run-state={state.bucket} />
              <span>{title}</span><small>{state.done}/{row.items.length}</small>
            </Button>
          })}
        {all.length > rows.length &&
          <Button variant="plain" aria-label={t('orchestration.instances', { count: all.length - rows.length })} onClick={() => board.inspect('overview')}>+{all.length - rows.length}</Button>}
        <Button variant="plain" className={styles.records} title={t('orchestration.records')} aria-label={t('orchestration.records')}
          onClick={() => useSuperAgentUIStore.setState({ historyOpen: true, workFocus: null })}><History size={13} /><span>{t('orchestration.records')}</span></Button>
      </nav>
      <div className={styles.summary} role="status">
        {group && <PendingChoice group={group} />}
        {attention > 0 &&
          <Button variant="plain" onClick={() => board.inspect('overview')}>{t('orchestration.alertMore', { count: attention })}<ChevronUp size={11} /></Button>}
      </div>
    </div>}
  </section>
}
