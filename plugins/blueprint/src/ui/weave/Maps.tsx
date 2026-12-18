// weave:blueprint-knowledge-to-delivery
import { Button, Input } from '@janusx/ui'
import { useMemo, useState } from 'react'
import { Select } from '../Select'
import { ArrowRight, Search } from '../WorkbenchIcons'
import { t } from '../i18n'
import { Glyph, ModuleMark, Star } from './icons'
import { groupIdeas, impact, moduleGraph } from './map-data'
import { isModule, type Project } from './model'
import type { ViewSpec } from '../../shared/personal-view'

export type MapSpec = Exclude<ViewSpec, { kind: 'scene' }>
type Props = {
  model: Project; active: string; stars: string[]; spec: MapSpec
  change(spec: MapSpec, open?: string): void; open(ref: string): void
}
export function Ideas({ model, active, stars, spec, change, open }: Props & { spec: Extract<MapSpec, { kind: 'ideas' }> }) {
  const groups = groupIdeas(model, spec.module, spec.query)
  const starred = new Set(stars)
  const count = groups.reduce((n, group) => n + group[1].length, 0)
  const modules = new Set(model.all.filter(i => i.kind === 'idea' && i.status !== 'retired')
    .flatMap(item => model.trail(item.module).map(i => i.ref)))
  return <>
    <div className="pv-tools">
      <Select ariaLabel={t('筛选模块')} value={spec.module ?? '*'} options={[{ value: '*', label: t('所有模块') },
        ...model.modules.filter(m => m !== model.root && modules.has(m.ref)).map(m => ({ value: m.ref, label: m.title }))]}
        onChange={v => change({ ...spec, module: v === '*' ? undefined : v })}/>
      <label><Search size={14}/><Input type="search" maxLength={100} aria-label={t('搜索想法')} placeholder={t('搜索想法')}
        value={spec.query ?? ''} onChange={e => change({ ...spec, query: e.target.value || undefined })}/></label>
      <small>{t('{0} 个想法 · {1} 组', { 0: count, 1: groups.length })}</small>
    </div>
    {!count && <div className="wv-empty"><Glyph kind="idea" size={28}/>
      {spec.module && !isModule(model.items.get(spec.module)) ? t('缺失引用') + ' · ' + spec.module : t('当前范围内没有想法')}
      {(spec.module || spec.query) && <Button variant="plain" onClick={() => change({ ...spec, module: undefined, query: undefined })}>{t('清除筛选')}</Button>}</div>}
    <div className="pv-grove">{groups.map(([module, items]) => {
      const owner = model.items.get(module)
      return <section key={module} className="pv-branch">
        <header><ModuleMark id={module} size={23}/><Button variant="plain" disabled={!owner} onClick={() => open(module)}>
          <strong>{owner?.title ?? t('未归属')}</strong></Button><small>{items.length}</small></header>
        {items.map(i => <Button variant="plain" className="pv-idea" key={i.ref} data-ref={i.ref} aria-pressed={i.ref === active}
          onClick={() => open(i.ref)} title={i.title}>
          <Glyph kind="idea"/><span>{i.title}</span>{starred.has(i.ref) ? <Star size={14}/> : <ArrowRight size={13}/>}
        </Button>)}
      </section>
    })}</div>
  </>
}

export function Dependencies({ model, active, spec, change, open }: Props) {
  const graph = useMemo(() => moduleGraph(model), [model])
  const [expanded, setExpanded] = useState(false)
  const [all, setAll] = useState('')
  const [highlight, setHighlight] = useState('')
  const options = [...graph.values()].sort((a, b) => b.callers.length - a.callers.length || b.uses.length - a.uses.length)
  const ref = spec.module ?? options[0]?.module.ref
  const subject = graph.get(ref)
  const name = (key: string) => graph.get(key)?.module.title ?? key
  const info = useMemo(() => impact(graph, ref), [graph, ref])
  const focus = (id: string) => { setHighlight(''); setExpanded(false); change({ ...spec, module: id }, id) }
  const count = options.reduce((n, opt) => n + opt.uses.length, 0)
  const callers = subject?.callers ?? [], uses = subject?.uses ?? []
  const left = callers.slice(0, all === ref ? undefined : 6), right = uses.slice(0, all === ref ? undefined : 6)
  const rows = Math.max(left.length, right.length, 2)
  const paths = (ids: string[], incoming: boolean) => ids.map((key, i) => {
    const y = (i + (rows - ids.length + 1) / 2) * 64
    const mid = rows * 32
    return <path key={key} data-highlight={highlight ? highlight === key : undefined} d={incoming ? 'M265 '+y+' C330 '+y+' 320 '+mid+' 386 '+mid :
      'M614 '+mid+' C680 '+mid+' 670 '+y+' 735 '+y} strokeDasharray={incoming ? '5 4' : undefined}/>
  })
  function card(key: string) {
    const item = graph.get(key)?.module
    return <Button variant="plain" key={key} className="pv-module" aria-pressed={key === active}
      onPointerEnter={() => setHighlight(key)} onPointerLeave={() => setHighlight('')}
      onFocus={() => setHighlight(key)} onBlur={() => setHighlight('')}
      title={item?.title ?? key} disabled={!item} onClick={() => focus(key)}>
      <ModuleMark id={key}/><span>{item?.title ?? t('缺失引用') + ' · ' + key}</span>
    </Button>
  }
  const path = (keys: string[]) => keys.map(name).join(' → ')
  return <>
    <div className="pv-tools">
      <Select ariaLabel={t('中心模块')} value={ref ?? ''} options={options.map(({ module, callers }) =>
        ({ value: module.ref, label: module.title + ' · ' + callers.length }))} onChange={focus}/>
      <small>{t('{0} 个模块 · {1} 条显式依赖', { 0: graph.size, 1: count })}</small>
    </div>
    {subject ? <>
      <div className="pv-pan">
        <div className="pv-impact">
          <header><span>{t('依赖它')} · {callers.length}</span><span>{t('中心模块')}</span><span>{t('它依赖')} · {uses.length}</span></header>
          <div className="pv-graph" style={{ height: rows * 64 }}>
            <svg aria-hidden="true" width="100%" height="100%" viewBox={'0 0 1000 ' + rows * 64} preserveAspectRatio="none" fill="none" stroke="currentColor">
              {paths(left, true)}{paths(right, false)}
            </svg>
            <div>{left.length ? left.map(card) : <small>{t('暂无直接调用方')}</small>}</div>
            <Button variant="plain" className="pv-pivot" onClick={() => open(ref)} title={name(ref)}>
              <ModuleMark id={ref} size={27}/><strong>{name(ref)}</strong><small>{t('查看原文')}</small>
            </Button>
            <div>{right.length ? right.map(card) : <small>{t('未声明依赖')}</small>}</div>
          </div>
          {Math.max(callers.length, uses.length) > 6 && <Button variant="plain" onClick={() => setAll(all === ref ? '' : ref)}>
            {all === ref ? t('收起') : t('展开其余 {0} 条依赖', { 0: callers.length + uses.length - left.length - right.length })}
          </Button>}
        </div>
      </div>
      {info.cycle && <p className="pv-warning">{t('依赖成环')} · {path(info.cycle)}</p>}
      <section className="pv-beyond"><h3>{t('间接影响')} · {info.indirect.length}</h3>
        {!info.indirect.length && <small>{t('没有更多依赖路径')}</small>}
        {info.indirect.slice(0, expanded ? undefined : 6).map(id =>
          <Button variant="plain" key={id} onClick={() => focus(id)} title={path(info.pathTo(id))}>
            <ModuleMark id={id}/><span>{path(info.pathTo(id))}</span><ArrowRight size={14}/>
          </Button>)}
        {info.indirect.length > 6 && <Button variant="plain" onClick={() => setExpanded(!expanded)}>{expanded ? t('收起') : t('展开全部')}</Button>}
      </section>
    </> : <div className="wv-empty">{spec.module && !isModule(model.items.get(spec.module)) ? t('缺失引用') + ' · ' + spec.module : t('当前范围内没有模块')}</div>}
  </>
}
