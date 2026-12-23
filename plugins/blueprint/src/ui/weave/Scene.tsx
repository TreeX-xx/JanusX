// weave:blueprint-knowledge-to-delivery
import { Button } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { inspectView, resolveSource, type Position, type SavedView, type Scene, type ViewIndex } from '../../shared/personal-view'
import { FileText, icon } from '../WorkbenchIcons'
import { t } from '../i18n'
import { CheckBox, Glyph, ModuleMark } from './icons'
import { statusName } from './model'

const icons = {
  phone: icon('M8 1h8a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2M10 3h4M11 20h2'),
  desktop: icon('M2 4h20v13H2zM12 17v3m-5 0h10M5 8l3 2-3 2m5 0h4'),
  circle: icon('M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0'),
  diamond: icon('m12 2 10 10-10 10L2 12z'), file: FileText, check: CheckBox,
}
const clamp = (n: number) => Math.max(0, Math.min(100, n))
function status(key: string) {
  return Object.hasOwn(statusName, key) ? t(statusName[key as keyof typeof statusName]) : key
}

export function SceneView({ index, view, spec, open, positions, move }: {
  index: ViewIndex; view: SavedView; spec: Scene; open(ref: string, check?: string): void
  positions: Position[]; move?: (p: Position) => void
}) {
  const [choice, setChoice] = useState('')
  const [result, setResult] = useState<{ index: ViewIndex; view: SavedView; basis: string[] }>()
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: string; x: number; y: number; left: number; top: number }>()
  useEffect(() => {
    let live = true
    void inspectView(index, spec).then(({ basis }) => {
      if (live) setResult({ index, view, basis })
    }).catch(() => { if (live) setResult({ index, view, basis: [] }) })
    return () => { live = false }
  }, [index, spec, view])
  const at = Math.max(0, spec.steps.findIndex(s => s.id === choice))
  const step = spec.steps[at]
  const source = step && resolveSource(index, step.source)
  const pending = step && (result?.index !== index || result?.view !== view)
  const stale = step && (!source || !result?.basis[at] || result.basis[at] !== view.basis[at])
  const visible = (part: { when?: string[] }) => !part.when || part.when.includes(step?.id)
  const nodes = new Map(spec.nodes.filter(visible).map(n => [n.id, { ...n, ...positions.find(p => p.id === n.id) }]))
  return <>
    {!!step && <div className="pv-steps">{spec.steps.map(s => <Button key={s.id} variant="plain" aria-pressed={s === step}
      onClick={() => setChoice(s.id)}>{s.label}</Button>)}</div>}
    {pending ? <div className="wv-empty">{t('正在核对来源')}</div> : stale ?
      <p className="pv-warning" role="status">{source ? t('依据已变，推演待复核') : t('缺失引用')} · {step.source.topic}</p> :
      <div className="pv-pan"><div className="pv-stage" ref={stage} data-moving={!!move}>
        <svg className="pv-lines" viewBox="0 0 760 320" preserveAspectRatio="none" aria-hidden="true">
          <defs><marker id="pv-tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0 L10 5 L0 10 Z" fill="context-stroke"/></marker></defs>
          {spec.edges.filter(visible).map((e, i) => {
            const a = nodes.get(e.from), b = nodes.get(e.to)
            if (!a || !b) return null
            const ax = 88 + a.x * 5.84, ay = 50 + a.y * 2.2, bx = 88 + b.x * 5.84, by = 50 + b.y * 2.2
            const cx = (ax + bx) / 2 - (by - ay) * (e.bend ?? 0) / 100
            const cy = (ay + by) / 2 + (bx - ax) * (e.bend ?? 0) / 100
            const offset = (x: number, y: number, symbol: boolean) =>
              Math.min(.8, 1 / Math.max(Math.abs(x) / (symbol ? 46 : 82), Math.abs(y) / 42))
            const start = offset(cx - ax, cy - ay, a.variant === 'symbol')
            const end = offset(cx - bx, cy - by, b.variant === 'symbol')
            return <path key={i} data-tone={e.tone} data-line={e.style} fill="none" stroke="currentColor"
              markerEnd={e.style === 'broken' ? undefined : 'url(#pv-tip)'}
              d={['M', ax + (cx - ax)*start, ay + (cy - ay)*start, 'Q', cx, cy,
                bx + (cx - bx)*end, by + (cy - by)*end].join(' ')}/>
          })}
        </svg>
        {[...nodes.values()].map(n => {
          const target = n.source && resolveSource(index, n.source)
          const Icon = n.icon && n.icon !== 'module' && n.icon !== 'idea' && icons[n.icon]
          const text = n.source && !target ? t('缺失引用') + ' · ' + n.source.topic :
            n.field === 'expect' ? target?.check?.expect : n.field === 'status' ?
              status(target?.check?.status ?? target!.topic.state) : n.field === 'title' ? target?.title : n.label ?? target?.title
          return <Button variant="plain" className="pv-node" key={n.id} data-node={n.id} data-tone={n.tone} data-shape={n.variant}
            style={{ left: (88 + n.x * 5.84)/7.6+'%', top: (50 + n.y * 2.2)/3.2+'%' }}
            title={text} disabled={!move && !target && !n.go}
            onPointerDown={e => {
              if (!move || e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { id: n.id, x: n.x, y: n.y, left: e.clientX, top: e.clientY }
            }}
            onPointerMove={e => {
              const start = drag.current, bounds = stage.current?.getBoundingClientRect()
              if (!move || !start || start.id !== n.id || !bounds || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              move({ id: n.id, x: clamp(start.x + (e.clientX-start.left)*760/5.84/bounds.width),
                y: clamp(start.y + (e.clientY-start.top)*320/2.2/bounds.height) })
            }}
            onLostPointerCapture={() => { drag.current = undefined }}
            onKeyDown={e => {
              if (!move || !['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)) return
              e.preventDefault(); e.stopPropagation()
              move({ id: n.id, x: clamp(n.x + (e.key === 'ArrowRight' ? 2 : e.key === 'ArrowLeft' ? -2 : 0)),
                y: clamp(n.y + (e.key === 'ArrowDown' ? 2 : e.key === 'ArrowUp' ? -2 : 0)) })
            }}
            onClick={() => { if (!move) { if (target) open(target.ref, target.check?.key); else if (n.go) setChoice(n.go) } }}>
            {Icon && <Icon size={n.variant === 'symbol' ? 46 : n.variant === 'tag' ? 16 : 24}/>}
            {n.icon === 'module' && <ModuleMark id={n.source?.topic ?? n.id} size={24}/>}
            {n.icon === 'idea' && <Glyph kind="idea" size={24}/>}
            {n.line && <svg width="62" height="22" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline points={n.line.map(p => p.join(',')).join(' ')} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke"/>
            </svg>}
            <span>{text}</span>
          </Button>
        })}
      </div></div>}
    {source && <section className="pv-evidence">
      {!pending && !stale && step.note && <p>{step.note}</p>}
      <Button variant="plain" onClick={() => open(source.ref, source.check?.key)}>
        <FileText/><span>{source.title}</span><small>{source.check?.key}</small>
      </Button>
      {source.check && <p>{source.check.expect}</p>}
    </section>}
  </>
}
