import { Button } from '@janusx/ui'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { plugin } from '../client'
import { t } from '../i18n'
import { Select } from '../Select'
import { Markdown } from '../Markdown'
import { ArrowUpRight, ChevronRight, FileText, X } from '../WorkbenchIcons'
import { body, inputRef, linkedItem, kindName, statusName, type Check, type Link, type Project, type Selection } from './model'
import { NextStep } from './Board'
import type { View } from './Canvas'
import { Focus, Glyph, LinkIcon, Pencil, Star, Trace } from './icons'
import { weave, type Original } from './api'

type ReaderProps = View & {
  positions: Map<string, number>; related: boolean; setRelated(related: boolean): void
  starred: boolean; star(): void; edit(original: Original): void; mode(mode: Selection['mode']): void; hide(): void
}
function Condition({ check, select, model }: { check: Check; model: Project; select(ref: string): void }) {
  const { status, expect, proof } = check
  return <details data-check={check.key}>
    <summary><i data-status={status}>{status === 'pass' ? '✓' : status === 'fail' ? '×' : '·'}</i>
      <span>{expect}</span><small data-status={status}>{t(statusName[status])}</small></summary>
    <div className="wv-proof">
      <code>{check.key}</code>
      {proof?.method && <p>{proof.method}</p>}
      {[...check.rules ?? [], ...(check.inputs ?? []).map(inputRef)].map(id => {
        const item = model.items.get(id)
        return <Button variant="plain" disabled={!item} key={id} onClick={() => select(id)} title={item?.path}>
          <Glyph kind={item?.kind ?? 'decision'}/>{item?.title ?? id}</Button>
      })}
      {proof?.report && <Button variant="plain" disabled={!model.items.has(proof.report.path)} onClick={() => select(proof.report!.path)}><FileText size={14}/>{proof.report.path.split('/').at(-1)} · {proof.report.at}</Button>}
      {proof && <code title={proof.basis}>SHA256 · {proof.basis.slice(0, 12)}</code>}
    </div>
  </details>
}
export function Reader({ model, active, selection, select, star, starred, mode, edit, hide, positions, related, setRelated }: ReaderProps) {
  const reading = useRef<HTMLDivElement>(null)
  const [headings, setHeadings] = useState<HTMLElement[]>([])
  const [source, setSource] = useState<Original>()
  const [error, setError] = useState('')
  const links = model.links.get(active.ref) ?? []
  const checks = active.topic?.checks ?? []
  const module = active.module && model.items.get(active.module)
  const { ref, kind, hash, status, path, parent } = active
  useEffect(() => {
    setSource(undefined); setError('')
    if (kind === 'input') return
    const request = new AbortController()
    void weave<Original>({ op: 'read', ref }, request.signal).then(result => {
      if (request.signal.aborted) return
      if (result.hash === hash) setSource(result)
      else setError(t('原文已变化，请刷新。'))
    }).catch(e => { if (!request.signal.aborted) setError(String(e)) })
    return () => request.abort()
  }, [ref, hash, kind])
  const key = JSON.stringify(['read', ref, related, selection.check])
  useLayoutEffect(() => {
    const pane = reading.current
    if (pane) setHeadings([...pane.querySelectorAll<HTMLElement>('.markdown :is(h2,h3), section > h3')])
    if (!pane || (!related && !source && !error && kind !== 'input')) return
    const check = selection.check && pane.querySelector<HTMLDetailsElement>('details[data-check="' + CSS.escape(selection.check) + '"]')
    if (check) {
      check.open = true
      check.scrollIntoView({ block: 'center' })
    } else pane.scrollTop = positions.get(key) ?? 0
  }, [key, positions, selection.check, source, related, kind, error])
  const open = async () => {
    try {
      const expectedVersion = hash ?? (await weave<{ version: string }>({ op: 'input', path })).version
      await plugin().workspace.openDocument({ path, expectedVersion })
    } catch (e) { setError(String(e)) }
  }
  const preview = links.filter(l => l.label !== '所属模块').slice(0, 5)
  const linkRow = (link: Link) => {
    const other = model.items.get(link.ref)
    return <Button variant="plain" className="wv-link" key={link.ref + link.label + link.note} disabled={!other} onClick={() => select(link.ref)} title={other?.path ?? link.ref}>
      <Glyph kind={other?.kind ?? 'knowledge'}/><span>{other?.title ?? link.ref}{link.note && ' · ' + link.note}</span>
      <small>{link.changed ? t('来源已变化') : t(link.label)}</small><ChevronRight size={13}/>
    </Button>
  }
  return <aside className="wv-reader">
    <nav>
      <Button variant="plain" aria-pressed={!related} onClick={() => setRelated(false)}><FileText size={15}/>{t('原文')}</Button>
      <Button variant="plain" aria-pressed={related} onClick={() => setRelated(true)}><LinkIcon size={15}/>{t('关联')}<small>{links.length}</small></Button>
      <Button variant="plain" aria-label={t('收起阅读面板')} onClick={hide}><X size={15}/></Button>
    </nav>
    {!related && headings.length >= 4 && <div className="wv-contents">
      <Select ariaLabel={t('跳至章节')} value="top" options={[{ label: t('跳至章节'), value: 'top' }, ...headings.map((heading, i) =>
        ({ label: heading.firstChild?.textContent || heading.textContent || String(i + 1), value: String(i) }))]}
        onChange={value => headings[Number(value)]?.scrollIntoView({ block: 'start' })}/>
      <Button variant="plain" onClick={() => reading.current?.scrollTo(0, 0)}>{t('回到顶部')}</Button>
    </div>}
    <div className="wv-reading" ref={reading} key={key} onScroll={e => positions.set(key, e.currentTarget.scrollTop)}>
      <div className="wv-context">
        {module && <><Button variant="plain" onClick={() => select(module.ref)}>{module.title}</Button><span>/</span></>}
        <span>{t(kindName[kind])}</span>
        <div className="wv-space"/>
        <Button variant="plain" title={starred ? t('取消收藏') : t('收藏文档')} aria-pressed={starred} onClick={star}><Star fill={starred ? 'currentColor' : 'none'}/></Button>
        {source?.path && model.writable && <Button variant="plain" title={t('编辑原文')} onClick={() => edit(source)}><Pencil/></Button>}
        <Button variant="plain" title={t('在工作区打开')} onClick={() => void open()}><ArrowUpRight/></Button>
      </div>
      <h2 title={path}>{active.title}</h2>
      {status && <div className="wv-status"><span data-status={status}>◷　{t(statusName[status])}</span>
        {!!checks.length && !related && <Button variant="plain" title={t('查看验收条件')} onClick={() => reading.current?.querySelector('.wv-checks')?.scrollIntoView({ block: 'start' })}>
          {t('{0} / {1} 项通过', { 0: checks.filter(c => c.status === 'pass').length, 1: checks.length })}<ChevronRight size={12}/></Button>}</div>}
      {active.work && ['review', 'blocked'].includes(active.work.lane) && <div className="wv-block">
        <NextStep item={active} model={model}/>
        {[...new Set(active.work.refs)].map(id => {
          const other = model.items.get(id)
          return other && other !== active && <Button variant="plain" key={id} onClick={() => select(id)}>{other.title}<ChevronRight size={13}/></Button>
        })}
      </div>}
      {error && <p role="alert">{error}</p>}
      {related ? <section>{links.length ? links.map(linkRow) : <small>{t('暂无关联')}</small>}</section> : <>
        {!!active.topic?.sections.length && <div className="wv-sections">{active.topic.sections.map(s =>
          <Button variant="plain" key={s.key} onClick={() => select(ref + '#section/' + s.key)}><Glyph kind={s.kind}/>
            <small>{t(kindName[s.kind])}</small><span>{s.title}</span><ChevronRight size={13}/></Button>)}</div>}
        {parent && <Button variant="plain" className="wv-parent" onClick={() => select(parent)}><FileText size={14}/>{model.items.get(parent)?.title} · L{active.line}</Button>}
        {kind === 'input' ? <Button variant="plain" className="wv-parent" onClick={() => void open()}>{t('在工作区打开')}<ArrowUpRight size={14}/></Button> :
          !source ? !error && <small>{t('正在读取原文…')}</small> :
          kind === 'asset' && !path.endsWith('.md') ? <pre>{source.text}</pre> : <Markdown text={body(source.text, active)} navigate={select} resolve={href => linkedItem(model, active, href)?.ref}/>}
        {!!checks.length && <section className="wv-checks"><h3>{t('验收条件')}<small>{checks.length}</small></h3>{checks.map(c => <Condition key={c.key} check={c} model={model} select={select}/>)}</section>}
        {!!preview.length && <section><h3>{t('关联文档')}<Button variant="plain" onClick={() => setRelated(true)}>{t('全部')} {links.length}<ChevronRight size={13}/></Button></h3>{preview.map(linkRow)}</section>}
      </>}
      <code className="wv-path">{path}</code>
    </div>
    <footer>
      <Button variant="plain" onClick={() => { mode('focus') }}><Focus size={15}/>{t('聚焦关联')}</Button>
      <Button variant="plain" className="wv-primary" onClick={() => { mode('trace') }}><Trace size={15}/>{t('追溯路径')}</Button>
    </footer>
  </aside>
}
