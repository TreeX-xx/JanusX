// weave:blueprint-roadmap
import { Button } from '@janusx/ui'
import { Select } from '../Select'
import { t } from '../i18n'
import { ArrowUpRight, ChevronRight } from '../WorkbenchIcons'
import { CheckBox, Glyph, LinkIcon } from './icons'
import { kindName, statusName, type Link } from './model'
import type { View } from './Canvas'

// Keep a stable origin while inspecting a source, a rule or a particular check.
export function TraceView({ model, active, selection, select, trace, branch }: View & { branch(id: string): void }) {
  const anchor = model.items.get(selection.anchor ?? '') ?? active
  // Follow one explicit citation at a time. Never combine evidence from unrelated requirements.
  const branches = anchor.kind === 'asset' ? [...new Set((model.links.get(anchor.ref) ?? [])
    .filter(l => l.incoming).map(l => l.ref))].map(ref => model.items.get(ref)!) : []
  const subject = branches.find(item => item.ref === selection.branch) ?? branches.find(item => item.kind === 'requirement') ?? branches[0]
  const origin = subject ?? anchor
  const links = model.links.get(origin.ref) ?? []
  const group = (...labels: string[]) => links.filter(l => labels.includes(l.label))
  const sources = subject ? links.filter(l => l.ref === anchor.ref) : group('原始资料', '前置条件', '所属文档')
  const rules = group('约束', '依赖', '章节')
  const implementation = group('实现')
  const checks = origin.topic?.checks ?? []
  const reports = group('验证报告')
  const impact = subject ? [] : links.filter(l => l.incoming && l.label !== '所属文档')
  const shared = subject ? [] : group('约束').flatMap(rule => (model.links.get(rule.ref) ?? [])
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
    { title: subject ? '原始资料' : '来源与前置', links: sources },
    { title: subject ? '引用文档' : '当前内容', links: [{ ref: origin.ref, label: kindName[origin.kind], incoming: false }, ...group('所属模块')] },
    { title: '约束与设计', links: rules },
    { title: '关联实现', links: implementation },
  ].filter(s => s.links.length)
  return <div className="wv-trace">
    <div className="wv-chain">
      {branches.length > 1 && <div className="wv-filters"><Select ariaLabel={t('选择引用文档')} value={origin.ref}
        options={branches.map(item => ({ value: item.ref, label: item.title }))} onChange={branch}/>
        <small>{t('{0} 篇引用', { 0: branches.length })}</small></div>}
      {anchor.kind === 'asset' && !subject && <p>{t('暂无文档引用此资料')}</p>}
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
