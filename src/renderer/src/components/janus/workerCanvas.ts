// weave:agent-superagent-worker-results
import { useLayoutEffect, useMemo, useState } from 'react'
import { useSuperAgentUIStore } from '../../stores/superagent-ui'
import { useWorkflowDraft } from './WorkflowDrafts'
import { currentReport, parallelCanvas, type BoardGroup, type BoardItem } from './workerBoard'

type Card = { id: string; started: boolean; retired: boolean }
export type WorkerLayout = {
  cards: Card[]; recent: string[]; pins: string[]; latest: number
  folded?: string[]; order?: string[]
}

function load(key: string): WorkerLayout | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Array.isArray(saved?.cards) && saved.cards.every((c: Card) => typeof c?.id === 'string') &&
      [saved.recent, saved.pins, saved.folded ?? [], saved.order ?? []].every(list =>
        Array.isArray(list) && list.every(id => typeof id === 'string')) && Number.isFinite(saved.latest)) return saved
  } catch { /* A disabled or invalid local preference must not hide active work. */ }
}

const finished = (item: BoardItem) => item.state === 'done'
const started = (item: BoardItem) => ['running', 'checking', 'done'].includes(item.state) || (item.state === 'decision' && !!item.view?.worker?.conversation.turnId)
const cardFor = (item: BoardItem): Card => ({
  id: item.id, started: started(item), retired: finished(item) && !item.view?.worker,
})
const resultTime = (item: BoardItem) => item.view && finished(item) ? currentReport(item.view)?.receivedAt ?? 0 : 0

export function foldCard(layout: WorkerLayout, id: string): WorkerLayout {
  return { ...layout, cards: layout.cards.filter(c => c.id !== id),
    order: layout.order ?? layout.cards.map(card => card.id),
    folded: [id, ...(layout.folded ?? layout.recent).filter(key => key !== id)],
    recent: [id, ...layout.recent.filter(key => key !== id)].slice(0, 3) }
}

export function putBack(layout: WorkerLayout, item: BoardItem, linked = !!item.node): WorkerLayout {
  const cards = [...layout.cards]
  if (!linked && !cards.some(c => c.id === item.id)) {
    const order = layout.order ?? []
    const position = order.indexOf(item.id)
    const next = position < 0 ? -1 : cards.findIndex(c => order.indexOf(c.id) > position)
    cards.splice(next < 0 ? cards.length : next, 0, cardFor(item))
  }
  return { ...layout, cards, folded: (layout.folded ?? layout.recent).filter(id => id !== item.id),
    recent: layout.recent.filter(id => id !== item.id) }
}

/** Keep work identities in display order. Only a launch or retirement can make space
 * automatically. Reading, resizing and switching tabs do not consume a result. */
export function arrangeWorkers(groups: BoardGroup[], previous: WorkerLayout | undefined, capacity: number,
  protectedIds: Set<string>, read: (item: BoardItem) => boolean): WorkerLayout {
  const singles = groups.filter(g => !g.flow && !g.plan)
  const items = singles.flatMap(g => g.items)
  const byId = new Map(items.map(item => [item.id, item]))
  const latest = items.reduce((time, item) => Math.max(time, resultTime(item)), previous?.latest ?? 0)
  if (!previous) {
    const initial = parallelCanvas(singles, [], '').canvas ?? singles[0]
    const cards = (initial?.items ?? []).map(cardFor)
    return { cards, pins: [], recent: [], folded: [], latest }
  }
  const old = new Map(previous.cards.map(c => [c.id, c]))
  const keep = (id: string) => byId.has(id)
  // Older preferences only saved the last three shortcuts. Recover omitted results
  // from this conversation's feed, never from other projects' global history.
  const completed = new Set(groups.flatMap(g => g.items.filter(finished).map(item => item.id)))
  const folded = previous.folded ?? [...new Set([...previous.recent, ...items.filter(item =>
    finished(item) && !old.has(item.id) && resultTime(item) <= previous.latest).map(item => item.id)])]
  let layout: WorkerLayout = { cards: [], pins: previous.pins.filter(keep),
    folded: folded.filter(id => completed.has(id)), order: previous.order?.filter(keep),
    recent: previous.recent.filter(id => keep(id) && finished(byId.get(id)!)), latest }
  const protectedCard = (id: string) => protectedIds.has(id) || layout.pins.includes(id)
  const running = items.some(item => ['running', 'checking', 'decision'].includes(item.state))
  const arrivals: BoardItem[] = []
  for (const prior of previous.cards) {
    const item = byId.get(prior.id)
    if (!item) continue
    const card = cardFor(item)
    // A continuation can pass through queued/starting again. It already owns its slot.
    if (prior.started) card.started = true
    if (card.retired && !prior.retired && running && read(item) && !protectedCard(item.id)) {
      layout = foldCard(layout, item.id)
    } else if (card.started && !prior.started && !finished(item)) arrivals.push(item)
    else layout.cards.push(card)
  }
  for (const item of [...singles].reverse().flatMap(row => row.items)) {
    if (old.has(item.id) || item.state === 'stopped') continue
    if (finished(item) && resultTime(item) <= previous.latest) continue
    arrivals.push(item)
  }
  for (const item of arrivals) {
    const card = cardFor(item)
    layout.recent = layout.recent.filter(id => id !== card.id)
    layout.folded = layout.folded?.filter(id => id !== card.id)
    const candidates = layout.cards.filter(c => finished(byId.get(c.id)!) && !protectedCard(c.id))
    const replace = candidates.find(c => read(byId.get(c.id)!)) ?? candidates[0]
    if (replace && card.started && layout.cards.filter(c => c.started).length >= capacity) {
      const slot = layout.cards.indexOf(replace)
      layout = foldCard(layout, replace.id)
      layout.cards.splice(slot, 0, card)
    } else layout.cards.push(card)
  }
  if (arrivals.length) layout.order = layout.cards.map(card => card.id)
  return layout
}

export function useWorkerCanvas(rootId: string, groups: BoardGroup[], ready: boolean, target?: string) {
  const key = 'janus:worker-cards:' + rootId
  const initial = useMemo(() => load(key), [key])
  const [previous, save] = useWorkflowDraft<WorkerLayout | undefined>(key, initial)
  const [reading, setReading] = useState<string>()
  const [capacity, setCapacity] = useState(3)
  const id = 'parallel:' + rootId
  const [zoom, setZoom] = useWorkflowDraft<string | undefined>('zoom/' + id, undefined)
  const [limit] = useWorkflowDraft<number | undefined>('limit/' + id, undefined)
  const reads = useSuperAgentUIStore(s => s.readWorkerReports)
  const inbox = useSuperAgentUIStore(s => s.inbox)
  const read = (item: BoardItem) => {
    const report = item.view && currentReport(item.view)
    return !!report?.resourceId && (reads[item.id] === report.resourceId || inbox.some(row => row.workspaceId === report.workspaceId &&
      row.workId === report.workId && row.resourceId === report.resourceId && row.readAt !== undefined))
  }
  const protectedIds = new Set([reading, zoom, target].filter((x): x is string => !!x))
  const layout = arrangeWorkers(groups, previous, limit ?? capacity, protectedIds, read)
  const keepVisible = (item: BoardItem) => protectedIds.has(item.id) || layout.pins.includes(item.id) ||
    ['running', 'checking', 'decision'].includes(item.state)
  const serialized = ready && groups.length ? JSON.stringify(layout) : undefined
  useLayoutEffect(() => {
    if (serialized && serialized !== JSON.stringify(previous)) save(layout)
  }, [serialized, layout, previous, save])
  useLayoutEffect(() => {
    if (!serialized) return
    try { localStorage.setItem(key, serialized) } catch { /* In-memory layout still works. */ }
  }, [key, serialized])
  const byId = new Map(groups.flatMap(g => g.items).map(item => [item.id, item]))
  const folded = new Set(layout.folded)
  const archive = [...folded].flatMap(key => byId.get(key) ?? [])
  const items = layout.cards.flatMap(c => byId.get(c.id) ?? [])
  const preview = zoom && !layout.cards.some(card => card.id === zoom) ? byId.get(zoom) : undefined
  if (preview && finished(preview)) items.push(preview)
  const recent = layout.recent.flatMap(key => byId.get(key) ?? []).filter(item => !item.node)
  const canvas: BoardGroup | undefined = items.length ? { id, items, createdAt: 0 } : undefined
  const restore = (...items: BoardItem[]) => {
    save(items.reduce((next, item) => putBack(next, item, groups.some(g => (g.flow || g.plan) && g.items.includes(item))), layout))
    setZoom(undefined)
  }
  const pin = (key: string) => save({ ...layout, pins: layout.pins.includes(key)
    ? layout.pins.filter(k => k !== key) : [...layout.pins, key] })
  const fold = (...keys: string[]) => {
    const eligible = keys.filter(key => byId.get(key)?.state === 'done' && !layout.pins.includes(key))
    if (zoom && eligible.includes(zoom)) setZoom(undefined)
    if (reading && eligible.includes(reading)) setReading(undefined)
    const next = eligible.reduce(foldCard, layout)
    // Only automatic replacement needs a shortcut above the remaining live work.
    save({ ...next, recent: layout.recent.filter(id => !eligible.includes(id)) })
  }
  return { id, canvas, folded, archive, recent, preview, open: setZoom, pins: layout.pins, read, restore, pin, fold, setReading, setCapacity, keepVisible }
}
