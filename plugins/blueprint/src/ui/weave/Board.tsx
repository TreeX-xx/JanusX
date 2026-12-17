import { Button } from '@janusx/ui'
import { t } from '../i18n'
import { Select } from '../Select'
import { ArrowUpRight, Check } from '../WorkbenchIcons'
import { lanes, type Lane } from './work'
import { onBoard, statusName, type BoardFilter, type Item, type Project } from './model'
import { CheckBox, Glyph } from './icons'
import type { View } from './Canvas'

export function NextStep({ item, model }: { item: Item; model: Project }) {
  const work = item.work
  if (!work) return null
  const detail = work.refs?.map(ref => model.items.get(ref)?.title ?? ref)
    .join(work.reason === '前置条件成环' ? ' → ' : ' / ') ?? work.detail
  return <span className="wv-reason">{t(work.reason)}{detail && ' · ' + detail}</span>
}

export function Progress({ item }: { item: Item }) {
  const checks = item.topic?.checks ?? []
  if (!checks.length) return null
  const passed = checks.filter(c => c.status === 'pass').length
  return <div className="wv-progress">
    <div>{checks.map(c => <i key={c.key} data-status={c.status} title={t(statusName[c.status]) + ' · ' + c.expect}/>)}</div>
    <small>{t('{0} / {1} 项通过', { 0: passed, 1: checks.length })}</small>
  </div>
}

export function Board({ model, active, select, filter, change }: View & { filter: BoardFilter; change(f: BoardFilter): void }) {
  const rows = model.requirements.filter(item => onBoard(model, item, { module: filter.module }))
  const groups = (Object.keys(lanes) as Lane[]).map(lane => ({ lane, items: rows.filter(i => i.work?.lane === lane) }))
  return <div className="wv-board">
    <div className="wv-filters">
      <Select ariaLabel={t('筛选模块')} value={filter.module ?? '*'} options={[{ value: '*', label: t('所有模块') },
        ...model.modules.filter(m => m !== model.root).map(m => ({ value: m.ref, label: m.title }))]}
        onChange={value => change({ module: value === '*' ? undefined : value })}/>
      <Button variant="plain" aria-pressed={!filter.lane} onClick={() => change({ module: filter.module })}>{t('全部')} <b>{rows.length}</b></Button>
      {groups.map(({ lane, items }) => <Button variant="plain" key={lane} aria-pressed={filter.lane === lane} data-lane={lane}
        onClick={() => change({ ...filter, lane: filter.lane === lane ? undefined : lane })}>
        <i/>{t(lanes[lane])}<b>{items.length}</b></Button>)}
    </div>
    {!rows.length || filter.lane && !rows.some(i => i.work?.lane === filter.lane) ?
      <div className="wv-empty"><CheckBox size={26}/>{t('当前范围内没有需求')}{(filter.module || filter.lane) &&
        <Button variant="plain" onClick={() => change({})}>{t('清除筛选')}</Button>}</div> :
      groups.filter(g => g.items.length && (!filter.lane || filter.lane === g.lane)).map(({ lane, items }) =>
        <section key={lane} data-lane={lane}>
          <h3><i/>{t(lanes[lane])}<small>{items.length}</small></h3>
          <div className="wv-deck">
            {items.map(item => {
              const owner = item.module && model.items.get(item.module)
              return <Button variant="plain" className="wv-request" key={item.ref} data-ref={item.ref} aria-pressed={item.ref === active.ref}
                title={item.title} onClick={() => select(item.ref)}>
                <small><Glyph kind="module" size={13}/>{owner ? owner.title : t('未归属')}
                  <span className="wv-space"/>{item.status && <em data-status={item.status}>{t(statusName[item.status])}</em>}
                  {lane === 'done' ? <Check size={14}/> : <ArrowUpRight size={14}/>}</small>
                <strong>{item.title}</strong>
                <NextStep item={item} model={model}/>
                <Progress item={item}/>
              </Button>
            })}
          </div>
        </section>)}
  </div>
}
