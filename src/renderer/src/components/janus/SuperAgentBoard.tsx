import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Bookmark, BookOpen, Check, ChevronDown, ChevronUp, Columns2, GalleryVerticalEnd, Grid2X2, ListTodo, LayoutGrid, Pause, Play, Square, Workflow } from 'lucide-react'
import type { WorkGroup } from '../../../../shared/work-continuity'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import { SuperAgentToolButton } from './SuperAgentToolButton'
import { useTranslation } from 'react-i18next'
import { Button, ScrollArea, Select } from '@janusx/ui'
import type { JanusChatMessage, PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'
import { workflowDecisionState, type SuperAgentWorkflow, type WorkflowDecision } from '../../../../shared/superagent-workflow'
import type { WorkerShortcut } from '../../../../shared/worker-shortcuts'
import { finishWorkFocus, usePendingWorkFocus, useSuperAgentUIStore } from '../../stores/superagent-ui'
import { useJanusChatRegistry } from './JanusChatProvider'
import { useWorkContext, useWorkflowControl } from './SuperAgentWork'
import { scopedWorkKey } from './SuperAgentPresentation'
import { workerRequest, arrangeCards, boardOverview, boardStateKey, currentReport, gateId, groupsForConversation, groupTitle, needsDecision, orderedItems, runNumber, runStatus, visibleItems, type BoardGroup } from './workerBoard'
import { projectWorkflowOrigin } from '../../../../shared/project-workflow'
import { WorkflowOverview, type OverviewView } from './WorkflowOverview'
import { useWorkflowDraft, useWorkflowScroll } from './WorkflowDrafts'
import { WorkerConnections, type WireItem } from './WorkerConnections'
import { WorkflowDecisionCard, gateKey, letter, type GateDraft } from './WorkflowDecision'
import { decisionPositions, workflowGraph } from './workflowLayout'
import { useWorkerCanvas } from './workerCanvas'
import { WorkerBranch } from './WorkerMetadata'
import { markReplyRead } from './WorkerResult'
import { WorkerTile } from './WorkerTile'
import { useFeaturedWorkers } from './WorkerPreviewActions'
import styles from './SuperAgentBoard.module.css'

export type BoardTarget = Extract<WorkerShortcut, { kind:'worker' }>

// weave:agent-superagent-entry — this view never owns a task or dispatches a plan.
export function useConversationBoard(rootId: string, topics: PersistedJanusConversation[], plans: WorkGroup[], addressed: BoardTarget | undefined, managingTasks: boolean) {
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
  const scope = useMemo(() => new Set<string>(JSON.parse(ids)), [ids])
  const scopedGroups = useMemo(() => plans.filter(plan => scope.has(plan.conversationId)), [plans, scope])
  const allGroups = useMemo(() => groupsForConversation(scope,
    [...context?.views ?? [], ...context?.results ?? []], context?.workflows ?? [], scopedGroups),
    [scope, context?.views, context?.results, context?.workflows, scopedGroups])
  const addressedId = addressed && scopedWorkKey(addressed.workspaceId, addressed.workId)
  const targetWork = addressedId ? allGroups.flatMap(row => row.items).find(item => item.id === addressedId) : undefined
  const followUps = new Map<string, JanusChatMessage>()
  for (const topic of topics) {
    const message = topic.messages[0], target = message?.context?.worker
    if (!topic.topic?.direct || target?.kind !== 'worker' || target.workspaceId !== topic.topic.workspaceId) continue
    const key = scopedWorkKey(target.workspaceId, target.workId)
    const previous = followUps.get(key)
    if (!previous || message.timestamp >= previous.timestamp) followUps.set(key, message)
  }
  const current = rootId === choice?.rootId ? choice : undefined
  // Tasks share the workflow stage but closing them restores the previous view.
  const panel = managingTasks ? 'tasks' : current?.panel
  const cards = useWorkerCanvas(rootId, allGroups, !!context && !context.loading && !context.error &&
    context.settled === context.workspaces.length && !!context.workspaces.length, addressedId)
  const shelfButton = useRef<HTMLButtonElement>(null)
  const combined = cards.canvas
  const visible = new Set(combined?.items)
  const groups = allGroups.flatMap(row => {
    if (row.flow || row.plan) {
      const linked = row.flow?.decisions?.length || row.items.some(item => item.dependencies.length)
      const unfolded = row.items.filter(item => !cards.folded.has(item.id))
      if (!unfolded.length && (!linked || (row.flow ?? row.plan)?.state === 'completed')) return []
      return [linked ? row : { ...row, items:unfolded }]
    }
    const items = row.items.filter(item => visible.has(item))
    return items.length ? [{ ...row, items }] : []
  })
  const choices = combined ? [combined, ...groups.filter(g => g.flow || g.plan || g.items.length !== combined.items.length)] : groups
  const selected = choices.find(row => row.id === current?.group)
  const group = selected ?? (groups[0]?.flow || groups[0]?.plan ? groups[0] : combined) ?? groups[0]
  // Some restored plans and requests have no card to display them on yet.
  const attention = topicAttention ?? (!group && (
    context?.views.some(view => needsDecision(view)) || context?.workflows.some(flow =>
      flow.conversationId === rootId && !['completed','stopped'].includes(flow.state))
  ) ? rootId : undefined)
  // Only a new submission opens the reader. Restoring a snapshot is passive.
  const [readingRoot, setReadingRoot] = useState<string>()
  const readSubmission = () => setReadingRoot(rootId)
  const readable = readingRoot === rootId || cards.archive.length > 0
  const chatOpen = !managingTasks && (current?.chat || (!panel && ((!group && readable && current?.chat !== false) ||
    !!attention && current?.acknowledged !== attention)))
  // Surface a newly parallel conversation once. Subsequent status events
  // never override a deliberate collapse or a visit to another workspace panel.
  const opened = useRef<string>()
  const concurrent = topics.filter(row => row.topic?.fork && (registry.streamingIds.has(row.id) ||
    row.topic.inputs.some(input => ['running','queued','accepted','steering'].includes(input.state))))
  const fork = concurrent.find((row, index) => concurrent.slice(0,index).some(previous =>
    previous.topic?.fork?.id === row.topic?.fork?.id))?.topic?.fork?.id
  useLayoutEffect(() => {
    if (!fork || opened.current === fork) return
    opened.current = fork
    if (!group && !panel && current?.chat === undefined) setChoice({ rootId, chat:true })
  }, [rootId, fork, current, group, panel])
  const active = !chatOpen && !!(group || panel)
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
    if (!current?.follow || attention || managingTasks) return
    const next = groups.find(row => row.flow && row.items.some(item => item.view?.detail.inputs.some(input =>
      input.id === row.flow!.sourceInputId && input.eventId === current.follow)))
    if (next) setChoice({ rootId, group: next.id, chat: false })
  }, [rootId, groups, current?.follow, attention, managingTasks])
  useLayoutEffect(() => {
    if (!attention && current?.acknowledged) setChoice({ ...current, acknowledged: undefined })
  }, [attention, current])
  const focus = usePendingWorkFocus()
  useLayoutEffect(() => {
    if (!focus || context?.loading) return
    const id = scopedWorkKey(focus.workspaceId, focus.workId)
    const target = group?.items.some(item => item.id === id) ? group : combined?.items.some(item => item.id === id)
      ? combined : groups.find(row => row.items.some(item => item.id === id))
    if ((!target || cards.folded.has(id)) && focus.target !== 'decisions') {
      const folded = allGroups.flatMap(row => row.items).find(item => item.id === id && item.state === 'done')
      if (folded) { cards.restore(folded); return }
    }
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
    if (target && (!active || panel || target !== group)) setChoice({ rootId, group: target.id, chat: false, acknowledged: attention })
    if (!target && !history && !chatOpen) setChoice({ rootId, group: group?.id, chat: true })
  }, [active, chatOpen, focus, group, groups, allGroups, cards, combined, rootId, attention, context?.loading, context?.views, panel])
  // Only retain a completed plan if it actually appeared in the workspace.
  const remember = () => {
    if (!panel && !current?.follow && group?.flow && current?.group !== group.id) setChoice({ rootId, chat: false, group: group.id, acknowledged: attention })
  }
  const { runs, sections } = useMemo(() => boardOverview(groups), [groups])
  return { cards, scope, shelfButton, allGroups, scopedGroups, rootId, targetWork, groups, group, choices, combined, followUps, active, chatOpen, toggleChat, readSubmission, attention, show, follow, remember, runs, inspect, panel, source: current?.source, locate: current?.locate,
    sections, overview: current?.overview, error: context?.error }
}

type Board = ReturnType<typeof useConversationBoard>

export function WorkflowTabs({ board, workspaceId, history, shelfId, toggleShelf, tasks }: {
  tasks?: { panel?: string; open(): void; unread: boolean }
  board: Board; workspaceId: string | null; history: boolean; shelfId?: string; toggleShelf(): void
}) {
  const { t } = useTranslation('janus')
  const closeHistory = () => useSuperAgentUIStore.setState({ historyOpen: false, workFocus: null })
  return <div className={styles.sections} data-workflow-tabs="">
    {board.cards.archive.length > 0 && <SuperAgentToolButton label={t('board.foldedCount', { count: board.cards.archive.length })}
      ref={board.shelfButton} data-folded-workers=""
      aria-haspopup="dialog" aria-expanded={!!shelfId} aria-controls={shelfId}
      onClick={() => { closeHistory(); toggleShelf() }}>
      <GalleryVerticalEnd size={16} strokeWidth={1.7} aria-hidden="true" />
    </SuperAgentToolButton>}
    {board.panel && board.panel !== 'tasks' && !board.chatOpen && <SuperAgentToolButton data-workflow-tab="board" label={t('board.restore')}
      onClick={() => { closeHistory(); board.show() }}>
      <ArrowLeft size={16} strokeWidth={1.7} />
    </SuperAgentToolButton>}
    {tasks && <SuperAgentToolButton data-work-tasks="" label={t('records.manage')}
      aria-expanded={!!tasks.panel} aria-controls={tasks.panel} onClick={tasks.open}>
      <ListTodo size={16} strokeWidth={1.7} aria-hidden="true" />
      {tasks.unread && <i className={styles.taskDot} aria-label={t('board.unread')} />}
    </SuperAgentToolButton>}
    <SuperAgentToolButton data-workflow-tab="library" disabled={!workspaceId} aria-label={t('orchestration.library')}
      label={t(workspaceId ? 'orchestration.library' : 'orchestration.pickProject')}
      aria-pressed={!history && !board.chatOpen && board.panel === 'library'} onClick={() => { closeHistory(); !board.chatOpen && board.panel === 'library' ? board.show() : board.inspect('library') }}>
      <BookOpen size={16} strokeWidth={1.7} />
    </SuperAgentToolButton>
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
  const parallel = group === board.combined
  const { cards } = board
  const { setCapacity } = cards
  useLayoutEffect(() => {
    if (!parallel || !scene.current) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setCapacity(entry.contentRect.width < 620 ? 2 : 3)
    })
    observer.observe(scene.current)
    return () => observer.disconnect()
  }, [parallel, setCapacity])
  const items = orderedItems(group.items)
  const enlarged = items.find(item => item.id === zoom && (!cards.folded.has(item.id) || item === cards.preview))
  const back = () => {
    if (cards.preview && enlarged === cards.preview) setZoom(undefined)
    else if (enlarged) reveal(enlarged.id)
  }
  const [drafts, setDrafts] = useWorkflowDraft<Record<string, GateDraft>>('gates/' + group.id, {})
  const gates = flow?.decisions ?? []
  const gated = !!gates.length && !enlarged
  const graph = gated ? workflowGraph(flow!.nodes, gates) : []
  const { proposal, areas } = decisionPositions(graph)
  const shown = enlarged ? [enlarged] : gated || (parallel && !limit) ? items
    : visibleItems(items, limit ?? 6, focus, parallel ? cards.keepVisible : undefined)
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
  const hasLinks = items.some(item => item.dependencies.some(key => items.some(row => row.id === key)))
  const canFoldGroup = !enlarged && (!flow && !group.plan || (flow ?? group.plan)?.state === 'completed') &&
    (items.length > 1 || items.some(item => cards.folded.has(item.id))) && items.every(item => item.state === 'done' && !cards.pins.includes(item.id))
  const fold = (...ids: string[]) => {
    setZoom(undefined)
    setFocus(undefined)
    cards.fold(...ids)
    requestAnimationFrame(() => {
      const node = grid.current?.querySelector<HTMLElement>('[data-collapsed-worker="'+CSS.escape(ids[0])+'"]')
      ;(node ?? board.shelfButton.current)?.focus({ preventScroll:true })
    })
  }
  const previews = useFeaturedWorkers(gates.length || enlarged || (parallel && shown.length === 3) ? [] : shown, rootId)
  const featured = previews.length === 1 ? previews[0] : undefined
  const solo = !gated && !enlarged && items.length === 1
  const pair = !gated && !enlarged && shown.length === 2
  const small = pair ? shown.findIndex(item => cards.folded.has(item.id)) : -1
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
    if (row === board.combined && row.items.length !== 1) return t('board.independent')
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
  const first = items[0]?.view
  const checkout = first?.environment?.checkout
  const shared = !enlarged && items.length > 1 && first && items.every(({ view }) =>
    view && view.detail.work.workspaceId === first.detail.work.workspaceId &&
    view.environment?.checkout.path === checkout?.path && view.environment?.checkout.branch === checkout?.branch &&
    view.detail.work.environmentSelection?.path === first.detail.work.environmentSelection?.path)
  const project = shared && (first.workspaceLabel ?? context?.workspaces.find(row => row.id === first.detail.work.workspaceId)?.label)
  const request = items.find(workerRequest)
  const heading = singleView && !group.plan
    ? singleView.workspaceLabel ?? context?.workspaces.find(row => row.id === singleView.detail.work.workspaceId)?.label ?? t('board.independent')
    : title(group)
  const recent = !flow && !group.plan && !enlarged && cards.recent.length > 0 && <div className={styles.recent} data-recent-workers="">
    <strong>{t('board.recent')}</strong>
    <div className={styles.recentItems}>
      {cards.recent.map(item => <Button key={item.id} variant="plain" data-review-worker={item.view?.detail.work.id}
        title={t('board.readReply')} aria-label={item.title} onClick={() => {
          cards.open(item.id)
          const report = item.view && currentReport(item.view)
          if (report) markReplyRead(report)
          if (!parallel) board.show(board.combined?.id)
        }}>
        <Check size={13} /><span>{item.title}</span>
        {!cards.read(item) && <i className={styles.unread} aria-label={t('board.unread')} />}
      </Button>)}
    </div>
  </div>
  const canvas = <div className={styles.canvas} data-solo={solo || undefined} data-pair={pair || undefined} onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !enlarged || (event.target as HTMLElement).closest('form,dialog,[role="dialog"]')) return
    event.stopPropagation()
    back()
  }}>
    {!flow && enlarged && <div className={styles.recent}>
      <Button variant="plain" data-back-to-canvas="" onClick={back}><ArrowLeft size={14} />{t('board.restore')}</Button>
    </div>}
    <header className={styles.toolbar} hidden={!!cards.preview && parallel || !items.length && board.choices.length <= 1}>
      {board.choices.length > 1 ? <Select appearance="unstyled" className={styles.groupSelect}
        ariaLabel={t('board.choose')} value={group.id} displayLabel={title(group)} onChange={id => board.show(id)}
        options={board.choices.map(row => ({ value:row.id, label:`${title(row)} · ${row.items.filter(item => item.state === 'done').length}/${row.items.length}` }))} />
        : <strong className={styles.title} title={flow?.goal ?? title(group)}>{heading}</strong>}
      {project && <span className={styles.common} data-common-project="" title={project}>{project}{checkout && <WorkerBranch path={checkout.path} branch={checkout.branch} />}</span>}
      {request && <Button variant="plain" className={styles.request} data-locate-request="" onClick={() => reveal(request.id)}>
        <i className={styles.notice} /><span>{request.title}</span> · {t(boardStateKey(request))}</Button>}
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
      {hasLinks && !enlarged && <Button variant="plain" type="button" className={styles.wireToggle} aria-label={t('board.links')} title={t('board.links')} aria-pressed={wired}
        onClick={() => setWired(!wired)}>
        <Workflow size={14} /><span>{t('board.orchestrate')}</span></Button>}
      {canFoldGroup && <ThemedTooltip label={t('board.foldGroup')} placement="bottom">
        <Button variant="plain" type="button" className={styles.foldGroup} data-fold-group="" aria-label={t('board.foldGroup')}
          onClick={() => fold(...items.map(item => item.id))}><ChevronDown size={16} aria-hidden="true" /></Button>
      </ThemedTooltip>}
    </header>
    {(flow?.diagnostic || board.error) && <p className={styles.warning} role="alert">{flow?.unsupportedDecision ? t('orchestration.upgrade') : flow?.diagnostic || board.error}</p>}
    <ScrollArea ref={scene} className={styles.scene} data-board-scene="">
      <div ref={grid} className={styles.grid} data-parallel={parallel || undefined} data-count={Math.min(shown.length,6)} data-merge={merge && !awaiting || undefined}
        data-awaiting={awaiting || undefined} data-featured={featured}
        data-proposals={proposal?.targets.length} data-gates={gated || undefined}
        data-question={shown.some(row => row.state === 'decision') || undefined}
        data-small={small < 0 ? undefined : small} data-wired={hasLinks || undefined} style={{ '--count':shown.length } as React.CSSProperties}>
        {items.map(item => (flow || group.plan) && cards.folded.has(item.id)
          ? <article key={item.id} className={styles.tile + ' ' + styles.foldedNode} data-board-key={item.id} tabIndex={-1}
              hidden={!visible.has(item.id)} style={gated ? areas.get(item.node!.key) : slots.get(item.id)}
              onMouseEnter={() => setHover(item.id)} onMouseLeave={() => setHover(undefined)}>
              <Button variant="plain" data-collapsed-worker={item.id} aria-expanded={false} aria-label={t('board.putBack', { title:item.title })}
                onClick={() => { cards.restore(item); reveal(item.id) }}>
                <strong>{item.title}</strong><span><Check size={13} />{t('board.state.done')}</span>
                <small>{t('board.expandCard')}<ChevronUp size={13} /></small>
              </Button>
            </article>
          : <WorkerTile key={item.id} placement={gated ? areas.get(item.node!.key) : slots.get(item.id)}
          commonProject={!!project} proposal={pick(item.node?.key)} item={item} items={items} hidden={!visible.has(item.id)} rootId={rootId}
          followUp={board.followUps.get(item.id)}
          controls={{
            pinned: cards.pins.includes(item.id), unread: item.state === 'done' && !cards.read(item),
            restore: cards.preview === item ? () => { cards.restore(item); reveal(item.id) } : undefined,
            pin: flow || group.plan ? undefined : () => cards.pin(item.id), fold: () => fold(item.id),
            reading: active => cards.setReading(old => active ? item.id : old === item.id ? undefined : old),
          }}
          selected={item.id === focus} trace={setHover} expanded={item.id === zoom} featured={previews.includes(item.id)} locate={reveal}
          toggleZoom={() => { setFocus(item.id); setZoom(zoom === item.id ? undefined : item.id) }}
          supplement={() => {
            const work = item.view?.detail.work
            if (work) supplement({ kind:'worker', workspaceId:work.workspaceId, workId:work.id, title:work.title })
          }} />)}
        {flow && gated && gates.map(gate => <WorkflowDecisionCard key={gateKey(flow, gate)} flow={flow} gate={gate} items={items}
          cardSelection={!!proposal && proposal.gate.key === gate.key && gate.options.every(option =>
            items.some(item => item.node?.key === option.sourceKey && !cards.folded.has(item.id) && pick(item.node.key)))}
          draft={draft(gate)} change={value => change(gate, value)} trace={setHover} locate={reveal} placement={areas.get(gate.key)} />)}
        {(wired || gated) && hasLinks && !enlarged && <WorkerConnections
          key={JSON.stringify(shown.filter(item => cards.folded.has(item.id)).map(item => item.id))}
          items={wires} selected={hover ?? focus} locate={reveal} essential={!wired} />}
      </div>
    </ScrollArea>
  </div>
  return <>{recent}{canvas}</>
}

export function SuperAgentBoard({ board, rootId, supplement, library, tasks }: {
  board: Board; rootId: string; supplement(target: BoardTarget): void
  library?: ReactNode; tasks?: ReactNode
}) {
  const { t } = useTranslation('janus')
  const { group, active: open } = board
  useLayoutEffect(() => {
    if (open) board.remember()
  }, [open, board])
  if (!group && !board.panel) return null
  return <section className={styles.board} data-superagent-board="" data-board-open={open} aria-label={t('board.title')}>
    <div hidden={!open} className={styles.stage}>
      {board.panel === 'tasks' ? tasks : board.panel === 'library' ? library : board.panel === 'overview'
        ? <WorkflowOverview key={rootId} groups={board.groups} sections={board.sections} currentId={group?.id} initial={board.overview} show={board.show} />
        : group && <BoardCanvas key={group.id} board={board} group={group} rootId={rootId} supplement={supplement} />}
    </div>
  </section>
}
