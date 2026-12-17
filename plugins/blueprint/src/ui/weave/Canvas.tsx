import { useEffect, useRef, type ReactNode } from 'react'
import { Background, ConnectionMode, Controls, Handle, MarkerType, Position, ReactFlow, useReactFlow, useViewport, type Edge, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ArrowUpRight, ChevronRight } from '../WorkbenchIcons'
import { t } from '../i18n'
import { CheckBox, Glyph } from './icons'
import { isModule, kindName, statusName, type Item, type Link, type Project, type Selection } from './model'

export type View = {
  model: Project; active: Item; selection: Selection; select(ref: string): void; enter(ref: string): void
}
type Card = Node<{ children: ReactNode; selected: boolean }, 'card'>
type Layout = { nodes: Card[]; edges: Edge[] }
const width = 218
const positions = Object.values(Position)
function ModuleCard({ data }: NodeProps<Card>) {
  return <div className="wv-card" data-active={data.selected}>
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
function overview({ model, active, selection, select, enter }: View): Layout {
  const layout: Layout = { nodes: [], edges: [] }
  const group = model.all.filter(i => !i.parent && i.kind !== 'input' && i.module === selection.scope && i.status !== 'retired')
  const modules = group.filter(isModule)
  const owner = selection.scope && model.items.get(selection.scope)
  const groups: { module?: Item; children: Item[] }[] = modules.map(module => ({ module, children: model.all.filter(i => i.module === module.ref && !i.parent && i.status !== 'retired') }))
  const loose = group.filter(i => !isModule(i))
  if (loose.length || !groups.length) groups.unshift({ module: owner || undefined, children: loose })
  const degree = (item?: Item) => item ? model.links.get(item.ref)?.filter(l => l.label === '依赖' || l.label === '被依赖').length ?? 0 : 0
  if (groups.length >= 3) {
    const hub = groups.reduce((a, b) => degree(a.module) >= degree(b.module) ? a : b)
    if (degree(hub.module)) { groups.splice(groups.indexOf(hub), 1); groups.splice(1, 0, hub) }
  }
  const columns = groups.length === 4 ? 2 : 3
  groups.forEach(({ module, children }, index) => {
    const col = index % columns, row = Math.floor(index / columns)
    const id = module?.ref ?? '@root'
    const selected = active.ref === id || active.module === id || children.some(i => i.ref === active.ref || i.ref === active.parent)
    const shown = [...children].sort((a, b) => Number(a.kind === 'asset') - Number(b.kind === 'asset'))
    add(layout, id, col * (width + 82), row * 275 + (columns === 3 && col !== 1 ? 50 : 0), selected, <>
      <header>
        <button title={module?.path} onClick={() => module && select(id)} onDoubleClick={() => module && enter(id)}>
          <Glyph kind="module" size={17} /><strong>{module?.title ?? t('未归属')}</strong>
        </button>
        {module && module !== owner && <button title={t('进入模块')} aria-label={t('进入模块') + ' ' + module.title}
          onClick={() => enter(id)}><ArrowUpRight size={15} /></button>}
      </header>
      <div className="wv-rows nowheel nodrag">
        {shown.map(item => <button key={item.ref} title={item.path} aria-pressed={item.ref === active.ref || item.ref === active.parent}
          ref={el => { if (el && el.getAttribute('aria-pressed') === 'true') el.parentElement!.scrollTop = el.offsetTop - el.parentElement!.offsetTop - 56 }}
          onClick={() => select(item.ref)} onDoubleClick={() => isModule(item) && enter(item.ref)}>
          <Glyph kind={item.kind} /><span>{item.title}</span>
          {isModule(item) ? <ChevronRight size={14}/> : <i data-status={item.status} title={item.status && t(statusName[item.status])}/>}
        </button>)}
        {!shown.length && <small>{t('暂无文档')}</small>}
      </div>
    </>)
  })
  for (const { module } of groups) if (module) for (const target of module.topic?.dependsOn ?? []) {
    connect(layout, module.ref, target, [active.ref, active.module].some(ref => ref === module.ref || ref === target), t('依赖'))
  }
  return layout
}
function focus({ model, active, select }: View): Layout {
  const layout: Layout = { nodes: [], edges: [] }
  const related = new Map<string, Link>()
  for (const link of model.links.get(active.ref) ?? []) if (!related.has(link.ref)) related.set(link.ref, link)
  const links = [...related.values()]
  const chip = (item: Item, label: string) => <button className="wv-entity" onClick={() => select(item.ref)} title={item.path}>
    <small>{label}</small><strong><Glyph kind={item.kind}/>{item.title}</strong></button>
  add(layout, active.ref, 0, 0, true, chip(active, t(kindName[active.kind])))
  for (const incoming of [true, false]) {
    const side = links.filter(link => link.incoming === incoming)
    side.forEach((link, index) => {
      const item = model.items.get(link.ref)
      if (!item || item.ref === active.ref) return
      add(layout, item.ref, (incoming ? -1 : 1) * (width + 92), (index - (side.length - 1) / 2) * 100, false, chip(item, t(link.label)))
      connect(layout, incoming ? item.ref : active.ref, incoming ? active.ref : item.ref, true)
    })
  }
  return layout
}
function Zoom() {
  const { zoom } = useViewport(), flow = useReactFlow()
  return <Controls showInteractive={false} position="bottom-right" orientation="horizontal">
    <button className="wv-zoom" title={t('实际大小')} onClick={() => void flow.zoomTo(1)}>{Math.round(zoom * 100)}%</button>
  </Controls>
}
function Fit() {
  const flow = useReactFlow()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const observer = new ResizeObserver(() => { void flow.fitView({ padding: .09, maxZoom: 1.1 }) })
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement)
    return () => observer.disconnect()
  }, [flow])
  return <div ref={ref}/>
}
function TraceView({ active, model, select }: View) {
  const links = model.links.get(active.ref) ?? []
  const stages = [
    { title: '来源与前置', links: links.filter(l => ['原始资料', '前置条件', '所属文档', '所属模块'].includes(l.label)) },
    { title: '当前内容', links: [{ ref: active.ref, label: kindName[active.kind] } as Link] },
    { title: '约束与实现', links: links.filter(l => ['约束', '实现', '依赖', '章节'].includes(l.label)) },
    { title: '验收与证据', links: links.filter(l => l.label === '验证报告'), checks: active.topic?.checks },
    { title: '影响范围', links: links.filter(l => l.incoming && l.label !== '所属文档') },
  ]
  return <div className="wv-trace" key={active.ref}>
    {stages.filter(s => s.links.length || s.checks?.length).map((s, i) => <section key={s.title}>
      <h3><b>{String(i + 1).padStart(2, '0')}</b>{t(s.title)}</h3>
      {s.checks?.map(c => <div className="wv-step" key={c.key}><CheckBox/><span>{c.expect}</span><small data-status={c.status}>{t(statusName[c.status])}</small></div>)}
      {s.links.map(l => {
        const item = model.items.get(l.ref)
        return <button className="wv-step" key={l.ref + l.label + l.note} onClick={() => select(l.ref)} disabled={!item} aria-pressed={l.ref === active.ref}>
          <Glyph kind={item?.kind ?? 'knowledge'} /><span>{item?.title ?? l.ref}{l.note && ' · ' + l.note}</span>
          <small>{l.changed ? t('来源已变化') : t(l.label)}</small><ChevronRight size={14}/></button>
      })}
    </section>)}
  </div>
}
export function Canvas(props: View) {
  const { mode, scope } = props.selection
  const layout = mode === 'overview' ? overview(props) : mode === 'focus' ? focus(props) : undefined
  if (!layout) return <TraceView {...props}/>
  return <ReactFlow key={mode + (mode === 'focus' ? props.active.ref : scope ?? '') + layout.nodes.map(n => n.id).join('|')}
    nodes={layout.nodes} edges={layout.edges} nodeTypes={types} fitView fitViewOptions={{ padding: .09, maxZoom: 1.1 }}
    nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} minZoom={.25} maxZoom={1.8}
    connectionMode={ConnectionMode.Loose} zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }}>
    <Background gap={19} size={1} color="var(--wv-dot)"/><Zoom/><Fit/>
    <div className="wv-legend"><i/>{t('当前关联')}<i/>{t('其他关联')}</div>
  </ReactFlow>
}
