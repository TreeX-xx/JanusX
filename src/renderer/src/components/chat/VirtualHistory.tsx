import { createContext, memo, useCallback, useContext, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode, type RefObject, type MutableRefObject, type Ref } from 'react'
import { defaultRangeExtractor, measureElement, useVirtualizer, type Range } from '@tanstack/react-virtual'
import { useThemeStore } from '@/stores/theme'

// Shared viewport/disclosure lifetime: weave:workbench-long-session
export const DisclosureState = createContext<Map<string, boolean> | null>(null)
export type HistoryDisclosureStates = Map<string, Map<string, boolean>>
export function useHistoryDisclosure(key: string, fallback: boolean) {
  const cache = useContext(DisclosureState)
  const [explicit, setExplicit] = useState<boolean | undefined>(() => cache?.get(key))
  return [explicit ?? fallback, (value: boolean | ((previous: boolean) => boolean)) => {
    const open = typeof value === 'function' ? value(explicit ?? fallback) : value
    cache?.set(key, open)
    setExplicit(open)
  }] as const
}

export function detailsStateKey(key: string) { return `details:${key}` }

export function LazyDetails({ stateKey, summary, children, ...props }: {
  stateKey: string; summary: ReactNode; children: () => ReactNode
} & Omit<HTMLAttributes<HTMLDetailsElement>, 'children'>) {
  const [open, setOpen] = useHistoryDisclosure(detailsStateKey(stateKey), false)
  return <details {...props} open={open} onToggle={event => {
    if (event.target === event.currentTarget) setOpen(event.currentTarget.open)
  }}>{summary}{open ? children() : null}</details>
}

function HistoryRowBody<T>({ cache, item, index, renderItem }: { cache: Map<string, boolean>; item: T; index: number; renderItem(item: T, index: number): ReactNode }) {
  return <DisclosureState.Provider value={cache}>{renderItem(item, index)}</DisclosureState.Provider>
}
const HistoryRow = memo(HistoryRowBody) as typeof HistoryRowBody

type ResolveMessage = (root: HTMLElement) => Element | null | undefined
export interface HistoryNavigation {
  locate(key: string, messageId: string, offset?: number, resolve?: ResolveMessage): void
  cancel(): void
  isLocating(): boolean
}

/** Latest item stays in normal flow. Only the historical viewport is virtualized. */
export function VirtualHistory<T>({ items, itemKey, renderItem, scrollRef, following, pinnedKey, active = true, virtualize = true, compact = false, rowStyle, gap = 0, navigationRef, disclosureStates }: {
  items: readonly T[]; itemKey(item: T): string; renderItem(item: T, index: number): ReactNode
  scrollRef: RefObject<HTMLDivElement>; following: MutableRefObject<boolean>; pinnedKey?: string; active?: boolean
  rowStyle?: CSSProperties; gap?: number; virtualize?: boolean; compact?: boolean; navigationRef?: Ref<HistoryNavigation>
  disclosureStates?: HistoryDisclosureStates
}) {
  const host = useRef<HTMLDivElement>(null)
  const localStates = useRef<HistoryDisclosureStates>(new Map())
  const states = disclosureStates ?? localStates.current
  const [margin, setMargin] = useState(0)
  // Navigation contract: weave:terminal-scroll
  const [destination, setDestination] = useState<{ key: string; messageId: string; offset: number; resolve?: ResolveMessage } | null>(null)
  const locating = useRef(false)
  const count = Math.max(0, items.length - 1)
  const memorySaver = useThemeStore(s => s.preferences.memorySaver)
  // Warm tabs share a pane. Bound their combined DOM even in normal motion mode.
  const smallWindow = memorySaver || compact
  const virtual = virtualize && items.length > (smallWindow ? 6 : 20)
  const getKey = useCallback((index: number) => itemKey(items[index]), [items, itemKey])
  const pinned = pinnedKey ? items.findIndex(item => itemKey(item) === pinnedKey) : -1
  const target = destination ? items.findIndex(item => itemKey(item) === destination.key) : -1
  const rangeExtractor = useCallback((range: Range) => {
    const indices = defaultRangeExtractor(range)
    if (pinned >= 0 && pinned < count && !indices.includes(pinned)) indices.push(pinned)
    if (target >= 0 && target < count && !indices.includes(target)) indices.push(target)
    return indices.sort((a, b) => a - b)
  }, [pinned, target, count])
  const list = useVirtualizer({
    // Measure normal-flow rows too. The first virtual range must use their real
    // heights or it can discard the preview the reader is still looking at.
    count: virtualize ? count : 0, getScrollElement: () => scrollRef.current,
    // Normal flow accumulates fractional line heights. Keep those exact offsets
    // for the first virtual range, then use the usual virtual row measurements.
    measureElement: virtual ? measureElement : (node, entry, instance) =>
      entry?.borderBoxSize?.[0]?.blockSize ?? measureElement(node, entry, instance),
    estimateSize: () => 360, getItemKey: getKey, overscan: smallWindow ? 1 : 2, scrollMargin: margin,
    // The transcript owns bottom-following, including the normal-flow tail.
    // Use key-based anchoring for prepended history while reading older rows.
    anchorTo: virtual && !following.current ? 'end' : 'start', followOnAppend: false, rangeExtractor,
  })
  const cancel = useCallback(() => { locating.current = false; setDestination(null) }, [])
  useImperativeHandle(navigationRef, () => ({
    locate(key, messageId, offset = 12, resolve) {
      if (!active || !items.some(item => itemKey(item) === key)) return
      following.current = false
      locating.current = true
      setDestination({ key, messageId, offset, resolve })
    }, cancel, isLocating: () => locating.current,
  }), [active, items, itemKey, following, cancel])
  useLayoutEffect(() => {
    if (!active || (destination && target < 0)) cancel()
  }, [active, destination, target, cancel])
  useLayoutEffect(() => {
    const root = host.current, scroll = scrollRef.current
    if (!root || !scroll || !active || !destination || target < 0) return
    if (virtual && target < count) list.scrollToIndex(target, { align: 'start', behavior: 'auto' })
    let frame = 0
    const align = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!locating.current) return
        const message = destination.resolve ? destination.resolve(root) : root.querySelector<HTMLElement>(`[data-user-message="${CSS.escape(destination.messageId)}"]`)
        if (!message) return
        const delta = message.getBoundingClientRect().top - scroll.getBoundingClientRect().top - destination.offset
        if (Math.abs(delta) > 1) scroll.scrollTop += delta
      })
    }
    align()
    const resize = new ResizeObserver(align)
    resize.observe(root)
    resize.observe(scroll)
    const row = root.querySelector(`[data-history-key="${CSS.escape(destination.key)}"]`)
    if (row) resize.observe(row)
    const mutations = new MutationObserver(align)
    mutations.observe(root, { childList: true, subtree: true })
    scroll.addEventListener('scroll', align)
    return () => { cancelAnimationFrame(frame); resize.disconnect(); mutations.disconnect(); scroll.removeEventListener('scroll', align) }
  }, [destination, target, active, virtual, count, list, scrollRef, cancel])
  list.shouldAdjustScrollPositionOnItemSizeChange = item => virtual && !following.current && (
    // Initial estimates above the viewport need compensation; growth inside the
    // currently read row must not move the reader. RO remeasures visible widths.
    !list.itemSizeCache.has(item.key) ? item.start < (list.scrollOffset ?? 0) : item.end <= (list.scrollOffset ?? 0)
  )
  useLayoutEffect(() => {
    const root = host.current, scroll = scrollRef.current
    if (!root || !scroll || !active) return
    const measure = () => {
      setMargin(root.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop)
      if (following.current) scroll.scrollTop = scroll.scrollHeight
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [active, following, list, scrollRef])
  useLayoutEffect(() => {
    const keys = new Set(items.map(itemKey))
    for (const key of states.keys()) if (!keys.has(key)) states.delete(key)
  }, [items, itemKey, states])
  const virtualHeight = virtual ? list.getTotalSize() : 0
  // Apply the new bottom before a scroll event can mistake a row remeasurement
  // in a narrow pane for the reader scrolling up.
  useLayoutEffect(() => {
    if (active && following.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [items, virtualHeight, active, following, scrollRef])
  const renderRow = (index: number, start?: number) => {
    const item = items[index], key = itemKey(item)
    let cache = states.get(key)
    if (!cache) { cache = new Map(); states.set(key, cache) }
    return <div key={key} data-history-key={key} data-live-tail={index === count || undefined}
      data-index={index} ref={virtualize && index < count ? list.measureElement : undefined}
      style={{ display: 'flow-root', ...rowStyle, paddingBottom: index < count ? gap : undefined,
        ...(start === undefined ? {} : { position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${start - margin}px)` }) }}>
      <HistoryRow cache={cache} item={item} index={index} renderItem={renderItem} />
    </div>
  }
  // The tail and visible history are keyed siblings so advancing a turn keeps
  // the browser's scroll positions and interaction targets inside the old row.
  const rows = virtual
    ? list.getVirtualItems().map(({ index, start }) => renderRow(index, start))
    : items.map((_, index) => renderRow(index))
  if (virtual) rows.push(renderRow(count))
  return <div ref={host} data-virtual-history={virtual || undefined} style={{ overflowAnchor: 'none', flexShrink: 0, minWidth: 0,
    position: virtual ? 'relative' : undefined, paddingTop: virtual ? virtualHeight : undefined }}>
    {rows}
  </div>
}
