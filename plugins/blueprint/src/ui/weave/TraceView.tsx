// Note: .agents/notes/blueprint/evolution-roadmap.md
import { Button } from '@janusx/ui'
import { t } from '../i18n'
import { ArrowUpRight, ChevronRight } from '../WorkbenchIcons'
import { CheckBox, Glyph, LinkIcon } from './icons'
import { kindName, statusName, type Link } from './model'
import type { View } from './Canvas'

// Keep a stable origin while inspecting a source, a rule or a particular check.
export function TraceView({ model, active, selection, select, trace }: View) {
  const origin = model.items.get(selection.anchor ?? '') ?? active
  const links = model.links.get(origin.ref) ?? []
  const group = (...labels: string[]) => links.filter(l => labels.includes(l.label))
  const sources = group('原始资料', '前置条件', '所属文档')
  const rules = group('约束', '依赖', '章节')
  const implementation = group('实现')
  const checks = origin.topic?.checks ?? []
  const reports = group('验证报告')
  const impact = links.filter(l => l.incoming && l.label !== '所属文档')
  const shared = group('约束').flatMap(rule => (model.links.get(rule.ref) ?? [])
    .filter(l => l.label === '适用文档' && l.ref !== origin.ref && model.items.get(l.ref)?.kind === 'requirement')
    .map(l => ({ ...l, note: model.items.get(rule.ref)?.title, label: '共用约束' })))
  function row(l: Link, branch = false) {
    const item = model.items.get(l.ref)
    return <Button variant="plain" className="wv-step" key={l.ref + l.label + l.note} onClick={() => branch ? trace(l.ref) : select(l.ref)}
      disabled={!item} title={item?.path ?? l.ref} aria-pressed={l.ref === active.ref && !selection.check}>
      <Glyph kind={item?.kind ?? 'knowledge'}/><span>{item?.title ?? l.ref}{l.note && <small>{l.note}</small>}</span>
      <small>{l.changed ? t('来源已变化') : l.label === '章节' && item ? t(kindName[item.kind]) : t(l.label)}</small>{branch ? <ArrowUpRight size={14}/> : <ChevronRight size={14}/>}
    </Button>
  }
  const stages = [
    { title: '来源与前置', links: sources },
    { title: '当前内容', links: [{ ref: origin.ref, label: kindName[origin.kind], incoming: false }, ...group('所属模块')] },
    { title: '约束与设计', links: rules },
    { title: '关联实现', links: implementation },
  ].filter(s => s.links.length)
  return <div className="wv-trace">
    <div className="wv-chain">
      {stages.map((stage, i) => <section key={stage.title}>
        <h3><b>{String(i + 1).padStart(2, '0')}</b>{t(stage.title)}</h3>
        {stage.links.map(l => row(l))}
      </section>)}
      {!!(checks.length || reports.length) && <section>
        <h3><b>{String(stages.length + 1).padStart(2, '0')}</b>{t('验收与证据')}</h3>
        {checks.map(c => <Button variant="plain" key={c.key} className="wv-step" aria-pressed={active === origin && selection.check === c.key}
          onClick={() => trace(origin.ref, c.key)}>
          <CheckBox/><span>{c.expect}{c.proof?.report && <small>{c.proof.report.path.split('/').at(-1)} · {c.proof.report.at}</small>}</span>
          <small data-status={c.status}>{t(statusName[c.status])}</small><ChevronRight size={14}/>
        </Button>)}
        {reports.map(l => row(l))}
      </section>}
    </div>
    {(!!shared.length || !!impact.length) && <div className="wv-impact">
      <h3><LinkIcon/>{t('影响范围')}<small>{new Set([...impact, ...shared].map(l => l.ref)).size}</small></h3>
      {impact.map(l => row(l, true))}
      {shared.map(l => row(l, true))}
    </div>}
  </div>
}
