import { Button } from '@janusx/ui'
import { useEffect, useRef, type ReactNode } from 'react'
import { Background, ConnectionMode, Controls, Handle, MarkerType, Position, ReactFlow, useReactFlow, useStore, useViewport, type Edge, type Node, type NodeProps, type Viewport } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ArrowLeft, ArrowRight, ArrowUpRight } from '../WorkbenchIcons'
import { t } from '../i18n'
import { Contents, Directory, groupsFor, type Group } from './Overview'
import { Glyph } from './icons'
import { kindName, type Item, type Link, type Project, type Selection } from './model'

export type View = {
  model: Project; active: Item; selection: Selection; select(ref: string): void; enter(ref: string): void
  trace(ref: string, check?: string): void
}
type Card = Node<{ children: ReactNode; selected: boolean }, 'card'>
type Layout = { nodes: Card[]; edges: Edge[] }
const width = 236
const positions = Object.values(Position)
function ModuleCard({ data }: NodeProps<Card>) {
  return <div className="wv-card nopan" data-active={data.selected}>
    {positions.map(side => <Handle type="source" key={side} id={side} position={side} isConnectable={false} />)}
    {data.children}
  </div>
}
const types = { card: ModuleCard }
function add(layout: Layout, id: string, x: number, y: number, selected: boolean, children: ReactNode) {
  layout.nodes.push({ id, type: 'card', position: { x, y }, data: { selected, children }, width, zIndex: selected ? 1 : 0 })
}
function connect(layout: Layout, from: string, to: string, active: boolean, label?: string) {
  const a = layout.nodes.find(n => n.id === from), b = layout.nodes.find(n => n.id === to)
  if (!a || !b || a === b) return
  const dx = b.position.x - a.position.x, dy = b.position.y - a.position.y
  const [sourceHandle, targetHandle] = Math.abs(dx) > Math.abs(dy) ?
    (dx > 0 ? [Position.Right, Position.Left] : [Position.Left, Position.Right]) :
    (dy > 0 ? [Position.Bottom, Position.Top] : [Position.Top, Position.Bottom])
  const color = active ? 'var(--wv-hot)' : 'var(--wv-wire)'
  layout.edges.push({ id: from + '→' + to, source: from, target: to, sourceHandle, targetHandle,
    label, labelStyle: { fill: 'var(--shell-muted)', fontSize: 11 }, labelBgStyle: { fill: 'var(--wv-bg)' },
    markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color },
    style: { stroke: color, strokeWidth: active ? 1.8 : 1.35 } })
}

function overview(view: View, groups: Group[]): Layout {
  const { model, active } = view
  const layout: Layout = { nodes: [], edges: [] }
  const degree = (g: Group) => model.links.get(g.id)?.filter(l => l.label === '依赖' || l.label === '被依赖').length ?? 0
  if (groups.length >= 3) {
    const hub = groups.reduce((a, b) => degree(a) >= degree(b) ? a : b)
    if (degree(hub)) { groups.splice(groups.indexOf(hub), 1); groups.splice(1, 0, hub) }
  }
  const columns = groups.length === 4 ? 2 : Math.max(3, Math.ceil(Math.sqrt(groups.length)))
  groups.forEach((group, index) => {
    const col = index % columns, row = Math.floor(index / columns)
    add(layout, group.id, col * (width + 82), row * 302 + (columns === 3 && col !== 1 ? 52 : 0), group.selected,
      <Contents group={group} view={view} expanded={false}/>)
  })
  for (const { module } of groups) if (module) for (const target of module.topic?.dependsOn ?? []) {
    connect(layout, module.ref, target, [active.ref, active.module].some(ref => ref === module.ref || ref === target), t('依赖'))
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
      add(layout, item.ref, (index ? 1 : -1) * (width + 92), (i - (list.length - 1) / 2) * 147, false, chip(item, link.label === '章节' ? t(kindName[item.kind]) : t(link.label)))
      connect(layout, link.incoming ? item.ref : active.ref, link.incoming ? active.ref : item.ref, true)
    })
  }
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
export function Canvas(props: View & { cameras: Map<string, Viewport>; layout(next: Pick<Selection, 'graph' | 'page'>): void }) {
  const { mode, scope, graph = false, page = 0 } = props.selection
  const groups = mode === 'overview' ? groupsFor(props) : []
  const { layout, pages } = mode === 'focus' ? focus(props, page) : { layout: overview({ ...props, enter: ref => {
    if (ref === scope) props.layout({ graph: false })
    else props.enter(ref)
  } }, groups), pages: 1 }
  const dense = groups.length > 6 || groups.some(g => g.current && g.children.length > 4)
  const directory = mode === 'overview' && (!layout.edges.length || dense && !graph)
  const key = JSON.stringify([mode, scope, layout.nodes.map(n => n.id)])
  const saved = props.cameras.get(key)
  return <>
    {dense && !!layout.edges.length && <Button variant="plain" className="wv-switch" onClick={() => props.layout({ graph: !graph })}>{graph ? t('按模块浏览') : t('查看依赖图')}</Button>}
    {directory ? <Directory groups={groups} view={props}/> :
      <ReactFlow key={key} nodes={layout.nodes} edges={layout.edges} nodeTypes={types}
        defaultViewport={saved} fitView={!saved} fitViewOptions={{ padding: .09, maxZoom: 1.1 }}
        onMoveEnd={(_, viewport) => props.cameras.set(key, viewport)}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} minZoom={.15} maxZoom={1.8}
        connectionMode={ConnectionMode.Loose} zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }}>
        <Background gap={19} size={1} color="var(--wv-dot)"/><Zoom/><FitOnResize/>
        {mode === 'overview' && <div className="wv-legend"><i/>{t('当前关联')}<i/>{t('其他关联')}</div>}
        {mode === 'focus' && <div className="wv-legend">
          {pages === 1 ? layout.edges.length ? t('点击节点切换焦点') : t('暂无关联') :
            <><Button variant="plain" title={t('上一组')} disabled={!page} onClick={() => props.layout({ page: Math.min(page, pages - 1) - 1 })}><ArrowLeft/></Button>
              {Math.min(page + 1, pages)} / {pages}
              <Button variant="plain" title={t('下一组')} disabled={page >= pages - 1} onClick={() => props.layout({ page: page + 1 })}><ArrowRight/></Button></>}
        </div>}
      </ReactFlow>}
  </>
}
