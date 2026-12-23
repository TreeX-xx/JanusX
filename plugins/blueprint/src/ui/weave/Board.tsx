import { Button } from '@janusx/ui'
import { t } from '../i18n'
import { Select } from '../Select'
import { ArrowUpRight } from '../WorkbenchIcons'
import { stages, type Stage } from './work'
import { onBoard, type BoardFilter } from './model'
import { CheckBox, ModuleMark } from './icons'
import type { View } from './Canvas'

export function Board({ model, active, select, filter, change }: View & { filter: BoardFilter; change(f: BoardFilter): void }) {
  const rows = model.requirements.filter(item => onBoard(model, item, { module: filter.module }))
  const groups = (Object.keys(stages) as Stage[]).map(lane => ({ lane, items: rows.filter(i => i.stage === lane) }))
  return <div className="wv-board">
    <div className="wv-filters">
      <Select ariaLabel={t('筛选模块')} value={filter.module ?? '*'} options={[{ value: '*', label: t('所有模块') },
        ...model.modules.filter(m => m !== model.root).map(m => ({ value: m.ref, label: m.title }))]}
        onChange={value => change({ module: value === '*' ? undefined : value })}/>
      <Button variant="plain" aria-pressed={!filter.lane} onClick={() => change({ module: filter.module })}>{t('全部')} <b>{rows.length}</b></Button>
      {groups.map(({ lane, items }) => <Button variant="plain" key={lane} aria-pressed={filter.lane === lane} data-lane={lane}
        onClick={() => change({ ...filter, lane: filter.lane === lane ? undefined : lane })}>
        <i/>{t(stages[lane])}<b>{items.length}</b></Button>)}
    </div>
    {!rows.length || filter.lane && !rows.some(i => i.stage === filter.lane) ?
      <div className="wv-empty"><CheckBox size={26}/>{t('当前范围内没有需求')}{(filter.module || filter.lane) &&
        <Button variant="plain" onClick={() => change({})}>{t('清除筛选')}</Button>}</div> :
      groups.filter(g => g.items.length && (!filter.lane || filter.lane === g.lane)).map(({ lane, items }) =>
        <section key={lane} data-lane={lane}>
          <h3><i/>{t(stages[lane])}<small>{items.length}</small></h3>
          <div className="wv-deck">
            {items.map(item => {
              const owner = item.module && model.items.get(item.module)
              return <Button variant="plain" className="wv-request" key={item.ref} data-ref={item.ref} aria-pressed={item.ref === active.ref}
                title={item.title} onClick={() => select(item.ref)}
                onPointerMove={e => {
                  if (e.pointerType === 'mouse') e.currentTarget.style.setProperty('--light', e.nativeEvent.offsetX + 'px ' + e.nativeEvent.offsetY + 'px')
                }}>
                <small><ModuleMark id={item.module ?? '@root'} size={20}/>
                  <span>{owner ? owner.title : t('未归属')}</span>
                  {item.ref === active.ref && <svg className="wv-route" width="74" height="26" viewBox="0 0 74 26" fill="none" aria-hidden="true">
                    <path d="M3 21h14c12 0 11-16 24-16h11c8 0 8 8 16 8h6M25 18c8-5 14-5 24-5h20" stroke="currentColor"/>
                    <circle cx="41" cy="5" r="2" fill="currentColor"/><circle cx="3" cy="21" r="2" fill="currentColor"/>
                  </svg>}
                  <ArrowUpRight className="wv-open" size={20}/></small>
                <strong>{item.title}</strong>
                {item.topic?.progress && <span className="wv-summary">{item.topic.progress.summary}</span>}
              </Button>
            })}
          </div>
        </section>)}
  </div>
}
