// Note: .agents/notes/blueprint/evolution-roadmap.md
import { Button } from '@janusx/ui'
import { ArrowUpRight, ChevronRight } from '../WorkbenchIcons'
import { t } from '../i18n'
import { Glyph } from './icons'
import { isModule, kindName, statusName, type Item } from './model'
import type { View } from './Canvas'

export type Group = { id: string; module?: Item; children: Item[]; current: boolean; selected: boolean }

export function groupsFor({ model, active, selection }: View) {
  const scope = selection.scope
  const content = model.children.get(scope) ?? []
  const modules = content.filter(isModule)
  const groups: Group[] = []
  function add(module: Item | undefined, children: Item[], current: boolean) {
    const selected = module === active || children.some(i => i === active || i.ref === active.parent)
    groups.push({ id: module?.ref ?? '@root', module, children, current, selected })
  }
  const loose = content.filter(i => !isModule(i))
  if (loose.length || !modules.length) add(model.items.get(scope ?? ''), loose, true)
  for (const module of modules) add(module, model.children.get(module.ref) ?? [], false)
  return groups
}

export function Contents({ group, view, expanded }: { group: Group; view: View; expanded: boolean }) {
  const { active, model, select, enter } = view
  const { id, module, children, current } = group
  const selected = (item: Item) => item === active || item.ref === active.parent
  const ordered = [...children].sort((a, b) => Number(b.kind === 'module') - Number(a.kind === 'module') ||
    Number(a.kind === 'asset') - Number(b.kind === 'asset'))
  const limit = 4
  const shown = expanded ? ordered : ordered.slice(0, limit)
  const highlighted = ordered.find(selected)
  if (highlighted && !shown.includes(highlighted)) shown[limit - 1] = highlighted
  const count = current ? children.length : model.totals.get(id) ?? 0
  return <>
    <header>
      <Button variant="plain" title={module?.path} onClick={() => module && select(id)} onDoubleClick={() => module && enter(id)}
        onKeyDown={e => { if (module && e.key === 'ArrowRight') enter(id) }}>
        <Glyph kind="module" size={17}/><strong>{module?.title ?? t('未归属')}</strong>
        <small title={t('文档与资料')}>{t('{0} 篇', { 0: count })}</small>
      </Button>
      {module && !current && <Button variant="plain" title={t('进入模块')} aria-label={t('进入模块') + ' ' + module.title}
        onClick={() => enter(id)}><ArrowUpRight size={15}/></Button>}
    </header>
    <div className="wv-rows nodrag">
      {shown.map(item => <Button variant="plain" key={item.ref} data-ref={item.ref} title={item.title + (item.status ? ' · ' + t(statusName[item.status]) : '') + ' · ' + item.path}
        aria-pressed={selected(item)} onClick={() => isModule(item) ? enter(item.ref) : select(item.ref)}>
        <Glyph kind={item.kind}/><span>{item.title}</span>
        {isModule(item) ? <><small>{model.totals.get(item.ref)}</small><ChevronRight size={13}/></> :
          expanded && <small>{t(kindName[item.kind])}</small>}
        {!isModule(item) && <i data-status={item.status} title={item.status && t(statusName[item.status])}/>}
      </Button>)}
      {!shown.length && <small>{t('暂无文档')}</small>}
    </div>
    {ordered.length > shown.length && <Button variant="plain" className="wv-more" onClick={() => enter(id)}>
      {t('还有 {0} 项', { 0: ordered.length - shown.length })}<ChevronRight size={13}/></Button>}
  </>
}
export function Directory({ groups, view }: { groups: Group[]; view: View }) {
  return <div className="wv-directory">
    {groups.map(group => <div key={group.id} className="wv-card" data-active={group.selected} data-expanded={group.current}>
      <Contents group={group} view={view} expanded={group.current}/>
    </div>)}
  </div>
}
