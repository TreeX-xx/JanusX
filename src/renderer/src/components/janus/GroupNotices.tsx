// weave:agent-superagent-continuity
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowLeft, ChevronRight, ChevronUp, Layers3, MessageSquareText, ShieldCheck } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import type { WorkGroup } from '../../../../shared/work-continuity'
import { ApprovalReturn } from './SuperAgentApproval'
import { scopedWorkKey } from './SuperAgentPresentation'
import { WorkCard, useWorkContext } from './SuperAgentWork'
import { GroupCard } from './WorkGroups'
import { groupTitle, workerRequest, workerRequestKey, type BoardGroup, type BoardItem } from './workerBoard'
import { useWorkflowDraft } from './WorkflowDrafts'
import styles from './WorkContinuity.module.css'

type Phase = 'groupApproval' | 'groupAnswer' | 'groupFailed'
type Pending = { id: string; phase: Phase; group: WorkGroup; worker?: BoardItem }
const icons = { groupApproval: ShieldCheck, groupAnswer: MessageSquareText, groupFailed: AlertCircle }

export function groupRequests(groups: WorkGroup[], boards: BoardGroup[]): Pending[] {
  const workers = new Map(boards.flatMap(board => board.items.map(item => [item.id, item] as const)))
  const pending: Pending[] = []
  for (const group of groups) {
    if (group.state === 'running') {
      for (const step of group.steps) {
        if (step.state !== 'active' || !step.workId) continue
        const worker = workers.get(scopedWorkKey(step.workspaceId, step.workId))
        const request = worker && workerRequest(worker)
        if (!worker?.view || !request) continue
        pending.push({ id: JSON.stringify([group.id, workerRequestKey(worker.view)]), group, worker,
          phase: request === 'waitingAnswer' ? 'groupAnswer' : 'groupApproval' })
      }
    } else if (['proposed', 'blocked', 'interrupted'].includes(group.state)) {
      pending.push({ group, id: JSON.stringify([group.id, group.revision, group.state]),
        phase: group.state === 'proposed' ? 'groupApproval' : 'groupFailed' })
    }
  }
  return pending
}

// Only a transition observed here gives a receipt. Loading saved history, switching
// conversations and refreshing the same snapshot must not replay a completion.
export function useGroupNotices(root: string, groups: WorkGroup[], boards: BoardGroup[], visible: boolean) {
  const { t } = useTranslation('janus')
  const [deferred, defer] = useWorkflowDraft<string[]>('group-later/' + root, [])
  const [dismissed, dismiss] = useWorkflowDraft<string[]>('group-dismissed/' + root, [])
  const [chosen, choose] = useState<string>()
  const requests = groupRequests(groups, boards).filter(row => !dismissed.includes(row.id))
  const current = requests.length === 1 ? requests[0] : requests.find(row => row.id === chosen)
  const expanded = visible && requests.some(row => !deferred.includes(row.id))
  // Only a decision editor replaces the composer. A failure or a list of
  // requests must leave the current draft visible and keep its focus.
  const editing = expanded && !!current && current.phase !== 'groupFailed'
  const running = groups.find(group => group.state === 'running')
  const previous = useRef<{ root: string; active: Set<string> }>()
  const [hovered, hover] = useState(false)
  const [focused, focus] = useState(false)
  const remaining = useRef(3000)
  const [receipt, setReceipt] = useState<{ root: string; text: string; count: number; leaving?: boolean }>()
  const clear = () => setReceipt(undefined)
  const blocked = !visible || !!requests.length
  useEffect(() => {
    const old = previous.current
    const changes = groups.map(group => ({ id: 'group/' + group.id, title: group.title, state: group.state }))
    const members = new Set(groups.flatMap(group => group.steps.flatMap(step =>
      step.workId ? scopedWorkKey(step.workspaceId, step.workId) : [])))
    for (const board of boards) {
      if (board.plan || board.items.some(item => members.has(item.id))) continue
      const complete = board.items.every(item => item.state === 'done')
      const running = board.items.some(item => ['running','checking','decision'].includes(item.state))
      const state = board.flow?.state ?? (complete ? 'completed' : running ? 'running' : undefined)
      if (state === 'running' || state === 'completed')
        changes.push({ id:board.id, title:groupTitle(board, t('board.title')), state })
    }
    previous.current = { root, active: new Set(changes.filter(row => row.state === 'running').map(row => row.id)) }
    if (blocked || old?.root !== root) {
      clear()
      hover(false)
      focus(false)
      return
    }
    const completed = changes.filter(row => row.state === 'completed' && old.active.has(row.id))
    if (!completed.length) return
    setReceipt(prior => {
      const count = completed.length + (prior?.root === root && !prior.leaving ? prior.count : 0)
      return { root, count, text: count === 1 ? t('board.groupComplete', { title: completed[0].title })
        : t('board.groupMoreDone', { count }) }
    })
  }, [groups, boards, root, t, blocked])
  // Reset only for a new receipt. Pausing saves the unused part of the timeout.
  useEffect(() => { remaining.current = 3000 }, [receipt])
  useEffect(() => {
    if (!receipt) return
    if (receipt.leaving) {
      const fade = setTimeout(() => setReceipt(undefined), 290)
      return () => clearTimeout(fade)
    }
    if (hovered || focused) return
    let timer: ReturnType<typeof setTimeout> | undefined, start = 0
    const pause = () => {
      if (timer === undefined) return
      clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (performance.now() - start))
      timer = undefined
    }
    const sync = () => {
      if (document.hidden) return pause()
      if (timer !== undefined) return
      start = performance.now()
      timer = setTimeout(() => setReceipt({ ...receipt, leaving:true }), remaining.current)
    }
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => { document.removeEventListener('visibilitychange', sync); pause() }
  }, [receipt, hovered, focused])
  const later = () => { choose(undefined); defer(requests.map(row => row.id)) }
  const resume = () => { choose(undefined); defer([]) }
  const close = () => {
    if (current?.phase === 'groupFailed') dismiss(old => [...old, current.id])
    else later()
  }
  return { expanded, editing, requests, current, later, resume, close, choose, running, hover, focus, clear,
    receipt: !blocked && receipt?.root === root ? receipt : undefined }
}

type Notices = ReturnType<typeof useGroupNotices>
export function GroupResume({ notices }: { notices: Notices }) {
  const { t } = useTranslation('janus')
  const { current, requests, expanded } = notices
  if (!requests.length || expanded) return null
  return <Button variant="plain" className={styles.resumeGroup} data-group-resume="" onClick={notices.resume}
    title={current?.group.title} aria-expanded={false}>
    <i />{current ? t(`board.${current.phase}`) : t('board.groupPending', { count:requests.length })}
    {current && <small>{current.worker?.title ?? current.group.title}</small>}<ChevronUp size={13} />
  </Button>
}

export function GroupDock({ notices, groups, returnToInput }: {
  notices: Notices; groups: WorkGroup[]; returnToInput(): void
}) {
  const { t } = useTranslation('janus')
  const work = useWorkContext()
  const { current, requests, expanded, editing, choose } = notices
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!expanded || !panel.current) return
    panel.current.scrollTop = 0
    if (!editing) return
    // Keep Enter from the previous editor away from a newly arrived approval.
    const target = current?.phase === 'groupApproval' ? panel.current : panel.current.querySelector<HTMLElement>(
      'input:checked, textarea, input, button:not(:disabled)')
    if (document.activeElement === document.body || !document.activeElement?.matches('input,textarea,[contenteditable=true]'))
      target?.focus({ preventScroll:true })
  }, [expanded, editing, current?.id, current?.phase])
  if (!expanded) return null
  const group = current?.group, item = current?.worker, view = item?.view
  const exit = () => { notices.close(); returnToInput() }
  const later = () => { notices.later(); returnToInput() }
  const back = requests.length > 1 && current && <Button variant="plain" onClick={() => choose(undefined)}>
    <ArrowLeft size={13} />{t('board.groupBack')}</Button>
  return <ScrollArea ref={panel} tabIndex={-1} axis="y" className={styles.inline} data-group-dock={current?.phase ?? 'many'}
    data-group-editor={editing || undefined}
    aria-label={t('continuity.groups')} onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      exit()
    }}>
    <ApprovalReturn.Provider value={later}>
      {!current || !group ? <section className={styles.requestBox}>
        <strong><Layers3 size={16} />{t('board.groupPick')}</strong>
        {requests.map(row => {
          const Icon = icons[row.phase]
          return <Button key={row.id} variant="plain" className={styles.pickGroup} onClick={() => choose(row.id)}>
            <Icon size={15} /><span>{row.worker?.title ?? row.group.title}</span>
            <small>{t(`board.${row.phase}`)}</small><ChevronRight size={14} /></Button>
        })}
        <footer><span>{t('board.groupPending', { count: requests.length })}</span>
          <Button variant="plain" onClick={later}>{t('approvalUI.later')}<kbd>Esc</kbd></Button></footer>
      </section> : view && work ? <section className={styles.requestBox} key={current.id}>
        <strong className={styles.requestTitle}>{item.title}</strong>
        <WorkCard mode="decisions" embedded view={view} worker={view.worker} conversationId={group.conversationId}
          refresh={() => work.refresh(view.detail.work.workspaceId)}
          questionActions={<><span className={styles.answerStatus} role="status">{t('board.groupAnswer')}</span>
            {back}<Button variant="plain" onClick={later}>{t('approvalUI.later')}<kbd>Esc</kbd></Button></>} />
        {back && current.phase === 'groupApproval' && <footer>{back}</footer>}
      </section> : <GroupCard key={current.id} group={group} parent={groups.find(g => g.id === group.parentId)?.title}
        initialOpen dock={{ back, close:exit }} />}
    </ApprovalReturn.Provider>
  </ScrollArea>
}
