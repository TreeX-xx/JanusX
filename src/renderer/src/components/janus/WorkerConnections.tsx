import { useId, useLayoutEffect, useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { BoardItem } from './workerBoard'
import { WireMarker, WireSource } from './DependencyArrow'
import styles from './SuperAgentBoard.module.css'

type Point = [number, number]
interface Box { left: number; right: number; top: number; bottom: number; x: number; y: number }
interface Edge { a: Box; b: Box; from: string; to: string; start: number; end: number }
export type WireItem = Pick<BoardItem, 'id' | 'title' | 'dependencies' | 'state'> & { gate?: boolean; selectedSource?: string; ports?: string }

// Match Blueprint's facing handles and rounded gutter turns. Use layout offsets,
// not transformed client bounds, so entrance motion never distorts a connection.
function path(points: Point[], vertical = false) {
  const [[x, y], [u, v]] = points
  if (points.length === 2) {
    const horizontal = !vertical && x !== u
    const mid = horizontal ? (x + u) / 2 : (y + v) / 2
    const tight = horizontal ? Math.abs(v - y) > 1.8 * Math.abs(u - x) : Math.abs(u - x) > 1.8 * Math.abs(v - y)
    if (!tight) return horizontal ? `M${x} ${y} C${mid} ${y} ${mid} ${v} ${u} ${v}` : `M${x} ${y} C${x} ${mid} ${u} ${mid} ${u} ${v}`
    points = horizontal ? [[x,y],[mid,y],[mid,v],[u,v]] : [[x,y],[x,mid],[u,mid],[u,v]]
  }
  let d = `M${x} ${y}`
  for (let i = 1; i < points.length - 1; i++) {
    const [a,b] = points[i - 1], [c,e] = points[i], [f,g] = points[i + 1]
    const r = Math.min(14, Math.hypot(a - c, b - e) / 2, Math.hypot(f - c, g - e) / 2)
    d += ` L${c + Math.sign(a - c) * r} ${e + Math.sign(b - e) * r} Q${c} ${e} ${c + Math.sign(f - c) * r} ${e + Math.sign(g - e) * r}`
  }
  return d + ' L' + points[points.length - 1].join(' ')
}

function points({ a, b, start, end }: Edge, gap: number, rowGap: number, lane: number): Point[] {
  // A waiting check can span both columns directly under its parents.
  if (b.left <= a.left && b.right >= a.right && b.top > a.bottom && b.top - a.bottom <= rowGap + 2)
    return [[a.x, a.bottom + 7], [a.x, b.top - 5]]
  const side = Math.sign(b.x - a.x), down = Math.sign(b.y - a.y)
  const near = (side > 0 ? b.left - a.right : a.left - b.right) <= gap + 2
  const offset = (lane % 3 - 1) * 4
  if (!side) {
    if ((down > 0 ? b.top - a.bottom : a.top - b.bottom) <= rowGap + 2)
      return [[a.x, (down > 0 ? a.bottom : a.top) + down * 7], [b.x, (down > 0 ? b.top : b.bottom) - down * 5]]
    // A skipped row goes around the left edge of its own column.
    const x = a.left - Math.min(a.left - 2, gap / 2 + offset)
    const y = a.y + down * (a.bottom - a.top) * .25, v = b.y - down * (b.bottom - b.top) * .25
    return [[a.left - 7,y],[x,y],[x,v],[b.left - 5,v]]
  }
  const x = (side > 0 ? a.right : a.left) + side * 7
  const u = (side > 0 ? b.left : b.right) - side * 5
  if (near) return [[x, a.y + start], [u, b.y + end]]
  // Only three-column layouts can skip a column. Run in the closest row gap.
  const rail = down > 0 ? a.bottom + rowGap / 2 : a.top - Math.min(a.top - 2, rowGap / 2)
  const y = a.y + start, v = b.y + end
  const k = x + side * (gap / 2 - 7 + offset), m = u - side * (gap / 2 - 5 + offset)
  return [[x,y],[k,y],[k,rail],[m,rail],[m,v],[u,v]]
}

function measure(grid: HTMLElement, topology: [string, string[]][]) {
  const boxes = new Map<string, Box>()
  const gates = new Map<string, HTMLElement>()
  for (const entry of grid.querySelectorAll<HTMLElement>(':scope > :is([data-board-key],[data-gate-key]):not([hidden])')) {
    const { offsetLeft: left, offsetTop: top, offsetWidth: w, offsetHeight: h } = entry
    const key = entry.dataset.gateKey ?? entry.dataset.boardKey!
    if (entry.dataset.gateKey) gates.set(key, entry)
    if (w && h) boxes.set(key, { left, right:left + w, top, bottom:top + h, x:left + w / 2, y:top + h / 2 })
  }
  const css = getComputedStyle(grid)
  const edges: Edge[] = []
  const ports = new Map<string, { edge: Edge; key: 'start' | 'end'; y: number }[]>()
  for (const [to, sources] of topology) for (const from of sources) {
    const a = boxes.get(from), b = boxes.get(to)
    if (!a || !b || from === to) continue
    const edge = { a, b, from, to, start: 0, end: 0 }
    edges.push(edge)
    if (a.x === b.x) continue
    for (const key of ['start','end'] as const) {
      const id = key === 'start' ? from : to
      const port = id + ((key === 'start') === (b.x > a.x) ? 'R' : 'L')
      if (!ports.has(port)) ports.set(port, [])
      ports.get(port)!.push({ edge, key, y: key === 'start' ? b.y : a.y })
    }
  }
  for (const list of ports.values()) {
    list.sort((a,b) => a.y - b.y)
    list.forEach(({edge,key},i) => { edge[key] = (i - (list.length - 1) / 2) * Math.min(12,56 / list.length) })
  }
  return edges.map((edge, index) => {
    const { a, b, from, to } = edge
    const gate = gates.get(to)
    if ((gate || gates.has(from)) && grid.hasAttribute('data-proposals')) {
      // Incoming curves land at each proposal's actual row, including after a fold, resize or language change.
      const options = gate ? [...gate.querySelectorAll<HTMLElement>('[data-proposal-from]')].filter(row => row.dataset.proposalFrom === from) : []
      const option = options.length === 1 && options[0].offsetWidth ? options[0].getBoundingClientRect() : undefined
      const bounds = grid.getBoundingClientRect()
      const vertical = a.bottom <= b.top
      const x = vertical ? a.x : a.right + 7, y = vertical ? a.bottom + 7 : a.y + edge.start
      const u = vertical ? option ? option.left - bounds.left + option.width / 2 : b.x + edge.end : b.left - 5
      const v = vertical ? b.top - 5 : option ? option.top - bounds.top + option.height / 2 : b.y + edge.end
      return { from, to, d: path([[x,y],[u,v]], vertical), start: [x, y] }
    }
    const route = points(edge, parseFloat(css.columnGap), parseFloat(css.rowGap), index)
    return { from, to, d: path(route), start: route[0] }
  })
}

export function WorkerConnections({ items, selected, locate, essential }: {
  items: WireItem[]
  essential?: boolean
  selected?: string
  locate(id: string): void
}) {
  const { t } = useTranslation('janus')
  const canvas = useRef<SVGSVGElement>(null)
  const prefix = useId().replace(/:/g,'')
  // The graph can stay identical while a new set of reports remounts the gate.
  // Rebind the observers to the current option elements as well as the card.
  const topology = JSON.stringify(items.map(item => [item.id, item.dependencies, item.ports]))
  const [edges, setEdges] = useState<ReturnType<typeof measure>>([])
  useLayoutEffect(() => {
    const host = canvas.current?.parentElement
    if (!host) return
    const links = JSON.parse(topology) as [string, string[]][]
    const update = () => setEdges(measure(host, links))
    const observer = new ResizeObserver(update)
    observer.observe(host)
    for (const child of host.querySelectorAll(':scope > [data-board-key],:scope > [data-gate-key],[data-gate-option]')) observer.observe(child)
    update()
    return () => observer.disconnect()
  }, [topology])
  const [hover, setHover] = useState<string>(), [focus, setFocus] = useState<string>()
  const traced = edges.find(edge => JSON.stringify([edge.from, edge.to]) === (hover ?? focus))
  useLayoutEffect(() => {
    const host = canvas.current?.parentElement
    if (!host || !traced) return
    const ends = [...host.querySelectorAll<HTMLElement>(':scope > :is([data-board-key],[data-gate-key])')]
      .filter(node => [traced.from, traced.to].includes(node.dataset.boardKey ?? node.dataset.gateKey!))
    for (const end of ends) end.dataset.wireFocus = ''
    return () => { for (const end of ends) delete end.dataset.wireFocus }
  }, [traced])
  const highlight = selected && edges.some(edge => edge.from === selected || edge.to === selected)
  return <svg ref={canvas} className={styles.links} data-board-links="" aria-label={t('board.links')}>
    {edges.map(({ from, to, start, d }, index) => {
      const id = 'link-' + prefix + '-' + index
      const source = items.find(row => row.id === from), target = items.find(row => row.id === to)
      if (!source || !target || essential && !source.gate && !target.gate) return null
      const label = t('board.connection', { from:source.title, to:target.title })
      const key = JSON.stringify([from, to])
      return <g key={key} onPointerEnter={() => setHover(key)} onPointerLeave={() => setHover(undefined)}
        onFocus={() => setFocus(key)} onBlur={() => setFocus(undefined)} role="button" tabIndex={0} aria-label={label} data-from={from} data-to={to}
        data-handoff={source.state === 'done' && target.state !== 'done' && target.state !== 'stopped' || undefined}
        data-trace={traced ? traced.from === from && traced.to === to ? 'out' : 'dim' : highlight ? from === selected ? 'out' : to === selected ? 'in' : 'dim'
          : target.selectedSource ? target.selectedSource === from ? 'in' : 'dim' : undefined}
        onClick={() => locate(to)} onKeyDown={event => {
          if (event.metaKey || event.ctrlKey || event.altKey) return
          if (['Enter',' ','ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(event.key)) {
            event.preventDefault()
            event.stopPropagation()
            locate(event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? from : to)
          }
        }}>
        <title>{label}</title>
        <WireMarker id={id} />
        <path data-board-line="" d={d} markerEnd={`url(#${id})`} />
        <WireSource x={start[0]} y={start[1]} />
        <path className={styles.hit} d={d} />
      </g>
    })}
  </svg>
}
