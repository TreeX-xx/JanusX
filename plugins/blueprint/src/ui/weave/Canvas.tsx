import { Button } from '@janusx/ui'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Background, BaseEdge, ConnectionMode, Controls, getBezierPath, Handle, MarkerType, Position, ReactFlow, useReactFlow, useStore, useViewport, type Edge, type EdgeProps, type Node, type NodeProps, type Viewport } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ArrowLeft, ArrowRight, ArrowUpRight } from '../WorkbenchIcons'
import { t } from '../i18n'
import { Contents, type overviewFor } from './Overview'
import { dependencyGrid } from './dependencies'
import { AssetPreview } from './AssetPreview'
import { Glyph } from './icons'
import { kindName, type Item, type Link, type Project, type Selection } from './model'

export type View = {
  model: Project; active: Item; selection: Selection; select(ref: string): void; enter(ref: string): void
  trace(ref: string, check?: string): void
}
type Direction = 'out' | 'in' | 'other'
type Overview = ReturnType<typeof overviewFor>
type Card = Node<{ children: ReactNode; selected: boolean; related?: Direction | 'origin' }, 'card'>
type Wire = Edge<{ start: number; end: number; bypass?: number }, 'wire'>
type Layout = { nodes: Card[]; edges: Wire[] }
const width = 252
const positions = Object.values(Position)
function ModuleCard({ data }: NodeProps<Card>) {
  return <div className="wv-card nopan" data-active={data.selected} data-related={data.related}>
    {positions.map(side => <Handle type="source" key={side} id={side} position={side} isConnectable={false} />)}
    {data.children}
  </div>
}
const types = { card: ModuleCard }
function add(layout: Layout, id: string, x: number, y: number, selected: boolean, children: ReactNode, related?: Card['data']['related']) {
  layout.nodes.push({ id, type: 'card', position: { x, y }, data: { selected, children, related }, width, zIndex: selected ? 1 : 0 })
}

function DependencyWire(props: EdgeProps<Wire>) {
  const { sourceX: x, targetX: tx, data, style, markerEnd, sourcePosition, targetPosition } = props
  const y = props.sourceY + (data?.start ?? 0), ty = props.targetY + (data?.end ?? 0)
  const top = data?.bypass
  let path: string
  if (top === undefined) {
    path = getBezierPath({ ...props, sourceY: y, targetY: ty, curvature: .36 })[0]
  } else {
    // Cross intermediate columns above the cards, using a side gutter when
    // there is another card directly above an endpoint.
    const d = Math.sign(tx - x), r = 14 * d
    const a = sourcePosition === Position.Top ? x : x + 36 * d
    const b = targetPosition === Position.Top ? tx : tx - 36 * d
    path = `M ${x} ${y}`
    if (a !== x) path += ` H ${a - r} Q ${a} ${y} ${a} ${y - 14}`
    path += ` V ${top + 14} Q ${a} ${top} ${a + r} ${top} H ${b - r} Q ${b} ${top} ${b} ${top + 14}`
    path += b === tx ? ` V ${ty}` : ` V ${ty - 14} Q ${b} ${ty} ${b + r} ${ty} H ${tx}`
  }
  return <>
    <BaseEdge path={path} style={style} markerEnd={markerEnd} interactionWidth={0}/>
    <circle cx={x} cy={y} r={3.5} fill={style?.stroke}/>
  </>
}
const edgeTypes = { wire: DependencyWire }
function connect(layout: Layout, source: string, target: string, sourceHandle: Position, targetHandle: Position, direction: Direction, data?: Wire['data']) {
  const color = direction === 'other' ? 'var(--wv-wire)' : `var(--wv-wire-${direction})`
  layout.edges.push({ id: source + '→' + target, type: 'wire', source, target, data, className: 'wv-wire-' + direction,
    sourceHandle, targetHandle,
    markerEnd: { type: MarkerType.ArrowClosed, markerUnits: 'userSpaceOnUse', width: 19, height: 19, color },
    style: { stroke: color, strokeWidth: direction === 'other' ? 1.9 : 2.5, strokeDasharray: direction === 'in' ? '6 4' : undefined } })
}

function overview(view: View, { groups, nodes, dense }: Overview, hover?: string): Layout {
  const layout: Layout = { nodes: [], edges: [] }
  const grid = dependencyGrid(nodes)
  const origin = hover && nodes.has(hover) ? hover : groups.find(g => g.selected)?.id
  // Separate arrows that meet at the same card, in the order of their neighbours.
  function ports(refs: string[]) {
    const sorted = [...refs].sort((a, b) => grid.get(a)!.row - grid.get(b)!.row)
    return new Map(sorted.map((ref, i) => [ref, (i - (refs.length - 1) / 2) * Math.min(12, 56 / refs.length)]))
  }
  const ends = new Map([...nodes].map(([id, node]) => [id, ports(node.incoming)]))
  let bypasses = 0
  for (const [id, { group, incoming, outgoing }] of nodes) {
    const { col, row } = grid.get(id)!
    const related = !origin ? undefined : id === origin ? 'origin' : incoming.includes(origin) ? 'out' : outgoing.includes(origin) ? 'in' : 'other'
    const counts = dense ? { incoming: incoming.length, outgoing: outgoing.length } : undefined
    add(layout, id, col * (width + 112), row * (dense ? 143 : 274), group.selected,
      <Contents group={group} view={view} expanded={false} counts={counts}/>, related)
    const starts = ports(outgoing)
    for (const target of outgoing) {
      const columns = grid.get(target)!.col - col
      const long = Math.abs(columns) > 1
      // Draw reciprocal edges on separate tracks so neither arrow hides the other.
      const offset = incoming.includes(target) ? Math.sign(columns) * 6 : 0
      const from = long && grid.get(id)!.first ? Position.Top : columns > 0 ? Position.Right : Position.Left
      const to = long && grid.get(target)!.first ? Position.Top : columns > 0 ? Position.Left : Position.Right
      connect(layout, id, target, from, to, origin === id ? 'out' : origin === target ? 'in' : 'other', {
        start: from === Position.Top ? 0 : starts.get(target)! + offset,
        end: to === Position.Top ? 0 : ends.get(target)!.get(id)! + offset,
        bypass: long ? -24 - 7 * (bypasses++ % 3) : undefined,
      })
    }
  }
  return layout
}

function focus({ model, active, select, trace }: View, page: number) {
  const layout: Layout = { nodes: [], edges: [] }
  const related = new Map<string, Link>()
  for (const link of model.links.get(active.ref) ?? []) {
    if (link.ref !== active.ref && model.items.has(link.ref) && !related.has(link.ref)) related.set(link.ref, link)
  }
  const links = [...related.values()]
  const chip = (item: Item, label: string) => <Button variant="plain" className="wv-entity" onClick={() => item === active ? trace(item.ref) : select(item.ref)}
    title={item === active ? t('以此为起点追溯') : item.path}>
    <small>{label}{item === active && <ArrowUpRight size={14}/>}</small>
    {item === active && item.kind === 'asset' && <AssetPreview key={item.hash} item={item} thumbnail/>}
    <strong><Glyph kind={item.kind}/><span>{item.title}</span></strong>
    {item.module && <small>{model.items.get(item.module)?.title}</small>}
  </Button>
  add(layout, active.ref, 0, 0, true, chip(active, t(kindName[active.kind])))
  const side = (l: Link) => ['所属模块', '所属文档', '原始资料', '约束', '前置条件', '依赖', '章节'].includes(l.label)
  const perSide = 5, pages = Math.max(1, Math.ceil(links.length / (2 * perSide)))
  const size = Math.ceil(links.length / pages), start = Math.min(page, pages - 1) * size
  const visible = links.slice(start, start + size).sort((a, b) => Number(side(b)) - Number(side(a)))
  const split = Math.min(perSide, Math.max(visible.length - perSide, visible.every(side) || !visible.some(side)
    ? Math.ceil(visible.length / 2) : visible.filter(side).length))
  for (const [index, list] of [visible.slice(0, split), visible.slice(split)].entries()) {
    list.forEach((link, i) => {
      const item = model.items.get(link.ref)!
      const showKind = link.label === '章节' || (active.kind === 'asset' && link.incoming)
      add(layout, item.ref, (index ? 1 : -1) * (width + 92), (i - (list.length - 1) / 2) * 147, false,
        chip(item, t(showKind ? kindName[item.kind] : link.label)))
      const forward = Boolean(index) !== link.incoming
      // Give each incoming arrow its own port on the taller source card.
      const port = active.kind === 'asset' ? (i - (list.length - 1) / 2) * 22 : 0
      connect(layout, link.incoming ? item.ref : active.ref, link.incoming ? active.ref : item.ref,
        forward ? Position.Right : Position.Left, forward ? Position.Left : Position.Right, link.incoming ? 'in' : 'out',
        { start: link.incoming ? 0 : port, end: link.incoming ? port : 0 })
    })
  }
  // A source thumbnail makes the center card taller. Align links by the
  // measured centers, leaving the module grid's top-edge routing intact.
  if (active.kind === 'asset') for (const node of layout.nodes) node.origin = [0, .5]
  return { layout, pages }
}
function Zoom() {
  const { zoom } = useViewport(), flow = useReactFlow()
  return <Controls showInteractive={false} position="bottom-right" orientation="horizontal">
    <Button variant="plain" className="wv-zoom" title={t('实际大小')} onClick={() => void flow.zoomTo(1)}>{Math.round(zoom * 100)}%</Button>
  </Controls>
}

// Let React Flow measure the new pane before fitting. Re-mounts reuse the previous pan and zoom.
function FitOnResize() {
  const size = useStore(s => s.width && s.height ? s.width + 'x' + s.height : '')
  const previous = useRef('')
  const flow = useReactFlow()
  useEffect(() => {
    if (!size) return
    if (previous.current && previous.current !== size) void flow.fitView({ padding: .09, maxZoom: 1.1 })
    previous.current = size
  }, [size, flow])
  return null
}
export function Canvas(props: View & { overview?: Overview; cameras: Map<string, Viewport>; layout(next: Pick<Selection, 'graph' | 'page'>): void }) {
  const { mode, scope, page = 0 } = props.selection
  const [hover, setHover] = useState<string>()
  const { layout, pages } = !props.overview ? focus(props, page) : { layout: overview({ ...props, enter: ref => {
    if (ref === scope) props.layout({ graph: false })
    else props.enter(ref)
  } }, props.overview, hover), pages: 1 }
  const key = JSON.stringify([mode, scope, layout.nodes.map(n => n.id)])
  const saved = props.cameras.get(key)
  return <ReactFlow key={key} nodes={layout.nodes} edges={layout.edges} nodeTypes={types} edgeTypes={edgeTypes}
    onNodeMouseEnter={mode === 'overview' ? (_, node) => setHover(node.id) : undefined}
    onNodeMouseLeave={() => setHover(undefined)}
    defaultViewport={saved} fitView={!saved} fitViewOptions={{ padding: .09, maxZoom: 1.1 }}
    onMoveEnd={(_, viewport) => props.cameras.set(key, viewport)}
    nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} minZoom={.15} maxZoom={1.8}
    connectionMode={ConnectionMode.Loose} zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }}>
    <Background gap={19} size={1} color="var(--wv-dot)"/><Zoom/><FitOnResize/>
    {mode === 'overview' && <div className="wv-legend">
      <i data-direction="out"/>{t('依赖')}<i data-direction="in"/>{t('被依赖')}<i/>{t('其他关联')}
    </div>}
    {mode === 'focus' && <div className="wv-legend">
      {pages === 1 ? layout.edges.length ? t('点击节点切换焦点') : t('暂无关联') :
        <><Button variant="plain" title={t('上一组')} disabled={!page} onClick={() => props.layout({ page: Math.min(page, pages - 1) - 1 })}><ArrowLeft/></Button>
          {Math.min(page + 1, pages)} / {pages}
          <Button variant="plain" title={t('下一组')} disabled={page >= pages - 1} onClick={() => props.layout({ page: page + 1 })}><ArrowRight/></Button></>}
    </div>}
  </ReactFlow>
}
